const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');
fs.mkdirSync(path.join(__dirname, 'data'), { recursive: true });
const db = new DatabaseSync(process.env.DB_FILE || path.join(__dirname, 'data', 'sneo.db'));
db.exec(`
PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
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
`);
module.exports = db;
