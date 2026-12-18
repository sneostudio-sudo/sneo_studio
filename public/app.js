(() => {
'use strict';
const BASE = location.pathname.startsWith('/sneo') ? '/sneo' : '';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rs = n => '₹' + Number(n).toLocaleString('en-IN');
const img = u => !u ? '' : (/^(https?:|data:)/.test(u) || u.startsWith(BASE + '/') && BASE ? u : (u.startsWith('/') ? BASE + u : u));
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const main = $('#main');

async function api(path, opts) {
  const o = opts ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(opts) } : {};
  const r = await fetch(BASE + '/api' + path, o);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Something broke. Try again.');
  return j;
}
let tt;
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 2600); }

/* ---------- cart (localStorage) ---------- */
const KEY = 'sneo_cart';
let cart = [];
try { cart = JSON.parse(localStorage.getItem(KEY)) || []; } catch { cart = []; }
const saveCart = () => { localStorage.setItem(KEY, JSON.stringify(cart)); const n = cart.reduce((a, i) => a + i.qty, 0); const c = $('#cartCount'); c.textContent = n; c.classList.remove('bump'); void c.offsetWidth; c.classList.add('bump'); };
function addToCart(variantId, qty = 1, max = 99) {
  const l = cart.find(i => i.variantId === variantId);
  if (l) l.qty = Math.min(max, l.qty + qty); else cart.push({ variantId, qty: Math.min(max, qty) });
  saveCart();
}
let quote = null;
async function getQuote() {
  if (!cart.length) return (quote = { items: [], subtotal: 0, shipping: 0, total: 0 });
  try {
    quote = await api('/cart/quote', { items: cart });
    // drop lines the server no longer knows; clamp to stock
    const known = new Set(quote.items.map(i => i.variantId));
    cart = cart.filter(i => known.has(i.variantId));
    saveCart();
  } catch (e) { quote = null; toast(e.message); }
  return quote;
}

function cartHTML(q, compact) {
  if (!q || !q.items.length) return `<div class="empty">Bag empty.<br><a class="btn" href="#/shop" data-close>Go shop</a></div>`;
  const lines = q.items.map(i => {
    const over = i.qty > i.stock;
    return `<div class="line"><a href="#/p/${esc(i.slug)}" data-close><img src="${esc(img(i.image))}" alt=""></a>
    <div><h3>${esc(i.name)}</h3><small>${esc(i.size)} / ${esc(i.color)}</small>
    <div class="qty" role="group" aria-label="Quantity for ${esc(i.name)}"><button data-q="${i.variantId}" data-d="-1" aria-label="Decrease">−</button><output>${i.qty}</output><button data-q="${i.variantId}" data-d="1" aria-label="Increase" ${i.qty >= i.stock ? 'disabled' : ''}>+</button></div>
    <button class="rm" data-rm="${i.variantId}">remove</button>
    ${over ? `<div class="warn">Only ${i.stock} left</div>` : ''}</div>
    <b>${rs(i.price * i.qty)}</b></div>`;
  }).join('');
  return lines;
}
function totalsHTML(q) {
  return `<div class="sum"><span>Subtotal</span><span>${rs(q.subtotal)}</span></div>
  <div class="sum"><span>Shipping</span><span>${q.shipping ? rs(q.shipping) : 'FREE'}</span></div>
  <div class="sum t"><span>Total</span><span>${rs(q.total)}</span></div>`;
}
function bindCart(root) {
  root.onclick = async e => {
    const b = e.target.closest('button,a'); if (!b) return;
    if (b.dataset.close !== undefined) closeDrawer();
    let ch = false;
    if (b.dataset.q) { const l = cart.find(i => i.variantId == b.dataset.q); l.qty += +b.dataset.d; if (l.qty < 1) cart = cart.filter(i => i !== l); ch = true; }
    if (b.dataset.rm) { cart = cart.filter(i => i.variantId != b.dataset.rm); ch = true; }
    if (ch) { saveCart(); await refreshCartViews(); }
  };
}
async function refreshCartViews() {
  await getQuote();
  renderDrawer();
  if (location.hash.startsWith('#/cart')) renderCartPage(true);
}

/* drawer */
const drawer = $('#drawer'), scrim = $('#scrim');
let lastFocus;
function renderDrawer() {
  const q = quote;
  drawer.innerHTML = `<div class="hd"><h2>Your bag</h2><button class="btn sm" id="dClose" aria-label="Close bag">X</button></div>
  <div class="bd">${q ? cartHTML(q) : '<p>Could not load bag.</p>'}</div>
  ${q && q.items.length ? `<div class="ft">${totalsHTML(q)}<a class="btn pink" style="width:100%" href="#/checkout" data-close>Checkout</a><p style="margin-top:.6rem;text-align:center"><a href="#/cart" data-close>View full bag</a></p></div>` : ''}`;
  bindCart(drawer);
  $('#dClose').onclick = closeDrawer;
}
async function openDrawer() {
  lastFocus = document.activeElement;
  drawer.classList.add('open'); drawer.setAttribute('aria-hidden', 'false');
  scrim.hidden = false; requestAnimationFrame(() => scrim.classList.add('on'));
  document.body.style.overflow = 'hidden';
  renderDrawer(); await getQuote(); renderDrawer();
  $('#dClose')?.focus();
}
function closeDrawer() {
  drawer.classList.remove('open'); drawer.setAttribute('aria-hidden', 'true');
  scrim.classList.remove('on'); setTimeout(() => { scrim.hidden = true; }, 250);
  document.body.style.overflow = '';
  lastFocus?.focus?.();
}
$('#cartBtn').onclick = openDrawer;
scrim.onclick = closeDrawer;
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (drawer.classList.contains('open')) closeDrawer(); const f = $('.filters.open'); if (f) f.classList.remove('open'); }
  if (e.key === 'Tab' && drawer.classList.contains('open')) { // focus trap
    const f = $$('button,a[href],input', drawer).filter(x => !x.disabled); if (!f.length) return;
    const a = f[0], z = f[f.length - 1];
    if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
  }
});

/* ---------- meta / reveal ---------- */
let meta = { categories: [], sizes: [], colors: [] };
const metaP = api('/meta').then(m => { meta = m; }).catch(() => {});
let io;
function reveal() {
  const els = $$('.rv:not(.in)', main);
  if (reduce || !('IntersectionObserver' in window)) return els.forEach(e => e.classList.add('in'));
  io?.disconnect();
  io = new IntersectionObserver(es => es.forEach(x => { if (x.isIntersecting) { x.target.classList.add('in'); io.unobserve(x.target); } }), { threshold: .12 });
  els.forEach((e, i) => { e.style.transitionDelay = (i % 4) * 70 + 'ms'; io.observe(e); });
}
const marq = (txt, cls = '') => `<div class="band ${cls}" aria-hidden="true"><div class="marquee"><div class="track">${`<span>${txt} </span>`.repeat(8)}</div></div></div>`;

function card(p) {
  const out = !p.inStock;
  return `<a class="card rv" href="#/p/${esc(p.slug)}">${out ? '<span class="tag out">Sold out</span>' : p.tag ? `<span class="tag">${esc(p.tag)}</span>` : ''}
  <div class="im"><img loading="lazy" src="${esc(img(p.images?.[0]))}" alt="${esc(p.name)}"></div>
  <div class="in"><h3>${esc(p.name)}</h3><div class="price">${rs(p.price)}${p.compareAt > p.price ? `<s>${rs(p.compareAt)}</s>` : ''}</div></div></a>`;
}

/* ---------- views ---------- */
async function home() {
  main.innerHTML = `<div class="loading">Loading…</div>`;
  const [ps] = await Promise.all([api('/products'), metaP]);
  const feat = ps.filter(p => p.tag).slice(0, 4), fresh = ps.slice(-4).reverse();
  main.innerHTML = `<div class="page">
  <section class="hero"><h1><span>Wear</span><span class="o">it</span><span class="p">loud.</span></h1>
  <p>Oversized. Graphic. Zero chill. Tees that talk before you do. Limited runs, no restocks.</p>
  <a class="btn pink" href="#/shop">Shop the drop →</a>
  <div class="sticker" aria-hidden="true">New<br>drop<br>live</div><div class="sticker b" aria-hidden="true">100%<br>cotton</div></section>
  ${marq('FREE SHIPPING OVER ₹1499 ★ SNEO STUDIO ★ NO RESTOCKS ★ WEAR IT LOUD ★')}
  <section class="wrap"><div class="sec-h rv"><h2>Featured <mark>fire</mark></h2><a class="btn sm" href="#/shop">See all</a></div>
  <div class="grid four">${(feat.length ? feat : ps.slice(0, 4)).map(card).join('') || '<div class="empty">Drops loading soon</div>'}</div></section>
  ${marq('NEW DROPS EVERY FRIDAY ★ GET IT BEFORE IT\'S GONE ★', 'pink rev')}
  <section class="wrap"><div class="sec-h rv"><h2>Fresh <mark>off</mark> the press</h2></div>
  <div class="grid four">${fresh.map(card).join('')}</div></section>
  <section class="wrap"><div class="sec-h rv"><h2>Pick your lane</h2></div>
  <div class="cats">${meta.categories.map(c => `<a class="cat rv" href="#/shop?category=${encodeURIComponent(c)}">${esc(c)}</a>`).join('')}</div></section></div>`;
}

function parseQ() { const q = location.hash.split('?')[1] || ''; return Object.fromEntries(new URLSearchParams(q)); }
async function shop() {
  await metaP;
  const f = parseQ();
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  main.innerHTML = `<div class="loading">Loading…</div>`;
  let ps = []; let err = '';
  try { ps = await api('/products' + (qs ? '?' + qs : '')); } catch (e) { err = e.message; }
  const radio = (name, items, render) => `<div class="chips"><label class="chip"><input type="radio" name="${name}" value="" ${!f[name] ? 'checked' : ''}>All</label>${items.map(i => render(i)).join('')}</div>`;
  main.innerHTML = `<div class="page wrap"><div class="sec-h"><h1 style="font-size:clamp(3rem,10vw,7rem)">${esc(f.category || 'All tees')}</h1>
  <button class="btn filtbtn" id="fOpen" aria-expanded="false" aria-controls="filters">Filters${Object.values(f).filter(Boolean).length ? ' (' + Object.values(f).filter(Boolean).length + ')' : ''}</button></div>
  <div class="shop"><form class="filters" id="filters" aria-label="Filters">
  <button type="button" class="btn sm close" id="fClose" style="float:right">Close</button>
  <fieldset><legend>Category</legend>${radio('category', meta.categories, c => `<label class="chip"><input type="radio" name="category" value="${esc(c)}" ${f.category === c ? 'checked' : ''}>${esc(c)}</label>`)}</fieldset>
  <fieldset><legend>Size</legend>${radio('size', meta.sizes, s => `<label class="chip"><input type="radio" name="size" value="${esc(s)}" ${f.size === s ? 'checked' : ''}>${esc(s)}</label>`)}</fieldset>
  <fieldset><legend>Color</legend>${radio('color', meta.colors, c => `<label class="chip"><input type="radio" name="color" value="${esc(c.name)}" ${f.color === c.name ? 'checked' : ''}><span class="sw" style="background:${esc(c.hex)}"></span>${esc(c.name)}</label>`)}</fieldset>
  <a class="btn sm" href="#/shop">Clear all</a></form>
  <div>${err ? `<div class="err" role="alert">${esc(err)}</div>` : ps.length ? `<div class="grid">${ps.map(card).join('')}</div>` : '<div class="empty">Nothing here. Loosen the filters.</div>'}</div></div></div>`;
  const form = $('#filters');
  form.onchange = () => {
    const p = new URLSearchParams(new FormData(form)); [...p].forEach(([k, v]) => { if (!v) p.delete(k); });
    const s = p.toString(); location.hash = '#/shop' + (s ? '?' + s : '');
  };
  const fo = $('#fOpen');
  fo.onclick = () => { form.classList.add('open'); fo.setAttribute('aria-expanded', 'true'); $('#fClose').focus(); };
  $('#fClose').onclick = () => { form.classList.remove('open'); fo.setAttribute('aria-expanded', 'false'); fo.focus(); };
}

async function product(slug) {
  main.innerHTML = `<div class="loading">Loading…</div>`;
  let p;
  try { p = await api('/products/' + encodeURIComponent(slug)); } catch (e) { main.innerHTML = `<div class="wrap"><div class="empty">Tee not found.<br><a class="btn" href="#/shop">Back to shop</a></div></div>`; return; }
  const colors = p.colors || [...new Set(p.variants.map(v => v.color))];
  const sizes = p.sizes || [...new Set(p.variants.map(v => v.size))];
  let color = (p.variants.find(v => v.stock > 0) || p.variants[0] || {}).color || colors[0];
  let size = (p.variants.find(v => v.stock > 0 && v.color === color) || {}).size || '';
  const vOf = (s, c) => p.variants.find(v => v.size === s && v.color === c);
  const imgs = p.images?.length ? p.images : [''];
  main.innerHTML = `<div class="page wrap"><a class="crumb" href="#/shop?category=${encodeURIComponent(p.category)}">← ${esc(p.category)}</a>
  <div class="pdp" style="margin-top:1rem"><div class="gal"><div class="main"><img id="gMain" src="${esc(img(imgs[0]))}" alt="${esc(p.name)}"></div>
  ${imgs.length > 1 ? `<div class="thumbs">${imgs.map((u, i) => `<button type="button" aria-pressed="${i === 0}" aria-label="View image ${i + 1}" data-i="${i}"><img src="${esc(img(u))}" alt=""></button>`).join('')}</div>` : ''}</div>
  <div><h1>${esc(p.name)}</h1><div class="price">${rs(p.price)}${p.compareAt > p.price ? `<s>${rs(p.compareAt)}</s>` : ''}</div>
  <div class="opt"><b id="cl">Color</b><div class="chips" role="radiogroup" aria-labelledby="cl" id="colors"></div></div>
  <div class="opt"><b id="sl">Size</b><div class="chips" role="radiogroup" aria-labelledby="sl" id="sizes"></div></div>
  <div id="stock" aria-live="polite"></div><div id="act"></div>
  <p class="desc">${esc(p.description)}</p></div></div></div>`;
  const draw = () => {
    $('#colors').innerHTML = colors.map(c => `<label class="chip"><input type="radio" name="color" value="${esc(c)}" ${c === color ? 'checked' : ''}><span class="sw" style="background:${esc(p.colorHex?.[c] || '#888')}"></span>${esc(c)}</label>`).join('');
    $('#sizes').innerHTML = sizes.map(s => { const v = vOf(s, color); const d = !v || v.stock < 1; return `<label class="chip ${d ? 'dis' : ''}"><input type="radio" name="size" value="${esc(s)}" ${s === size ? 'checked' : ''} aria-label="${esc(s)}${d ? ' (sold out)' : ''}">${esc(s)}</label>`; }).join('');
    const v = vOf(size, color), st = $('#stock'), act = $('#act');
    if (!size || !v) { st.innerHTML = '<div class="stock">Pick a size</div>'; act.innerHTML = `<button class="btn pink" disabled>Pick a size</button>`; return; }
    if (v.stock < 1) {
      st.innerHTML = '<div class="stock out">OUT OF STOCK</div>';
      act.innerHTML = `<form class="notify" id="nf"><label for="ne">Notify me when back</label><div class="row"><input id="ne" type="email" required autocomplete="email" placeholder="you@email.com"><button class="btn dark">Notify me</button></div><div id="nm" role="status"></div></form>`;
      $('#nf').onsubmit = async e => { e.preventDefault(); const m = $('#nm'); try { await api('/notify', { variantId: v.id, email: $('#ne').value.trim() }); m.textContent = "Locked in. We'll email you when it's back."; } catch (er) { m.textContent = er.message; } };
    } else {
      st.innerHTML = v.stock <= 5 ? `<div class="stock low">Only ${v.stock} left. Move.</div>` : `<div class="stock ok">${v.stock} in stock</div>`;
      act.innerHTML = `<button class="btn pink" id="add" style="width:100%;font-size:1.2rem">Add to bag</button>`;
      $('#add').onclick = () => { addToCart(v.id, 1, v.stock); toast(`${p.name} (${size}) added`); openDrawer(); };
    }
  };
  main.onchange = e => { const t = e.target; if (t.name === 'color') { color = t.value; if (!(vOf(size, color)?.stock > 0)) size = (p.variants.find(v => v.color === color && v.stock > 0) || {}).size || size; draw(); } if (t.name === 'size') { size = t.value; draw(); } };
  $$('.thumbs button').forEach(b => b.onclick = () => { $('#gMain').src = img(imgs[b.dataset.i]); $$('.thumbs button').forEach(x => x.setAttribute('aria-pressed', x === b)); });
  draw();
}

async function renderCartPage(keep) {
  if (!keep) main.innerHTML = `<div class="loading">Loading…</div>`;
  const q = keep ? quote : await getQuote();
  main.innerHTML = `<div class="page wrap"><h1 style="font-size:clamp(3rem,10vw,7rem);margin-bottom:1.2rem">Your bag</h1>
  <div class="co"><div>${cartHTML(q)}</div>${q && q.items.length ? `<div class="form"><h2>Summary</h2>${totalsHTML(q)}<a class="btn pink" href="#/checkout">Checkout</a></div>` : ''}</div></div>`;
  bindCart(main);
}
const cartPage = () => renderCartPage(false);

async function checkout() {
  main.innerHTML = `<div class="loading">Loading…</div>`;
  const q = await getQuote();
  if (!q || !q.items.length) { main.innerHTML = `<div class="wrap"><div class="empty">Bag empty.<br><a class="btn" href="#/shop">Shop</a></div></div>`; return; }
  const bad = q.items.some(i => i.qty > i.stock);
  const f = (id, label, extra = '') => `<label for="${id}">${label}<input id="${id}" name="${id}" required ${extra}></label>`;
  main.innerHTML = `<div class="page wrap"><h1 style="font-size:clamp(3rem,10vw,7rem);margin-bottom:1.2rem">Checkout</h1><div class="co">
  <form class="form" id="cof" novalidate>
  <div class="f2">${f('name', 'Full name', 'autocomplete="name"')}${f('phone', 'Phone', 'type="tel" autocomplete="tel" inputmode="tel"')}</div>
  ${f('email', 'Email', 'type="email" autocomplete="email"')}${f('address', 'Address', 'autocomplete="street-address"')}
  <div class="f2">${f('city', 'City', 'autocomplete="address-level2"')}${f('pincode', 'Pincode', 'inputmode="numeric" maxlength="6" autocomplete="postal-code"')}</div>
  <div class="note">Payment is a stub for now: your order is placed and confirmed, no real charge happens yet.</div>
  <div id="ce" role="alert"></div>
  <button class="btn pink" id="place" ${bad ? 'disabled' : ''} style="font-size:1.2rem">Place order · ${rs(q.total)}</button>${bad ? '<div class="warn">Fix quantities in your bag first.</div>' : ''}</form>
  <div class="form"><h2>Your bag</h2>${q.items.map(i => `<div class="sum"><span>${esc(i.name)} ${esc(i.size)}/${esc(i.color)} ×${i.qty}</span><span>${rs(i.price * i.qty)}</span></div>`).join('')}${totalsHTML(q)}</div></div></div>`;
  $('#cof').onsubmit = async e => {
    e.preventDefault();
    const fm = e.target, ce = $('#ce'); ce.innerHTML = '';
    if (!fm.checkValidity()) { fm.reportValidity(); return; }
    const d = Object.fromEntries(new FormData(fm)); Object.keys(d).forEach(k => d[k] = d[k].trim());
    const btn = $('#place'); btn.disabled = true; btn.textContent = 'Placing…';
    try {
      const o = await api('/orders', { ...d, items: cart.map(i => ({ variantId: i.variantId, qty: i.qty })) });
      cart = []; saveCart(); sessionStorage.setItem('sneo_last', o.number);
      location.hash = '#/order/' + o.number;
    } catch (er) { ce.innerHTML = `<div class="err">${esc(er.message)}</div>`; btn.disabled = false; btn.textContent = 'Place order · ' + rs(q.total); }
  };
}

async function order(num) {
  main.innerHTML = `<div class="loading">Loading…</div>`;
  let o;
  try { o = await api('/orders/' + encodeURIComponent(num)); } catch { main.innerHTML = `<div class="wrap"><div class="empty">Order not found.</div></div>`; return; }
  const items = o.items || [];
  main.innerHTML = `<div class="page wrap"><div class="recv"><h1>Got it!</h1><p style="font-weight:800">Order locked in. Check your inbox.</p>
  <div class="num">${esc(o.number)}</div><p>Status: <b>${esc(o.status)}</b> · Total <b>${rs(o.total)}</b></p>
  ${items.length ? `<div class="otbl">${items.map(i => `<div class="sum"><span>${esc(i.name || i.product || 'Item')} ${esc(i.size || '')}${i.color ? '/' + esc(i.color) : ''} ×${i.qty}</span><span>${i.price != null ? rs(i.price * i.qty) : ''}</span></div>`).join('')}</div>` : ''}
  <a class="btn dark" href="#/shop">Keep shopping</a></div></div>`;
}

/* ---------- router ---------- */
let navId = 0;
async function route() {
  const id = ++navId;
  const h = location.hash.replace(/^#/, '') || '/';
  const path = h.split('?')[0];
  let m;
  if (document.querySelector('.drawer.open') && !h.startsWith('/cart')) { /* keep open only if user triggered */ }
  $$('.nav nav a[data-nav]').forEach(a => a.removeAttribute('aria-current'));
  const go = async fn => {
    if (!reduce) main.style.opacity = 0;
    await fn();
    if (id !== navId) return;
    main.style.opacity = '';
    reveal(); main.focus({ preventScroll: true }); scrollTo(0, 0);
  };
  try {
    if (path === '/') await go(home);
    else if (path === '/shop') await go(shop);
    else if ((m = path.match(/^\/p\/([^/]+)$/))) await go(() => product(decodeURIComponent(m[1])));
    else if (path === '/cart') await go(cartPage);
    else if (path === '/checkout') await go(checkout);
    else if ((m = path.match(/^\/order\/([^/]+)$/))) await go(() => order(decodeURIComponent(m[1])));
    else location.hash = '#/';
  } catch (e) { main.style.opacity = ''; main.innerHTML = `<div class="wrap"><div class="err" role="alert">${esc(e.message)}</div></div>`; }
  document.title = 'Sneo Studio — Loud Tees';
}
main.style.transition = 'opacity .18s';
addEventListener('hashchange', () => { if (drawer.classList.contains('open')) closeDrawer(); route(); });
saveCart();
route();
})();
