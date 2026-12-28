// Google feed görsel raporu (salt okur): feed'deki ürünleri ana görselinin boyutuna göre gruplar (≥500 / 250–499 / <250 / inmemiş /
// ölçülmemiş / dış adres / public dosya) ve 500 × 500 px kuralının (lib/feed-image-rule.js) sonucunu sayar. Veritabanındaki
// image_cache.width/height kullanılır; kaynak sitelere istek atılmaz, veritabanına yazılmaz (yalnız SELECT). Çıktı JSON.
// Kullanım: DATABASE_URL=... node scripts/feed-gorsel-rapor.mjs [--ornek N] (--ornek: her gruptan en çok N ürün kodu da yazılır).
import { pool, many } from '../lib/db.js';
import { FEED_WHERE, FEED_COLS, baseUrl, productImageList } from '../lib/merchant-feed.js';
import { storedDims } from '../lib/image-cache.js';
import { emptyReport, addToReport, imageIdsOf, mainGroup } from '../lib/feed-image-report.js';

const i = process.argv.indexOf('--ornek');
const sample = i > 0 ? Math.max(0, Number(process.argv[i + 1]) || 0) : 0;
const base = baseUrl();
const rep = emptyReport();
const ornek = {};
let last = null;
for (;;) {
  const rows = await many(`SELECT ${FEED_COLS}, created_at FROM products WHERE ${FEED_WHERE} AND ($1::uuid IS NULL OR id > $1::uuid) ORDER BY id LIMIT 500`, [last]);
  if (!rows.length) break;
  const dims = await storedDims(imageIdsOf(rows, base), { fill: false });
  addToReport(rep, rows, dims, { base });
  if (sample) {
    for (const r of rows) {
      const l = productImageList(r, base);
      if (!l.length) continue;
      const g = mainGroup(l[0].raw, dims);
      ornek[g] ||= [];
      if (ornek[g].length < sample) ornek[g].push(r.sku);
    }
  }
  last = rows[rows.length - 1].id;
  if (rows.length < 500) break;
}
console.log(JSON.stringify({ tarih: new Date().toISOString(), ...rep, ...(sample ? { ornek } : {}) }, null, 2));
await pool().end();
