/* One database, one driver, two modes.

   Local (default): a plain file on disk. This is what runs on a VPS, on a dev
   machine, and in every test.

   Remote (TURSO_DATABASE_URL + TURSO_AUTH_TOKEN set): an embedded replica. The
   file stays local — SQLite's speed, the synchronous API the whole server is
   already written against — and Turso holds the durable copy. On boot the
   replica pulls the database down; after a write that must not be lost (a key,
   an order, a session) the caller calls `flush()` and it is pushed upstream.

   The driver is `libsql`, the SQLite fork Turso ships. It exposes the same
   synchronous surface as better-sqlite3, with one difference that would leak
   into every JSON response: `get()` returns the row with an extra `_metadata`
   field. That is stripped here, once, instead of at two hundred call sites.
*/

import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Libsql = require('libsql');

/* `get()` on this driver hands back the row plus timing metadata. Callers expect
   a plain row — a response with `_metadata` in it is a bug, not a feature. */
function stripMetadata(statement) {
  const get = statement.get.bind(statement);
  statement.get = (...args) => {
    const row = get(...args);
    if (row && typeof row === 'object' && Object.prototype.hasOwnProperty.call(row, '_metadata')) {
      delete row._metadata;
    }
    return row;
  };
  return statement;
}

export function openDatabase(file, { remote = process.env.TURSO_DATABASE_URL, token = process.env.TURSO_AUTH_TOKEN } = {}) {
  const syncUrl = String(remote || '').trim();
  const authToken = String(token || '').trim();
  const absolute = path.resolve(file);

  fs.mkdirSync(path.dirname(absolute), { recursive: true });

  const replicating = Boolean(syncUrl && authToken);
  const db = replicating
    ? new Libsql(absolute, { syncUrl, authToken, readYourWrites: true, intMode: 'number' })
    : new Libsql(absolute);

  const prepare = db.prepare.bind(db);
  db.prepare = (sql) => stripMetadata(prepare(sql));

  /* The WAL pragma is a local-file concern; a replica manages its own log. */
  if (!replicating) db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');

  /* Pull everything before the first request is served. A replica that starts
     empty would mint keys against an empty database — the one failure this
     project cannot afford, so this throws and the process refuses to boot. */
  if (replicating) {
    db.sync();
    db.replicating = true;
  }

  /* Push pending writes upstream. Called after anything that must survive the
     process dying: key creation, order approval, session creation. A failed
     push is not swallowed silently — the caller gets false and decides. */
  db.flush = () => {
    if (!replicating) return true;
    try {
      db.sync();
      return true;
    } catch (err) {
      console.error('[db] replica push failed:', err.message);
      return false;
    }
  };

  db.isRemote = replicating;
  return db;
}

/* Adding a column on a database that already holds orders is the one schema
   change `CREATE TABLE IF NOT EXISTS` cannot do — it silently leaves the old
   table alone. Every additive change to a live table is declared here instead,
   and applied on boot and on `npm run migrate` from the same list. */
const ADDED_COLUMNS = {
  orders: [
    ['chain', 'TEXT'],
    ['pay_address', 'TEXT'],
    ['pay_sats', 'INTEGER'],
    ['txid', 'TEXT'],
    ['seen_at', 'TEXT'],
    ['confirms', 'INTEGER NOT NULL DEFAULT 0'],
    ['expires_at', 'TEXT'],
  ],
};

export function migrate(db) {
  const added = [];
  for (const [table, columns] of Object.entries(ADDED_COLUMNS)) {
    const have = new Set(
      db.prepare(`SELECT name FROM pragma_table_info('${table}')`).all().map(r => r.name),
    );
    if (!have.size) continue;                       /* table not created yet */
    for (const [name, type] of columns) {
      if (have.has(name)) continue;
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
      added.push(`${table}.${name}`);
    }
  }

  /* Indexes that depend on a column added above, so they cannot live in
     schema.sql — it runs before this function. The txid index is unique: one
     chain transaction can settle exactly one order, and a second attempt to
     claim the same payment is refused by the database, not by a handler's
     memory of what happened. */
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_txid
      ON orders(txid) WHERE txid IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_orders_pending
      ON orders(status, expires_at) WHERE status = 'pending';
  `);

  return added;
}
