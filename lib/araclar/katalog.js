// Hesaplama araçlarının önerdiği ürünler: stokta, fiyatlı, satışta olan ve teknik değerleri ürün adından / açıklamasından okunabilen
// ürünler (lib/araclar/urun.js). Her araç için tek sorgu, 10 dakika süreç içinde saklanır (ürün sayfası ve araç sayfaları aynı listeyi
// kullanır); açıklamanın yalnız ilk 8.000 karakteri okunur.
import { many } from '../db.js';
import { memoize } from '../memo.js';
import { PHOTO_READY_SQL } from '../photo-ready.js';
import { isAutoPart } from '../shipping.js';
import { TOOL_SCOPES, toolFor, specsFor, suggestable, sade } from './urun.js';
import { TOOL_KEYS } from './tools.js';
import groups from '../sync/groups.js';

const GROUP_NAMES = Object.fromEntries(groups.map((g) => [g.slug, g.name]));

const LIMIT = 400;

/** Kart satırı (components/Vitrin.js Card ile aynı alanlar) + gl (kategori adı) + spec. */
export const toolRow = (r, spec) => ({
  id: r.id,
  sku: r.sku,
  name: r.name,
  price: Number(r.price),
  inStock: true,
  group: r.group_slug,
  slug: r.slug,
  thumb: r.thumb,
  label: r.price_label,
  auto: isAutoPart(r),
  rc: Number(r.review_count) || 0,
  ra: r.review_avg === null || r.review_avg === undefined ? null : Number(r.review_avg),
  gl: GROUP_NAMES[r.group_slug] || '',
  spec,
});

/** Satırlardan araca uyan ve değerleri okunan ürünler (saf; testlerde kullanılır). */
export function pickToolRows(key, rows) {
  const out = [];
  for (const r of rows) {
    if (toolFor(r) !== key) continue;
    const spec = specsFor(key, r);
    if (suggestable(key, spec)) out.push(toolRow(r, spec));
  }
  // Aynı ürün farklı kaynaktan iki kez listelenmişse (ad aynı) yalnız ucuzu önerilir.
  const seen = new Set();
  return out.sort((a, b) => a.price - b.price).filter((r) => {
    const k = sade(r.name).replace(/[^a-z0-9]+/g, '');
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

const SCOPE_SQL = `EXISTS (SELECT 1 FROM unnest($1::text[], $2::text[]) AS x(g, s) WHERE x.g = group_slug AND (x.s = '' OR x.s = subgroup))
        AND in_stock AND NOT pending AND NOT quote_only AND price > 0 AND ${PHOTO_READY_SQL()}`;
// İki adım: (1) kapsamdaki satışta ürünlerin yalnız adı ve kategorisi okunur (hafif, fiyat sırasıyla kesilmez: katalog büyüyünce
// pahalı ürünler düşmesin), adına göre araca uyanlar seçilir; (2) yalnız bunların açıklaması okunur (en çok SCAN_MAX).
const SCAN_MAX = 2000;
export async function loadToolRows(key, query = many) {
  const scope = [TOOL_SCOPES[key].map((x) => x[0]), TOOL_SCOPES[key].map((x) => x[1])];
  const heads = await query(`SELECT id, name, group_slug, subgroup, price FROM products WHERE ${SCOPE_SQL} ORDER BY price, id`, scope);
  // Sınırı aşarsa kesim kararlı: fiyat, sonra kimlik sırasıyla (SQL sırası sorguya güvenmeden JS'te de uygulanır).
  const ids = heads
    .filter((r) => toolFor(r) === key)
    .sort((a, b) => Number(a.price) - Number(b.price) || String(a.id).localeCompare(String(b.id)))
    .map((r) => r.id)
    .slice(0, SCAN_MAX);
  if (!ids.length) return [];
  const rows = await query(
    `SELECT id, sku, slug, name, price, thumb, group_slug, subgroup, review_count, review_avg, price_label, source, attrs,
            left(description_html, 8000) AS d
       FROM products WHERE id = ANY($3::uuid[]) AND ${SCOPE_SQL}`,
    [...scope, ids]
  );
  return pickToolRows(key, rows).slice(0, LIMIT);
}

const load = memoize((key) => loadToolRows(key), { ttlMs: 10 * 60_000, max: TOOL_KEYS.length });

/** Aracın önerebileceği ürünler (fiyata göre artan). Bilinmeyen araçta boş liste. */
export const toolProducts = (key) => (TOOL_KEYS.includes(key) ? load(key) : Promise.resolve([]));
