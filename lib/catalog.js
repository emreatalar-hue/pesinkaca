import { many, one } from './db.js';
import groups from './sync/groups.js';
import { subgroupName, subgroupsForDisplay } from './sync/subgroups.js';
import { memoize } from './memo.js';
import { pageInfo, bandRange, DEFAULT_FILTERS } from './rows.js';
import { searchTerms, FOLD_FROM, FOLD_TO } from './search.js';
import { CATEGORY_RAILS, RAIL_MIN, bestsellerPool, topRailsFor, pickRails, capShare, limitCapped } from './rails.js';
import { MARINE_GROUPS, isMarineGroup } from './sync/marintek-cats.js';
import { isAutoPart } from './shipping.js';
import { PHOTO_READY_SQL } from './photo-ready.js';
import { resolveSlugs, resolveSlugPairs } from './sku-alias.js';
import { LISTED_SQL, codeShownOf } from './quote-only.js';
import { DEPARTMENTS } from './departments.js';
import { NOT_SOLD_STATUSES, sqlList } from './order-status.js';
export { subgroupName };

const HOME_MAX = Number(process.env.HOME_MAX_PRICE || 200000);
// auto: otomotiv parçası (lib/shipping.js isAutoPart; kartta "sepete tek kargo" notu için).
const row = (r) => ({ id: r.id, sku: r.sku, name: r.name, price: Number(r.price), inStock: r.in_stock, group: r.group_slug, slug: r.slug, thumb: r.thumb, label: r.price_label, auto: isAutoPart(r), rc: Number(r.review_count) || 0, ra: r.review_avg === null || r.review_avg === undefined ? null : Number(r.review_avg), ...(r.quote_only ? { quote: true } : {}), ...(r.source === 'teklif' ? { codeShown: codeShownOf(r) } : {}) });
// rc / ra: yayındaki doğrulanmış alıcı yorumu sayısı ve ortalaması (kartta küçük yıldız; lib/reviews.js).
// quote: fiyatı gösterilmeyen teklif ürünü (lib/quote-only.js; kartta fiyat yerine "Fiyat için teklif alın").
const COLS = 'id, sku, name, price, in_stock, group_slug, slug, thumb, review_count, review_avg, price_label, source, quote_only';

// Yedek parça grupları (Yedek Parça, Otomotiv Yedek Parça) ve aksesuar: ana sayfada ve ana sayfa vitrinlerinde gösterilmez.
export const PART_GROUPS = Object.freeze(['yedek-parca', 'otomotiv-yedek-parca', 'aksesuar']);
const SPARE_GROUPS = ['yedek-parca', 'otomotiv-yedek-parca'];
const PART_SQL = PART_GROUPS.map((g) => `'${g}'`).join(', ');

// Vitrin düğmelerinin sırası: yedek parça grupları yok, aksesuar en sonda.
export const groupLabels = Object.fromEntries([...groups.filter((g) => !PART_GROUPS.includes(g.slug)), ...groups.filter((g) => g.slug === 'aksesuar')].map((g) => [g.slug, g.name]));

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

// "Tekne ve Yat Malzemeleri" (marintek.store) ürünlerinin ana sayfa havuzundaki en büyük payı (HOME_MARINE_SHARE, varsayılan 0,1 =
// diğer ürünlerin %10'u kadar; ilk HOME_LIMIT ürünün de en çok %10'u). Bölümün "Yedek Parça" alt kategorileri ana sayfaya hiç girmez.
const MARINE_SHARE = Number.isFinite(Number(process.env.HOME_MARINE_SHARE)) && process.env.HOME_MARINE_SHARE !== '' ? Number(process.env.HOME_MARINE_SHARE) : 0.1;
const isMarine = (p) => isMarineGroup(p.group);
// Ana sayfaya ve "Yeni eklenenler"e girmeyen marintek / dekamarine yedek parçaları: bölümün "Yedek Parça" alt kategorileri ve adında ya da marintek
// kategori yolunda (products.subcategories) "Yedek Parça" geçen marintek ürünleri. g: bölüm gruplarının parametresi.
export const MARINE_PARTS_SQL = (g) => `NOT ((group_slug = ANY(${g}) AND subgroup = 'yedek-parca') OR (source IN ('marintek', 'deka') AND (lower(name) LIKE '%yedek par%' OR lower(subcategories::text) LIKE '%yedek par%')))`;

// Ürün havuzu 60 sn süreç içinde saklanır (her istekte tam tarama yapılmasın); karıştırma her istekte yeniden yapılır.
const homePool = memoize(async () => capShare((await many(
  `SELECT ${COLS}, ${SCORE} AS score
     FROM products
    WHERE in_stock AND NOT pending AND price > 0 AND price < $1 AND group_slug NOT IN (${PART_SQL})
      AND ${MARINE_PARTS_SQL('$4')} AND ${PHOTO_READY_SQL()}
    ORDER BY (thumb IS NULL), score DESC, random()`,
  [HOME_MAX, CORE_GROUPS, POPULAR_BRANDS, MARINE_GROUPS]
)).map(row), isMarine, MARINE_SHARE, HOME_LIMIT), { ttlMs: 60_000, max: 1 });

/**
 * Ana sayfa: stokta, fiyat sınırının altında, yedek parça ve aksesuar olmayan tüm ürünler. En popüler HOME_LIMIT tanesi
 * en başta (her açılışta karışık sırada), ardından diğer tüm ürünler gelir; hiçbir ürün ana sayfadan çıkarılmaz.
 * Popülerlik puanı: sitenin asıl ürün aileleri, çok aranan markalar, özgün açıklaması yazılmış ve fotoğraflı ürünler öne çıkar.
 */
export async function homeProducts() {
  return arrangeHome(await homePool());
}

/** Havuzu ana sayfa sırasına dizer (saklanan diziyi değiştirmez): ilk `limit` ürün karışık, ardından fotoğraflı, sonra fotoğrafsız kalanlar. */
export function arrangeHome(list, limit = HOME_LIMIT) {
  const rest = list.slice(limit);
  // Kalanlar da karışık gelir, ancak fotoğraflı ürünler fotoğrafsızların önünde kalır.
  return [...shuffle(list.slice(0, limit)), ...shuffle(rest.filter((p) => p.thumb)), ...shuffle(rest.filter((p) => !p.thumb))];
}

// Kategori sıralamaları (son anahtar id: sıra kararlıdır, sayfalar arasında ürün tekrar etmez ya da kaybolmaz).
const CAT_ORDER = {
  // Önerilen: önce stoktakiler fiyata göre (200.000 TL üzeri dahil), ardından stokta olmayanlar (son güncellenen önce).
  // Teklif ürünleri (fiyatsız, quote_only) fiyat sıralamalarında en sonda; önerilen sırada stoktaki fiyatlı ürünlerden sonra.
  rec: 'in_stock DESC, quote_only, CASE WHEN in_stock THEN price END DESC, CASE WHEN NOT in_stock THEN synced_at END DESC, price DESC, id',
  asc: 'quote_only, price ASC, id',
  desc: 'quote_only, price DESC, id',
  az: 'name, id',
};

// Marka anahtarı (lib/rows.js brandKey ile aynı): Türkçe harfler sadeleşir, küçük harf, boşluklar tekleşir.
const BRAND_KEY_SQL = (from, to) => `left(btrim(regexp_replace(lower(translate(coalesce(brand, ''), ${from}, ${to})), '\\s+', ' ', 'g')), 40)`;

/**
 * Kategori süzgecinin SQL koşulu (parametreli; kullanıcı girdisi SQL metnine eklenmez). $1: grup, $2: alt kategori.
 * Dönen params $3'ten başlar. Testler için dışa açık.
 */
export function categoryWhere(filters = DEFAULT_FILTERS, { skipBrand = false } = {}) {
  const params = [];
  const p = (v) => (params.push(v), `$${params.length + 2}`);
  const conds = ['group_slug = $1', '($2::text IS NULL OR subgroup = $2)', LISTED_SQL(), 'NOT pending'];
  const [min, max] = bandRange(filters.fiyat);
  // Fiyat aralığı seçilince fiyatı gösterilmeyen teklif ürünleri listelenmez.
  if (min > 0 || max > 0) conds.push('NOT quote_only');
  if (min > 0) conds.push(`price >= ${p(min)}`);
  if (max > 0) conds.push(`price < ${p(max)}`);
  const terms = searchTerms(filters.q);
  if (terms.length) {
    const from = p(FOLD_FROM);
    const to = p(FOLD_TO);
    for (const t of terms) conds.push(`lower(translate(name || ' ' || sku, ${from}, ${to})) LIKE '%' || ${p(t)} || '%'`);
  }
  // Marka (çoklu seçim) ve "Yalnız stokta olanlar": yalnız seçildiklerinde; varsayılan liste tüm ürünlerdir.
  if (filters.marka?.length && !skipBrand) conds.push(`${BRAND_KEY_SQL(p(FOLD_FROM), p(FOLD_TO))} = ANY(${p(filters.marka)})`);
  if (filters.stok) conds.push('in_stock');
  return { where: conds.join(' AND '), params, order: CAT_ORDER[filters.sirala] || CAT_ORDER.rec };
}

/**
 * Kategori sayfası: o kategorinin (ya da alt kategorisinin) tüm ürünleri, sayfa sayfa (sayfa başına CAT_PAGE). Süzgeç
 * (fiyat aralığı, arama, sıralama) sunucuda tüm kategoriye uygulanır; toplam ve sayfa sayısı süzülmüş sonuca göredir.
 * Tek istekte yalnız bir sayfa okunur. subs: alt kategoriler ve stoktaki ürün sayıları (süzgeçsiz). Sayfa yoksa null.
 */
export async function categoryPage(slug, sub = null, page = 1, filters = DEFAULT_FILTERS) {
  const category = await one('SELECT slug, name, description_html FROM categories WHERE slug = $1', [slug]);
  if (!category) return null;
  const counts = await many(
    `SELECT subgroup, (count(*) FILTER (WHERE in_stock))::int AS n, count(*)::int AS total, (count(*) FILTER (WHERE quote_only))::int AS q FROM products WHERE group_slug = $1 AND ${LISTED_SQL()} AND NOT pending GROUP BY subgroup`,
    [slug]
  );
  const n = new Map(counts.map((c) => [c.subgroup, c.n]));
  const all = new Map(counts.map((c) => [c.subgroup, c.total]));
  const defs = [...subgroupsForDisplay(slug).map((s) => ({ slug: s.slug, name: s.name })), { slug: 'diger', name: 'Diğer' }];
  const seenSub = new Set();
  const subs = defs.filter((d) => n.get(d.slug) > 0 && !seenSub.has(d.slug) && seenSub.add(d.slug)).map((d) => ({ ...d, n: n.get(d.slug) }));
  if (sub && !defs.some((d) => d.slug === sub)) return null;
  // stock: kategorinin stoktaki tüm ürünleri (alt kategorisi tanımsız olanlar dahil); "Tümü" düğmesi bunu gösterir.
  const stock = counts.reduce((t, c) => t + c.n, 0);
  const { where, params, order } = categoryWhere(filters);
  let stockCount = sub ? n.get(sub) || 0 : stock;
  let total = sub ? all.get(sub) || 0 : counts.reduce((t, c) => t + c.total, 0);
  if (filters.q || filters.fiyat !== '0-0' || filters.marka?.length || filters.stok) { // süzülmüş sonuç sayılır (sıralama sayıyı değiştirmez)
    const c = await one(`SELECT count(*)::int AS total, (count(*) FILTER (WHERE in_stock))::int AS n FROM products WHERE ${where}`, [slug, sub, ...params]);
    total = c.total;
    stockCount = c.n;
  }
  const info = pageInfo(total, page);
  if (!info.exists) return null;
  const k = params.length + 2;
  const rows = await many(
    `SELECT ${COLS} FROM products WHERE ${where} ORDER BY ${order} LIMIT $${k + 1} OFFSET $${k + 2}`,
    [slug, sub, ...params, info.size, info.offset]
  );
  const brands = await categoryBrands(slug, sub, filters).catch(() => []);
  // hasQuote: kategoride fiyat teklifiyle satılan ürün var (sayılarda "stokta" yerine "satışta" yazılır; teklif ürünleri satıştadır).
  const hasQuote = counts.some((c) => c.q > 0 && (!sub || c.subgroup === sub));
  return { category, subs, stock, stockCount, total, hasQuote, page: info.page, pages: info.pages, filters, brands, sub: sub ? defs.find((d) => d.slug === sub) : null, rows: rows.map(row) };
}

const BRAND_LIMIT = 30; // marka süzgecinde en çok gösterilen marka (seçili olanlar her zaman gösterilir)
/**
 * Kategorideki markalar ve ürün sayıları (marka süzgeci): diğer süzgeçler (fiyat, arama, stok) uygulanır, marka seçimi
 * uygulanmaz. Sonuç: [{ key, name, n, on }], en çok ürünü olan önce.
 */
export async function categoryBrands(slug, sub, filters = DEFAULT_FILTERS) {
  const { where, params } = categoryWhere(filters, { skipBrand: true });
  const k = params.length + 2;
  const rows = await many(
    `SELECT key, min(btrim(brand)) AS name, count(*)::int AS n FROM (
       SELECT brand, ${BRAND_KEY_SQL(`$${k + 1}`, `$${k + 2}`)} AS key FROM products WHERE ${where}
     ) b WHERE key <> '' GROUP BY key ORDER BY n DESC, key`,
    [slug, sub, ...params, FOLD_FROM, FOLD_TO]
  );
  const on = new Set(filters.marka || []);
  return rows.filter((r, i) => i < BRAND_LIMIT || on.has(r.key)).map((r) => ({ key: r.key, name: r.name, n: r.n, on: on.has(r.key) }));
}

/**
 * Alt kategori meta açıklamasının verisi (lib/seo.js subCategoryDescription): stoktaki ürün sayısı, en düşük fiyat ve en çok geçen 3 marka;
 * hepsi stoktaki ürünlerden. Tek sorgu, products_group_sub indeksiyle yalnız o alt kategoriyi okur; 60 sn süreç içinde saklanır.
 */
const cachedStats = memoize(async (key) => {
  const [group, sub] = key.split('/');
  const rows = await many(
    `SELECT ${BRAND_KEY_SQL('$3', '$4')} AS key, min(btrim(brand)) AS name, count(*)::int AS n, (count(*) FILTER (WHERE quote_only))::int AS q,
            min(price) FILTER (WHERE NOT quote_only AND price > 0) AS min
       FROM products WHERE group_slug = $1 AND subgroup = $2 AND in_stock AND NOT pending AND ${LISTED_SQL()} GROUP BY 1 ORDER BY n DESC, key`,
    [group, sub, FOLD_FROM, FOLD_TO]
  );
  const named = rows.filter((r) => /[a-z0-9]/.test(r.key) && r.key !== 'diger');
  const prices = rows.filter((r) => r.min !== null).map((r) => Number(r.min));
  return {
    stock: rows.reduce((t, r) => t + r.n, 0),
    quote: rows.reduce((t, r) => t + r.q, 0),
    min: prices.length ? Math.min(...prices) : null,
    brands: named.slice(0, 3).map((r) => r.name),
    brandCount: named.length,
  };
}, { ttlMs: 60_000, max: 600 });
export const subgroupStats = (group, sub) => cachedStats(`${group}/${sub}`);

/**
 * Rehber sayfasındaki ürün kartları: rehberin bağlı olduğu kategorilerden stokta, fiyatlı ve fotoğraflı en çok `limit` ürün; kategoriler
 * sırayla birer ürün verir. Öne çıkan ürünler (ana sayfa puanı) önce; sıra kararlıdır.
 */
const GUIDE_PRODUCTS = 8;
const cachedGuideProducts = memoize(async (key) => {
  const rel = JSON.parse(key);
  const rows = await many(
    `SELECT r.ord::int AS ord, p.* FROM unnest($1::text[], $4::text[]) WITH ORDINALITY AS r(g, s, ord)
       CROSS JOIN LATERAL (
         SELECT ${COLS} FROM products
          WHERE group_slug = r.g AND (r.s = '' OR subgroup = r.s) AND in_stock AND NOT pending AND NOT quote_only AND price > 0
            AND thumb IS NOT NULL AND ${PHOTO_READY_SQL()}
          ORDER BY ${SCORE} DESC, md5(id::text) LIMIT $5
       ) p`,
    [rel.map((r) => r[0]), CORE_GROUPS, POPULAR_BRANDS, rel.map((r) => r[1]), GUIDE_PRODUCTS]
  );
  return roundRobin(rel.map((_, i) => rows.filter((r) => r.ord === i + 1).map(row)), GUIDE_PRODUCTS);
}, { ttlMs: 5 * 60_000, max: 100 });
export const guideProducts = async (related) => (related.length ? cachedGuideProducts(JSON.stringify(related.map((r) => [r.group, r.sub || '']))) : []);
/** Listelerden sırayla birer ürün alır (aynı ürün bir kez), en çok `limit`. */
export function roundRobin(lists, limit) {
  const out = new Map();
  for (let i = 0; i < Math.max(0, ...lists.map((l) => l.length)); i++) {
    for (const l of lists) if (l[i] && out.size < limit) out.set(l[i].id, out.get(l[i].id) || l[i]);
  }
  return [...out.values()];
}

/** Kategori meta açıklaması için kategori yazısı (yönetim panelinden değiştirilebilir). */
export const categoryMeta = (slug) => one('SELECT slug, name, description_html FROM categories WHERE slug = $1', [slug]);
/** Kategoride listelenen (stokta olsun olmasın) ürün sayısı; boş kategori sayfası dizine alınmaz. */
export const categoryListedCount = async (slug) => (await one(`SELECT count(*)::int AS n FROM products WHERE group_slug = $1 AND ${LISTED_SQL()} AND NOT pending`, [slug]))?.n ?? 0;

/**
 * Boş kategori sayfasında önerilen kategoriler: aynı üst menü başlığındaki (lib/departments.js) stokta ürünü olan diğer kategoriler,
 * menü sırasıyla. Başlıkta başka kategori yoksa boş liste.
 */
export async function relatedCategories(slug) {
  const dept = DEPARTMENTS.find((d) => d.groups.includes(slug));
  const extra = MOVED_TO[slug] || [];
  const menu = await menuGroups();
  const same = dept ? menu.filter((c) => c.slug !== slug && dept.groups.includes(c.slug)) : [];
  // Ürünleri başka başlıktaki kategorilere taşınmış kategoride o kategoriler de (sabit liste, önce) önerilir.
  const moved = extra.map((g) => menu.find((c) => c.slug === g)).filter((c) => c && c.slug !== slug);
  return [...moved, ...same.filter((c) => !extra.includes(c.slug))];
}
// Ürünleri başka menü başlığındaki kategorilere taşınan kategoriler (2026-12-24: Tarım Makineleri › Diğer → nem ölçüm cihazları Kurutma'ya,
// üzüm/şarap ekipmanı Meyve, Zeytin ve Pres'e, Euromill parçaları Gıda İşleme › Öğütme'ye).
const MOVED_TO = { tarim: ['kurutma', 'meyve-pres', 'gida-isleme'] };
export const productBySlug = (slug) => one('SELECT * FROM products WHERE slug = $1 AND NOT pending', [slug]);
/** Aynı adlı (büyük/küçük harf ayrımsız) görünen diğer ürünler; arama başlığını ayırt etmek için (lib/twin-title.js). İndeks: products_name_low. */
export const sameNameProducts = (p) => many('SELECT description_html FROM products WHERE lower(name) = lower($1) AND id <> $2 AND NOT pending AND (price > 0 OR quote_only) ORDER BY id LIMIT 60', [p.name, p.id]);
/** Eski ürün adresinin yönlendiği (görünür) ürün adresi ya da null (slug_redirects; en çok 3 adım zincir). */
export async function slugRedirect(slug) {
  let s = slug;
  for (let i = 0; i < 3; i++) {
    const r = await one('SELECT new_slug FROM slug_redirects WHERE old_slug = $1', [s]);
    if (!r) break;
    s = r.new_slug;
    if (await one('SELECT 1 FROM products WHERE slug = $1 AND NOT pending', [s])) return s;
  }
  return null;
}
// Teklif ürünü sayfasında benzer ürünler diğer teklif ürünlerini de içerir (fiyatlı sayfada yalnız fiyatlılar).
export const relatedProducts = async (p) => (await many(`SELECT ${COLS} FROM products WHERE group_slug = $1 AND id <> $2 AND in_stock AND NOT pending AND (price > 0 OR ($5::boolean AND quote_only)) ORDER BY (subgroup = $4) DESC, abs(price - $3) LIMIT 4`, [p.group_slug, p.id, p.price, p.subgroup || 'diger', Boolean(p.quote_only)])).map(row);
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
  const rows = await many(`SELECT group_slug, count(*)::int AS n FROM products WHERE in_stock AND NOT pending AND ${LISTED_SQL()} GROUP BY group_slug`);
  const n = new Map(rows.map((r) => [r.group_slug, r.n]));
  const order = [...Object.keys(groupLabels), ...SPARE_GROUPS];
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
const RAIL_WHERE = (max, t = '') => `${t}in_stock AND NOT ${t}pending AND ${t}price > 0 AND ${t}price < ${max} AND ${t}thumb IS NOT NULL AND ${PHOTO_READY_SQL(t)}`;
// Vitrin havuzlarında yedek parça ve aksesuar yer almaz (ana sayfa kuralı).
const RAIL_NO_PARTS = (t = '') => `${t}group_slug NOT IN (${PART_SQL})`;
/** Vitrin havuzu sorguları (veritabanı olmadan test edilebilsin diye dışa açık). */
export const RAIL_SQL = {
  // Çok satanlar: son 90 gün, iptal ya da iade edilmeyen siparişler (lib/order-status.js NOT_SOLD_STATUSES). $1: aday sayısı, $2: fiyat sınırı.
  sold: `SELECT ${COLS.split(', ').map((c) => `p.${c}`).join(', ')}
         FROM (SELECT oi.product_id, sum(oi.quantity) AS qty
                 FROM order_items oi JOIN orders o ON o.id = oi.order_id
                WHERE o.status NOT IN (${sqlList(NOT_SOLD_STATUSES)}) AND o.created_at > now() - interval '90 days' AND oi.product_id IS NOT NULL
                GROUP BY oi.product_id) s
         JOIN products p ON p.id = s.product_id
        WHERE ${RAIL_WHERE('$2', 'p.')} AND ${RAIL_NO_PARTS('p.')}
        ORDER BY s.qty DESC, p.name
        LIMIT $1`,
  // Yeni eklenenler: "Tekne ve Yat Malzemeleri" ($3) ürünlerinden en çok 2 tanesi (marintek kataloğu bir anda binlerce ürün ekler);
  // bölümün "Yedek Parça" alt kategorileri vitrine girmez.
  fresh: `SELECT ${COLS} FROM (
           SELECT ${COLS}, created_at, synced_at,
                  row_number() OVER (PARTITION BY group_slug = ANY($3) ORDER BY created_at DESC, synced_at DESC) AS rn, group_slug = ANY($3) AS marine
             FROM products WHERE ${RAIL_WHERE('$2')} AND ${RAIL_NO_PARTS()} AND ${MARINE_PARTS_SQL('$3')}
         ) t WHERE NOT marine OR rn <= 2 ORDER BY created_at DESC, synced_at DESC LIMIT $1`,
  // Satışı olan ürün azsa ana sayfanın popülerlik puanıyla tamamlanır.
  popular: `SELECT ${COLS} FROM products
      WHERE ${RAIL_WHERE('$1')} AND ${RAIL_NO_PARTS()}
      ORDER BY ${SCORE} DESC, random() LIMIT $4`,
};
async function loadHomeRails() {
  const map = CATEGORY_RAILS.flatMap((r) => r.groups.map((g) => [g, r.key]));
  const prefer = CATEGORY_RAILS.flatMap((r) => r.prefer || []);
  const [sold, fresh, cats] = await Promise.all([
    many(RAIL_SQL.sold, [RAIL_POOL, HOME_MAX]),
    many(RAIL_SQL.fresh, [RAIL_POOL, HOME_MAX, MARINE_GROUPS]),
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
  const popular = sold.length >= RAIL_MIN ? [] : limitCapped(await many(RAIL_SQL.popular, [HOME_MAX, CORE_GROUPS, POPULAR_BRANDS, RAIL_POOL * 2]), (r) => isMarineGroup(r.group_slug)).slice(0, RAIL_POOL);
  const pools = { 'cok-satan': bestsellerPool(sold.map(row), popular.map(row)), yeni: fresh.map(row) };
  for (const r of cats) (pools[r.rail] ||= []).push(row(r));
  // Başlık: yalnız gerçek satışlar varsa "Çok satanlar", popüler ürünlerle tamamlandıysa "Öne çıkanlar" (lib/rails.js).
  return pickRails([...topRailsFor(sold.length), ...CATEGORY_RAILS], pools);
}

/**
 * Karşılaştırma ucu yanıtı: { products, renamed: [{ from, to }] (eski adres → yeni ürün adresi), missing: bulunamayan adresler }.
 * Yeni adrese çözülen eski adres eksik sayılmaz.
 */
export async function comparePayload(slugs) {
  const { list, renamed } = await resolveSlugPairs(slugs);
  const products = await compareProducts(list);
  const found = new Set(products.map((p) => p.slug));
  const to = new Map(renamed.map((r) => [r.from, r.to]));
  return { products, renamed, missing: slugs.filter((s) => !found.has(to.get(s) || s)) };
}

/** Karşılaştırma: verilen adreslerdeki ürünler (onay bekleyenler hariç), istenen sırayla. */
export async function compareProducts(input) {
  // Eski adres (yerine yeni ürün eklenmiş ürün, slug_redirects) yeni ürüne çözülür.
  const slugs = await resolveSlugs(input).catch(() => input);
  const rows = await many(
    `SELECT sku, name, slug, price, price_label, in_stock, thumb, brand, group_slug, subgroup, attrs, source
       FROM products WHERE slug = ANY($1) AND NOT pending AND price > 0`, // fiyatı 0 olan ürün karşılaştırmada "0 TL" görünmez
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
      auto: isAutoPart(r),
      thumb: r.thumb,
      brand: r.brand || '',
      group: r.group_slug,
      groupName: names[r.group_slug] || '',
      subgroupName: r.subgroup && r.subgroup !== 'diger' ? subgroupName(r.group_slug, r.subgroup) || '' : '',
      ...(r.source === 'teklif' ? { codeShown: codeShownOf(r) } : {}),
      attrs: r.attrs && typeof r.attrs === 'object' && !Array.isArray(r.attrs) ? r.attrs : {},
    };
  });
}
