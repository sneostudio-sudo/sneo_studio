# Sneo Studio contract (stack: Node 24, node:http + @libsql/client [Turso on Vercel, local SQLite file elsewhere] + @vercel/blob for uploads on Vercel, vanilla JS SPAs)
On Vercel: server.js is the zero-config entrypoint (exports the handler), BASE="", env TURSO_DATABASE_URL, TURSO_AUTH_TOKEN, BLOB_READ_WRITE_TOKEN (public store), ADMIN_PASSWORD, SESSION_SECRET. Locally/VPS: npm install, then node server.js.
Port 4820, bind 172.17.0.1 (HOST env). BASE=/sneo (env BASE_PATH). Traefik does NOT strip prefix: server serves everything under /sneo.
Static: /sneo/ -> public/index.html (storefront, hash routing #/ #/shop #/p/:slug #/cart #/checkout #/order/:number)
        /sneo/admin/ -> public/admin/index.html ; /sneo/uploads/* -> uploads/ ; /sneo/s/* -> public/*
Frontends must use RELATIVE-to-BASE URLs: read `const BASE = location.pathname.startsWith('/sneo') ? '/sneo' : ''` and call BASE+'/api/...'. Assets via BASE+'/s/app.css' etc (storefront files: public/app.css, public/app.js; admin: public/admin/admin.css, admin.js). index.html may use <base>-free absolute paths with /sneo/s/...
Money = integer rupees. JSON everywhere. Errors {error:"msg"} w/ status.
PUBLIC API
GET /api/products?category=&size=&color=&q= -> [{id,slug,name,category,price,compareAt,description,tag,images:[url],colors:[str],sizes:[str],inStock:bool}]
GET /api/products/:slug -> same + variants:[{id,size,color,stock}]   (colors have hex in colorHex:{Black:"#111"})
GET /api/meta -> {categories:[],sizes:[],colors:[{name,hex}]}
POST /api/cart/quote {items:[{variantId,qty}]} -> {items:[{variantId,qty,productId,slug,name,size,color,price,image,stock}],subtotal,shipping,total}  (free ship >=1499 else 99)
POST /api/orders {name,email,phone,address,city,pincode,items:[{variantId,qty}]} -> {number,total,status}  (validates stock, decrements atomically in a txn, payment via payment.js stub charge() returning {ok,ref}; easy to swap for Razorpay)
GET /api/orders/:number -> order with items (number is unguessable-ish e.g. SNEO-XXXXXX random)
POST /api/notify {variantId,email} -> {ok:true} (only if stock==0; dedupe per variant+email)
ADMIN API (cookie session `sneo_admin`, HttpOnly, SameSite=Lax; password from .env ADMIN_PASSWORD; constant-time compare; rate-limit login)
POST /api/admin/login {password} / POST /api/admin/logout / GET /api/admin/me
GET /api/admin/stats -> {revenue,ordersToday,ordersTotal,pendingOrders,lowStock:[{variantId,product,size,color,stock}],outOfStock:n,waitlistTotal,salesByDay:[{day,revenue}] (last 14d),topProducts:[{name,units}]}
GET /api/admin/products -> all products incl variants+totalStock ; POST /api/admin/products ; GET/PUT/DELETE /api/admin/products/:id
  body {name,slug?,category,price,compareAt,description,tag,images:[url],active:bool,variants:[{id?,size,color,colorHex?,stock}]} (PUT replaces variant set: update by id, insert new, delete missing unless referenced by orders -> set stock 0)
POST /api/admin/upload?name=foo.png (raw body, png/jpg/webp/svg, <=5MB) -> {url}
PATCH /api/admin/variants/:id {stock} -> {ok,stock,waitlist:n} (low-stock threshold 5)
GET /api/admin/orders?status= ; GET /api/admin/orders/:id ; PATCH /api/admin/orders/:id {status: placed|paid|packed|shipped|delivered|cancelled} (cancel restocks)
GET /api/admin/waitlist -> [{variantId,productId,product,size,color,stock,count,emails:[{email,createdAt,notifiedAt}]}]
POST /api/admin/notify/:variantId -> {sent:n} (needs stock>0; emails go through mailer.js which writes to outbox table + logs; SMTP optional later)
Categories: Oversized, Graphic, Basics, Crop, Polo. Sizes S M L XL XXL. ~10 seed tees, seed art = generated SVG files in uploads/ (bold tee shapes/graphics, no external fetch), some variants stock 0 or low.
Brand: Sneo Studio. Look: acid lime #C6FF00, hot pink #FF2E93, electric blue #2B3CFF, black, off-white #F4F1EA; chunky heavy display font (system fallback: Impact/'Arial Black', no CDN), marquee ticker, sticker badges, hard shadows (neo-brutalism), hover wiggles, mobile-first.
