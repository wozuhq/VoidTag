/* VOIDTAG — proxy transport.
   A client brings their own proxies; this file turns one of those lines into a
   live TLS socket to discord.com. No proxy library: an HTTP CONNECT tunnel and
   the two SOCKS handshakes are short enough to own, and owning them means the
   exact bytes on the wire are known when a pool misbehaves.

   Nothing here knows about Discord. It opens tunnels and carries one HTTPS
   request; the verdict parsing lives next door. */

import net from 'node:net';
import tls from 'node:tls';
import https from 'node:https';
import dns from 'node:dns/promises';

const MAX_HEAD = 8192;

/* ------------------------------------------------------------ parsing */

const SCHEMES = new Set(['http', 'https', 'socks4', 'socks4a', 'socks5']);

function cleanHost(h) {
  const s = String(h || '').trim().replace(/^\[|\]$/g, '');
  return /^[a-z0-9._-]+$/i.test(s) || net.isIP(s) ? s : null;
}

/* Accepts the shapes people actually paste:
     host:port
     host:port:user:pass
     user:pass@host:port
     scheme://host:port
     scheme://user:pass@host:port
   Anything else is refused rather than guessed at. */
export function parseProxyLine(line) {
  const raw = String(line || '').trim().replace(/^["'<\s]+|["'>\s]+$/g, '');
  if (!raw || raw.startsWith('#') || raw.startsWith('//')) return null;

  let scheme = 'http';
  let rest = raw;
  const m = /^([a-z0-9]+):\/\//i.exec(rest);
  if (m) {
    scheme = m[1].toLowerCase();
    if (!SCHEMES.has(scheme)) return null;
    rest = rest.slice(m[0].length);
  }
  rest = rest.replace(/\/+$/, '');
  if (!rest) return null;

  let user = null;
  let pass = null;
  const at = rest.lastIndexOf('@');
  if (at !== -1) {
    const cred = rest.slice(0, at);
    rest = rest.slice(at + 1);
    const c = cred.indexOf(':');
    if (c === -1) { user = decodeURIComponent(cred); }
    else { user = decodeURIComponent(cred.slice(0, c)); pass = decodeURIComponent(cred.slice(c + 1)); }
  }

  const parts = rest.split(':');
  if (parts.length < 2 || parts.length > 4) return null;

  const host = cleanHost(parts[0]);
  const port = Number(parts[1]);
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) return null;

  if (parts.length >= 3 && user === null) {
    user = parts[2] === '' ? null : parts[2];
    if (parts.length === 4) pass = parts[3] === '' ? null : parts[3];
  }
  if (parts.length === 4 && pass === null) return null;

  return {
    scheme,
    host,
    port,
    username: user || null,
    password: pass || null,
    label: `${scheme}://${host}:${port}`,
  };
}

export function parsePool(text, { max = 5000 } = {}) {
  const seen = new Set();
  const proxies = [];
  const rejected = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    if (!line.trim() || !proxies.length && rejected.length > 200 && rejected.length + proxies.length > max * 2) break;
    if (!line.trim()) continue;
    const p = parseProxyLine(line);
    if (!p) { if (rejected.length < 50) rejected.push(line.trim().slice(0, 90)); continue; }
    const key = `${p.scheme}|${p.host}:${p.port}|${p.username || ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (proxies.length < max) proxies.push(p);
  }
  return { proxies, rejected, capped: proxies.length >= max };
}

/* ------------------------------------------------------------- sockets */

const decoder = new TextDecoder();

/* A tunnel is a plain socket that already speaks to the destination port.
   Every failure path destroys it, so a caller never receives a half-open
   connection it might write a username into. */
function connectTcp(host, port, timeoutMs) {
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host, port });
    const fail = err => { sock.destroy(); reject(err); };
    sock.setTimeout(timeoutMs, () => fail(new Error('proxy connect timeout')));
    sock.once('connect', () => { sock.setTimeout(0); resolve(sock); });
    sock.once('error', fail);
  });
}

function httpConnect(proxy, host, port, timeoutMs) {
  return new Promise(async (resolve, reject) => {
    let sock;
    try { sock = await connectTcp(proxy.host, proxy.port, timeoutMs); }
    catch (err) { return reject(err); }

    let buf = Buffer.alloc(0);
    const done = (err, s) => {
      sock.off('data', onData); sock.off('error', onErr); sock.off('close', onClose);
      if (err) { sock.destroy(); reject(err); } else resolve(s);
    };
    const onErr = e => done(e);
    const onClose = () => done(new Error('proxy closed the tunnel'));
    const onData = chunk => {
      buf = Buffer.concat([buf, chunk]);
      if (buf.length > MAX_HEAD) return done(new Error('proxy head too large'));
      const end = buf.indexOf('\r\n\r\n');
      if (end === -1) return;
      const head = buf.slice(0, end).toString('latin1').split('\r\n');
      const status = Number((head[0] || '').split(' ')[1]);
      if (status !== 200) return done(new Error('proxy CONNECT ' + (Number.isFinite(status) ? status : 'bad')));
      const extra = buf.slice(end + 4);
      if (extra.length) sock.unshift(extra);
      done(null, sock);
    };

    sock.on('error', onErr);
    sock.once('close', onClose);
    sock.on('data', onData);

    const auth = proxy.username
      ? 'Proxy-Authorization: Basic ' + Buffer.from(`${proxy.username}:${proxy.password || ''}`).toString('base64') + '\r\n'
      : '';
    sock.write(`CONNECT ${host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\n${auth}User-Agent: VOIDTAG/2.0\r\n\r\n`);
  });
}

/* SOCKS needs byte-exact framing, so reads are sequenced against a buffer
   instead of trusting one data event to carry one field. */
function socksReader(sock, timeoutMs) {
  let buf = Buffer.alloc(0);
  let pending = null;
  let failure = null;

  const pump = () => {
    if (!pending) return;
    const { n, resolve, reject } = pending;
    if (failure) { pending = null; return reject(failure); }
    if (n === 0) { pending = null; return resolve(buf); }
    if (buf.length >= n) {
      const out = buf.slice(0, n);
      buf = buf.slice(n);
      pending = null;
      resolve(out);
    }
  };

  sock.on('data', chunk => {
    buf = Buffer.concat([buf, chunk]);
    if (buf.length > 64 * 1024) failure = new Error('socks reply too large');
    pump();
  });
  sock.on('error', err => { failure = err; pump(); });
  sock.on('close', () => { if (!failure) failure = new Error('socks closed'); pump(); });
  sock.setTimeout(timeoutMs, () => { failure = new Error('socks timeout'); pump(); });

  return {
    read: n => new Promise((resolve, reject) => { pending = { n, resolve, reject }; pump(); }),
    leftover: () => { const out = buf; buf = Buffer.alloc(0); return out; },
  };
}

async function socks4(proxy, host, port, timeoutMs) {
  const sock = await connectTcp(proxy.host, proxy.port, timeoutMs);
  try {
    let addr;
    if (proxy.scheme === 'socks4') {
      const { address } = await dns.lookup(host);
      const parts = address.split('.').map(Number);
      if (parts.length !== 4) throw new Error('socks4 needs ipv4');
      addr = Buffer.from(parts);
    } else {
      addr = Buffer.from([0, 0, 0, 1]);
    }
    const req = Buffer.concat([
      Buffer.from([4, 1, (port >> 8) & 0xff, port & 0xff]),
      addr,
      Buffer.from(proxy.username || '', 'latin1'), Buffer.from([0]),
      Buffer.from(proxy.scheme === 'socks4a' ? host : '', 'latin1'), Buffer.from([0]),
    ]);
    sock.write(req);

    const r = socksReader(sock, timeoutMs);
    const reply = await r.read(8);
    if (reply[1] !== 0x5a) throw new Error('socks4 refused ' + reply[1]);
    const extra = r.leftover();
    if (extra.length) sock.unshift(extra);
    sock.setTimeout(0);
    return sock;
  } catch (err) {
    sock.destroy();
    throw err;
  }
}

/* Supports no-auth and username/password (RFC 1929), which is what every
   commercial pool hands out. GSSAPI is refused rather than half-done. */
async function socks5(proxy, host, port, timeoutMs) {
  const sock = await connectTcp(proxy.host, proxy.port, timeoutMs);
  try {
    const r = socksReader(sock, timeoutMs);
    const wantAuth = Boolean(proxy.username);
    sock.write(wantAuth ? Buffer.from([5, 2, 0, 2]) : Buffer.from([5, 1, 0]));

    const greet = await r.read(2);
    if (greet[0] !== 5) throw new Error('socks5 bad version');
    if (greet[1] === 0xff) throw new Error('socks5 no acceptable method');
    if (greet[1] === 2) {
      if (!wantAuth) throw new Error('socks5 demands credentials');
      const u = Buffer.from(proxy.username, 'utf8');
      const p = Buffer.from(proxy.password || '', 'utf8');
      if (u.length > 255 || p.length > 255) throw new Error('socks5 credential too long');
      sock.write(Buffer.concat([Buffer.from([1, u.length]), u, Buffer.from([p.length]), p]));
      const auth = await r.read(2);
      if (auth[1] !== 0) throw new Error('socks5 auth rejected');
    } else if (greet[1] !== 0) {
      throw new Error('socks5 unsupported method ' + greet[1]);
    }

    const hostBuf = net.isIP(host)
      ? Buffer.concat([Buffer.from([net.isIPv6(host) ? 4 : 1]), net.isIPv6(host) ? ipv6Bytes(host) : Buffer.from(host.split('.').map(Number))])
      : Buffer.concat([Buffer.from([3, Buffer.byteLength(host)]), Buffer.from(host, 'utf8')]);

    sock.write(Buffer.concat([
      Buffer.from([5, 1, 0]), hostBuf,
      Buffer.from([(port >> 8) & 0xff, port & 0xff]),
    ]));

    const head = await r.read(4);
    if (head[0] !== 5) throw new Error('socks5 bad reply');
    if (head[1] !== 0) throw new Error('socks5 refused ' + head[1]);
    const skip = head[3] === 1 ? 4 : head[3] === 4 ? 16 : (await r.read(1))[0];
    await r.read(skip);
    await r.read(2);

    const extra = r.leftover();
    if (extra.length) sock.unshift(extra);
    sock.setTimeout(0);
    return sock;
  } catch (err) {
    sock.destroy();
    throw err;
  }
}

function ipv6Bytes(addr) {
  const [head, tail = ''] = addr.split('::');
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const groups = addr.includes('::')
    ? [...h, ...Array(8 - h.length - t.length).fill('0'), ...t]
    : addr.split(':');
  const out = Buffer.alloc(16);
  groups.forEach((g, i) => out.writeUInt16BE(parseInt(g || '0', 16), i * 2));
  return out;
}

export function tunnel(proxy, host, port, timeoutMs) {
  /* A synthetic "direct" entry exists only for a local smoke test with
     ENGINE_ALLOW_DIRECT=1. Production traffic goes through the client's pool. */
  if (proxy.direct) return connectTcp(host, port, timeoutMs);
  const scheme = proxy.scheme;
  if (scheme === 'https') {
    return new Promise(async (resolve, reject) => {
      let raw;
      try { raw = await connectTcp(proxy.host, proxy.port, timeoutMs); }
      catch (err) { return reject(err); }
      const secure = tls.connect({ socket: raw, servername: proxy.host }, () => {
        secure.setTimeout(0);
        httpConnectOver(secure, host, port, timeoutMs).then(resolve, reject);
      });
      secure.once('error', reject);
    });
  }
  if (scheme === 'socks5') return socks5(proxy, host, port, timeoutMs);
  if (scheme === 'socks4' || scheme === 'socks4a') return socks4(proxy, host, port, timeoutMs);
  return httpConnect(proxy, host, port, timeoutMs);
}

/* Same CONNECT framing as httpConnect, but over an already TLS-wrapped socket:
   an `https://` proxy is a CONNECT proxy whose own hop is encrypted. */
function httpConnectOver(sock, host, port, timeoutMs) {
  return new Promise((resolve, reject) => {
    let buf = Buffer.alloc(0);
    const done = (err, s) => {
      sock.off('data', onData); sock.off('error', onErr); sock.off('close', onClose);
      if (err) { sock.destroy(); reject(err); } else resolve(s);
    };
    const onErr = e => done(e);
    const onClose = () => done(new Error('proxy closed the tunnel'));
    const onData = chunk => {
      buf = Buffer.concat([buf, chunk]);
      if (buf.length > MAX_HEAD) return done(new Error('proxy head too large'));
      const end = buf.indexOf('\r\n\r\n');
      if (end === -1) return;
      const status = Number((buf.slice(0, end).toString('latin1').split('\r\n')[0] || '').split(' ')[1]);
      if (status !== 200) return done(new Error('proxy CONNECT ' + (Number.isFinite(status) ? status : 'bad')));
      const extra = buf.slice(end + 4);
      if (extra.length) sock.unshift(extra);
      sock.setTimeout(timeoutMs);
      done(null, sock);
    };
    sock.on('error', onErr);
    sock.once('close', onClose);
    sock.on('data', onData);
    sock.write(`CONNECT ${host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\nUser-Agent: VOIDTAG/2.0\r\n\r\n`);
  });
}

function handshake(socket, host, timeoutMs) {
  return new Promise((resolve, reject) => {
    const s = tls.connect({ socket, servername: host, ALPNProtocols: ['http/1.1'] }, () => {
      s.setTimeout(0);
      resolve(s);
    });
    s.setTimeout(timeoutMs, () => { s.destroy(); reject(new Error('tls timeout')); });
    s.once('error', err => { s.destroy(); reject(err); });
  });
}

/* One HTTPS request over a tunnel, then the socket is gone. Proxies are
   single-use per attempt on purpose: a lane that reuses a dead tunnel reports
   latency that does not exist. */
export async function requestOver(proxy, opts) {
  const {
    host, port = 443, method = 'POST', path, headers = {},
    body = null, timeoutMs = 12000,
  } = opts;

  const raw = await tunnel(proxy, host, port, timeoutMs);
  let secure;
  try { secure = await handshake(raw, host, timeoutMs); }
  catch (err) { raw.destroy(); throw err; }

  return new Promise((resolve, reject) => {
    const agent = new https.Agent({ keepAlive: false, maxSockets: 1 });
    /* The socket is already dialled and already TLS'd; the agent only has to
       hand it to the request instead of creating its own. */
    agent.createConnection = () => secure;

    let settled = false;
    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      agent.destroy();
      secure.destroy();
      if (err) reject(err); else resolve(value);
    };

    const req = https.request({
      host, port, method, path, agent,
      headers: Object.assign({ Connection: 'close', 'Accept-Encoding': 'identity' }, headers),
    }, res => {
      const chunks = [];
      let size = 0;
      res.on('data', c => {
        size += c.length;
        if (size > 256 * 1024) { finish(new Error('response too large')); return; }
        chunks.push(c);
      });
      res.on('end', () => finish(null, {
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      }));
      res.on('error', err => finish(err));
    });

    req.setTimeout(timeoutMs, () => req.destroy(new Error('request timeout')));
    req.on('error', err => finish(err));
    if (body) req.write(body);
    req.end();
  });
}

/* Health test: complete the tunnel and the TLS handshake against the real
   destination, then close. No account is touched, no username is sent, and a
   proxy that cannot reach Discord is not counted as alive. */
export async function probe(proxy, { host = 'discord.com', port = 443, timeoutMs = 8000 } = {}) {
  const t0 = Date.now();
  let raw;
  try {
    raw = await tunnel(proxy, host, port, timeoutMs);
    const secure = await handshake(raw, host, timeoutMs);
    secure.destroy();
    return { ok: true, latency_ms: Date.now() - t0 };
  } catch (err) {
    if (raw) raw.destroy();
    return { ok: false, latency_ms: Date.now() - t0, error: String(err.message || err).slice(0, 120) };
  }
}

export { decoder as _decoder };
