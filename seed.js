// Idempotent: skips if products exist. Generates SVG tee art into uploads/.
const fs = require('node:fs');
const path = require('node:path');
const UP = path.join(__dirname, 'uploads');

const BG = ['#C6FF00', '#FF2E93', '#2B3CFF', '#F4F1EA'];
const TEE = 'M120 40 L170 20 Q200 50 230 20 L280 40 L350 100 L310 150 L280 130 L280 360 L120 360 L120 130 L90 150 L50 100 Z';
function art(i, name, shirt, word, kind) {
  const bg = BG[i % 4], ink = shirt === '#111111' || shirt === '#2B3CFF' ? '#F4F1EA' : '#111111';
  const accent = ['#FF2E93', '#C6FF00', '#2B3CFF'][i % 3];
  const crop = kind === 'Crop' ? 'transform="translate(0,-60) scale(1,.8)"' : '';
  const g = [
    `<circle cx="200" cy="230" r="55" fill="${accent}" stroke="${ink}" stroke-width="6"/><path d="M175 215 L225 215 M185 250 Q200 270 215 250" stroke="${ink}" stroke-width="8" fill="none" stroke-linecap="round"/>`,
    `<polygon points="200,170 218,215 266,215 228,243 242,290 200,262 158,290 172,243 134,215 182,215" fill="${accent}" stroke="${ink}" stroke-width="6"/>`,
    `<rect x="150" y="180" width="100" height="100" fill="${accent}" stroke="${ink}" stroke-width="6" transform="rotate(-8 200 230)"/>`,
  ][i % 3];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><rect width="400" height="400" fill="${bg}"/><rect x="14" y="14" width="372" height="372" fill="none" stroke="#111" stroke-width="6"/>
<g transform="translate(8,8)" opacity="1"><path d="${TEE}" fill="#111"/></g><g ${crop}><path d="${TEE}" fill="${shirt}" stroke="#111" stroke-width="6" stroke-linejoin="round"/>${g}
<text x="200" y="320" font-family="Impact,'Arial Black',sans-serif" font-size="34" text-anchor="middle" fill="${ink}">${word}</text></g>
<text x="30" y="52" font-family="Impact,'Arial Black',sans-serif" font-size="22" fill="#111">SNEO STUDIO</text></svg>`;
}

const COL = { Black: '#111111', White: '#F4F1EA', Lime: '#C6FF00', Pink: '#FF2E93', Blue: '#2B3CFF' };
const SIZES = ['S', 'M', 'L', 'XL', 'XXL'];
// [name, category, price, compareAt, tag, colors, word, desc]
const P = [
  ['Loud Mouth Oversized', 'Oversized', 1299, 1799, 'BESTSELLER', ['Black', 'Lime'], 'LOUD', 'Drop-shoulder 240gsm heavy cotton. Say it louder.'],
  ['Acid Smile Tee', 'Graphic', 999, 1299, 'NEW', ['White', 'Pink', 'Blue'], 'SMILE', 'Screen-printed acid smiley. Soft combed cotton.'],
  ['Hot Pink Crop', 'Crop', 799, 0, 'HOT', ['Pink', 'Black'], 'CROP', 'Boxy cropped fit, raw hem, zero apologies.'],
  ['Electric Polo', 'Polo', 1499, 1999, '', ['Blue', 'Black', 'White'], 'POLO', 'Pique polo with chunky collar. Office-proof, barely.'],
  ['Basic But Better', 'Basics', 599, 799, '', ['Black', 'White', 'Lime'], 'BASIC', 'The everyday tee. 180gsm, pre-shrunk.'],
  ['Star Power Graphic', 'Graphic', 1099, 0, 'LIMITED', ['Black', 'Pink'], 'STAR', 'Bold star print, cracked-ink finish.'],
  ['Block Party Oversized', 'Oversized', 1399, 1699, '', ['Lime', 'White'], 'BLOCK', 'Oversized silhouette, extra long sleeves.'],
  ['Lime Time Basic', 'Basics', 649, 0, 'NEW', ['Lime', 'Black'], 'LIME', 'Neon basic. Glows under any light, legally.'],
  ['Sneo Sport Polo', 'Polo', 1599, 0, '', ['Black', 'Blue'], 'SPORT', 'Breathable pique, embroidered chest logo.'],
  ['Midnight Crop', 'Crop', 849, 999, 'LIMITED', ['Black', 'Blue'], 'NIGHT', 'Night-shift crop tee, soft rib neck.'],
];

async function seed() {
  const { tx } = require('./db');
  await tx(async (q) => {
    if ((await q('SELECT COUNT(*) c FROM products').get()).c > 0) return console.log('seed: already seeded');
    const iP = q('INSERT INTO products(slug,name,category,price,compare_at,description,tag,images) VALUES(?,?,?,?,?,?,?,?)');
    const iV = q('INSERT INTO variants(product_id,size,color,color_hex,stock) VALUES(?,?,?,?,?)');
    for (const [i, [name, cat, price, cmp, tag, cols, word, desc]] of P.entries()) {
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const imgs = cols.map((c, j) => {
        const f = path.join(UP, `${slug}-${c.toLowerCase()}.svg`);
        if (!fs.existsSync(f)) fs.writeFileSync(f, art(i + j, name, COL[c], word, cat)); // art ships in repo; read-only FS on Vercel
        return '/uploads/' + path.basename(f);
      });
      const pid = (await iP.run(slug, name, cat, price, cmp || null, desc, tag, JSON.stringify(imgs))).lastInsertRowid;
      for (const [j, c] of cols.entries()) for (const [k, s] of SIZES.entries()) {
        let stock = 3 + ((i * 7 + j * 5 + k * 3) % 18);
        if (i === 2 && j === 0 && k > 2) stock = 0;          // Hot Pink Crop pink L+ out
        if (i === 5 && j === 1) stock = k === 0 ? 2 : 0;     // Star Power pink: sold out mostly
        if (i === 0 && k === 4) stock = j ? 0 : 3;           // Loud Mouth XXL
        if (i === 8 && k === 1) stock = 1;                   // low
        if (i === 9) stock = k % 2 ? 4 : stock;              // low-ish
        await iV.run(pid, s, c, COL[c], stock);
      }
    }
    console.log('seed: done');
  });
}
module.exports = { seed };
if (require.main === module) require('./db').init().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });

// Catalogue v2 (POPSHOT, 2026-12-19): hide old demo tees, list the 4 sweatshirts. Runs once.
const V2 = [
  ['Deep Water Sweatshirt', 'sneo-fish-sweat.jpg', 'Bold fish silhouette on raw white brush strokes. Heavy cotton crew, relaxed fit.'],
  ['Many Faces Sweatshirt', 'sneo-faces-sweat.jpg', 'Hand-drawn line-art faces in burnt gold. Heavy cotton crew, relaxed fit.'],
  ['Gold Face Sweatshirt', 'sneo-joker-sweat.jpg', 'Gold stencil face print up front. Heavy cotton crew, relaxed fit.'],
  ['Gold Dust Silhouette Sweatshirt', 'sneo-batman-sweat.jpg', 'Lone silhouette in a cloud of gold dust. Heavy cotton crew, relaxed fit.'],
];
async function catalogV2() {
  const { tx } = require('./db');
  await tx(async (q) => {
    if (await q("SELECT 1 FROM products WHERE slug='deep-water-sweatshirt'").get()) return;
    await q('UPDATE products SET active=0').run();
    const iP = q('INSERT INTO products(slug,name,category,price,compare_at,description,tag,images) VALUES(?,?,?,?,?,?,?,?)');
    const iV = q('INSERT INTO variants(product_id,size,color,color_hex,stock) VALUES(?,?,?,?,?)');
    for (const [name, img, desc] of V2) {
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const pid = (await iP.run(slug, name, 'Graphic', 899, null, desc, 'NEW', JSON.stringify(['/uploads/' + img]))).lastInsertRowid;
      for (const s of ['S', 'M', 'L', 'XL']) await iV.run(pid, s, 'Black', '#111111', 2);
    }
    console.log('seed: catalog v2 done');
  });
}
module.exports.catalogV2 = catalogV2;
