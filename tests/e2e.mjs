import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/root/.openclaw/workspace/salesnav-bot/package.json');
const { chromium } = require('playwright');
const ROOT = '/root/.openclaw/workspace/sneo-studio';
const PW = fs.readFileSync(ROOT + '/.env', 'utf8').match(/^ADMIN_PASSWORD=(.*)$/m)[1].trim().replace(/^["']|["']$/g, '');
const B = 'http://172.17.0.1:4820/sneo', SS = ROOT + '/screenshots/';
const res = [], issues = [];
const ok = (n, c, x = '') => { res.push([n, !!c]); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' ' + x)); };
const j = async p => (await fetch(B + '/api' + p)).json();
const browser = await chromium.launch();
async function ctx(w, h) {
  const c = await browser.newContext({ viewport: { width: w, height: h } });
  const pg = await c.newPage();
  pg.on('console', m => { if (m.type() === 'error') issues.push('console: ' + m.text()); });
  pg.on('pageerror', e => issues.push('pageerror: ' + e.message));
  pg.on('response', r => { if (r.status() >= 400) issues.push(r.status() + ' ' + r.url()); });
  pg.on('requestfailed', r => issues.push('reqfail ' + r.url()));
  return pg;
}
const overflow = async (pg, n) => { const o = await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok('no h-overflow ' + n, o <= 1, o); };
const shot = (pg, n, full = true) => pg.screenshot({ path: SS + n + '.png', fullPage: full });
const settle = pg => pg.waitForTimeout(900);

// pick products
const prods = await j('/products');
let oosV, oosP;
for (const p of prods) { const d = await j('/products/' + p.slug); const v = d.variants.find(v => v.stock === 0); if (v) { oosV = v; oosP = d; break; } }
const inP = await j('/products/' + prods[0].slug);
const inV = inP.variants.find(v => v.stock > 2);
console.log('oos', oosP?.slug, oosV?.size, oosV?.color, 'in', inP.slug, inV.size, inV.color);

for (const [w, h, tag] of [[1280, 900, 'd'], [390, 844, 'm']]) {
  const pg = await ctx(w, h);
  await pg.goto(B + '/'); await settle(pg); await pg.evaluate(async()=>{for(let y=0;y<document.body.scrollHeight;y+=400){scrollTo(0,y);await new Promise(r=>setTimeout(r,80))}scrollTo(0,0)}); await settle(pg);
  ok('home has cards ' + tag, (await pg.locator('.card').count()) > 0);
  await shot(pg, `store-home-${tag}`); await overflow(pg, 'home ' + tag);
  await pg.goto(B + '/#/shop'); await settle(pg);
  const all = await pg.locator('.grid .card').count();
  await shot(pg, `store-shop-${tag}`); await overflow(pg, 'shop ' + tag);
  // filters (mobile: open drawer)
  const filt = async (name, val) => {
    if (tag === 'm' && !(await pg.locator('#filters').isVisible())) { await pg.locator('#fOpen').click(); }
    await pg.locator(`#filters input[name=${name}][value="${val}"]`).check({ force: true });
    await settle(pg);
  };
  await filt('category', 'Oversized');
  const nCat = await pg.locator('.grid .card').count();
  ok('category filter ' + tag, nCat > 0 && nCat < all, `${nCat}/${all}`);
  await filt('size', 'XL'); const nS = await pg.locator('.grid .card').count();
  ok('size filter ' + tag, nS > 0 && nS <= nCat, nS);
  await filt('color', 'Lime'); const nC = await pg.locator('.grid .card').count();
  ok('color filter ' + tag, nC <= nS, nC);
  ok('url has filters ' + tag, /category=Oversized/.test(pg.url()) && /size=XL/.test(pg.url()) && /color=Lime/.test(pg.url()), pg.url());
  await shot(pg, `store-shop-filtered-${tag}`);
  await pg.goto(B + '/#/p/' + inP.slug); await settle(pg);
  ok('pdp loaded ' + tag, await pg.locator('#add, .notify').count() > 0);
  const imgOk = await pg.evaluate(() => [...document.images].every(i => i.complete && i.naturalWidth > 0));
  ok('all images loaded pdp ' + tag, imgOk);
  await shot(pg, `store-pdp-${tag}`); await overflow(pg, 'pdp ' + tag);
  if (tag === 'd') {
    // flows
    const before = (await j('/products/' + inP.slug)).variants.find(v => v.id === inV.id).stock;
    await pg.locator(`input[name=color][value="${inV.color}"]`).check({ force: true });
    await pg.locator(`input[name=size][value="${inV.size}"]`).check({ force: true });
    await pg.locator('#add').click(); await settle(pg);
    ok('drawer opens after add', await pg.locator('.drawer.open').count() === 1);
    await shot(pg, 'store-drawer-d', false);
    await pg.locator('[data-d="1"]').click(); await settle(pg);
    ok('cart qty 2', (await pg.locator('.drawer .qty output').innerText()) === '2');
    await pg.locator('.drawer a[href="#/cart"]').click(); await settle(pg);
    await shot(pg, 'store-cart-d');
    await pg.goto(B + '/#/checkout'); await settle(pg);
    await shot(pg, 'store-checkout-d');
    await pg.fill('#name', 'E2E Tester'); await pg.fill('#phone', '9876543210'); await pg.fill('#email', 'e2e-buyer@example.com');
    await pg.fill('#address', '12 Test Road'); await pg.fill('#city', 'Kolkata'); await pg.fill('#pincode', '700001');
    await pg.locator('#place').click(); await pg.waitForURL(/#\/order\//); await settle(pg);
    const num = pg.url().split('/order/')[1];
    ok('order confirmation shown', (await pg.locator('.recv').innerText()).includes(num), num);
    ok('order confirmation lists items', await pg.locator('.otbl .sum').count() > 0);
    await shot(pg, 'store-order-d');
    const after = (await j('/products/' + inP.slug)).variants.find(v => v.id === inV.id).stock;
    ok('stock decremented by 2', before - after === 2, `${before}->${after}`);
    console.log('ORDER', num);
    // OOS
    await pg.goto(B + '/#/p/' + oosP.slug); await settle(pg);
    await pg.locator(`input[name=color][value="${oosV.color}"]`).check({ force: true });
    await pg.locator(`input[name=size][value="${oosV.size}"]`).check({ force: true });
    ok('oos shows notify form', await pg.locator('#nf').count() === 1);
    await pg.fill('#ne', 'e2e-waiter-${Date.now()}@example.com'); await pg.locator('#nf button').click(); await settle(pg);
    ok('notify confirmation text', /Locked in/.test(await pg.locator('#nm').innerText()), await pg.locator('#nm').innerText());
    await shot(pg, 'store-oos-notify-d', false);
  } else {
    await pg.goto(B + '/#/cart'); await settle(pg); await shot(pg, 'store-cart-m');
  }
  await pg.context().close();
}

// ADMIN
for (const [w, h, tag] of [[1280, 900, 'd'], [390, 844, 'm']]) {
  const pg = await ctx(w, h);
  await pg.goto(B + '/admin/'); await settle(pg);
  await shot(pg, `admin-login-${tag}`, false);
  await pg.fill('#pw', 'wrong'); await pg.locator('#lf button').click(); await settle(pg);
  ok('bad login rejected ' + tag, await pg.locator('.err').count() > 0);
  await pg.fill('#pw', PW); await pg.locator('#lf button').click(); await settle(pg);
  ok('login ok ' + tag, await pg.locator('.shell').count() === 1);
  await shot(pg, `admin-dashboard-${tag}`); await overflow(pg, 'admin dash ' + tag);
  await pg.goto(B + '/admin/#/products'); await settle(pg);
  await shot(pg, `admin-products-${tag}`); await overflow(pg, 'admin products ' + tag);
  await pg.goto(B + '/admin/#/orders'); await settle(pg);
  await shot(pg, `admin-orders-${tag}`); await overflow(pg, 'admin orders ' + tag);
  await pg.goto(B + '/admin/#/waitlist'); await settle(pg);
  await shot(pg, `admin-waitlist-${tag}`); await overflow(pg, 'admin waitlist ' + tag);
  if (tag === 'd') {
    ok('waitlist shows email', (await pg.locator('main').innerText()).includes('e2e-waiter-${Date.now()}@example.com'));
    // edit product: add variant + upload image
    await pg.goto(B + '/admin/#/products/' + oosP.id); await settle(pg);
    await pg.locator('#addv').click();
    const rows = pg.locator('.vrow'); const last = rows.last();
    await last.locator('[data-k=size]').fill('XXL'); await last.locator('[data-k=color]').fill('E2ETestColor'); await last.locator('[data-k=stock]').fill('4');
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    fs.writeFileSync('/tmp/e2e.png', png);
    await pg.setInputFiles('#up', '/tmp/e2e.png'); await settle(pg);
    ok('image upload added thumb', await pg.locator('.imgs img').count() === oosP.images.length + 1);
    await shot(pg, 'admin-product-edit-d');
    await pg.locator('#pf button.pink').last().click(); await settle(pg);
    const d2 = await j('/products/' + oosP.slug);
    ok('variant saved', d2.variants.some(v => v.color === 'E2ETestColor' && v.stock === 4));
    ok('image saved', d2.images.length === oosP.images.length + 1);
    // quick stock edit 0 -> 5
    await pg.goto(B + '/admin/#/products'); await settle(pg);
    await pg.locator(`input[data-vid="${oosV.id}"]`).fill('5'); await pg.locator(`input[data-vid="${oosV.id}"]`).blur(); await settle(pg);
    const d3 = await j('/products/' + oosP.slug);
    ok('quick stock edit 0->5', d3.variants.find(v => v.id === oosV.id).stock === 5);
    await pg.goto(B + '/admin/#/waitlist'); await settle(pg);
    await shot(pg, 'admin-waitlist-restocked-d');
    const nb = pg.locator(`[data-n="${oosV.id}"]`);
    ok('notify button enabled', await nb.isEnabled());
    await nb.click(); await settle(pg);
    ok('notify sent count', /Sent: [1-9]/.test(await pg.locator('main').innerText()), '');
    await shot(pg, 'admin-waitlist-notified-d');
    // orders status
    await pg.goto(B + '/admin/#/orders'); await settle(pg);
    await pg.locator('table a').first().click(); await settle(pg);
    await pg.locator('[data-st]').selectOption('paid'); await pg.locator('#sv').click(); await settle(pg);
    await pg.goto(B + '/admin/#/orders'); await settle(pg);
    ok('order status changed', (await pg.locator('table tr').nth(1).innerText()).toLowerCase().includes('paid'));
    await shot(pg, 'admin-orders-after-d');
  }
  await pg.context().close();
}
{ // cleanup test variant/image
  const c = await ctx(800, 600); await c.goto(B + '/admin/'); await c.fill('#pw', PW); await c.locator('#lf button').click(); await settle(c);
  const r = await c.evaluate(async (id) => { const g = await (await fetch('/sneo/api/admin/products/' + id)).json(); g.variants = g.variants.filter(v => v.color !== 'E2ETestColor'); g.images = g.images.filter(u => !/e2e|\.png$/i.test(u) || /seed/.test(u)); const x = await fetch('/sneo/api/admin/products/' + id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(g) }); return x.status; }, oosP.id);
  console.log('cleanup status', r);
}
console.log('\nISSUES (dedup):\n' + [...new Set(issues)].join('\n'));
console.log(`\n${res.filter(r => r[1]).length}/${res.length} passed`);
await browser.close();
