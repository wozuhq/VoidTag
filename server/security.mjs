/* Security in front of the API, written small and read like a checklist.

   A public site that mints keys and takes money has four cheap ways to be
   abused, and all four are handled here rather than in a dependency:

   1. A bot hammers login, key activation or payment URLs.
   2. A third-party page posts to this origin with the visitor's cookie.
   3. A browser is told to render this API as HTML and run injected script.
   4. An outbound request to Discord or PayPal hangs until the process starves.

   Everything is in-memory: a restart clears the counters, which is correct for
   a single process and wrong for a cluster. One process is the current design,
   and the comment says so rather than pretending otherwise.
*/

/* --------------------------------------------------------------- limiting */

/* Fixed window, one bucket per key. `limit` requests per `windowMs`, then 429
   with a Retry-After the browser can obey. The bucket map is pruned on write so
   a long uptime cannot grow it without bound. */
export function rateLimit({ limit, windowMs, name, keyOf, message = 'RATE_LIMITED' }) {
  const buckets = new Map();
  let lastSweep = Date.now();

  function sweep(now) {
    if (now - lastSweep < windowMs) return;
    lastSweep = now;
    for (const [k, b] of buckets) if (b.reset <= now) buckets.delete(k);
  }

  return function limiter(req, res, next) {
    const now = Date.now();
    sweep(now);

    const key = name + ':' + (keyOf ? keyOf(req) : clientIp(req));
    let bucket = buckets.get(key);

    if (!bucket || bucket.reset <= now) {
      bucket = { count: 0, reset: now + windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;

    const remaining = Math.max(0, limit - bucket.count);
    res.setHeader('RateLimit-Limit', String(limit));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(Math.ceil((bucket.reset - now) / 1000)));

    if (bucket.count > limit) {
      const retry = Math.max(1, Math.ceil((bucket.reset - now) / 1000));
      res.setHeader('Retry-After', String(retry));
      return res.status(429).json({ error: message, retry_after: retry });
    }
    next();
  };
}

/* Behind Render/Fly/nginx the socket is the proxy, so the first forwarded hop is
   the client. `trust proxy` is set on the app; this reads the same value. */
export function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd) return fwd.split(',')[0].trim();
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

/* ---------------------------------------------------------------- headers */

/* A strict policy that still allows what the site actually uses: the inline
   boot script, the Discord avatar CDN, Google Fonts, and nothing else. `style-src`
   needs 'unsafe-inline' because the theme sets CSS variables from script; the
   script policy does not. */
export function securityHeaders({ origin, dev = false } = {}) {
  const csp = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self' https://www.paypal.com https://www.sandbox.paypal.com",
    "img-src 'self' data: https://cdn.discordapp.com https://fonts.gstatic.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "script-src 'self'",
    "connect-src 'self'",
    "manifest-src 'self'",
  ].join('; ');

  return function headers(req, res, next) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', csp);
    if (!dev) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
  };
}

/* ------------------------------------------------------------ same origin */

/* Cookies are SameSite=Lax, which already blocks most cross-site POSTs. This is
   the second wall: a state-changing request must come from this origin, or from
   nothing at all (curl, the bot). A request with no Origin header is allowed
   through because a browser always sends one on a cross-site POST — its absence
   means a non-browser client, which has no ambient cookie to abuse. */
export function requireSameOrigin(origin) {
  return function check(req, res, next) {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
    const sent = req.headers.origin;
    if (!sent) return next();
    if (sent === origin) return next();
    return res.status(403).json({ error: 'BAD_ORIGIN' });
  };
}

/* --------------------------------------------------------------- outbound */

/* Every request this server makes to somebody else gets a deadline. Without one
   a stalled Discord connection holds a promise open for as long as the kernel
   keeps the socket, and a handful of those is a dead process. */
export async function safeFetch(url, options = {}, timeoutMs = 12000) {
  return fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
}
