/* VOIDTAG — Discord username probe.
   One unauthenticated attempt per call, through a proxy the client supplied.
   This is the same endpoint Discord's own signup form calls when it tells a
   person a handle is taken: no account, no token, no bypass, one handle at a
   time. Rate limits are respected exactly as Discord states them. */

import { requestOver } from './net.mjs';

const ENDPOINT = {
  host: 'discord.com',
  port: 443,
  path: '/api/v9/unique-username/username-attempt-unauthed',
};

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
           '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export const VERDICTS = ['OPEN', 'TAKEN', 'INVALID', 'RATE_LIMIT', 'PROXY_ERR', 'CF_BLOCK', 'UPSTREAM'];

function parseJson(text) {
  try { return JSON.parse(text); } catch (_) { return null; }
}

function looksLikeCloudflare(status, headers, body) {
  if (status === 403 && /cloudflare|cf-ray|cf-mitigated/i.test(
    JSON.stringify(headers) + body.slice(0, 400))) return true;
  if (status === 1020) return true;
  return /<!DOCTYPE html>/i.test(body.slice(0, 200)) && /cloudflare|attention required/i.test(body.slice(0, 4000));
}

function usernameError(parsed) {
  const u = parsed && parsed.errors && parsed.errors.username;
  if (!u) return null;
  if (Array.isArray(u)) return u[0]?.message || 'invalid username';
  if (Array.isArray(u._errors) && u._errors.length) return u._errors[0].message || 'invalid username';
  if (typeof u.message === 'string') return u.message;
  return 'invalid username';
}

/* `taken:false` is the only shape that means free. Anything else — a captcha
   page, a 200 with an unexpected body, a 400 whose errors are about the request
   instead of the name — is never reported as a hit. */
function classify(status, headers, body) {
  if (status === 429) {
    const parsed = parseJson(body);
    const ra = Number(parsed?.retry_after);
    const retry = Number.isFinite(ra) && ra > 0
      ? ra
      : Number(headers['retry-after'] || 0);
    return { verdict: 'RATE_LIMIT', retry_after: Math.min(Math.max(retry || 1, 0.5), 900) };
  }

  if (looksLikeCloudflare(status, headers, body)) {
    return { verdict: 'CF_BLOCK', retry_after: 60 };
  }

  if (status === 200 || status === 204) {
    const parsed = parseJson(body);
    if (parsed && parsed.taken === true) return { verdict: 'TAKEN' };
    if (parsed && parsed.taken === false) return { verdict: 'OPEN' };
    const msg = usernameError(parsed);
    if (msg) return { verdict: 'INVALID', reason: msg };
    return { verdict: 'UPSTREAM', reason: 'unexpected 200 body' };
  }

  if (status === 400) {
    const parsed = parseJson(body);
    const msg = usernameError(parsed);
    if (msg) return { verdict: 'INVALID', reason: msg };
    if (/captcha/i.test(body.slice(0, 600))) return { verdict: 'CF_BLOCK', retry_after: 300 };
    return { verdict: 'INVALID', reason: 'rejected by Discord' };
  }

  if (status === 401 || status === 403) return { verdict: 'UPSTREAM', reason: 'HTTP ' + status };
  if (status >= 500) return { verdict: 'UPSTREAM', reason: 'HTTP ' + status };
  return { verdict: 'UPSTREAM', reason: 'HTTP ' + status };
}

/* Resolves to a verdict object. A transport failure is reported, never
   swallowed: a dead proxy and a taken handle must not look the same. */
export async function attempt(proxy, handle, { timeoutMs = 12000 } = {}) {
  const payload = JSON.stringify({ username: handle });

  let res;
  try {
    res = await requestOver(proxy, {
      host: ENDPOINT.host,
      port: ENDPOINT.port,
      path: ENDPOINT.path,
      method: 'POST',
      timeoutMs,
      body: payload,
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
        Accept: '*/*',
        'Accept-Language': 'en-US,en;q=0.9',
        'User-Agent': UA,
        'X-Discord-Locale': 'en-US',
        'X-Discord-Timezone': 'Europe/Paris',
        Origin: 'https://discord.com',
        Referer: 'https://discord.com/',
      },
    });
  } catch (err) {
    return { verdict: 'PROXY_ERR', reason: String(err.message || err).slice(0, 120) };
  }

  const out = classify(res.status, res.headers, res.body);
  return { ...out, status: res.status };
}
