/* Applique data/schema.sql et vérifie l'état de la base. Idempotent.
   Sur un hôte distant (TURSO_DATABASE_URL renseigné), ouvre la réplique et
   pousse le résultat upstream avant de rendre la main. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase, migrate } from '../server/db.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dbPath = path.resolve(ROOT, process.env.DB_PATH || './data/voidtag.db');

const db = openDatabase(dbPath);

db.exec(fs.readFileSync(path.join(ROOT, 'data', 'schema.sql'), 'utf8'));
const added = migrate(db);
if (added.length) console.log('columns  ' + added.join(', '));

const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all();
const plans = db.prepare('SELECT id, label, price_cents, max_lanes FROM plans ORDER BY sort_order').all();

console.log(`db     ${dbPath}`);
console.log(`tables ${tables.length}`);
console.log(tables.map(t => `  ${t.name}`).join('\n'));
console.log('plans');
for (const p of plans) {
  console.log(`  ${p.id.padEnd(9)} ${String(p.price_cents).padStart(5)} c  ${String(p.max_lanes).padStart(4)} lanes  ${p.label}`);
}
console.log('schema version', db.prepare("SELECT v FROM schema_meta WHERE k='version'").get()?.v ?? '—');
if (db.isRemote) console.log('replica', db.flush() ? 'pushed upstream' : 'PUSH FAILED');
db.close();
