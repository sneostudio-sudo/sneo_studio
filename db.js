// libsql: Turso when TURSO_DATABASE_URL is set (Vercel), else a local SQLite file (VPS/dev).
const { createClient } = require('@libsql/client');
const path = require('node:path');
const fs = require('node:fs');

let url = process.env.TURSO_DATABASE_URL;
if (!url) {
  // ponytail: on Vercel without Turso this lives in /tmp and resets on cold start; add Turso for real data
  const file = process.env.DB_FILE || (process.env.VERCEL ? '/tmp/sneo.db' : path.join(__dirname, 'data', 'sneo.db'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  url = 'file:' + file;
}
const client = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN });

const plain = (rs) => rs.rows.map((r) => Object.fromEntries(rs.columns.map((c, i) => [c, r[i]])));
// q(sql).get/all/run(...args), async; bound to the client or to an open transaction
const mk = (ex) => (sql) => ({
  get: async (...args) => plain(await ex.execute({ sql, args }))[0],
  all: async (...args) => plain(await ex.execute({ sql, args })),
  run: async (...args) => { const r = await ex.execute({ sql, args }); return { changes: r.rowsAffected, lastInsertRowid: Number(r.lastInsertRowid) }; },
});
const q = mk(client);
async function tx(fn) {
  const t = await client.transaction('write');
  try { const r = await fn(mk(t)); await t.commit(); return r; } catch (e) { await t.rollback().catch(() => {}); throw e; } finally { t.close(); }
}

const SCHEMA = `
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS products(
  id INTEGER PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, category TEXT NOT NULL,
  price INTEGER NOT NULL, compare_at INTEGER, description TEXT DEFAULT '', tag TEXT DEFAULT '',
  images TEXT DEFAULT '[]', active INTEGER DEFAULT 1, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS variants(
  id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  size TEXT NOT NULL, color TEXT NOT NULL, color_hex TEXT DEFAULT '#111111', stock INTEGER NOT NULL DEFAULT 0,
  UNIQUE(product_id,size,color));
CREATE TABLE IF NOT EXISTS orders(
  id INTEGER PRIMARY KEY, number TEXT UNIQUE NOT NULL, name TEXT, email TEXT, phone TEXT, address TEXT, city TEXT, pincode TEXT,
  subtotal INTEGER, shipping INTEGER, total INTEGER, status TEXT DEFAULT 'placed', payment_ref TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS order_items(
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), variant_id INTEGER NOT NULL,
  product_id INTEGER, name TEXT, size TEXT, color TEXT, price INTEGER, qty INTEGER, image TEXT);
CREATE TABLE IF NOT EXISTS waitlist(
  id INTEGER PRIMARY KEY, variant_id INTEGER NOT NULL REFERENCES variants(id) ON DELETE CASCADE, email TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP, notified_at TEXT, UNIQUE(variant_id,email));
CREATE TABLE IF NOT EXISTS outbox(
  id INTEGER PRIMARY KEY, to_email TEXT, subject TEXT, body TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
`;
// schema + seed once per process (cold start)
let ready;
const init = () => (ready ??= (async () => {
  await client.executeMultiple(SCHEMA);
  if ((await q('SELECT COUNT(*) c FROM products').get()).c === 0) await require('./seed').seed();
  await require('./seed').catalogV2();
})().catch((e) => { ready = null; throw e; }));

module.exports = { q, tx, init, client };
