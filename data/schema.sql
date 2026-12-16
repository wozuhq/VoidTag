-- VOIDTAG — schéma canonique. SQLite 3.35+ (RETURNING dispo), WAL.
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;
PRAGMA synchronous = NORMAL;

CREATE TABLE IF NOT EXISTS schema_meta (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);

-- ---------------------------------------------------------------- utilisateurs
CREATE TABLE IF NOT EXISTS users (
  discord_id    TEXT PRIMARY KEY,
  username      TEXT NOT NULL,
  global_name   TEXT,
  avatar        TEXT,
  is_admin      INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_login_at TEXT
);

-- ---------------------------------------------------------------------- plans
CREATE TABLE IF NOT EXISTS plans (
  id                 TEXT PRIMARY KEY,
  label              TEXT    NOT NULL,
  price_cents        INTEGER NOT NULL,
  strike_cents       INTEGER,
  duration_secs      INTEGER,
  max_checks_per_day INTEGER NOT NULL DEFAULT 0,
  max_lanes          INTEGER NOT NULL DEFAULT 24,
  allow_export       INTEGER NOT NULL DEFAULT 0,
  allow_all_presets  INTEGER NOT NULL DEFAULT 0,
  sort_order         INTEGER NOT NULL
);

-- -------------------------------------------------------------------- commandes
CREATE TABLE IF NOT EXISTS orders (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  ref_code     TEXT    NOT NULL,
  discord_id   TEXT    NOT NULL REFERENCES users(discord_id),
  plan_id      TEXT    NOT NULL REFERENCES plans(id),
  amount_cents INTEGER NOT NULL,
  currency     TEXT    NOT NULL DEFAULT 'EUR',
  paypal_txn   TEXT,
  paypal_email TEXT,
  payer_email  TEXT,
  status       TEXT    NOT NULL DEFAULT 'pending'
                       CHECK (status IN ('pending','approved','rejected','refunded')),
  license_id   INTEGER REFERENCES licenses(id),
  created_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  paid_at      TEXT,
  reviewed_at  TEXT,
  reviewed_by  TEXT,
  note         TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_ref  ON orders(ref_code);
CREATE INDEX IF NOT EXISTS idx_orders_status  ON orders(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_discord ON orders(discord_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_txn ON orders(paypal_txn) WHERE paypal_txn IS NOT NULL;

-- trace brute des notifications PayPal : sert à rejouer un litige, jamais à décider
CREATE TABLE IF NOT EXISTS ipn_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  txn_id     TEXT,
  ref_code   TEXT,
  status     TEXT,
  verified   INTEGER NOT NULL DEFAULT 0,
  amount     TEXT,
  currency   TEXT,
  reason     TEXT,
  raw        TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_ipn_created ON ipn_log(created_at DESC);

-- --------------------------------------------------------------------- licences
CREATE TABLE IF NOT EXISTS licenses (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  key           TEXT    NOT NULL UNIQUE,
  plan_id       TEXT    NOT NULL REFERENCES plans(id),
  discord_id    TEXT    REFERENCES users(discord_id),
  order_id      INTEGER REFERENCES orders(id),
  issued_at     TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  bound_at      TEXT,
  expires_at    TEXT,
  revoked_at    TEXT,
  revoke_reason TEXT,
  checks_today  INTEGER NOT NULL DEFAULT 0,
  day_key       TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%d','now')),
  created_by    TEXT    NOT NULL DEFAULT 'bot',
  note          TEXT
);
CREATE INDEX IF NOT EXISTS idx_licenses_discord ON licenses(discord_id);
CREATE INDEX IF NOT EXISTS idx_licenses_live    ON licenses(revoked_at, expires_at);
CREATE INDEX IF NOT EXISTS idx_licenses_plan    ON licenses(plan_id, issued_at DESC);

-- ------------------------------------------------------------------------ hits
CREATE TABLE IF NOT EXISTS hits (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  username   TEXT NOT NULL UNIQUE,
  preset     TEXT,
  found_by   TEXT,
  checked_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_hits_checked_at ON hits(checked_at DESC);
CREATE INDEX IF NOT EXISTS idx_hits_preset     ON hits(preset, checked_at DESC);

-- ------------------------------------------------------------------ pools proxy
CREATE TABLE IF NOT EXISTS proxy_pools (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  discord_id  TEXT NOT NULL REFERENCES users(discord_id),
  label       TEXT NOT NULL DEFAULT 'default',
  source_kind TEXT NOT NULL CHECK (source_kind IN ('paste','url','api')),
  source      TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (discord_id, label)
);

CREATE TABLE IF NOT EXISTS proxies (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  pool_id       INTEGER NOT NULL REFERENCES proxy_pools(id) ON DELETE CASCADE,
  scheme        TEXT NOT NULL CHECK (scheme IN ('http','https','socks4','socks4a','socks5')),
  host          TEXT NOT NULL,
  port          INTEGER NOT NULL CHECK (port BETWEEN 1 AND 65535),
  username      TEXT,
  password      TEXT,
  status        TEXT NOT NULL DEFAULT 'unknown'
                CHECK (status IN ('unknown','alive','quarantine','dead')),
  latency_ms    INTEGER,
  consec_fails  INTEGER NOT NULL DEFAULT 0,
  consec_429    INTEGER NOT NULL DEFAULT 0,
  last_probe_at TEXT,
  last_ok_at    TEXT,
  banned_until  TEXT,
  UNIQUE (pool_id, scheme, host, port)
);
CREATE INDEX IF NOT EXISTS idx_proxies_pick ON proxies(pool_id, status, banned_until);
CREATE INDEX IF NOT EXISTS idx_proxies_pool ON proxies(pool_id);

-- ---------------------------------------------------------------- jobs de scan
CREATE TABLE IF NOT EXISTS scan_jobs (
  id         TEXT PRIMARY KEY,
  license_id INTEGER NOT NULL REFERENCES licenses(id),
  discord_id TEXT    NOT NULL,
  preset     TEXT    NOT NULL,
  mode       TEXT    NOT NULL CHECK (mode IN ('random','sequential')),
  lanes      INTEGER NOT NULL,
  cursor     TEXT,
  status     TEXT    NOT NULL DEFAULT 'running'
             CHECK (status IN ('running','paused','stopped','done')),
  counters   TEXT    NOT NULL DEFAULT '{}',
  started_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  stopped_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_jobs_discord ON scan_jobs(discord_id, started_at DESC);

-- ------------------------------------------------------------------- sessions
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  discord_id TEXT NOT NULL REFERENCES users(discord_id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  ip         TEXT,
  user_agent TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_exp ON sessions(expires_at);

-- ------------------------------------------------------------------ audit
CREATE TABLE IF NOT EXISTS audit_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id   TEXT,
  action     TEXT NOT NULL,
  target     TEXT,
  meta       TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at DESC);

-- ------------------------------------------------------------------ settings
CREATE TABLE IF NOT EXISTS settings (
  k          TEXT PRIMARY KEY,
  v          TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ------------------------------------------------------- free tier (anti-abus)
-- One free key per Discord account is enforced by the licences table. This table
-- records the claim itself: which account, from which address, and by what proof
-- (turnstile or proof-of-work). It exists to answer a dispute, never to decide.
CREATE TABLE IF NOT EXISTS free_claims (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  discord_id TEXT NOT NULL,
  ip         TEXT,
  method     TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_free_claims_ip ON free_claims(ip, created_at DESC);

-- ------------------------------------------------------------------- visits
-- One row per view change. No cookie, no session id, no address: a day bucket
-- and a route. It exists so the operator can see whether anyone is in the shop,
-- and it is swept after thirty days.
CREATE TABLE IF NOT EXISTS visits (
  id   INTEGER PRIMARY KEY AUTOINCREMENT,
  day  TEXT NOT NULL,
  path TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_visits_day ON visits(day);

-- --------------------------------------------------------------------- seeds
INSERT INTO plans (id,label,price_cents,strike_cents,duration_secs,max_checks_per_day,max_lanes,allow_export,allow_all_presets,sort_order) VALUES
  ('free',    'Free',        0, NULL, 2592000,    500,  16, 0, 0, 1),
  ('day',     '24 Hours',  199,  499,   86400,  25000, 128, 1, 1, 2),
  ('week',    '7 Days',    499, 1299,  604800,  60000, 256, 1, 1, 3),
  ('month',   'Monthly',   999, 2999, 2592000, 150000, 512, 1, 1, 4),
  ('lifetime','Lifetime', 2499, 7999,     NULL, 150000, 512, 1, 1, 5)
ON CONFLICT(id) DO NOTHING;

-- le tableau affiché sur le site est la source de vérité : on le réapplique
UPDATE plans SET max_lanes = 16,   max_checks_per_day = 500,    allow_export = 0 WHERE id = 'free';
UPDATE plans SET max_lanes = 128,  max_checks_per_day = 25000,  allow_export = 1 WHERE id = 'day';
UPDATE plans SET max_lanes = 256,  max_checks_per_day = 60000,  allow_export = 1 WHERE id = 'week';
UPDATE plans SET max_lanes = 512,  max_checks_per_day = 150000, allow_export = 1 WHERE id = 'month';
UPDATE plans SET max_lanes = 512,  max_checks_per_day = 150000, allow_export = 1 WHERE id = 'lifetime';

-- prix de lancement : appliqués à chaque migration, y compris sur une base
-- déjà existante. C'est ici, et nulle part ailleurs, qu'un tarif se change.
UPDATE plans SET price_cents = 0,    strike_cents = NULL WHERE id = 'free';
UPDATE plans SET price_cents = 199,  strike_cents = 499  WHERE id = 'day';
UPDATE plans SET price_cents = 499,  strike_cents = 1299 WHERE id = 'week';
UPDATE plans SET price_cents = 999,  strike_cents = 2999 WHERE id = 'month';
UPDATE plans SET price_cents = 2499, strike_cents = 7999 WHERE id = 'lifetime';

-- Le palier gratuit ne périme pas : « forever, to test your pool » sur le site
-- doit être vrai en base, sinon un client revient un mois plus tard sans accès.
UPDATE plans SET duration_secs = NULL WHERE id = 'free';

INSERT INTO schema_meta (k,v) VALUES ('version','1') ON CONFLICT(k) DO NOTHING;
