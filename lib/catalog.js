import { many, one } from './db.js';
import groups from './sync/groups.js';

const HOME_MAX = Number(process.env.HOME_MAX_PRICE || 200000);
const OUT_MAX = Number(process.env.CATEGORY_OUT_OF_STOCK_MAX || 300);
const row = (r) => ({ id: r.id, sku: r.sku, name: r.name, price: Number(r.price), inStock: r.in_stock, group: r.group_slug, slug: r.slug, thumb: r.thumb, label: r.price_label });
const COLS = 'id, sku, name, price, in_stock, group_slug, slug, thumb, price_label';

// Vitrin düğmelerinin sırası: yedek parça ve aksesuar en sonda.
export const groupLabels = Object.fromEntries([...groups.filter((g) => !['yedek-parca', 'aksesuar'].includes(g.slug)), ...groups.filter((g) => g.slug === 'aksesuar')].map((g) => [g.slug, g.name]));

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/** Ana sayfa: stokta, fiyat sınırının altında, yedek parça olmayan ürünler; her açılışta karışık sırada. */
export async function homeProducts() {
  const rows = await many(`SELECT ${COLS} FROM products WHERE in_stock AND price > 0 AND price < $1 AND group_slug <> 'yedek-parca'`, [HOME_MAX]);
  return shuffle(rows.map(row));
}

/** Kategori sayfası: o kategorinin stoktaki tüm ürünleri (200.000 TL üzeri dahil), ardından stokta olmayanlar. */
export async function categoryPage(slug) {
  const category = await one('SELECT slug, name, description_html FROM categories WHERE slug = $1', [slug]);
  if (!category) return null;
  // Stokta olmayanlardan en fazla OUT_MAX tanesi gösterilir; binlerce ürünlü kategoriler sayfayı ağırlaştırmasın.
  const rows = await many(
    `(SELECT ${COLS} FROM products WHERE group_slug = $1 AND price > 0 AND in_stock ORDER BY price DESC)
     UNION ALL
     (SELECT ${COLS} FROM products WHERE group_slug = $1 AND price > 0 AND NOT in_stock ORDER BY synced_at DESC, price DESC LIMIT $2)`,
    [slug, OUT_MAX]
  );
  return { category, rows: rows.map(row) };
}

export const productBySlug = (slug) => one('SELECT * FROM products WHERE slug = $1', [slug]);
export const relatedProducts = async (p) => (await many(`SELECT ${COLS} FROM products WHERE group_slug = $1 AND id <> $2 AND in_stock ORDER BY abs(price - $3) LIMIT 4`, [p.group_slug, p.id, p.price])).map(row);
export const lastSyncTime = async () => (await one('SELECT finished_at FROM sync_runs WHERE finished_at IS NOT NULL AND ok ORDER BY id DESC LIMIT 1'))?.finished_at ?? null;
