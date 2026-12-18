(function () {
  var BASE = location.pathname.startsWith('/sneo') ? '/sneo' : '';
  var app = document.getElementById('app');
  var CATS = ['Oversized', 'Graphic', 'Basics', 'Crop', 'Polo'];
  var STATUSES = ['placed', 'paid', 'packed', 'shipped', 'delivered', 'cancelled'];

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function inr(n) { return '₹' + Number(n || 0).toLocaleString('en-IN'); }
  function $(s, r) { return (r || document).querySelector(s); }
  function toast(m) { var t = document.createElement('div'); t.className = 'toast'; t.textContent = m; document.body.appendChild(t); setTimeout(function () { t.remove(); }, 2500); }

  async function api(path, opts) {
    opts = opts || {};
    var h = opts.headers || {};
    if (opts.json !== undefined) { opts.body = JSON.stringify(opts.json); h['Content-Type'] = 'application/json'; }
    opts.headers = h; opts.credentials = 'same-origin';
    var r = await fetch(BASE + '/api/admin' + path, opts);
    var d = null; try { d = await r.json(); } catch (e) {}
    if (r.status === 401) { showLogin(); throw new Error('unauthorized'); }
    if (!r.ok) throw new Error((d && d.error) || 'Request failed (' + r.status + ')');
    return d;
  }
  function fail(e) { if (e.message !== 'unauthorized') toast('Error: ' + e.message); }

  // ---------- login ----------
  function showLogin(msg) {
    app.innerHTML = '<div class="login card"><div class="brand" style="color:var(--ink);font-size:30px">Sneo Studio</div><p class="muted">Admin</p>' +
      '<form id="lf"><label>Password</label><input type="password" id="pw" style="width:100%" autofocus required>' +
      '<p><button class="pink" style="width:100%">Log in</button></p></form>' + (msg ? '<div class="err">' + esc(msg) + '</div>' : '') + '</div>';
    $('#lf').onsubmit = async function (e) {
      e.preventDefault();
      try {
        var r = await fetch(BASE + '/api/admin/login', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: $('#pw').value }) });
        var d = await r.json().catch(function () { return {}; });
        if (!r.ok) return showLogin(d.error || 'Login failed');
        route();
      } catch (er) { showLogin('Network error'); }
    };
  }

  // ---------- shell ----------
  var NAV = [['dashboard', 'Dashboard'], ['products', 'Products'], ['orders', 'Orders'], ['waitlist', 'Waitlist']];
  function shell(active, html) {
    app.innerHTML = '<div class="shell"><nav><span class="brand">Sneo</span>' +
      NAV.map(function (n) { return '<a href="#/' + n[0] + '" class="' + (n[0] === active ? 'on' : '') + '">' + n[1] + '</a>'; }).join('') +
      '<button class="ghost" id="lo">Log out</button></nav><main>' + html + '</main></div>';
    $('#lo').onclick = async function () { try { await fetch(BASE + '/api/admin/logout', { method: 'POST', credentials: 'same-origin' }); } catch (e) {} showLogin(); };
    return $('main');
  }

  // ---------- dashboard ----------
  async function dashboard() {
    var s = await api('/stats');
    var days = s.salesByDay || [], max = Math.max.apply(null, days.map(function (d) { return d.revenue; }).concat([1]));
    var stats = [['Revenue', inr(s.revenue)], ['Orders today', s.ordersToday], ['Total orders', s.ordersTotal], ['Pending', s.pendingOrders], ['Out of stock', s.outOfStock], ['Waitlist', s.waitlistTotal]];
    var m = shell('dashboard', '<h1>Dashboard</h1><div class="grid">' +
      stats.map(function (x) { return '<div class="stat"><span>' + x[0] + '</span><b>' + esc(x[1]) + '</b></div>'; }).join('') + '</div>' +
      '<div class="card"><h2>Sales, last 14 days</h2><div class="bars">' +
      days.map(function (d) { return '<div style="height:' + Math.round(d.revenue / max * 100) + '%" data-t="' + esc(d.day) + ': ' + inr(d.revenue) + '"></div>'; }).join('') +
      '</div><div class="xl">' + days.map(function (d) { return '<span>' + esc(String(d.day).slice(-2)) + '</span>'; }).join('') + '</div></div>' +
      '<div class="cols"><div class="card"><h2>Top products</h2>' +
      ((s.topProducts || []).length ? '<table>' + s.topProducts.map(function (p) { return '<tr><td>' + esc(p.name) + '</td><td><span class="tag blue">' + p.units + ' sold</span></td></tr>'; }).join('') + '</table>' : '<p class="muted">No sales yet.</p>') + '</div>' +
      '<div class="card"><h2>Low stock</h2>' +
      ((s.lowStock || []).length ? '<table>' + s.lowStock.slice(0, 12).map(function (v) { return '<tr><td>' + esc(v.product) + '<br><span class="muted">' + esc(v.size) + ' / ' + esc(v.color) + '</span></td><td>' + stockTag(v.stock) + '</td></tr>'; }).join('') + '</table>' : '<p class="muted">All good.</p>') + '</div></div>');
  }
  function stockTag(n) { return n <= 0 ? '<span class="tag out">Out</span>' : n <= 5 ? '<span class="tag low">Low: ' + n + '</span>' : '<span class="tag ok">' + n + '</span>'; }

  // ---------- products ----------
  async function products() {
    var list = await api('/products');
    shell('products', '<div class="spread"><h1>Products</h1><a class="btn pink" href="#/products/new">+ Add product</a></div><div class="card table-wrap"><table><tr><th></th><th>Name</th><th>Category</th><th>Price</th><th>Variants / stock</th><th></th></tr>' +
      list.map(function (p) {
        var img = (p.images || [])[0];
        return '<tr><td>' + (img ? '<img class="thumb" src="' + esc(img) + '" alt="">' : '') + '</td><td><b>' + esc(p.name) + '</b>' + (p.active === false ? ' <span class="tag">Hidden</span>' : '') + '</td><td>' + esc(p.category) + '</td><td>' + inr(p.price) + '</td><td><div class="vgrid">' +
          (p.variants || []).map(function (v) {
            return '<div class="row" style="margin-bottom:3px"><span class="tag">' + esc(v.size) + ' ' + esc(v.color) + '</span><input class="qs" type="number" min="0" value="' + v.stock + '" data-vid="' + v.id + '"> <span data-flag>' + stockTag(v.stock) + '</span></div>';
          }).join('') + '</div><span class="muted">Total ' + (p.totalStock != null ? p.totalStock : '') + '</span></td>' +
          '<td><a class="btn ghost" href="#/products/' + p.id + '">Edit</a></td></tr>';
      }).join('') + '</table></div>');
    document.querySelectorAll('input[data-vid]').forEach(function (inp) {
      inp.onchange = async function () {
        try {
          var r = await api('/variants/' + inp.dataset.vid, { method: 'PATCH', json: { stock: Math.max(0, parseInt(inp.value, 10) || 0) } });
          inp.value = r.stock; inp.parentNode.querySelector('[data-flag]').innerHTML = stockTag(r.stock);
          toast('Stock saved' + (r.waitlist ? ' (' + r.waitlist + ' on waitlist)' : ''));
        } catch (e) { fail(e); }
      };
    });
  }

  async function productForm(id) {
    var p = id === 'new' ? { name: '', category: CATS[0], price: 0, compareAt: 0, description: '', tag: '', images: [], active: true, variants: [] } : await api('/products/' + id);
    p.images = p.images || []; p.variants = p.variants || [];
    var m = shell('products', '<div class="spread"><h1>' + (id === 'new' ? 'New product' : 'Edit product') + '</h1><a class="btn ghost" href="#/products">Back</a></div><form id="pf" class="card"></form>');
    var f = $('#pf');
    function draw() {
      f.innerHTML = '<div class="form2"><div><label>Name</label><input name="name" required style="width:100%" value="' + esc(p.name) + '"></div>' +
        '<div><label>Slug (optional)</label><input name="slug" style="width:100%" value="' + esc(p.slug || '') + '"></div>' +
        '<div><label>Category</label><select name="category" style="width:100%">' + CATS.map(function (c) { return '<option' + (c === p.category ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select></div>' +
        '<div><label>Tag badge</label><input name="tag" style="width:100%" value="' + esc(p.tag || '') + '" placeholder="NEW, HOT..."></div>' +
        '<div><label>Price (₹)</label><input name="price" type="number" min="0" style="width:100%" value="' + (p.price || 0) + '"></div>' +
        '<div><label>Compare-at (₹)</label><input name="compareAt" type="number" min="0" style="width:100%" value="' + (p.compareAt || 0) + '"></div></div>' +
        '<label>Description</label><textarea name="description" rows="3" style="width:100%">' + esc(p.description) + '</textarea>' +
        '<label><input type="checkbox" name="active"' + (p.active !== false ? ' checked' : '') + '> Active (visible in shop)</label>' +
        '<h2 style="margin-top:16px">Images</h2><div class="imgs">' + p.images.map(function (u, i) { return '<div><img src="' + esc(u) + '" alt=""><button type="button" class="pink" data-rmimg="' + i + '">x</button></div>'; }).join('') + '</div>' +
        '<div class="row" style="margin-top:8px"><input type="file" id="up" accept="image/png,image/jpeg,image/webp,image/svg+xml" multiple><input id="urlin" placeholder="or paste image URL" style="flex:1;min-width:160px"><button type="button" class="ghost" id="addurl">Add URL</button></div>' +
        '<h2 style="margin-top:16px">Variants</h2><div id="vs">' + p.variants.map(vrow).join('') + '</div><button type="button" class="ghost" id="addv">+ Variant</button>' +
        '<div class="row" style="margin-top:18px"><button class="pink">Save</button>' + (id !== 'new' ? '<button type="button" id="del" class="ghost">Delete product</button>' : '') + '</div>';
      wire();
    }
    function vrow(v, i) {
      return '<div class="vrow" data-i="' + i + '"><input placeholder="Size" data-k="size" value="' + esc(v.size) + '"><input placeholder="Color" data-k="color" value="' + esc(v.color) + '">' +
        '<input type="color" data-k="colorHex" value="' + esc(/^#[0-9a-f]{6}$/i.test(v.colorHex || '') ? v.colorHex : '#111111') + '"><input type="number" min="0" data-k="stock" value="' + (v.stock || 0) + '">' +
        '<span class="tags">' + stockTag(v.stock || 0) + '</span><button type="button" class="ghost" data-rmv="' + i + '">x</button></div>';
    }
    function sync() { // pull DOM -> p
      var fd = new FormData(f);
      ['name', 'slug', 'category', 'tag', 'description'].forEach(function (k) { p[k] = fd.get(k) || ''; });
      p.price = parseInt(fd.get('price'), 10) || 0; p.compareAt = parseInt(fd.get('compareAt'), 10) || 0; p.active = f.active.checked;
      f.querySelectorAll('.vrow').forEach(function (r) {
        var v = p.variants[r.dataset.i];
        r.querySelectorAll('[data-k]').forEach(function (inp) { v[inp.dataset.k] = inp.dataset.k === 'stock' ? Math.max(0, parseInt(inp.value, 10) || 0) : inp.value.trim(); });
      });
    }
    function wire() {
      f.querySelectorAll('[data-rmimg]').forEach(function (b) { b.onclick = function () { sync(); p.images.splice(b.dataset.rmimg, 1); draw(); }; });
      f.querySelectorAll('[data-rmv]').forEach(function (b) { b.onclick = function () { sync(); p.variants.splice(b.dataset.rmv, 1); draw(); }; });
      $('#addv').onclick = function () { sync(); p.variants.push({ size: 'M', color: '', colorHex: '#111111', stock: 0 }); draw(); };
      $('#addurl').onclick = function () { var u = $('#urlin').value.trim(); if (!u) return; sync(); p.images.push(u); draw(); };
      $('#up').onchange = async function (e) {
        sync();
        for (var file of e.target.files) {
          try {
            var r = await fetch(BASE + '/api/admin/upload?name=' + encodeURIComponent(file.name), { method: 'POST', credentials: 'same-origin', body: file });
            var d = await r.json(); if (!r.ok) throw new Error(d.error || 'Upload failed');
            p.images.push(d.url);
          } catch (er) { toast('Upload: ' + er.message); }
        }
        draw();
      };
      f.querySelectorAll('.vrow [data-k=stock]').forEach(function (inp) { inp.oninput = function () { inp.parentNode.querySelector('.tags').innerHTML = stockTag(parseInt(inp.value, 10) || 0); }; });
      var del = $('#del'); if (del) del.onclick = async function () {
        if (!confirm('Delete "' + p.name + '"? This cannot be undone.')) return;
        try { await api('/products/' + id, { method: 'DELETE' }); location.hash = '#/products'; } catch (e) { fail(e); }
      };
    }
    f.onsubmit = async function (e) {
      e.preventDefault(); sync();
      var body = { name: p.name, slug: p.slug || undefined, category: p.category, price: p.price, compareAt: p.compareAt, description: p.description, tag: p.tag, images: p.images, active: p.active,
        variants: p.variants.filter(function (v) { return v.size && v.color; }).map(function (v) { return { id: v.id, size: v.size, color: v.color, colorHex: v.colorHex, stock: v.stock }; }) };
      try {
        if (id === 'new') await api('/products', { method: 'POST', json: body }); else await api('/products/' + id, { method: 'PUT', json: body });
        toast('Saved'); location.hash = '#/products';
      } catch (er) { fail(er); }
    };
    draw();
  }

  // ---------- orders ----------
  function statusSel(cur) { return '<select data-st>' + STATUSES.map(function (s) { return '<option' + (s === cur ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select>'; }
  async function orders(filter) {
    var list = await api('/orders' + (filter ? '?status=' + encodeURIComponent(filter) : ''));
    shell('orders', '<div class="spread"><h1>Orders</h1><div class="row"><label style="margin:0">Status</label><select id="fs"><option value="">All</option>' +
      STATUSES.map(function (s) { return '<option' + (s === filter ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select></div></div>' +
      '<div class="card table-wrap">' + (list.length ? '<table><tr><th>Order</th><th>Customer</th><th>Total</th><th>Status</th><th>Date</th></tr>' + list.map(function (o) {
        return '<tr><td><a href="#/orders/' + o.id + '"><b>' + esc(o.number) + '</b></a></td><td>' + esc(o.name) + '</td><td>' + inr(o.total) + '</td><td><span class="tag ' + (o.status === 'cancelled' ? 'out' : o.status === 'delivered' ? 'ok' : '') + '">' + esc(o.status) + '</span></td><td>' + esc(String(o.createdAt || '').slice(0, 16).replace('T', ' ')) + '</td></tr>';
      }).join('') + '</table>' : '<p class="muted">No orders.</p>') + '</div>');
    $('#fs').onchange = function () { location.hash = '#/orders' + (this.value ? '?status=' + this.value : ''); };
  }
  async function orderDetail(id) {
    var o = await api('/orders/' + id);
    shell('orders', '<div class="spread"><h1>' + esc(o.number) + '</h1><a class="btn ghost" href="#/orders">Back</a></div><div class="cols"><div class="card"><h2>Customer</h2>' +
      '<p><b>' + esc(o.name) + '</b><br>' + esc(o.email) + '<br>' + esc(o.phone) + '<br>' + esc(o.address) + ', ' + esc(o.city) + ' ' + esc(o.pincode) + '</p></div>' +
      '<div class="card"><h2>Status</h2><div class="row">' + statusSel(o.status) + '<button id="sv">Update</button></div><p class="muted">Cancelling restocks items.</p></div></div>' +
      '<div class="card table-wrap"><h2>Items</h2><table><tr><th>Product</th><th>Variant</th><th>Qty</th><th>Price</th></tr>' + (o.items || []).map(function (i) {
        return '<tr><td>' + esc(i.name) + '</td><td>' + esc(i.size) + ' / ' + esc(i.color) + '</td><td>' + i.qty + '</td><td>' + inr(i.price) + '</td></tr>';
      }).join('') + '</table><p>Shipping ' + inr(o.shipping) + ' &middot; <b>Total ' + inr(o.total) + '</b></p></div>');
    $('#sv').onclick = async function () {
      var st = $('[data-st]').value;
      if (st === 'cancelled' && !confirm('Cancel order and restock?')) return;
      try { await api('/orders/' + id, { method: 'PATCH', json: { status: st } }); toast('Status: ' + st); orderDetail(id); } catch (e) { fail(e); }
    };
  }

  // ---------- waitlist ----------
  async function waitlist() {
    var list = await api('/waitlist');
    shell('waitlist', '<h1>Waitlist</h1>' + (list.length ? list.map(function (w) {
      return '<div class="card"><div class="spread"><div><h2 style="margin:0">' + esc(w.product) + '</h2><span class="tag">' + esc(w.size) + ' / ' + esc(w.color) + '</span> ' + stockTag(w.stock) + ' <span class="tag blue">' + w.count + ' waiting</span></div>' +
        '<div class="row"><button class="pink" data-n="' + w.variantId + '"' + (w.stock > 0 ? '' : ' disabled title="Restock first"') + '>Notify now</button><span class="muted" data-r></span></div></div>' +
        '<table>' + (w.emails || []).map(function (e) { return '<tr><td>' + esc(e.email) + '</td><td class="muted">' + esc(String(e.createdAt || '').slice(0, 10)) + '</td><td>' + (e.notifiedAt ? '<span class="tag ok">Notified</span>' : '<span class="tag">Pending</span>') + '</td></tr>'; }).join('') + '</table></div>';
    }).join('') : '<div class="card"><p class="muted">Nobody waiting.</p></div>'));
    document.querySelectorAll('[data-n]').forEach(function (b) {
      b.onclick = async function () {
        b.disabled = true;
        try { var r = await api('/notify/' + b.dataset.n, { method: 'POST' }); b.parentNode.querySelector('[data-r]').textContent = 'Sent: ' + r.sent; toast('Sent ' + r.sent + ' email(s)'); } catch (e) { fail(e); b.disabled = false; }
      };
    });
  }

  // ---------- router ----------
  async function route() {
    var h = location.hash.replace(/^#\/?/, '') || 'dashboard';
    var q = h.split('?'), parts = q[0].split('/'), qs = new URLSearchParams(q[1] || '');
    try {
      await api('/me');
      if (parts[0] === 'products') return parts[1] ? await productForm(parts[1]) : await products();
      if (parts[0] === 'orders') return parts[1] ? await orderDetail(parts[1]) : await orders(qs.get('status') || '');
      if (parts[0] === 'waitlist') return await waitlist();
      return await dashboard();
    } catch (e) { if (e.message !== 'unauthorized') { app.innerHTML = '<main><div class="err">' + esc(e.message) + '</div></main>'; } }
  }
  window.addEventListener('hashchange', route);
  route();
})();
