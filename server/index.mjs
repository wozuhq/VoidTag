/* VOIDTAG — API.
   Discord OAuth (login + install) · sessions · key vault · orders · PayPal IPN.
   The scan engine and the Discord bot are separate processes that share this
   same SQLite file, so there is no network hop and no state to desync. */

import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase, migrate } from './db.mjs';
import { rateLimit, clientIp, securityHeaders, requireSameOrigin, safeFetch } from './security.mjs';
import { createEngine } from './engine/runner.mjs';
import { summary as engineSummary } from './engine/gen.mjs';
import { createLitecoin } from './pay/ltc.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const ENV = {
  port: Number(process.env.PORT || 8787),
  origin: process.env.PUBLIC_ORIGIN || `http://localhost:${process.env.PORT || 8787}`,
  clientId: process.env.DISCORD_CLIENT_ID,
  clientSecret: process.env.DISCORD_CLIENT_SECRET,
  redirectUri: process.env.DISCORD_REDIRECT_URI,
  guildId: process.env.DISCORD_GUILD_ID,
  botToken: process.env.DISCORD_BOT_TOKEN,
  vipRole: process.env.DISCORD_VIP_ROLE_ID,
  ownerId: process.env.DISCORD_OWNER_ID,
  sessionSecret: process.env.SESSION_SECRET || '',
  botSecret: process.env.BOT_API_SECRET || '',
  paypal: process.env.PAYPAL_BUSINESS,
  paypalEnv: (process.env.PAYPAL_ENV || 'live').toLowerCase(),
  paypalButton: process.env.PAYPAL_HOSTED_BUTTON || '',
  dbPath: process.env.DB_PATH || './data/voidtag.db',
  turnstileSite: process.env.TURNSTILE_SITE_KEY || '',
  turnstileSecret: process.env.TURNSTILE_SECRET || '',
  engineMaxLanes: process.env.ENGINE_MAX_LANES || 512,
  engineTimeoutMs: process.env.ENGINE_TIMEOUT_MS || 12000,
  engineProbeConcurrency: process.env.ENGINE_PROBE_CONCURRENCY || 24,
  engineAllowDirect: /^(1|true|yes)$/i.test(String(process.env.ENGINE_ALLOW_DIRECT || '')),
};

const OPTIONAL_ENV = new Set(['turnstileSite', 'turnstileSecret', 'paypalButton', 'paypal']);
for (const [k, v] of Object.entries(ENV)) {
  if (!OPTIONAL_ENV.has(k) && (v === undefined || v === '')) console.warn(`[warn] env manquant ou vide: ${k}`);
}

/* Who runs the shop. The id Discord signs at login is the only input: a query
   string cannot promote anybody, and removing an id from `.env` removes the
   panel on the next login. */
const ADMIN_IDS = new Set(
  [ENV.ownerId, ...String(process.env.DISCORD_ADMIN_IDS || '').split(',')]
    .map(s => String(s || '').trim()).filter(Boolean),
);
const isAdminId = id => ADMIN_IDS.has(String(id || ''));

/* ------------------------------------------------------------------- base */
fs.mkdirSync(path.dirname(path.resolve(ROOT, ENV.dbPath)), { recursive: true });

/* Renamed from voidnames.db. Move the existing file once instead of starting
   empty — the bot on the same machine reads the same path. */
(function adoptLegacyDb() {
  const target = path.resolve(ROOT, ENV.dbPath);
  const legacy = path.resolve(ROOT, 'data', 'voidnames.db');
  if (fs.existsSync(target) || !fs.existsSync(legacy)) return;
  for (const suffix of ['', '-wal', '-shm']) {
    if (fs.existsSync(legacy + suffix)) fs.renameSync(legacy + suffix, target + suffix);
  }
  console.log('[db] migrated voidnames.db → voidtag.db');
})();

/* One driver, two modes: local file, or an embedded replica of Turso. See
   db.mjs. On a paid host the replica pulls on boot and pushes on `flush()`. */
const db = openDatabase(path.resolve(ROOT, ENV.dbPath));

const schemaPath = path.join(ROOT, 'data', 'schema.sql');
if (fs.existsSync(schemaPath)) db.exec(fs.readFileSync(schemaPath, 'utf8'));

/* Columns added after the first launch (the LTC payment fields). Applied here
   so a running copy of the old database keeps its orders and gains the new
   columns, instead of needing a manual ALTER before the site works. */
const addedColumns = migrate(db);
if (addedColumns.length) console.log('[db] columns added:', addedColumns.join(', '));

/* ------------------------------------------------------------------ utils */
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const iso = (d = new Date()) => d.toISOString();
const today = () => new Date().toISOString().slice(0, 10);
const b64url = b => Buffer.from(b).toString('base64url');

function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i === -1) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function setCookie(res, name, value, maxAge = 60 * 60 * 24 * 30) {
  const secure = ENV.origin.startsWith('https') ? ' Secure;' : '';
  res.append('Set-Cookie',
    `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax;${secure}`);
}

const fail = (res, status, error, extra = {}) => res.status(status).json({ error, ...extra });

/* Key alphabet drops O, 0, I and 1 so a key can be read over a voice call. */
const KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newKey() {
  const pick = n => Array.from(crypto.randomBytes(n), b => KEY_ALPHABET[b % KEY_ALPHABET.length]).join('');
  return `VT-${pick(4)}-${pick(4)}-${pick(4)}`;
}

/* Keys issued before the rename are still VOID-AAAA-BBBB-CCCC. Both shapes are
   accepted, stored verbatim, and never converted — a customer's string stays
   the string they were given. */
function normaliseKey(input) {
  const raw = String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (raw.length === 14 && raw.startsWith('VT')) {
    return `VT-${raw.slice(2, 6)}-${raw.slice(6, 10)}-${raw.slice(10, 14)}`;
  }
  if (raw.length === 16 && raw.startsWith('VOID')) {
    return `VOID-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}`;
  }
  return null;
}

function orderRef() {
  return 'VT-' + crypto.randomBytes(4).toString('hex').toUpperCase();
}

/* --------------------------------------------------------------- requêtes */
const Q = {
  userUpsert: db.prepare(`
    INSERT INTO users (discord_id, username, global_name, avatar, last_login_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(discord_id) DO UPDATE SET
      username = excluded.username,
      global_name = excluded.global_name,
      avatar = excluded.avatar,
      last_login_at = excluded.last_login_at`),
  userGet: db.prepare('SELECT * FROM users WHERE discord_id = ?'),
  userNew: db.prepare(`
    INSERT INTO users (discord_id, username) VALUES (?, ?)
    ON CONFLICT(discord_id) DO NOTHING`),
  userSetAdmin: db.prepare('UPDATE users SET is_admin = 1 WHERE discord_id = ?'),
  usersRecent: db.prepare('SELECT discord_id, username, global_name, is_admin, created_at, last_login_at FROM users ORDER BY created_at DESC LIMIT ?'),
  usersCount: db.prepare('SELECT COUNT(*) AS n FROM users'),
  usersDay: db.prepare('SELECT COUNT(*) AS n FROM users WHERE created_at > ?'),
  visitsNew: db.prepare('INSERT INTO visits (day, path) VALUES (?, ?)'),
  visitsDay: db.prepare('SELECT COUNT(*) AS n FROM visits WHERE day = ?'),
  visitsSince: db.prepare('SELECT COUNT(*) AS n FROM visits WHERE day >= ?'),
  visitsTop: db.prepare('SELECT path, COUNT(*) AS n FROM visits WHERE day >= ? GROUP BY path ORDER BY n DESC LIMIT 8'),
  visitsSweep: db.prepare('DELETE FROM visits WHERE day < ?'),

  sessionNew: db.prepare('INSERT INTO sessions (token_hash, discord_id, created_at, expires_at, ip, user_agent) VALUES (?,?,?,?,?,?)'),
  sessionGet: db.prepare('SELECT * FROM sessions WHERE token_hash = ? AND expires_at > ?'),
  sessionDel: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
  sessionSweep: db.prepare('DELETE FROM sessions WHERE expires_at <= ?'),

  licenseByKey: db.prepare('SELECT * FROM licenses WHERE key = ?'),
  licenseByUser: db.prepare('SELECT * FROM licenses WHERE discord_id = ? AND revoked_at IS NULL ORDER BY issued_at DESC'),
  licenseBind: db.prepare('UPDATE licenses SET discord_id = ?, bound_at = ? WHERE id = ?'),
  licenseNew: db.prepare(`
    INSERT INTO licenses (key, plan_id, discord_id, order_id, expires_at, created_by, bound_at, note)
    VALUES (?, ?, ?, ?, ?, 'paypal', ?, ?)`),
  licenseRevoke: db.prepare('UPDATE licenses SET revoked_at = ?, revoke_reason = ? WHERE id = ?'),
  /* Keys minted from the bot carry its own provenance, so a later audit can tell
     a Discord grant from a PayPal purchase without reading a note field. */
  licenseBot: db.prepare(`
    INSERT INTO licenses (key, plan_id, discord_id, expires_at, created_by, bound_at)
    VALUES (?, ?, ?, ?, 'bot', ?)`),
  licenseCount: db.prepare('SELECT COUNT(*) AS n FROM licenses WHERE revoked_at IS NULL'),
  licenseStats: db.prepare(`SELECT plan_id, COUNT(*) AS n FROM licenses WHERE revoked_at IS NULL GROUP BY plan_id`),
  licenseActive: db.prepare(`SELECT COUNT(*) AS n FROM licenses WHERE revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)`),
  licenseRecent: db.prepare(`
    SELECT key, plan_id, discord_id, created_by, issued_at, expires_at, revoked_at
    FROM licenses ORDER BY id DESC LIMIT ?`),
  revenue: db.prepare(`SELECT COALESCE(SUM(amount_cents),0) AS cents FROM orders WHERE status = 'approved'`),
  ordersByStatus: db.prepare(`SELECT status, COUNT(*) AS n FROM orders GROUP BY status`),
  planGet: db.prepare('SELECT * FROM plans WHERE id = ?'),
  plansAll: db.prepare('SELECT * FROM plans ORDER BY price_cents ASC'),
  licenseDay: db.prepare('UPDATE licenses SET checks_today = ?, day_key = ? WHERE id = ?'),

  orderNew: db.prepare(`
    INSERT INTO orders (ref_code, discord_id, plan_id, amount_cents, currency, status)
    VALUES (?, ?, ?, ?, 'EUR', 'pending')`),
  orderByRef: db.prepare('SELECT * FROM orders WHERE ref_code = ?'),
  orderApprove: db.prepare(`
    UPDATE orders SET status = 'approved', paypal_txn = ?, payer_email = ?,
      license_id = ?, paid_at = ?, reviewed_at = ?
    WHERE id = ? AND status = 'pending'`),
  orderClose: db.prepare('UPDATE orders SET status = ?, paypal_txn = COALESCE(paypal_txn, ?), reviewed_at = ?, note = ? WHERE id = ?'),

  /* ---- Litecoin orders. The unique amount is the identifier: two pending
     orders can never hold the same number of litoshis, so a payment in the
     mempool maps to exactly one row. */
  orderNewLtc: db.prepare(`
    INSERT INTO orders (ref_code, discord_id, plan_id, amount_cents, currency,
                        status, chain, pay_address, pay_sats, expires_at)
    VALUES (?, ?, ?, ?, 'EUR', 'pending', 'ltc', ?, ?, ?)`),
  orderOpenForUser: db.prepare(`
    SELECT * FROM orders
    WHERE discord_id = ? AND plan_id = ? AND status = 'pending' AND expires_at > ?
    ORDER BY id DESC LIMIT 1`),
  orderPending: db.prepare(`SELECT * FROM orders WHERE status = 'pending' ORDER BY id ASC`),
  orderByTxid: db.prepare(`SELECT id, ref_code, status FROM orders WHERE txid = ? LIMIT 1`),
  orderHistory: db.prepare(`SELECT * FROM orders ORDER BY id DESC LIMIT ?`),
  orderSeen: db.prepare('UPDATE orders SET seen_at = ?, confirms = ? WHERE id = ? AND status = ?'),
  orderApproveLtc: db.prepare(`
    UPDATE orders SET status = 'approved', txid = ?, confirms = ?, seen_at = ?,
      paid_at = ?, reviewed_at = ?, reviewed_by = 'chain', license_id = ?, note = ?
    WHERE id = ? AND status = 'pending'`),
  orderExpire: db.prepare(`
    UPDATE orders SET status = 'rejected', note = ?, reviewed_at = ?, reviewed_by = 'chain'
    WHERE id = ? AND status = 'pending'`),
  orderSatsInUse: db.prepare(`
    SELECT pay_sats FROM orders
    WHERE status = 'pending' AND pay_sats IS NOT NULL AND expires_at > ?`),

  /* A licence minted from an order. `created_by` is not hard-coded: the same
     path serves an auto-confirmed chain payment and a bot-driven manual
     confirmation, and an audit should be able to tell them apart. */
  licenseOrder: db.prepare(`
    INSERT INTO licenses (key, plan_id, discord_id, order_id, expires_at, created_by, bound_at, note)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`),

  /* Free tier: one per account, ever. Checked before minting, and re-checked
     inside the transaction so two parallel requests cannot both win. */
  freeByUser: db.prepare(`
    SELECT * FROM licenses WHERE discord_id = ? AND plan_id = 'free' LIMIT 1`),
  freeClaimLog: db.prepare(`
    INSERT INTO free_claims (discord_id, ip, method, created_at) VALUES (?, ?, ?, ?)`),
  freeClaimRecent: db.prepare(`
    SELECT COUNT(*) AS n FROM free_claims WHERE ip = ? AND created_at > ?`),

  ipnLog: db.prepare(`
    INSERT INTO ipn_log (txn_id, ref_code, status, verified, amount, currency, reason, raw)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`),

  hitsCount: db.prepare('SELECT COUNT(*) AS n FROM hits'),
  hitsRecent: db.prepare('SELECT username, checked_at FROM hits ORDER BY checked_at DESC LIMIT 18'),
  checksTotal: db.prepare("SELECT COALESCE(SUM(CAST(json_extract(counters, '$.checked') AS INTEGER)), 0) AS n FROM scan_jobs"),
  proxiesAlive: db.prepare("SELECT COUNT(*) AS n FROM proxies WHERE status = 'alive'"),
};

/* ------------------------------------------------------------------ engine */
const engine = createEngine({ db, env: ENV });

/* ---------------------------------------------------------------- serveur */
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

/* --------------------------------------------- PayPal IPN (raw body first) */
/* Registered before any JSON parser: the postback must echo the exact bytes
   PayPal sent, otherwise verification fails on fields we reformatted. */
app.post('/paypal/ipn', express.raw({ type: '*/*', limit: '256kb' }), async (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
  const p = new URLSearchParams(raw);

  const txn = p.get('txn_id') || '';
  const ref = p.get('custom') || p.get('invoice') || '';
  const status = p.get('payment_status') || '';
  const gross = p.get('mc_gross') || '';
  const currency = p.get('mc_currency') || '';

  const log = (verified, reason) =>
    Q.ipnLog.run(txn, ref, status, verified ? 1 : 0, gross, currency, reason, raw.slice(0, 8000));

  try {
    /* 1 — the notification must be genuine. Anything else is discarded. */
    const endpoint = ENV.paypalEnv === 'sandbox'
      ? 'https://ipn.sandbox.paypal.com/cgi-bin/webscr'
      : 'https://ipn.paypal.com/cgi-bin/webscr';

    const verdictRes = await safeFetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'VOIDTAG/2.0' },
      body: 'cmd=_notify-validate&' + raw,
    });
    const verdict = (await verdictRes.text()).trim();
    if (verdict !== 'VERIFIED') {
      log(false, 'postback ' + verdict.slice(0, 40));
      return res.status(200).send('ignored');
    }

    /* 2 — it must be addressed to this shop. */
    const receiver = (p.get('receiver_email') || p.get('business') || '').toLowerCase();
    if (ENV.paypal && receiver && receiver !== ENV.paypal.toLowerCase()) {
      log(true, 'wrong receiver');
      return res.status(200).send('ignored');
    }

    /* 3 — it must point at an order we created. */
    const order = ref ? Q.orderByRef.get(ref) : null;
    if (!order) {
      log(true, 'unknown ref');
      return res.status(200).send('ignored');
    }

    /* 4 — same order, second notification: acknowledged, never replayed. */
    if (order.status === 'approved') {
      log(true, 'duplicate');
      return res.status(200).send('ok');
    }

    /* 5 — money states that take access away. */
    if (['Refunded', 'Reversed', 'Chargeback', 'Canceled_Reversal'].includes(status)) {
      Q.orderClose.run('refunded', txn, iso(), status, order.id);
      if (order.license_id) Q.licenseRevoke.run(iso(), status, order.license_id);
      log(true, 'reversed');
      return res.status(200).send('ok');
    }

    if (status !== 'Completed') {
      Q.orderClose.run('pending', txn, iso(), status, order.id);
      log(true, 'not completed');
      return res.status(200).send('ok');
    }

    /* 6 — amount and currency must match the plan to the cent. A buyer cannot
       pay 0.01 and receive a lifetime key by editing the form. */
    const plan = Q.planGet.get(order.plan_id);
    const expected = (plan.price_cents / 100).toFixed(2);
    const paid = Number(gross);
    if (currency !== 'EUR' || !Number.isFinite(paid) || Math.abs(paid - Number(expected)) > 0.009) {
      Q.orderClose.run('rejected', txn, iso(), `amount ${gross} ${currency} != ${expected} EUR`, order.id);
      log(true, 'amount mismatch');
      return res.status(200).send('ignored');
    }

    /* 7 — issued. Expiry is computed from the plan, lifetime stays null. */
    const now = new Date();
    const expires = plan.duration_secs ? iso(new Date(now.getTime() + plan.duration_secs * 1000)) : null;

    const issue = db.transaction(() => {
      let key = newKey();
      for (let i = 0; i < 6 && Q.licenseByKey.get(key); i++) key = newKey();

      const res1 = Q.orderApprove.run(txn, p.get('payer_email') || null, null, iso(now), iso(now), order.id);
      if (res1.changes !== 1) return null;                  // lost a race, do nothing

      const ins = Q.licenseNew.run(key, plan.id, order.discord_id, order.id, expires, iso(now), ref);
      db.prepare('UPDATE orders SET license_id = ? WHERE id = ?').run(ins.lastInsertRowid, order.id);
      return key;
    });

    const key = issue();
    log(true, key ? 'issued' : 'race');
    if (!key) return res.status(200).send('ok');

    /* 8 — DM the key and grant the role. Both best effort: the key already
       exists in the database and shows up in the vault either way. */
    notifyOrder(order.discord_id, key, plan).catch(err => console.warn('[notify]', err.message));
    res.status(200).send('ok');
  } catch (err) {
    console.error('[ipn]', err.message);
    try { log(false, 'error ' + err.message.slice(0, 80)); } catch (_) { /* log table may be locked */ }
    res.status(200).send('error');
  }
});

app.use(express.json({ limit: '256kb' }));

/* Headers, origin check, then the per-route limiters. Order matters: the origin
   check runs before any handler can mutate state, and the limiters wrap only the
   routes where a human is expected to be slow. */
app.use(securityHeaders({ origin: ENV.origin, dev: (process.env.NODE_ENV || '') !== 'production' }));
app.use(requireSameOrigin(ENV.origin));

app.use((req, res, next) => {
  if (ENV.origin) {
    const origin = req.headers.origin;
    if (origin === ENV.origin) res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
  }
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    return res.sendStatus(204);
  }
  next();
});

/* Limits sized for a human and hostile to a loop. The engine routes get their
   own ceiling because a start is cheap but a hundred starts are not. */
const limitAuth = rateLimit({ name: 'auth', limit: 20, windowMs: 60_000 });
const limitPay = rateLimit({ name: 'pay', limit: 12, windowMs: 60_000 });
const limitActivate = rateLimit({ name: 'activate', limit: 10, windowMs: 60_000 });
const limitEngine = rateLimit({ name: 'engine', limit: 90, windowMs: 60_000 });
const limitRead = rateLimit({ name: 'read', limit: 240, windowMs: 60_000 });
/* A buyer watching an invoice polls it. 60 a minute is four times faster than
   the UI asks, and still bounded for a script. */
const limitOrder = rateLimit({ name: 'order', limit: 60, windowMs: 60_000 });
const limitVisit = rateLimit({ name: 'visit', limit: 120, windowMs: 60_000 });
/* Generous: the bot serves many users from one process. Tight enough that a
   leaked secret is not an unlimited key printer. */
const limitBot = rateLimit({ name: 'bot', limit: 600, windowMs: 60_000 });

/* With a remote replica, a successful mutation is pushed upstream before the
   response leaves. A key that exists only in a container's memory is a key the
   customer paid for and does not have. */
app.use((req, res, next) => {
  if (!db.isRemote) return next();
  res.on('finish', () => {
    if (req.method !== 'GET' && res.statusCode < 400) db.flush();
  });
  next();
});

/* --------------------------------------------------------------- sessions */
function currentUser(req) {
  const token = cookies(req).vn_session;
  if (!token) return null;
  const row = Q.sessionGet.get(sha(token), iso());
  if (!row) return null;
  return Q.userGet.get(row.discord_id) || null;
}

function requireUser(req, res, next) {
  const user = currentUser(req);
  if (!user) return fail(res, 401, 'UNAUTHENTICATED');
  req.user = user;
  next();
}

/* The best active licence: not revoked, not expired, newest first. The daily
   counter is read through here, so a licence carried over from a previous day
   never shows yesterday's total. */
function liveLicense(discordId) {
  const rows = Q.licenseByUser.all(discordId);
  const now = Date.now();
  for (const lic of rows) {
    if (lic.revoked_at) continue;
    if (lic.expires_at && Date.parse(lic.expires_at) < now) continue;
    if (lic.day_key !== today()) {
      lic.day_key = today();
      lic.checks_today = 0;
      Q.licenseDay.run(0, lic.day_key, lic.id);
    }
    return lic;
  }
  return null;
}

function maskKey(key) {
  const m = /^([A-Z]+)-(.{4})-(.{4})-(.{4})$/.exec(key || '');
  return m ? `${m[1]}-${m[2]}-****-${m[4]}` : (key || '');
}

function licenseView(lic) {
  if (!lic) return null;
  const plan = Q.planGet.get(lic.plan_id);
  return {
    key: lic.key,
    key_display: lic.key,
    key_masked: maskKey(lic.key),
    plan_id: lic.plan_id,
    plan_label: plan?.label || lic.plan_id,
    expires_at: lic.expires_at,
    revoked: Boolean(lic.revoked_at),
    checks_today: lic.checks_today,
    max_lanes: plan?.max_lanes ?? 16,
    max_checks_per_day: plan?.max_checks_per_day ?? 0,
    allow_export: Boolean(plan?.allow_export),
  };
}

/* ------------------------------------------------------------------- auth */
app.get('/auth/discord/login', limitAuth, (req, res) => {
  if (!ENV.clientId || !ENV.redirectUri) return fail(res, 503, 'OAUTH_NOT_CONFIGURED');

  const st = b64url(crypto.randomBytes(24));
  const want = typeof req.query.next === 'string' ? req.query.next : '';
  /* A buyer who pressed "Continue to PayPal" before signing in must come back
     to the same invoice page, not the generic pricing grid. */
  const next = /^#\/(home|checker|pricing|docs|faq|discord|admin)$/.test(want)
    ? want
    : /^#\/checkout\?plan=(free|day|week|month|lifetime)$/.test(want)
      ? want
      : '#/checker';
  setCookie(res, 'vn_state', `${st}|${next}`, 600);

  const url = new URL('https://discord.com/oauth2/authorize');
  url.searchParams.set('client_id', ENV.clientId);
  url.searchParams.set('redirect_uri', ENV.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'identify guilds.join');
  url.searchParams.set('state', st);
  /* integration_types 0,1 → Discord shows the install screen for guild and
     user install, so the app lands on the account and the avatar is usable. */
  url.searchParams.set('integration_types', '0,1');
  url.searchParams.set('contexts', '0,1,2');
  url.searchParams.set('prompt', 'consent');
  res.redirect(url.toString());
});

/* Invitation for the shop server, guild_id pre-filled. The bot itself is a
   separate process; this only builds the OAuth consent URL. */
app.get('/auth/discord/install', limitAuth, (req, res) => {
  if (!ENV.clientId || !ENV.redirectUri) return fail(res, 503, 'OAUTH_NOT_CONFIGURED');

  const url = new URL('https://discord.com/oauth2/authorize');
  url.searchParams.set('client_id', ENV.clientId);
  url.searchParams.set('redirect_uri', ENV.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'identify guilds.join applications.commands');
  url.searchParams.set('integration_types', '0,1');
  url.searchParams.set('contexts', '0,1,2');
  url.searchParams.set('state', 'install');
  if (ENV.guildId) url.searchParams.set('guild_id', ENV.guildId);
  res.redirect(url.toString());
});

app.get('/auth/discord/callback', limitAuth, async (req, res) => {
  const raw = cookies(req).vn_state || '';
  const [cookieState, nextRaw = '#/checker'] = raw.split('|');
  const installFlow = req.query.state === 'install';
  const next = installFlow ? '#/home' : nextRaw;

  if (!req.query.code) return res.redirect(`${ENV.origin}/#/checker?auth=failed`);
  if (!installFlow && (!cookieState || req.query.state !== cookieState)) {
    return res.redirect(`${ENV.origin}/#/checker?auth=failed`);
  }

  try {
    const tokenRes = await safeFetch('https://discord.com/api/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: ENV.clientId,
        client_secret: ENV.clientSecret,
        grant_type: 'authorization_code',
        code: String(req.query.code),
        redirect_uri: ENV.redirectUri,
      }),
    });
    if (!tokenRes.ok) throw new Error(`token ${tokenRes.status}`);
    const token = await tokenRes.json();

    const meRes = await safeFetch('https://discord.com/api/users/@me', {
      headers: { Authorization: `Bearer ${token.access_token}` },
    });
    if (!meRes.ok) throw new Error(`user ${meRes.status}`);
    const me = await meRes.json();

    Q.userUpsert.run(me.id, me.username, me.global_name ?? null, me.avatar ?? null, iso());
    if (isAdminId(me.id)) Q.userSetAdmin.run(me.id);

    /* guilds.join: put the member in the shop server with the bot token.
       Silent when the bot is not in the guild yet or the scope was refused. */
    if (ENV.botToken && ENV.guildId) {
      try {
        const joinRes = await safeFetch(
          `https://discord.com/api/v10/guilds/${ENV.guildId}/members/${me.id}`,
          {
            method: 'PUT',
            headers: { Authorization: `Bot ${ENV.botToken}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ access_token: token.access_token }),
          },
        );
        if (!joinRes.ok) console.warn('[guild-join]', joinRes.status, await joinRes.text().catch(() => ''));
      } catch (err) {
        console.warn('[guild-join]', err.message);
      }
    }

    const sessionToken = crypto.randomBytes(32).toString('hex');
    Q.sessionNew.run(
      sha(sessionToken), me.id, iso(), iso(new Date(Date.now() + 30 * 864e5)),
      req.ip ?? null, String(req.headers['user-agent'] ?? '').slice(0, 200),
    );

    setCookie(res, 'vn_session', sessionToken);
    res.append('Set-Cookie', 'vn_state=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax');
    res.redirect(`${ENV.origin}/${next}`);
  } catch (err) {
    console.error('[oauth]', err.message);
    res.redirect(`${ENV.origin}/#/checker?auth=failed`);
  }
});

app.post('/auth/logout', (req, res) => {
  const token = cookies(req).vn_session;
  if (token) Q.sessionDel.run(sha(token));
  res.append('Set-Cookie', 'vn_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax');
  res.json({ ok: true });
});

/* ---------------------------------------------------------------- rails */
/* Which payment rails are open. `ltc,paypal` exposes both and the buyer picks
   on the checkout page; `ltc` alone hides PayPal entirely; `paypal` alone hides
   the address. `discord` is not a rail — it is the route when nothing is
   configured, and it is always mentioned on the site. */
const RAILS = String(process.env.PAYMENTS || 'ltc')
  .split(',')
  .map(s => s.trim().toLowerCase())
  .filter(s => s === 'ltc' || s === 'paypal');

if (!RAILS.length) RAILS.push('ltc');

const RAIL_LTC = RAILS.includes('ltc');
const RAIL_PAYPAL = RAILS.includes('paypal');

const ltc = createLitecoin();

/* A PayPal address alone is not a working checkout: a sandbox credential
   hands the buyer a test page that cannot take real money, and an empty
   receiver produces a link PayPal rejects. The rail is only "ready" when a
   real receiver is configured outside sandbox — otherwise the page still
   offers the choice but sends it to the operator, which is a route that
   actually completes. */
const PAYPAL_READY = RAIL_PAYPAL
  && ENV.paypalEnv !== 'sandbox'
  && Boolean(ENV.paypal || ENV.paypalButton);

/* How long an invoice stays payable. Long enough for a wallet to confirm a
   send, short enough that a stale amount is not held hostage for a day. */
const ORDER_TTL_MS = Math.max(15, Number(process.env.ORDER_TTL_MINUTES || 90)) * 60_000;

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    engine: true,
    paypal: PAYPAL_READY,
    payments: RAILS,
    ltc: RAIL_LTC ? 'enabled' : 'off',
    uptime_s: Math.round(process.uptime()),
    db: 'sqlite',
    time: iso(),
  });
});

app.get('/api/plans', (req, res) => {
  res.json({
    payments: RAILS,
    paypal_ready: PAYPAL_READY,
    plans: Q.plansAll.all().map(p => ({
      id: p.id,
      label: p.label,
      price_cents: p.price_cents,
      strike_cents: p.strike_cents,
      duration_secs: p.duration_secs,
      max_lanes: p.max_lanes,
      max_checks_per_day: p.max_checks_per_day,
      allow_export: Boolean(p.allow_export),
    })),
  });
});

app.get('/api/me', (req, res) => {
  const user = currentUser(req);
  if (!user) return res.json({ user: null, license: null });

  res.json({
    user: {
      discord_id: user.discord_id,
      username: user.username,
      global_name: user.global_name,
      avatar: user.avatar,
      is_admin: Boolean(user.is_admin),
    },
    license: licenseView(liveLicense(user.discord_id)),
  });
});

/* ------------------------------------------------------------------ visits */
/* One row per view, no cookie, no identifier beyond a day bucket. It exists so
   the operator can see whether the shop has people in it — not to follow
   anyone around. */
app.post('/api/visit', limitVisit, (req, res) => {
  const path = String(req.body?.path || '').replace(/[^a-z0-9/#_-]/gi, '').slice(0, 40);
  if (!path) return res.json({ ok: true });
  Q.visitsNew.run(today(), path);
  res.json({ ok: true });
});

/* ------------------------------------------------------------------- admin */
function requireAdmin(req, res, next) {
  const user = currentUser(req);
  if (!user) return fail(res, 401, 'UNAUTHENTICATED');
  if (!isAdminId(user.discord_id) || !user.is_admin) return fail(res, 403, 'FORBIDDEN');
  req.user = user;
  next();
}

app.get('/api/admin/summary', limitRead, requireAdmin, (req, res) => {
  const day = today();
  const week = iso(new Date(Date.now() - 7 * 864e5)).slice(0, 10);
  const statuses = {};
  for (const row of Q.ordersByStatus.all()) statuses[row.status] = row.n;

  res.json({
    ok: true,
    totals: {
      users: Q.usersCount.get().n,
      users_24h: Q.usersDay.get(iso(new Date(Date.now() - 864e5))).n,
      licenses_active: Q.licenseActive.get(iso()).n,
      licenses_total: Q.licenseCount.get().n,
      revenue_cents: Q.revenue.get().cents,
      orders_pending: statuses.pending || 0,
      orders_approved: statuses.approved || 0,
      visits_today: Q.visitsDay.get(day).n,
      visits_7d: Q.visitsSince.get(week).n,
    },
    plans: Q.licenseStats.all(),
    top_paths: Q.visitsTop.all(week),
    recent_users: Q.usersRecent.all(10).map(u => ({
      discord_id: u.discord_id,
      username: u.username,
      global_name: u.global_name,
      is_admin: Boolean(u.is_admin),
      created_at: u.created_at,
      last_login_at: u.last_login_at,
    })),
    recent_orders: Q.orderHistory.all(12).map(o => ({
      ref: o.ref_code,
      plan_id: o.plan_id,
      currency: o.currency,
      amount_cents: o.amount_cents,
      status: o.status,
      chain: o.chain || null,
      txid: o.txid || null,
      sats: o.pay_sats || null,
      discord_id: o.discord_id,
      created_at: o.created_at,
      paid_at: o.paid_at,
    })),
    recent_keys: Q.licenseRecent.all(10).map(k => ({
      key: k.key,
      key_masked: maskKey(k.key),
      plan_id: k.plan_id,
      discord_id: k.discord_id,
      created_by: k.created_by,
      issued_at: k.issued_at,
      expires_at: k.expires_at,
      revoked: Boolean(k.revoked_at),
    })),
  });
});

/* The panel can hand out the same keys the bot can, through the same tables and
   the same guards: one free key per account, ever. */
app.post('/api/admin/genkey', limitActivate, requireAdmin, (req, res) => {
  const discordId = String(req.body?.discord_id || '').trim();
  if (!/^\d{5,32}$/.test(discordId)) return fail(res, 400, 'BAD_USER');

  const plan = Q.planGet.get(String(req.body?.plan || ''));
  if (!plan) return fail(res, 400, 'UNKNOWN_PLAN');
  if (plan.id === 'free' && Q.freeByUser.get(discordId)) return fail(res, 409, 'ALREADY_CLAIMED');

  const now = new Date();
  const expires = plan.duration_secs ? iso(new Date(now.getTime() + plan.duration_secs * 1000)) : null;

  Q.userNew.run(discordId, String(req.body?.username || discordId));

  const key = db.transaction(() => {
    let k = newKey();
    for (let i = 0; i < 8 && Q.licenseByKey.get(k); i++) k = newKey();
    Q.licenseOrder.run(k, plan.id, discordId, null, expires, 'admin', iso(now), 'panel');
    return k;
  })();

  if (db.isRemote) db.flush();
  res.json({ ok: true, key, plan_id: plan.id, expires_at: expires });
});

app.post('/api/admin/revoke', limitActivate, requireAdmin, (req, res) => {
  const key = normaliseKey(req.body?.key);
  if (!key) return fail(res, 400, 'INVALID_KEY_FORMAT');
  const lic = Q.licenseByKey.get(key);
  if (!lic) return fail(res, 404, 'UNKNOWN_KEY');
  if (!lic.revoked_at) Q.licenseRevoke.run(iso(), String(req.body?.reason || 'admin').slice(0, 120), lic.id);
  if (db.isRemote) db.flush();
  res.json({ ok: true, key, revoked: true });
});

app.get('/api/license/list', requireUser, (req, res) => {
  res.json({
    keys: Q.licenseByUser.all(req.user.discord_id).map(l => ({
      ...licenseView(l),
      issued_at: l.issued_at,
      bound_at: l.bound_at,
    })),
  });
});

app.post('/api/license/activate', limitActivate, requireUser, (req, res) => {
  const key = normaliseKey(req.body?.key);
  if (!key) return fail(res, 400, 'INVALID_KEY_FORMAT');

  const lic = Q.licenseByKey.get(key);
  if (!lic) return fail(res, 404, 'UNKNOWN_KEY');
  if (lic.revoked_at) return fail(res, 410, 'REVOKED');
  if (lic.expires_at && Date.parse(lic.expires_at) < Date.now()) return fail(res, 410, 'EXPIRED');
  if (lic.discord_id && lic.discord_id !== req.user.discord_id) return fail(res, 409, 'BOUND_TO_OTHER');

  if (!lic.discord_id) Q.licenseBind.run(req.user.discord_id, iso(), lic.id);

  res.json({ license: licenseView(Q.licenseByKey.get(key)) });
});

/* ------------------------------------------------------- orders (Litecoin) */
/* The invoice amount is the identifier. Two pending orders can never carry the
   same number of litoshis, so a payment found in the mempool maps to exactly
   one row — no reference typed by the buyer, no note to read, nothing to get
   wrong at the moment money moves. */
const LTC_SATS = 100_000_000;

function orderView(order) {
  const plan = Q.planGet.get(order.plan_id);
  return {
    ref: order.ref_code,
    status: order.status,
    plan_id: order.plan_id,
    plan_label: plan?.label || order.plan_id,
    amount_cents: order.amount_cents,
    currency: order.currency,
    chain: order.chain || null,
    address: order.pay_address || null,
    sats: order.pay_sats ?? null,
    ltc: order.pay_sats ? order.pay_sats / LTC_SATS : null,
    txid: order.txid || null,
    confirms: order.confirms ?? 0,
    expires_at: order.expires_at || null,
    paid_at: order.paid_at,
    seen_at: order.seen_at || null,
    manual: true,
    note: order.status === 'rejected' ? order.note : undefined,
  };
}

/* Mint a licence for a settled order. One transaction: the key, the licence
   row, and the order flip land together or not at all. A key that exists while
   the order still reads `pending` is how a customer pays twice. */
function settleOrder(order, tx, { allowUnconfirmed = false } = {}) {
  const plan = Q.planGet.get(order.plan_id);
  if (!plan) return { ok: false, reason: 'NO_PLAN' };

  const confirms = tx.confirmed ? 1 : 0;
  if (confirms < ltc.minConfirmations && !allowUnconfirmed) {
    Q.orderSeen.run(iso(), confirms, order.id, 'pending');
    return { ok: false, reason: 'UNCONFIRMED', confirms };
  }

  const now = new Date();
  const expires = plan.duration_secs ? iso(new Date(now.getTime() + plan.duration_secs * 1000)) : null;

  let key = newKey();
  for (let i = 0; i < 8 && Q.licenseByKey.get(key); i++) key = newKey();

  const note = `ltc ${tx.sats} sats · ${tx.txid.slice(0, 12)}…${
    confirms ? '' : ' · mempool'}`;

  const write = db.transaction(() => {
    const ins = Q.licenseOrder.run(key, plan.id, order.discord_id, order.id, expires,
      confirms ? 'ltc' : 'ltc-mempool', iso(now), order.ref_code);
    const upd = Q.orderApproveLtc.run(tx.txid, confirms, iso(now), iso(now), iso(now),
      ins.lastInsertRowid, note, order.id);
    if (upd.changes !== 1) throw new Error('ORDER_NOT_PENDING');
    return key;
  });

  let minted;
  try {
    minted = write();
  } catch (err) {
    /* A second claim on the same txid trips the unique index. That is the
       database doing its job, not an error worth a 500. */
    return { ok: false, reason: /UNIQUE/.test(err.message) ? 'TXID_REUSED' : err.message };
  }

  notifyOrder(order.discord_id, minted, plan).catch(err => console.warn('[notify]', err.message));
  return { ok: true, key: minted };
}

/* Which pending order does this payment belong to? Exact amount first; a payer
   who rounded the display still lands inside a two-thousand-litoshi window, but
   only if no other pending order is equally close. Ambiguity is refused, never
   guessed. */
function matchOrder(live, tx) {
  let best = null;
  let bestGap = Infinity;
  let tie = false;

  for (const o of live) {
    if (!o.pay_sats) continue;
    const gap = Math.abs(Number(o.pay_sats) - tx.sats);
    if (gap > 2000) continue;
    if (gap < bestGap) { bestGap = gap; best = o; tie = false; }
    else if (gap === bestGap) { tie = true; }
  }
  return tie ? null : best;
}

async function sweepOrders({ force = null } = {}) {
  if (!RAIL_LTC) return { checked: 0 };
  const now = iso();

  const pending = Q.orderPending.all();
  for (const o of pending) {
    if (o.expires_at && Date.parse(o.expires_at) < Date.now()) {
      Q.orderExpire.run('expired', now, o.id);
    }
  }

  const live = Q.orderPending.all().filter(o => force ? o.ref_code === force : true);
  if (!live.length) return { checked: pending.length };

  let txs;
  try {
    txs = await ltc.incoming();
  } catch (err) {
    console.warn('[ltc] explorer:', err.message);
    return { checked: live.length, error: 'EXPLORER' };
  }

  let settled = 0;
  for (const tx of txs) {
    const order = matchOrder(live, tx);
    if (!order) continue;
    const out = settleOrder(order, tx, { allowUnconfirmed: Boolean(force) });
    if (out.ok) settled += 1;
  }
  return { checked: live.length, settled };
}

/* One verdict path for every door — the site, the panel, the bot. A caller may
   supply a transaction id and nothing else: the amount, the destination and the
   confirmations all come back from the chain. */
async function verifyAndSettle(order, txid) {
  const clean = String(txid || '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(clean)) return { state: 'bad_txid', http: 400 };

  /* A transaction can only ever pay one order. The unique index enforces it;
     asking first turns a database error into a sentence the buyer can act on. */
  const owner = Q.orderByTxid.get(clean);
  if (owner && owner.id !== order.id) return { state: 'used', http: 409 };

  /* Mempool is enough: the transaction pays this shop address the exact unique
     amount for this invoice, which only the buyer could have produced. Waiting
     for a block would add minutes to every sale without adding a proof. */
  const v = await ltc.verify({ txid: clean, expectedSats: order.pay_sats, minConfirmations: 0 });

  if (v.state === 'paid') {
    const out = settleOrder(order, v.tx, { allowUnconfirmed: true });
    if (!out.ok) {
      const used = out.reason === 'TXID_REUSED';
      return { state: used ? 'used' : 'not_settled', http: 409 };
    }
    return { state: 'paid', http: 200, key: out.key, confirms: v.confirms };
  }

  if (v.state === 'awaiting_confirmations') {
    Q.orderSeen.run(iso(), v.confirms ?? 0, order.id, 'pending');
    return { state: 'awaiting_confirmations', http: 202, confirms: v.confirms ?? 0 };
  }

  if (v.state === 'amount_mismatch') {
    return {
      state: 'amount_mismatch', http: 409,
      expected_sats: v.expected_sats, got_sats: v.got_sats,
    };
  }

  if (v.state === 'wrong_address') return { state: 'wrong_address', http: 409 };
  if (v.state === 'not_found') return { state: 'not_found', http: 404 };
  return { state: v.state || 'unknown', http: 503 };
}

app.post('/api/order', limitPay, requireUser, async (req, res) => {
  if (!RAIL_LTC) return fail(res, 409, 'PAYMENTS_DISABLED', { payments: RAILS });

  const plan = Q.planGet.get(String(req.body?.plan || ''));
  if (!plan || plan.price_cents <= 0) return fail(res, 400, 'NOT_PAYABLE');

  /* One open invoice per account and tier: pressing the button twice must not
     burn two unique amounts, and a buyer who reloads should see the same
     address. */
  const open = Q.orderOpenForUser.get(req.user.discord_id, plan.id, iso());
  if (open) return res.json({ order: orderView(open), reused: true });

  const base = await ltc.satsForCents(plan.price_cents);
  const used = new Set(Q.orderSatsInUse.all(iso()).map(r => Number(r.pay_sats)));

  let sats = 0;
  for (let i = 0; i < 20_000; i++) {
    if (!used.has(base + i)) { sats = base + i; break; }
  }
  if (!sats) return fail(res, 503, 'NO_INVOICE_SLOT');

  let ref = orderRef();
  for (let i = 0; i < 6 && Q.orderByRef.get(ref); i++) ref = orderRef();

  const expires = iso(new Date(Date.now() + ORDER_TTL_MS));
  Q.orderNewLtc.run(ref, req.user.discord_id, plan.id, plan.price_cents, ltc.address, sats, expires);
  if (db.isRemote) db.flush();

  res.json({ order: orderView(Q.orderByRef.get(ref)) });
});

app.get('/api/order/:ref', requireUser, (req, res) => {
  const order = Q.orderByRef.get(String(req.params.ref).toUpperCase());
  if (!order || order.discord_id !== req.user.discord_id) return fail(res, 404, 'NOT_FOUND');
  res.json(orderView(order));
});

/* The buyer's door. Two ways in, same verdict:

   - `{ txid }` — the transaction is read from an explorer and checked against
     this invoice: it must exist, pay the shop address, and carry the invoiced
     amount. Instant, and the only input is a public id.
   - no txid — the address is swept for a payment of the invoiced amount, which
     is what the polling loop uses while the wallet is still broadcasting.

   The browser never supplies an amount, a destination or a verdict. */
app.post('/api/order/:ref/check', limitOrder, requireUser, async (req, res) => {
  if (!RAIL_LTC) return fail(res, 409, 'PAYMENTS_DISABLED');
  const order = Q.orderByRef.get(String(req.params.ref).toUpperCase());
  if (!order || order.discord_id !== req.user.discord_id) return fail(res, 404, 'NOT_FOUND');

  if (order.status === 'approved') {
    return res.json({ order: orderView(order), verify: { state: 'paid', txid: order.txid } });
  }
  if (order.status !== 'pending') {
    return res.json({ order: orderView(order), verify: { state: 'closed' } });
  }
  if (order.expires_at && Date.parse(order.expires_at) < Date.now()) {
    Q.orderExpire.run('expired', iso(), order.id);
    return res.json({ order: orderView(Q.orderByRef.get(order.ref_code)), verify: { state: 'expired' } });
  }

  const txid = String(req.body?.txid || '').trim();
  if (txid) {
    const out = await verifyAndSettle(order, txid);
    const fresh = Q.orderByRef.get(order.ref_code);
    return res.json({
      order: orderView(fresh),
      verify: {
        state: out.state,
        txid: txid.toLowerCase(),
        confirms: out.confirms ?? 0,
        expected_sats: out.expected_sats,
        got_sats: out.got_sats,
      },
    });
  }

  const sweep = await sweepOrders({ force: order.ref_code });
  const fresh = Q.orderByRef.get(order.ref_code);
  const state = fresh.status === 'approved' ? 'paid'
    : sweep.error === 'EXPLORER' ? 'explorer_down'
      : 'awaiting';
  res.json({ order: orderView(fresh), verify: { state } });
});

/* ---------------------------------------------------------------- free tier */
/* The free key is the easiest thing on the site to farm, so it carries two
   locks: one per Discord account, and a proof of work that costs a second of
   CPU (or a Turnstile token when the operator sets one up). Neither is a
   security boundary — Discord OAuth is — they just make a loop expensive. */
const FREE_BITS = Math.min(24, Math.max(12, Number(process.env.FREE_POW_BITS || 16)));
const FREE_PER_IP_PER_DAY = Math.max(1, Number(process.env.FREE_PER_IP_PER_DAY || 3));

function challengeSign(seed, exp, bits) {
  return crypto.createHmac('sha256', ENV.sessionSecret || 'voidtag-free')
    .update(`${seed}.${exp}.${bits}`).digest('base64url');
}

function leadingZeroBits(buf) {
  let bits = 0;
  for (const byte of buf) {
    if (byte === 0) { bits += 8; continue; }
    bits += Math.clz32(byte) - 24;   /* clz32 counts from 32; a byte starts at 24 */
    break;
  }
  return bits;
}

async function turnstileOk(token, ip) {
  if (!ENV.turnstileSecret) return null;             /* not configured */
  if (!token) return false;
  try {
    const body = new URLSearchParams({
      secret: ENV.turnstileSecret,
      response: String(token).slice(0, 2048),
      remoteip: ip,
    });
    const r = await safeFetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    }, 8000);
    if (!r.ok) return false;
    const j = await r.json();
    return Boolean(j.success);
  } catch (_) {
    return false;
  }
}

app.get('/api/free/challenge', limitRead, (req, res) => {
  const seed = crypto.randomBytes(16).toString('hex');
  const exp = Date.now() + 10 * 60_000;
  res.json({
    challenge: `${seed}.${exp}.${FREE_BITS}.${challengeSign(seed, exp, FREE_BITS)}`,
    bits: FREE_BITS,
    algo: 'sha256',
    turnstile: ENV.turnstileSite || null,
  });
});

app.post('/api/free/claim', limitActivate, requireUser, async (req, res) => {
  const plan = Q.planGet.get('free');
  if (!plan) return fail(res, 503, 'NO_FREE_PLAN');

  if (Q.freeByUser.get(req.user.discord_id)) return fail(res, 409, 'ALREADY_CLAIMED');

  const ip = clientIp(req);
  const since = iso(new Date(Date.now() - 24 * 3600_000));
  if (Q.freeClaimRecent.get(ip, since).n >= FREE_PER_IP_PER_DAY) {
    return fail(res, 429, 'IP_LIMIT');
  }

  /* Proof. When Turnstile is configured the token decides; otherwise the
     hashcash challenge does. A challenge is signed, so it cannot be minted by
     the client. */
  let method = 'pow';
  if (ENV.turnstileSecret) {
    const ok = await turnstileOk(req.body?.turnstile, ip);
    if (!ok) return fail(res, 400, 'CAPTCHA_FAILED');
    method = 'turnstile';
  } else {
    const parts = String(req.body?.challenge || '').split('.');
    if (parts.length !== 4) return fail(res, 400, 'BAD_CHALLENGE');
    const [seed, exp, bits, sig] = parts;
    const expect = challengeSign(seed, exp, Number(bits));
    const a = Buffer.from(sig);
    const b = Buffer.from(expect);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return fail(res, 400, 'BAD_CHALLENGE');
    if (!/^[0-9a-f]{32}$/.test(seed) || !/^\d{13}$/.test(exp)) return fail(res, 400, 'BAD_CHALLENGE');
    if (Number(exp) < Date.now()) return fail(res, 410, 'CHALLENGE_EXPIRED');
    if (Number(bits) !== FREE_BITS) return fail(res, 400, 'BAD_CHALLENGE');

    const nonce = String(req.body?.nonce || '').slice(0, 64);
    if (!nonce) return fail(res, 400, 'NO_PROOF');
    const digest = crypto.createHash('sha256').update(`${seed}:${nonce}`).digest();
    if (leadingZeroBits(digest) < FREE_BITS) return fail(res, 400, 'PROOF_TOO_WEAK');
  }

  const now = new Date();
  const expires = plan.duration_secs ? iso(new Date(now.getTime() + plan.duration_secs * 1000)) : null;

  let key = newKey();
  for (let i = 0; i < 8 && Q.licenseByKey.get(key); i++) key = newKey();

  let minted;
  try {
    minted = db.transaction(() => {
      if (Q.freeByUser.get(req.user.discord_id)) throw new Error('ALREADY_CLAIMED');
      Q.licenseOrder.run(key, plan.id, req.user.discord_id, null, expires, 'free', iso(now), 'site claim');
      Q.freeClaimLog.run(req.user.discord_id, ip, method, iso(now));
      return key;
    })();
  } catch (err) {
    if (/ALREADY_CLAIMED/.test(err.message)) return fail(res, 409, 'ALREADY_CLAIMED');
    return fail(res, 500, 'CLAIM_FAILED');
  }

  if (db.isRemote) db.flush();
  res.json({
    key: minted,
    plan_id: plan.id,
    plan_label: plan.label,
    expires_at: expires,
    license: licenseView(Q.licenseByKey.get(minted)),
  });
});

app.get('/api/stats', (req, res) => {
  const live = engine.status();
  res.json({
    checked: Q.checksTotal.get().n,
    open: Q.hitsCount.get().n,
    cps: live.cps,
    lanes: live.lanes,
    jobs: live.jobs,
    proxies_alive: Q.proxiesAlive.get().n,
    licenses: Q.licenseCount.get().n,
    recent_hits: Q.hitsRecent.all(),
    engine: true,
  });
});

/* -------------------------------------------------------------------- pay */
/* The order is created server side and the reference rides with the payment.
   The PayPal address never appears in a page we render — only in the redirect
   PayPal itself owns. Set PAYPAL_HOSTED_BUTTON to remove it from the URL too. */
app.get('/pay/:plan', limitPay, (req, res) => {
  /* PayPal is only reachable when it is one of the configured rails. A
     hand-typed /pay/ URL on a Litecoin-only shop gets a refusal, not a
     checkout that cannot complete. */
  if (!RAIL_PAYPAL) {
    const plan = String(req.params.plan || '').replace(/[^a-z]/gi, '');
    return res.status(409).json({
      error: 'PAYPAL_DISABLED',
      payments: RAILS,
      where: plan ? `/#/checkout?plan=${plan}` : '/#/pricing',
    });
  }

  const plan = Q.planGet.get(String(req.params.plan));
  if (!plan || plan.price_cents <= 0) return res.redirect(`${ENV.origin}/#/pricing`);

  /* Sandbox credentials cannot take real money, and an empty receiver makes a
     link PayPal refuses. Both land back on the checkout, whose PayPal panel
     routes the buyer to the operator instead of a dead page. */
  if (!PAYPAL_READY) {
    return res.redirect(`${ENV.origin}/#/checkout?plan=${encodeURIComponent(plan.id)}`);
  }

  const user = currentUser(req);
  if (!user) {
    return res.redirect(`${ENV.origin}/auth/discord/login?next=${encodeURIComponent('#/checkout?plan=' + plan.id)}`);
  }

  const ref = orderRef();
  Q.orderNew.run(ref, user.discord_id, plan.id, plan.price_cents);

  const returnUrl = `${ENV.origin}/paypal/return?ref=${ref}`;
  const url = new URL('https://www.paypal.com/cgi-bin/webscr');
  if (ENV.paypalButton) {
    url.searchParams.set('cmd', '_s-xclick');
    url.searchParams.set('hosted_button_id', ENV.paypalButton);
    url.searchParams.set('amount', (plan.price_cents / 100).toFixed(2));
  } else {
    url.searchParams.set('cmd', '_xclick');
    if (ENV.paypal) url.searchParams.set('business', ENV.paypal);
    url.searchParams.set('item_name', `VOIDTAG — ${plan.label}`);
    url.searchParams.set('item_number', ref);
    url.searchParams.set('amount', (plan.price_cents / 100).toFixed(2));
  }
  url.searchParams.set('currency_code', 'EUR');
  url.searchParams.set('no_shipping', '1');
  url.searchParams.set('no_note', '1');
  url.searchParams.set('custom', ref);
  url.searchParams.set('invoice', ref);
  url.searchParams.set('notify_url', `${ENV.origin}/paypal/ipn`);
  url.searchParams.set('return', returnUrl);
  url.searchParams.set('cancel_return', `${ENV.origin}/paypal/return?ref=${ref}&c=1`);
  url.searchParams.set('rm', '1');
  res.redirect(url.toString());
});

/* PayPal appends tx/st to whatever it is given, which would mangle a hash
   route. This endpoint takes the ref, then hands the browser back to the
   invoice that produced it, so the poll and the status line are the same ones
   the buyer already had on screen.

   It lives at /paypal/return, not /pay/return: `/pay/:plan` is registered
   first and would read "return" as a plan id. */
app.get('/paypal/return', (req, res) => {
  const ref = String(req.query.ref || '').replace(/[^A-Z0-9-]/gi, '').slice(0, 16);
  if (req.query.c) return res.redirect(`${ENV.origin}/#/pricing?pay=cancel`);

  const order = ref ? Q.orderByRef.get(ref.toUpperCase()) : null;
  if (!order) return res.redirect(`${ENV.origin}/#/pricing?pay=return`);

  res.redirect(`${ENV.origin}/#/checkout?plan=${encodeURIComponent(order.plan_id)}&paid=${encodeURIComponent(order.ref_code)}`);
});

/* ------------------------------------------------------ Discord messaging */
async function notifyOrder(discordId, key, plan) {
  if (!ENV.botToken) return;

  const dm = await safeFetch('https://discord.com/api/v10/users/@me/channels', {
    method: 'POST',
    headers: { Authorization: `Bot ${ENV.botToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ recipient_id: discordId }),
  });
  if (dm.ok) {
    const channel = await dm.json();
    await safeFetch(`https://discord.com/api/v10/channels/${channel.id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bot ${ENV.botToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: [
          `**Your VOIDTAG key** — ${plan.label}`,
          '```',
          key,
          '```',
          'It is already in your vault on the site: open the account panel, top right.',
          'One account, one key, permanent binding.',
        ].join('\n'),
      }),
    }).catch(() => {});
  }

  if (ENV.vipRole && ENV.guildId) {
    await safeFetch(
      `https://discord.com/api/v10/guilds/${ENV.guildId}/members/${discordId}/roles/${ENV.vipRole}`,
      { method: 'PUT', headers: { Authorization: `Bot ${ENV.botToken}`, 'Content-Length': '0' } },
    ).catch(() => {});
  }
}

/* --------------------------------------------------------- engine routes */
/* The engine shares this process and this SQLite handle. A lane without a live
   licence is refused before any proxy is touched. */
function engineContext(req, res) {
  const user = currentUser(req);
  if (!user) { fail(res, 401, 'UNAUTHENTICATED'); return null; }
  const license = liveLicense(user.discord_id);
  if (!license) { fail(res, 403, 'NO_LICENSE'); return null; }
  const plan = Q.planGet.get(license.plan_id);
  if (!plan) { fail(res, 409, 'NO_PLAN'); return null; }
  return { user, license, plan };
}

function engineError(res, err) {
  if (err && err.status) {
    const body = { error: err.code || err.message };
    if (err.detail) body.detail = err.detail;
    if (err.job) body.job = err.job;
    if (err.reset_at) body.reset_at = err.reset_at;
    return res.status(err.status).json(body);
  }
  console.error('[engine]', err);
  return fail(res, 500, 'ENGINE_ERROR');
}

app.get('/api/engine', (req, res) => {
  res.json({ ...engine.status(), ...engineSummary() });
});

app.post('/api/scan/start', limitEngine, (req, res) => {
  const ctx = engineContext(req, res);
  if (!ctx) return;
  try {
    const out = engine.start({
      user: ctx.user,
      license: ctx.license,
      categories: req.body?.categories,
      mode: req.body?.mode,
      lanes: req.body?.lanes,
      poolText: req.body?.pool,
    });
    res.json({ ok: true, ...out, max_lanes: ctx.plan.max_lanes });
  } catch (err) { engineError(res, err); }
});

app.post('/api/scan/stop', (req, res) => {
  const ctx = engineContext(req, res);
  if (!ctx) return;
  try { res.json(engine.stop(ctx.user, req.body?.job)); }
  catch (err) { engineError(res, err); }
});

app.post('/api/scan/pause', (req, res) => {
  const ctx = engineContext(req, res);
  if (!ctx) return;
  try { res.json(engine.pause(ctx.user, req.body?.job)); }
  catch (err) { engineError(res, err); }
});

app.post('/api/scan/resume', (req, res) => {
  const ctx = engineContext(req, res);
  if (!ctx) return;
  try { res.json(engine.resume(ctx.user, req.body?.job)); }
  catch (err) { engineError(res, err); }
});

app.get('/api/scan/live', (req, res) => {
  const ctx = engineContext(req, res);
  if (!ctx) return;
  res.json({ job: engine.live(ctx.user) });
});

app.get('/api/scan/:id', (req, res) => {
  const ctx = engineContext(req, res);
  if (!ctx) return;
  const job = engine.get(ctx.user, req.params.id);
  if (!job) return fail(res, 404, 'NO_JOB');
  res.json({ id: job.id, status: job.status, ...engine.counters(job) });
});

app.post('/api/pool/test', limitEngine, async (req, res) => {
  const ctx = engineContext(req, res);
  if (!ctx) return;
  try { res.json(await engine.testPool(req.body?.list)); }
  catch (err) { engineError(res, err); }
});

/* One SSE stream per tab. The browser closes it on navigation; the job keeps
   running, and reconnecting replays the current counters as a hello. */
app.get('/api/stream', limitRead, (req, res) => {
  const user = currentUser(req);
  if (!user) return fail(res, 401, 'UNAUTHENTICATED');
  req.socket.setTimeout(0);
  req.socket.setNoDelay(true);
  res.setHeader('X-Accel-Buffering', 'no');
  engine.subscribe(user, req.query.job, res);
});

app.get('/api/hits', (req, res) => {
  const ctx = engineContext(req, res);
  if (!ctx) return;
  const limit = Math.max(1, Math.min(Number(req.query.limit) || 200, 1000));
  res.json({ hits: engine.hits({ limit }) });
});

app.get('/api/hits/export', limitRead, (req, res) => {
  const ctx = engineContext(req, res);
  if (!ctx) return;
  try {
    const rows = engine.hits({ exportAll: true, allowExport: Boolean(ctx.plan.allow_export) });
    const cell = v => {
      const s = String(v ?? '');
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const csv = ['handle,category,found'].concat(
      rows.map(r => [cell(r.username), cell(r.preset), cell(r.checked_at)].join(',')),
    ).join('\r\n') + '\r\n';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="voidtag-hits-${today()}.csv"`);
    res.send(csv);
  } catch (err) { engineError(res, err); }
});

/* --------------------------------------------------------------- statique */
/* -------------------------------------------------------------------- bot */
/* One ceiling for the whole namespace: the bot is a single trusted client, so
   the limiter is there to bound a leaked secret rather than to police users. */
app.use('/api/bot', limitBot);

/* The Discord bot is a separate process. It never reads this database behind
   the server's back over a network hop — it calls these routes with a shared
   secret and lets the server own every write. Three rules hold the whole thing
   together:

     1. A key is shown to exactly one account: the one it is bound to. The bot
        passes the caller's Discord id; the server never answers with somebody
        else's key.
     2. A key minted here is bound at birth. There is no window where a key sits
        unclaimed and can be stolen from a message.
     3. Every route fails closed on a missing or wrong secret, before it reads a
        single row. */

function botOnly(req, res, next) {
  const secret = ENV.botSecret;
  if (!secret) return fail(res, 503, 'BOT_DISABLED');
  const sent = req.headers['x-bot-secret']
    || (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!sent || sent.length !== secret.length) return fail(res, 401, 'BOT_UNAUTHORISED');
  /* Constant time: a plain === leaks the secret one byte per request. */
  const ok = crypto.timingSafeEqual(Buffer.from(sent), Buffer.from(secret));
  if (!ok) return fail(res, 401, 'BOT_UNAUTHORISED');
  next();
}

function planOr404(res, planId) {
  const plan = Q.planGet.get(String(planId || ''));
  if (!plan) fail(res, 400, 'UNKNOWN_PLAN');
  return plan;
}

app.get('/api/bot/ping', botOnly, (req, res) => {
  res.json({ ok: true, service: 'voidtag', time: iso() });
});

/* The bot's /site command needs nothing but a URL, but reading it from here
   means changing the domain is one environment variable, not a bot redeploy. */
app.get('/api/bot/site', botOnly, (req, res) => {
  res.json({ url: ENV.origin, invite: 'https://discord.gg/ZmWnzrQjsm' });
});

/* /genkey — mint a key for one account. Bound immediately. */
app.post('/api/bot/genkey', botOnly, (req, res) => {
  const discordId = String(req.body?.discord_id || '').trim();
  if (!/^\d{5,32}$/.test(discordId)) return fail(res, 400, 'BAD_USER');

  const plan = planOr404(res, req.body?.plan);
  if (!plan) return;

  /* One free key per account, from every door: the site claim already refuses a
     second one, and so does the bot. A free tier that can be farmed through a
     loop is a free tier that pays for someone else's proxies. */
  if (plan.id === 'free' && Q.freeByUser.get(discordId)) {
    return fail(res, 409, 'ALREADY_CLAIMED', { plan_id: 'free' });
  }

  const now = new Date();
  const expires = plan.duration_secs ? iso(new Date(now.getTime() + plan.duration_secs * 1000)) : null;

  Q.userNew.run(discordId, String(req.body?.username || discordId));

  const issue = db.transaction(() => {
    let key = newKey();
    for (let i = 0; i < 8 && Q.licenseByKey.get(key); i++) key = newKey();
    Q.licenseBot.run(key, plan.id, discordId, expires, iso(now));
    return key;
  });

  const key = issue();
  if (db.isRemote) db.flush();

  res.json({
    ok: true,
    key,
    plan_id: plan.id,
    plan_label: plan.label,
    expires_at: expires,
    max_lanes: plan.max_lanes,
    max_checks_per_day: plan.max_checks_per_day,
    note: 'Deliver this in a DM to ' + discordId + ' only.',
  });
});

/* /orders — what is waiting to be paid, for the operator looking at a ticket. */
app.get('/api/bot/orders', botOnly, (req, res) => {
  const rows = db.prepare(`
    SELECT * FROM orders WHERE status = 'pending' ORDER BY id DESC LIMIT 50`).all();
  res.json({
    ok: true,
    address: ltc.address,
    orders: rows.map(o => ({
      ref: o.ref_code,
      discord_id: o.discord_id,
      plan_id: o.plan_id,
      sats: o.pay_sats,
      ltc: o.pay_sats ? o.pay_sats / LTC_SATS : null,
      eur: o.amount_cents / 100,
      created_at: o.created_at,
      expires_at: o.expires_at,
      seen_at: o.seen_at,
      confirms: o.confirms,
    })),
  });
});

/* /order/confirm — settle a Litecoin order by hand.
   Two ways in, both verified server side: pass `txid` and the transaction is
   read from chain and checked against the address and the invoiced amount, or
   pass nothing and the explorer is swept for payments the watcher has not
   caught yet. There is no path where the caller states that money arrived. */
app.post('/api/bot/order/confirm', botOnly, async (req, res) => {
  const ref = String(req.body?.ref || '').toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (!ref) return fail(res, 400, 'BAD_REF');

  const order = Q.orderByRef.get(ref);
  if (!order) return fail(res, 404, 'NO_SUCH_ORDER');
  if (order.status === 'approved') {
    return res.json({ ok: true, already: true, ref, license: licenseView(Q.licenseByUser.all(order.discord_id)[0]) });
  }
  if (order.status !== 'pending') return fail(res, 409, 'NOT_PENDING', { status: order.status });

  const txid = String(req.body?.txid || '').trim();
  if (txid) {
    const tx = await ltc.transaction(txid);
    if (!tx) return fail(res, 409, 'TX_NOT_TO_OUR_ADDRESS');
    if (!ltc.matches(order.pay_sats, tx.sats)) {
      return fail(res, 409, 'AMOUNT_MISMATCH', { expected_sats: order.pay_sats, got_sats: tx.sats });
    }
    const out = settleOrder(order, tx, { allowUnconfirmed: true });
    if (!out.ok) return fail(res, 409, out.reason || 'NOT_SETTLED');
    if (db.isRemote) db.flush();
    return res.json({ ok: true, ref, key: out.key, confirms: tx.confirmed ? 1 : 0 });
  }

  const swept = await sweepOrders({ force: ref });
  const after = Q.orderByRef.get(ref);
  if (after.status !== 'approved') {
    return res.json({ ok: false, ref, status: after.status, swept, hint: 'nothing matching on chain yet' });
  }
  if (db.isRemote) db.flush();
  res.json({ ok: true, ref, status: 'approved' });
});

/* /keys — the caller's own licences. Never anyone else's, by construction: the
   query is keyed on the id the bot passed, and there is no "all keys" route. */
app.get('/api/bot/keys', botOnly, (req, res) => {
  const discordId = String(req.query.discord_id || '').trim();
  if (!/^\d{5,32}$/.test(discordId)) return fail(res, 400, 'BAD_USER');

  const now = Date.now();
  const rows = db.prepare('SELECT * FROM licenses WHERE discord_id = ? ORDER BY issued_at DESC').all(discordId);

  res.json({
    ok: true,
    keys: rows.map(lic => ({
      key: lic.key,
      plan_id: lic.plan_id,
      active: !lic.revoked_at && (!lic.expires_at || Date.parse(lic.expires_at) > now),
      revoked: Boolean(lic.revoked_at),
      expires_at: lic.expires_at,
      issued_at: lic.issued_at,
      checks_today: lic.day_key === today() ? lic.checks_today : 0,
    })),
  });
});

/* /license — the single best active licence, what every other command needs. */
app.get('/api/bot/license', botOnly, (req, res) => {
  const discordId = String(req.query.discord_id || '').trim();
  if (!/^\d{5,32}$/.test(discordId)) return fail(res, 400, 'BAD_USER');
  const lic = liveLicense(discordId);
  if (!lic) return res.json({ ok: true, license: null });
  res.json({ ok: true, license: licenseView(lic) });
});

/* /revoke — access removed, immediately and everywhere. */
app.post('/api/bot/revoke', botOnly, (req, res) => {
  const key = normaliseKey(req.body?.key);
  if (!key) return fail(res, 400, 'BAD_KEY');
  const lic = Q.licenseByKey.get(key);
  if (!lic) return fail(res, 404, 'NO_SUCH_KEY');
  if (lic.revoked_at) return res.json({ ok: true, already: true });
  Q.licenseRevoke.run(iso(), String(req.body?.reason || 'bot').slice(0, 120), lic.id);
  if (db.isRemote) db.flush();
  res.json({ ok: true, revoked: key });
});

/* /stats — server-side truth, not a bot-side guess. */
app.get('/api/bot/stats', botOnly, (req, res) => {
  const j = engine.status();
  res.json({
    ok: true,
    checks: Q.checksTotal.get().n,
    hits: Q.hitsCount.get().n,
    keys: Q.licenseCount.get().n,
    jobs: j.jobs,
    lanes: j.lanes,
    cps: j.cps,
  });
});

/* No long max-age: browsers revalidate with ETag on every load, so a deploy
   is visible on the next refresh instead of an hour later. */
app.use(express.static(path.join(ROOT, 'web'), { extensions: ['html'], maxAge: 0 }));
app.get('/api/*', (req, res) => fail(res, 404, 'NOT_FOUND'));
app.get('*', (req, res) => res.sendFile(path.join(ROOT, 'web', 'index.html')));

app.use((err, req, res, _next) => {
  console.error('[error]', err.message);
  if (res.headersSent) return;
  fail(res, 500, 'INTERNAL');
});

/* ------------------------------------------------------------------ boot */
setInterval(() => Q.sessionSweep.run(iso()), 3600_000).unref();

/* Chain watcher. Runs only while there is something to look for: an idle shop
   makes one indexed query per tick, not an explorer call. A settled order is
   pushed upstream in the same pass that mints the key. */
if (RAIL_LTC) {
  const CHAIN_TICK = Math.max(15, Number(process.env.LTC_POLL_SECONDS || 45)) * 1000;
  setInterval(() => {
    if (!Q.orderPending.all().length) return;
    sweepOrders()
      .then(r => {
        if (r.settled) {
          console.log(`[ltc] ${r.settled} order(s) settled`);
          if (db.isRemote) db.flush();
        }
      })
      .catch(err => console.warn('[ltc] sweep:', err.message));
  }, CHAIN_TICK).unref();
}

app.listen(ENV.port, () => {
  console.log(`VOIDTAG api · ${ENV.origin} · port ${ENV.port}`);
  console.log(`db ${path.resolve(ROOT, ENV.dbPath)} · rails ${RAILS.join('+')}`);
  if (RAIL_LTC) console.log(`ltc ${ltc.address}`);
  if (RAIL_PAYPAL && !ENV.paypalButton && ENV.paypal) {
    console.warn('[paypal] hosted button not configured — the business address appears in the redirect URL');
  }
});

process.on('unhandledRejection', err => console.error('[unhandledRejection]', err));
process.on('uncaughtException', err => console.error('[uncaughtException]', err));
