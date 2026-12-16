// Ana sayfa vitrinleri (çok satanlar, yeni eklenenler, kategori vitrinleri): tanımlar ve ürün seçimi.
// Bu dosya veritabanına bağlanmaz; sorgular lib/catalog.js içindedir (testler bu dosyayı doğrudan kullanır).

export const RAIL_MIN = 4; // bundan az ürünü olan vitrin gösterilmez
export const RAIL_SIZE = 8; // vitrin başına kart sayısı (her vitrin tek satır, yatay kaydırılır)

// Kategori vitrinleri: gruplar ve "Tümünü gör" bağlantısı. Bir grup yalnızca bir vitrinde yer alır.
// prefer: bu alt kategorilerdeki ürünler vitrinde öne alınır (ör. güç ürünlerinde jeneratörler).
export const CATEGORY_RAILS = [
  { key: 'kurutma', title: 'Kurutma makineleri', href: '/kategori/kurutma', groups: ['kurutma'] },
  { key: 'scooter', title: 'Su altı scooter', href: '/kategori/su-alti-scooter', groups: ['su-alti-scooter'] },
  { key: 'solar', title: 'Solar enerji', href: '/kategori/enerji-sistemleri', groups: ['enerji-sistemleri'] },
  { key: 'jenerator', title: 'Jeneratörler', href: '/kategori/guc-urunleri', groups: ['guc-urunleri'], prefer: ['benzinli-jenerator', 'dizel-jenerator', 'jenerator'] },
  { key: 'bahce', title: 'Bahçe ve tarım makineleri', href: '/kategori/ot-toprak', groups: ['ot-toprak', 'budama', 'hasat', 'tarim'] },
];

// "Tümünü gör": ana sayfadaki tüm ürünler listesine iner.
export const TOP_RAILS = [
  { key: 'cok-satan', title: 'Çok satanlar', href: '/#tum-urunler' },
  { key: 'yeni', title: 'Yeni eklenenler', href: '/#tum-urunler' },
];

/** Çok satanlar: satışı olan ürün RAIL_MIN'den azsa popüler ürünlerle tamamlanır (aynı ürün iki kez girmez). */
export function bestsellerPool(sold, popular) {
  const list = [...(sold || [])];
  if (list.length >= RAIL_MIN) return list;
  const seen = new Set(list.map((p) => p.id));
  for (const p of popular || []) if (!seen.has(p.id)) seen.add(p.id), list.push(p);
  return list;
}

/**
 * Çok satanlar vitrininin başlığı: havuz yalnız gerçek satışlardan oluşuyorsa "Çok satanlar"; satış verisi yetmeyip popüler
 * ürünlerle tamamlandıysa (bestsellerPool) "Öne çıkanlar". soldCount: satışı olan aday ürün sayısı.
 */
export const BESTSELLER_TITLES = Object.freeze({ sold: 'Çok satanlar', featured: 'Öne çıkanlar' });
export const bestsellerTitle = (soldCount) => (Number(soldCount) >= RAIL_MIN ? BESTSELLER_TITLES.sold : BESTSELLER_TITLES.featured);
/** TOP_RAILS'in, çok satanlar başlığı satış verisine göre ayarlanmış kopyası. */
export const topRailsFor = (soldCount) => TOP_RAILS.map((d) => (d.key === 'cok-satan' ? { ...d, title: bestsellerTitle(soldCount) } : d));

/** Vitrin başına kart sayısı: vitrinler tek satırda yatay kaydırıldığı için vitrin sayısından bağımsız olarak sabittir. */
export function railSize() {
  return RAIL_SIZE;
}

/**
 * defs: [{ key, title, href }] gösterim sırasıyla; pools: { key: [ürün, ...] } öncelik sırasıyla aday ürünler.
 * Önce başka vitrinde görünmemiş ürünler seçilir; yetmezse aynı ürün başka vitrinde de gösterilebilir.
 * RAIL_MIN'den az (tekil) ürünü olan vitrin atlanır.
 */
export function pickRails(defs, pools) {
  const eligible = defs.filter((d) => new Set((pools[d.key] || []).map((p) => p.id)).size >= RAIL_MIN);
  const size = railSize(eligible.length);
  const used = new Set();
  const out = [];
  for (const d of eligible) {
    const own = new Set();
    const items = [];
    const take = (p) => {
      if (items.length >= size || !p || own.has(p.id)) return;
      own.add(p.id);
      items.push(p);
    };
    const pool = pools[d.key] || [];
    pool.filter((p) => !used.has(p.id)).forEach(take);
    if (items.length < size) pool.forEach(take);
    if (items.length < RAIL_MIN) continue;
    items.forEach((p) => used.add(p.id));
    out.push({ key: d.key, title: d.title, href: d.href, items });
  }
  return out;
}
