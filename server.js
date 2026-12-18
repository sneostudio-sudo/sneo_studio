const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

// --- .env (no dotenv) ---
try {
  for (const l of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split('\n')) {
    const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2];
  }
} catch {}
const PORT = +process.env.PORT || 4820, HOST = process.env.HOST || '172.17.0.1';
const BASE = process.env.BASE_PATH ?? (process.env.VERCEL ? '' : '/sneo');
const ADMIN_PW = process.env.ADMIN_PASSWORD || '';
// serverless: each instance must agree on the secret, so derive from the password when SESSION_SECRET is unset
const SECRET = process.env.SESSION_SECRET || (ADMIN_PW ? crypto.createHash('sha256').update('sneo-session:' + ADMIN_PW).digest('hex') : crypto.randomBytes(32).toString('hex'));
if (!ADMIN_PW) console.warn('ADMIN_PASSWORD not set: admin login disabled');

const { q, tx, init } = require('./db');
const { charge } = require('./payment');
const mailer = require('./mailer');
const SIZES = ['S', 'M', 'L', 'XL', 'XXL'], CATS = ['Oversized', 'Graphic', 'Basics', 'Crop', 'Polo'];
const STATUSES = ['placed', 'paid', 'packed', 'shipped', 'delivered', 'cancelled'];
const LOW = 5;
const PUB = path.join(__dirname, 'public'), UPL = path.join(__dirname, 'uploads');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain', '.mp4': 'video/mp4' };

class HttpErr extends Error { constructor(s, m) { super(m); this.status = s; } }
const bad = (m, s = 400) => { throw new HttpErr(s, m); };

const img = (u) => (u.startsWith('/uploads/') ? BASE + u : u);
const unimg = (u) => (BASE && u.startsWith(BASE + '/uploads/') ? u.slice(BASE.length) : u);
const str = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const int = (v) => (Number.isFinite(+v) ? Math.trunc(+v) : NaN);
const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tee';

// --- products ---
function shape(p, variants, full) {
  const vs = variants.filter((v) => v.product_id === p.id);
  const colors = [...new Set(vs.map((v) => v.color))];
  const sizes = SIZES.filter((s) => vs.some((v) => v.size === s));
  const o = {
    id: p.id, slug: p.slug, name: p.name, category: p.category, price: p.price, compareAt: p.compare_at || 0,
    description: p.description, tag: p.tag, images: JSON.parse(p.images || '[]').map(img), colors, sizes,
    inStock: vs.some((v) => v.stock > 0),
  };
  if (full) {
    o.colorHex = Object.fromEntries(vs.map((v) => [v.color, v.color_hex]));
    o.variants = vs.map((v) => ({ id: v.id, size: v.size, color: v.color, stock: v.stock }));
  }
  return o;
}
async function listProducts(admin) {
  const ps = await q(`SELECT * FROM products ${admin ? '' : 'WHERE active=1'} ORDER BY id`).all();
  const vs = await q('SELECT * FROM variants ORDER BY id').all();
  return ps.map((p) => {
    const o = shape(p, vs, admin);
    if (admin) { o.active = !!p.active; o.totalStock = o.variants.reduce((a, v) => a + v.stock, 0); o.variants = o.variants.map((v) => ({ ...v, colorHex: o.colorHex[v.color] })); }
    return o;
  });
}
async function getProduct(where, arg, admin) {
  const p = await q(`SELECT * FROM products WHERE ${where}` + (admin ? '' : ' AND active=1')).get(arg);
  if (!p) bad('not found', 404);
  const o = shape(p, await q('SELECT * FROM variants WHERE product_id=? ORDER BY id').all(p.id), true);
  if (admin) { o.active = !!p.active; o.totalStock = o.variants.reduce((a, v) => a + v.stock, 0); o.variants = o.variants.map((v) => ({ ...v, colorHex: o.colorHex[v.color] })); }
  return o;
}

// --- cart / orders ---
async function quote(items) {
  if (!Array.isArray(items) || !items.length || items.length > 50) bad('cart empty');
  const out = []; let subtotal = 0;
  for (const it of items) {
    const id = int(it?.variantId), qty = int(it?.qty);
    if (!(id > 0) || !(qty >= 1 && qty <= 20)) bad('invalid item');
    const r = await q(`SELECT v.id,v.size,v.color,v.stock,p.id pid,p.slug,p.name,p.price,p.images FROM variants v JOIN products p ON p.id=v.product_id WHERE v.id=? AND p.active=1`).get(id);
    if (!r) bad('item unavailable', 404);
    out.push({ variantId: r.id, qty, productId: r.pid, slug: r.slug, name: r.name, size: r.size, color: r.color, price: r.price, image: img(JSON.parse(r.images)[0] || ''), stock: r.stock });
    subtotal += r.price * qty;
  }
  const shipping = subtotal >= 1499 ? 0 : 99;
  return { items: out, subtotal, shipping, total: subtotal + shipping };
}
async function placeOrder(b) {
  const f = { name: str(b.name, 100), email: str(b.email, 150).toLowerCase(), phone: str(b.phone, 20), address: str(b.address, 300), city: str(b.city, 80), pincode: str(b.pincode, 10) };
  if (f.name.length < 2) bad('name required');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email)) bad('valid email required');
  if (!/^[+\d][\d\s-]{6,17}$/.test(f.phone)) bad('valid phone required');
  if (f.address.length < 5) bad('address required');
  if (!f.city) bad('city required');
  if (!/^\d{6}$/.test(f.pincode)) bad('valid 6-digit pincode required');
  // merge duplicate variants
  const m = new Map();
  for (const it of b.items || []) m.set(int(it?.variantId), (m.get(int(it?.variantId)) || 0) + int(it?.qty));
  const qt = await quote([...m].map(([variantId, qty]) => ({ variantId, qty })));
  const pay = await charge({ amount: qt.total, email: f.email });
  if (!pay.ok) bad('payment failed', 402);
  return tx(async (q) => {
    const dec = q('UPDATE variants SET stock=stock-? WHERE id=? AND stock>=?');
    for (const it of qt.items) if ((await dec.run(it.qty, it.variantId, it.qty)).changes !== 1) bad(`${it.name} (${it.size}/${it.color}) is out of stock`, 409);
    let number, tries = 0;
    do { number = 'SNEO-' + crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 6); } while ((await q('SELECT 1 FROM orders WHERE number=?').get(number)) && ++tries < 10);
    const oid = (await q('INSERT INTO orders(number,name,email,phone,address,city,pincode,subtotal,shipping,total,status,payment_ref) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(number, f.name, f.email, f.phone, f.address, f.city, f.pincode, qt.subtotal, qt.shipping, qt.total, 'paid', pay.ref)).lastInsertRowid;
    const ii = q('INSERT INTO order_items(order_id,variant_id,product_id,name,size,color,price,qty,image) VALUES(?,?,?,?,?,?,?,?,?)');
    for (const it of qt.items) await ii.run(oid, it.variantId, it.productId, it.name, it.size, it.color, it.price, it.qty, unimg(it.image));
    await mailer.send(q, f.email, `Order ${number} confirmed`, `Thanks ${f.name}! Your Sneo order ${number} (Rs ${qt.total}) is confirmed.`);
    return { number, total: qt.total, status: 'paid' };
  });
}
async function orderOut(o) {
  const items = (await q('SELECT variant_id variantId,product_id productId,name,size,color,price,qty,image FROM order_items WHERE order_id=?').all(o.id)).map((i) => ({ ...i, image: img(i.image || '') }));
  return { id: o.id, number: o.number, name: o.name, email: o.email, phone: o.phone, address: o.address, city: o.city, pincode: o.pincode, subtotal: o.subtotal, shipping: o.shipping, total: o.total, status: o.status, paymentRef: o.payment_ref, createdAt: o.created_at, items };
}

// --- admin session / rate limit ---
const sign = (s) => crypto.createHmac('sha256', SECRET).update(s).digest('hex');
const safeEq = (a, b) => { const x = crypto.createHash('sha256').update(a).digest(), y = crypto.createHash('sha256').update(b).digest(); return crypto.timingSafeEqual(x, y); };
const mkSession = () => { const e = Date.now() + 12 * 3600e3; return `${e}.${sign('s' + e)}`; };
function isAdmin(req) {
  const c = /(?:^|;\s*)sneo_admin=([^;]+)/.exec(req.headers.cookie || '');
  if (!c) return false;
  const [e, sig] = c[1].split('.');
  return !!sig && +e > Date.now() && safeEq(sig, sign('s' + e));
}
const fails = new Map(); // ip -> {n, until}
function limited(ip) { const f = fails.get(ip); return f && f.n >= 5 && f.until > Date.now(); }
function fail(ip) { const f = fails.get(ip); const n = f && f.until > Date.now() ? f.n + 1 : 1; fails.set(ip, { n, until: Date.now() + 15 * 60e3 }); }

// --- admin product writes ---
function validProduct(b) {
  const name = str(b.name, 120), category = str(b.category, 30), price = int(b.price), cmp = b.compareAt ? int(b.compareAt) : 0;
  if (!name) bad('name required');
  if (!CATS.includes(category)) bad('invalid category');
  if (!(price >= 0)) bad('invalid price');
  if (!(cmp >= 0)) bad('invalid compareAt');
  const images = (Array.isArray(b.images) ? b.images : []).filter((x) => typeof x === 'string' && x).map((x) => unimg(x.slice(0, 300)));
  const variants = Array.isArray(b.variants) ? b.variants : [];
  if (variants.length > 60) bad('too many variants');
  const vs = variants.map((v) => {
    const size = str(v?.size, 5), color = str(v?.color, 30), stock = int(v?.stock ?? 0);
    if (!SIZES.includes(size)) bad('invalid size');
    if (!color) bad('variant color required');
    if (!(stock >= 0)) bad('invalid stock');
    return { id: v.id ? int(v.id) : null, size, color, hex: /^#[0-9a-fA-F]{3,8}$/.test(v.colorHex || '') ? v.colorHex : '#111111', stock };
  });
  return { name, slug: str(b.slug, 80) ? slugify(b.slug) : slugify(name), category, price, cmp, description: str(b.description, 2000), tag: str(b.tag, 20), images: JSON.stringify(images), active: b.active === false ? 0 : 1, vs };
}
async function saveProduct(id, b) {
  const p = validProduct(b);
  id = await tx(async (q) => {
    try {
      if (id) {
        if (!(await q('SELECT 1 FROM products WHERE id=?').get(id))) bad('not found', 404);
        await q('UPDATE products SET slug=?,name=?,category=?,price=?,compare_at=?,description=?,tag=?,images=?,active=? WHERE id=?').run(p.slug, p.name, p.category, p.price, p.cmp || null, p.description, p.tag, p.images, p.active, id);
      } else {
        id = (await q('INSERT INTO products(slug,name,category,price,compare_at,description,tag,images,active) VALUES(?,?,?,?,?,?,?,?,?)').run(p.slug, p.name, p.category, p.price, p.cmp || null, p.description, p.tag, p.images, p.active)).lastInsertRowid;
      }
      const existing = (await q('SELECT id FROM variants WHERE product_id=?').all(id)).map((r) => r.id);
      const keep = new Set();
      for (const v of p.vs) {
        if (v.id && existing.includes(v.id)) { await q('UPDATE variants SET size=?,color=?,color_hex=?,stock=? WHERE id=?').run(v.size, v.color, v.hex, v.stock, v.id); keep.add(v.id); }
        else keep.add((await q('INSERT INTO variants(product_id,size,color,color_hex,stock) VALUES(?,?,?,?,?)').run(id, v.size, v.color, v.hex, v.stock)).lastInsertRowid);
      }
      for (const vid of existing) if (!keep.has(vid)) {
        if (await q('SELECT 1 FROM order_items WHERE variant_id=?').get(vid)) await q('UPDATE variants SET stock=0 WHERE id=?').run(vid);
        else await q('DELETE FROM variants WHERE id=?').run(vid);
      }
    } catch (e) { if (/UNIQUE/.test(e.message)) bad('slug or variant (size+color) already exists', 409); throw e; }
    return id;
  });
  return getProduct('id=?', id, true);
}
async function stats() {
  const day = new Date().toISOString().slice(0, 10);
  const live = "status!='cancelled'";
  const salesByDay = [];
  const rows = Object.fromEntries((await q(`SELECT date(created_at) d, SUM(total) r FROM orders WHERE ${live} AND date(created_at)>=date('now','-13 day') GROUP BY d`).all()).map((r) => [r.d, r.r]));
  for (let i = 13; i >= 0; i--) { const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10); salesByDay.push({ day: d, revenue: rows[d] || 0 }); }
  return {
    revenue: (await q(`SELECT COALESCE(SUM(total),0) r FROM orders WHERE ${live}`).get()).r,
    ordersToday: (await q(`SELECT COUNT(*) c FROM orders WHERE date(created_at)=?`).get(day)).c,
    ordersTotal: (await q('SELECT COUNT(*) c FROM orders').get()).c,
    pendingOrders: (await q("SELECT COUNT(*) c FROM orders WHERE status IN ('placed','paid','packed')").get()).c,
    lowStock: await q(`SELECT v.id variantId,p.name product,v.size,v.color,v.stock FROM variants v JOIN products p ON p.id=v.product_id WHERE v.stock<=? AND v.stock>0 ORDER BY v.stock,p.name`).all(LOW),
    outOfStock: (await q('SELECT COUNT(*) c FROM variants WHERE stock=0').get()).c,
    waitlistTotal: (await q('SELECT COUNT(*) c FROM waitlist WHERE notified_at IS NULL').get()).c,
    salesByDay,
    topProducts: await q(`SELECT i.name, SUM(i.qty) units FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.status!='cancelled' GROUP BY i.name ORDER BY units DESC LIMIT 5`).all(),
  };
}
const waitCount = async (vid) => (await q('SELECT COUNT(*) c FROM waitlist WHERE variant_id=? AND notified_at IS NULL').get(vid)).c;

// --- http plumbing ---
function body(req, max = 1e6, raw = false) {
  return new Promise((res, rej) => {
    const ch = []; let n = 0;
    req.on('data', (d) => { n += d.length; if (n > max) { rej(new HttpErr(413, 'body too large')); req.destroy(); } else ch.push(d); });
    req.on('end', () => {
      const buf = Buffer.concat(ch);
      if (raw) return res(buf);
      if (!buf.length) return res({});
      try { const j = JSON.parse(buf.toString()); res(j && typeof j === 'object' ? j : {}); } catch { rej(new HttpErr(400, 'invalid JSON')); }
    });
    req.on('error', rej);
  });
}
const send = (res, s, o, h = {}) => { const d = JSON.stringify(o); res.writeHead(s, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...h }); res.end(d); };

function serveFile(res, root, rel, method) {
  const f = path.normalize(path.join(root, rel));
  if (f !== root && !f.startsWith(root + path.sep)) return send(res, 403, { error: 'forbidden' });
  fs.stat(f, (e, st) => {
    if (e || !st.isFile()) return send(res, 404, { error: 'not found' });
    const ext = path.extname(f).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300', 'X-Content-Type-Options': 'nosniff' });
    if (method === 'HEAD') return res.end();
    fs.createReadStream(f).pipe(res);
  });
}

async function api(req, res, m, p, url) {
  const A = (re) => (m === 'GET' || m === 'POST' || m === 'PUT' || m === 'PATCH' || m === 'DELETE') && re.exec(p);
  let r;
  // public
  if (m === 'GET' && p === '/api/products') {
    const c = url.searchParams.get('category'), s = url.searchParams.get('size'), col = url.searchParams.get('color'), t = (url.searchParams.get('q') || '').toLowerCase();
    return send(res, 200, (await listProducts(false)).filter((x) => (!c || x.category === c) && (!s || x.sizes.includes(s)) && (!col || x.colors.includes(col)) && (!t || (x.name + ' ' + x.description + ' ' + x.category).toLowerCase().includes(t))));
  }
  if (m === 'GET' && (r = /^\/api\/products\/([^/]+)$/.exec(p))) return send(res, 200, await getProduct('slug=?', r[1]));
  if (m === 'GET' && p === '/api/meta') {
    const colors = await q('SELECT v.color name, MIN(v.color_hex) hex FROM variants v JOIN products p ON p.id=v.product_id WHERE p.active=1 GROUP BY v.color ORDER BY v.color').all();
    return send(res, 200, { categories: CATS, sizes: SIZES, colors });
  }
  if (m === 'POST' && p === '/api/cart/quote') return send(res, 200, await quote((await body(req)).items));
  if (m === 'POST' && p === '/api/orders') return send(res, 201, await placeOrder(await body(req)));
  if (m === 'GET' && (r = /^\/api\/orders\/([A-Za-z0-9-]+)$/.exec(p))) {
    const o = await q('SELECT * FROM orders WHERE number=?').get(r[1].toUpperCase());
    return o ? send(res, 200, await orderOut(o)) : bad('not found', 404);
  }
  if (m === 'POST' && p === '/api/notify') {
    const b = await body(req), vid = int(b.variantId), email = str(b.email, 150).toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) bad('valid email required');
    const v = await q('SELECT stock FROM variants WHERE id=?').get(vid);
    if (!v) bad('not found', 404);
    if (v.stock > 0) bad('item is in stock', 409);
    await q('INSERT OR IGNORE INTO waitlist(variant_id,email) VALUES(?,?)').run(vid, email);
    return send(res, 200, { ok: true });
  }
  // admin
  if (p === '/api/admin/login' && m === 'POST') {
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',')[0].trim();
    if (limited(ip)) bad('too many attempts, try later', 429);
    const pw = (await body(req)).password;
    if (!ADMIN_PW || typeof pw !== 'string' || !safeEq(pw, ADMIN_PW)) { fail(ip); bad('wrong password', 401); }
    fails.delete(ip);
    return send(res, 200, { ok: true }, { 'Set-Cookie': `sneo_admin=${mkSession()}; HttpOnly; SameSite=Lax; Path=/; Max-Age=43200` });
  }
  if (p === '/api/admin/logout' && m === 'POST') return send(res, 200, { ok: true }, { 'Set-Cookie': 'sneo_admin=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' });
  if (p.startsWith('/api/admin/')) {
    if (m !== 'GET' && req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) bad('bad origin', 403);
    if (!isAdmin(req)) bad('unauthorized', 401);
    if (p === '/api/admin/me' && m === 'GET') return send(res, 200, { ok: true, admin: true });
    if (p === '/api/admin/stats' && m === 'GET') return send(res, 200, await stats());
    if (p === '/api/admin/products' && m === 'GET') return send(res, 200, await listProducts(true));
    if (p === '/api/admin/products' && m === 'POST') return send(res, 201, await saveProduct(null, await body(req)));
    if ((r = /^\/api\/admin\/products\/(\d+)$/.exec(p))) {
      const id = +r[1];
      if (m === 'GET') return send(res, 200, await getProduct('id=?', id, true));
      if (m === 'PUT') return send(res, 200, await saveProduct(id, await body(req)));
      if (m === 'DELETE') {
        if (!(await q('SELECT 1 FROM products WHERE id=?').get(id))) bad('not found', 404);
        if (await q('SELECT 1 FROM order_items WHERE product_id=?').get(id)) { await q('UPDATE products SET active=0 WHERE id=?').run(id); return send(res, 200, { ok: true, archived: true }); }
        await q('DELETE FROM products WHERE id=?').run(id);
        return send(res, 200, { ok: true });
      }
    }
    if (p === '/api/admin/upload' && m === 'POST') {
      const name = (url.searchParams.get('name') || 'upload.png').toLowerCase();
      const ext = path.extname(name);
      if (!['.png', '.jpg', '.jpeg', '.webp', '.svg'].includes(ext)) bad('png/jpg/webp/svg only');
      const buf = await body(req, 5 * 1024 * 1024, true);
      if (!buf.length) bad('empty body');
      if (ext === '.svg' && /<script|on\w+\s*=|javascript:/i.test(buf.toString('utf8'))) bad('unsafe svg');
      const fn = slugify(path.basename(name, ext)) + '-' + crypto.randomBytes(3).toString('hex') + ext;
      if (process.env.BLOB_READ_WRITE_TOKEN) {
        const { put } = require('@vercel/blob');
        const b = await put('uploads/' + fn, buf, { access: 'public', contentType: MIME[ext] });
        return send(res, 201, { url: b.url });
      }
      if (process.env.VERCEL) bad('uploads need Vercel Blob: add a Blob store to this project', 503);
      fs.writeFileSync(path.join(UPL, fn), buf);
      return send(res, 201, { url: `${BASE}/uploads/${fn}` });
    }
    if ((r = /^\/api\/admin\/variants\/(\d+)$/.exec(p)) && m === 'PATCH') {
      const stock = int((await body(req)).stock);
      if (!(stock >= 0 && stock <= 100000)) bad('invalid stock');
      if ((await q('UPDATE variants SET stock=? WHERE id=?').run(stock, +r[1])).changes !== 1) bad('not found', 404);
      return send(res, 200, { ok: true, stock, waitlist: await waitCount(+r[1]) });
    }
    if (p === '/api/admin/orders' && m === 'GET') {
      const s = url.searchParams.get('status');
      const rows = s ? await q('SELECT * FROM orders WHERE status=? ORDER BY id DESC').all(s) : await q('SELECT * FROM orders ORDER BY id DESC').all();
      return send(res, 200, await Promise.all(rows.map(orderOut)));
    }
    if ((r = /^\/api\/admin\/orders\/(\d+)$/.exec(p))) {
      const o = await q('SELECT * FROM orders WHERE id=?').get(+r[1]);
      if (!o) bad('not found', 404);
      if (m === 'GET') return send(res, 200, await orderOut(o));
      if (m === 'PATCH') {
        const s = (await body(req)).status;
        if (!STATUSES.includes(s)) bad('invalid status');
        await tx(async (q) => {
          const cur = (await q('SELECT status FROM orders WHERE id=?').get(o.id)).status;
          if (s === 'cancelled' && cur !== 'cancelled') for (const i of await q('SELECT variant_id,qty FROM order_items WHERE order_id=?').all(o.id)) await q('UPDATE variants SET stock=stock+? WHERE id=?').run(i.qty, i.variant_id);
          if (cur === 'cancelled' && s !== 'cancelled') for (const i of await q('SELECT variant_id,qty FROM order_items WHERE order_id=?').all(o.id)) if ((await q('UPDATE variants SET stock=stock-? WHERE id=? AND stock>=?').run(i.qty, i.variant_id, i.qty)).changes !== 1) bad('cannot reinstate: insufficient stock', 409);
          await q('UPDATE orders SET status=? WHERE id=?').run(s, o.id);
        });
        return send(res, 200, await orderOut(await q('SELECT * FROM orders WHERE id=?').get(o.id)));
      }
    }
    if (p === '/api/admin/waitlist' && m === 'GET') {
      const vs = await q(`SELECT v.id variantId,p.id productId,p.name product,v.size,v.color,v.stock FROM variants v JOIN products p ON p.id=v.product_id WHERE v.id IN (SELECT variant_id FROM waitlist) ORDER BY v.id`).all();
      const em = q('SELECT email,created_at createdAt,notified_at notifiedAt FROM waitlist WHERE variant_id=? ORDER BY id');
      return send(res, 200, await Promise.all(vs.map(async (v) => { const emails = await em.all(v.variantId); return { ...v, count: emails.length, emails }; })));
    }
    if ((r = /^\/api\/admin\/notify\/(\d+)$/.exec(p)) && m === 'POST') {
      const v = await q('SELECT v.id,v.size,v.color,v.stock,p.name,p.slug FROM variants v JOIN products p ON p.id=v.product_id WHERE v.id=?').get(+r[1]);
      if (!v) bad('not found', 404);
      if (v.stock <= 0) bad('variant has no stock', 409);
      const pend = await q('SELECT id,email FROM waitlist WHERE variant_id=? AND notified_at IS NULL').all(v.id);
      await tx(async (q) => { for (const w of pend) { await mailer.send(q, w.email, `${v.name} (${v.size}/${v.color}) is back!`, `Good news: ${v.name} in ${v.size}/${v.color} is back in stock. Grab it: ${BASE}/#/p/${v.slug}`); await q("UPDATE waitlist SET notified_at=CURRENT_TIMESTAMP WHERE id=?").run(w.id); } });
      return send(res, 200, { sent: pend.length });
    }
    bad('not found', 404);
  }
  bad('not found', 404);
}

async function handler(req, res) {
  try {
    await init();
    const url = new URL(req.url, 'http://x');
    let p = decodeURIComponent(url.pathname);
    const m = req.method;
    if (BASE) {
      if (p === BASE) { res.writeHead(301, { Location: BASE + '/' }); return res.end(); }
      if (!p.startsWith(BASE + '/')) return send(res, 404, { error: 'not found' });
      p = p.slice(BASE.length);
    }
    if (p.startsWith('/api/')) return await api(req, res, m, p, url);
    if (m !== 'GET' && m !== 'HEAD') bad('method not allowed', 405);
    if (p === '/') return serveFile(res, PUB, 'index.html', m);
    if (p === '/admin') { res.writeHead(301, { Location: BASE + '/admin/' }); return res.end(); }
    if (p === '/admin/') return serveFile(res, PUB, 'admin/index.html', m);
    if (p.startsWith('/uploads/')) return serveFile(res, UPL, p.slice(9), m);
    if (p.startsWith('/s/')) return serveFile(res, PUB, p.slice(3), m);
    bad('not found', 404);
  } catch (e) {
    if (e instanceof HttpErr) return send(res, e.status, { error: e.message });
    console.error(e);
    send(res, 500, { error: 'server error' });
  }
}
module.exports = handler;
if (require.main === module) http.createServer(handler).listen(PORT, HOST, () => console.log(`sneo-studio on http://${HOST}:${PORT}${BASE}/`));
