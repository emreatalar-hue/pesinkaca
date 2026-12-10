import { many, one } from './db.js';
import groups from './sync/groups.js';
import { SUBGROUPS, subgroupName } from './sync/subgroups.js';
import { CATEGORY_RAILS, TOP_RAILS, RAIL_MIN, bestsellerPool, pickRails } from './rails.js';
export { subgroupName };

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

const HOME_LIMIT = Math.max(1, Math.floor(Number(process.env.HOME_LIMIT)) || 240);
// Ana sayfada öne çıkan gruplar ve markalar (sitenin asıl ürün aileleri ve çok aranan markalar).
const CORE_GROUPS = ['su-alti-scooter', 'deniz-motoru', 'sisme-bot', 'su-alti-kamera', 'bahce', 'budama', 'ot-toprak', 'tarim', 'ilaclama', 'hasat', 'guc-urunleri', 'kurutma', 'meyve-pres', 'gida-isleme', 'enerji-sistemleri', 'ceviz-soyma', 'kirma'];
const POPULAR_BRANDS = ['sublue', 'husqvarna', 'goldmoto', 'gardenpro', 'garden pro', 'epropulsion', 'torqeedo', 'dji', 'dalle', 'fenglin', 'tomking', 'suca', 'asiwo', 'x-cape', 'highfield', 'kadmec', 'nutmec', 'apple', 'samsung', 'hp', 'lenovo', 'asus', 'tp-link', 'hikvision'];

// Popülerlik puanı ($2: öne çıkan gruplar, $3: çok aranan markalar); ana sayfa ve vitrinler aynı puanı kullanır.
const SCORE = `((CASE WHEN group_slug = ANY($2) THEN 4 ELSE 0 END)
      + (CASE WHEN lower(coalesce(brand, '')) = ANY($3) THEN 3 ELSE 0 END)
      + (CASE WHEN source <> 'bati' THEN 2 ELSE 0 END)
      + (CASE WHEN rewritten THEN 2 ELSE 0 END)
      + (CASE WHEN jsonb_array_length(images) >= 3 THEN 1 ELSE 0 END)
      + (CASE WHEN price >= 1500 THEN 1 ELSE 0 END))`;

/**
 * Ana sayfa: stokta, fiyat sınırının altında, yedek parça ve aksesuar olmayan tüm ürünler. En popüler HOME_LIMIT tanesi
 * en başta (her açılışta karışık sırada), ardından diğer tüm ürünler gelir; hiçbir ürün ana sayfadan çıkarılmaz.
 * Popülerlik puanı: sitenin asıl ürün aileleri, çok aranan markalar, özgün açıklaması yazılmış ve fotoğraflı ürünler öne çıkar.
 */
export async function homeProducts() {
  const rows = await many(
    `SELECT ${COLS}, ${SCORE} AS score
       FROM products
      WHERE in_stock AND NOT pending AND price > 0 AND price < $1 AND group_slug NOT IN ('yedek-parca', 'aksesuar')
      ORDER BY (thumb IS NULL), score DESC, random()`,
    [HOME_MAX, CORE_GROUPS, POPULAR_BRANDS]
  );
  const list = rows.map(row);
  const rest = list.slice(HOME_LIMIT);
  // Kalanlar da karışık gelir, ancak fotoğraflı ürünler fotoğrafsızların önünde kalır.
  return [...shuffle(list.slice(0, HOME_LIMIT)), ...shuffle(rest.filter((p) => p.thumb)), ...shuffle(rest.filter((p) => !p.thumb))];
}

/**
 * Kategori sayfası: o kategorinin (ya da alt kategorisinin) stoktaki tüm ürünleri (200.000 TL üzeri dahil), ardından stokta olmayanlar.
 * subs: alt kategoriler ve stoktaki ürün sayıları (tanım sırasıyla, "Diğer" en sonda).
 */
export async function categoryPage(slug, sub = null) {
  const category = await one('SELECT slug, name, description_html FROM categories WHERE slug = $1', [slug]);
  if (!category) return null;
  const counts = await many('SELECT subgroup, count(*)::int AS n FROM products WHERE group_slug = $1 AND price > 0 AND in_stock AND NOT pending GROUP BY subgroup', [slug]);
  const n = new Map(counts.map((c) => [c.subgroup, c.n]));
  const defs = [...(SUBGROUPS[slug] || []).map((s) => ({ slug: s.slug, name: s.name })), { slug: 'diger', name: 'Diğer' }];
  const seenSub = new Set();
  const subs = defs.filter((d) => n.get(d.slug) > 0 && !seenSub.has(d.slug) && seenSub.add(d.slug)).map((d) => ({ ...d, n: n.get(d.slug) }));
  if (sub && !defs.some((d) => d.slug === sub)) return null;
  // Stokta olmayanlardan en fazla OUT_MAX tanesi gösterilir; binlerce ürünlü kategoriler sayfayı ağırlaştırmasın.
  const rows = await many(
    `(SELECT ${COLS} FROM products WHERE group_slug = $1 AND ($3::text IS NULL OR subgroup = $3) AND price > 0 AND in_stock AND NOT pending ORDER BY price DESC)
     UNION ALL
     (SELECT ${COLS} FROM products WHERE group_slug = $1 AND ($3::text IS NULL OR subgroup = $3) AND price > 0 AND NOT in_stock AND NOT pending ORDER BY synced_at DESC, price DESC LIMIT $2)`,
    [slug, OUT_MAX, sub]
  );
  return { category, subs, sub: sub ? defs.find((d) => d.slug === sub) : null, rows: rows.map(row) };
}

export const productBySlug = (slug) => one('SELECT * FROM products WHERE slug = $1 AND NOT pending', [slug]);
export const relatedProducts = async (p) => (await many(`SELECT ${COLS} FROM products WHERE group_slug = $1 AND id <> $2 AND in_stock AND NOT pending ORDER BY (subgroup = $4) DESC, abs(price - $3) LIMIT 4`, [p.group_slug, p.id, p.price, p.subgroup || 'diger'])).map(row);
export const lastSyncTime = async () => (await one('SELECT finished_at FROM sync_runs WHERE finished_at IS NOT NULL AND ok ORDER BY id DESC LIMIT 1'))?.finished_at ?? null;

/** Üst menü: stokta ürünü olan kategoriler, vitrin sırasıyla (yedek parça ve aksesuar en sonda). */
// Kök şablonda her istekte çağrıldığı için sonuç 60 sn süreç içinde saklanır (hata olursa saklanmaz).
let menuCache = { at: 0, value: null };
export async function menuGroups() {
  if (menuCache.value && Date.now() - menuCache.at < 60_000) return menuCache.value;
  const value = await loadMenuGroups();
  menuCache = { at: Date.now(), value };
  return value;
}
async function loadMenuGroups() {
  const rows = await many("SELECT group_slug, count(*)::int AS n FROM products WHERE in_stock AND NOT pending AND price > 0 GROUP BY group_slug");
  const n = new Map(rows.map((r) => [r.group_slug, r.n]));
  const order = [...Object.keys(groupLabels), 'yedek-parca'];
  const names = Object.fromEntries(groups.map((g) => [g.slug, g.name]));
  return order.filter((slug) => n.get(slug) > 0 && names[slug]).map((slug) => ({ slug, name: names[slug], n: n.get(slug) }));
}

/**
 * Ana sayfa vitrinleri: çok satanlar (son 90 gün, iptal edilmeyen siparişler), yeni eklenenler ve kategori vitrinleri.
 * Yalnızca stokta, fotoğraflı, fiyatlı ve onay beklemeyen (pending = false) ürünler. Sonuç 5 dk süreç içinde saklanır.
 */
const RAILS_TTL = 5 * 60_000;
const RAIL_POOL = 24; // vitrin başına aday sayısı (tekrar eden ürünler atılınca yine yeterli ürün kalsın)
let railsCache = { at: 0, value: null, loading: null };
export async function homeRails() {
  if (railsCache.value && Date.now() - railsCache.at < RAILS_TTL) return railsCache.value;
  // Aynı anda gelen istekler tek hesaplamayı bekler; hata olursa sonuç saklanmaz.
  if (!railsCache.loading) {
    railsCache.loading = loadHomeRails()
      .then((value) => {
        railsCache = { at: Date.now(), value, loading: null };
        return value;
      })
      .catch((err) => {
        railsCache.loading = null;
        throw err;
      });
  }
  return railsCache.loading;
}

// Ana sayfa vaadiyle tutarlı: vitrinlerde de yalnızca HOME_MAX altındaki ürünler. max: fiyat sınırının parametre numarası.
const RAIL_WHERE = (max, t = '') => `${t}in_stock AND NOT ${t}pending AND ${t}price > 0 AND ${t}price < ${max} AND ${t}thumb IS NOT NULL`;
async function loadHomeRails() {
  const map = CATEGORY_RAILS.flatMap((r) => r.groups.map((g) => [g, r.key]));
  const prefer = CATEGORY_RAILS.flatMap((r) => r.prefer || []);
  const [sold, fresh, cats] = await Promise.all([
    many(
      `SELECT ${COLS.split(', ').map((c) => `p.${c}`).join(', ')}
         FROM (SELECT oi.product_id, sum(oi.quantity) AS qty
                 FROM order_items oi JOIN orders o ON o.id = oi.order_id
                WHERE o.status <> 'iptal' AND o.created_at > now() - interval '90 days' AND oi.product_id IS NOT NULL
                GROUP BY oi.product_id) s
         JOIN products p ON p.id = s.product_id
        WHERE ${RAIL_WHERE('$2', 'p.')}
        ORDER BY s.qty DESC, p.name
        LIMIT $1`,
      [RAIL_POOL, HOME_MAX]
    ),
    many(`SELECT ${COLS} FROM products WHERE ${RAIL_WHERE('$2')} AND group_slug NOT IN ('yedek-parca', 'aksesuar') ORDER BY created_at DESC, synced_at DESC LIMIT $1`, [RAIL_POOL, HOME_MAX]),
    // Tüm kategori vitrinleri tek sorguda: her vitrin için öncelikli alt kategoriler, sonra popülerlik puanı.
    many(
      `SELECT ${COLS}, rail FROM (
         SELECT ${COLS}, m.rail, row_number() OVER (PARTITION BY m.rail ORDER BY coalesce(subgroup = ANY($6), false) DESC, ${SCORE} DESC, random()) AS rn
           FROM products JOIN unnest($4::text[], $5::text[]) AS m(g, rail) ON m.g = group_slug
          WHERE ${RAIL_WHERE('$7')}
       ) t WHERE rn <= $1 ORDER BY rail, rn`,
      [RAIL_POOL, CORE_GROUPS, POPULAR_BRANDS, map.map((x) => x[0]), map.map((x) => x[1]), prefer, HOME_MAX]
    ),
  ]);
  // Satışı olan ürün azsa ana sayfanın popülerlik puanıyla tamamlanır (yalnızca gerektiğinde sorgulanır).
  const popular = sold.length >= RAIL_MIN ? [] : await many(
    `SELECT ${COLS} FROM products
      WHERE ${RAIL_WHERE('$1')} AND group_slug NOT IN ('yedek-parca', 'aksesuar')
      ORDER BY ${SCORE} DESC, random() LIMIT $4`,
    [HOME_MAX, CORE_GROUPS, POPULAR_BRANDS, RAIL_POOL]
  );
  const pools = { 'cok-satan': bestsellerPool(sold.map(row), popular.map(row)), yeni: fresh.map(row) };
  for (const r of cats) (pools[r.rail] ||= []).push(row(r));
  return pickRails([...TOP_RAILS, ...CATEGORY_RAILS], pools);
}

/** Karşılaştırma: verilen adreslerdeki ürünler (onay bekleyenler hariç), istenen sırayla. */
export async function compareProducts(slugs) {
  const rows = await many(
    `SELECT sku, name, slug, price, price_label, in_stock, thumb, brand, group_slug, subgroup, attrs
       FROM products WHERE slug = ANY($1) AND NOT pending`,
    [slugs]
  );
  const names = Object.fromEntries(groups.map((g) => [g.slug, g.name]));
  const by = new Map(rows.map((r) => [r.slug, r]));
  return slugs.filter((s) => by.has(s)).map((s) => {
    const r = by.get(s);
    return {
      slug: r.slug,
      sku: r.sku,
      name: r.name,
      price: Number(r.price),
      priceLabel: r.price_label || '',
      inStock: r.in_stock,
      thumb: r.thumb,
      brand: r.brand || '',
      group: r.group_slug,
      groupName: names[r.group_slug] || '',
      subgroupName: r.subgroup && r.subgroup !== 'diger' ? subgroupName(r.group_slug, r.subgroup) || '' : '',
      attrs: r.attrs && typeof r.attrs === 'object' && !Array.isArray(r.attrs) ? r.attrs : {},
    };
  });
}
