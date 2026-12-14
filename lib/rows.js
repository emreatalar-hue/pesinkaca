// Ürün satırlarını sıkıştırılmış dizilere çevirir (anahtar adları her satırda tekrar etmez); istemci geri açar.
// auto: otomotiv parçası (kartta "sepete tek kargo" notu; lib/shipping.js isAutoPart).
const KEYS = ['id', 'sku', 'name', 'price', 'inStock', 'group', 'slug', 'thumb', 'label', 'auto'];
export const FIRST_ROWS = 240; // sayfanın ilk açılışta gönderdiği ürün sayısı; kalanı arka planda yüklenir

export const packRows = (rows) => rows.map((r) => KEYS.map((k) => r[k] ?? null));
export const unpackRows = (packed) =>
  (Array.isArray(packed) ? packed : []).filter(Array.isArray).map((a) => Object.fromEntries(KEYS.map((k, i) => [k, a[i]])));

// Kategori sayfalaması: her sayfa en çok CAT_PAGE ürün (tek istekte tüm kategori belleğe alınmaz).
export const CAT_PAGE = FIRST_ROWS;

/** "?sayfa=" değeri: yoksa 1, geçersizse null (sayfa bulunamadı). */
export function parsePage(raw) {
  if (raw == null || raw === '') return 1;
  const s = Array.isArray(raw) ? raw[0] : String(raw);
  return /^[1-9]\d{0,4}$/.test(s) ? Number(s) : null;
}

/** Toplam ürün sayısına göre sayfa bilgisi; boş kategori de tek (boş) sayfadır. */
export function pageInfo(total, page = 1, size = CAT_PAGE) {
  const pages = Math.max(1, Math.ceil(Math.max(0, total) / size));
  return { page, pages, size, offset: (page - 1) * size, exists: page >= 1 && page <= pages };
}

// Fiyat aralıkları (vitrin düğmeleri ve kategori süzgeci): "en az-en çok", 0 = sınır yok.
export const BANDS = [['0-0', 'Tüm fiyatlar'], ['0-10000', '10.000 TL altı'], ['10000-50000', '10.000 – 50.000 TL'], ['50000-100000', '50.000 – 100.000 TL'], ['100000-0', '100.000 TL üzeri']];
export const SORTS = ['rec', 'asc', 'desc', 'az'];
export const DEFAULT_FILTERS = Object.freeze({ fiyat: '0-0', sirala: 'rec', q: '' });
const one = (v) => (Array.isArray(v) ? v[0] : v);

/** Kategori süzgeci (?fiyat=…&sirala=…&q=…): yalnız tanımlı değerler kabul edilir, diğerleri varsayılana döner. */
export function parseCatFilters(sp = {}) {
  const fiyat = String(one(sp.fiyat) ?? '');
  const sirala = String(one(sp.sirala) ?? '');
  return {
    fiyat: BANDS.some(([v]) => v === fiyat) ? fiyat : '0-0',
    sirala: SORTS.includes(sirala) ? sirala : 'rec',
    q: String(one(sp.q) ?? '').replace(/\s+/g, ' ').trim().slice(0, 60),
  };
}
export const isFiltered = (f) => Boolean(f && (f.fiyat !== '0-0' || f.sirala !== 'rec' || f.q));
/** [en az, en çok] (en çok 0: sınır yok). */
export const bandRange = (fiyat) => String(fiyat || '0-0').split('-').map((x) => Number(x) || 0);

/**
 * Sayfa bağlantısı: 1. sayfa yalın adrestir (canonical ile aynı), diğerleri "?sayfa=N". filters verilirse varsayılan
 * olmayan süzgeç değerleri de taşınır.
 */
export function pageHref(base, page, filters = null) {
  const qs = new URLSearchParams();
  if (filters?.q) qs.set('q', filters.q);
  if (filters?.fiyat && filters.fiyat !== '0-0') qs.set('fiyat', filters.fiyat);
  if (filters?.sirala && filters.sirala !== 'rec') qs.set('sirala', filters.sirala);
  if (page > 1) qs.set('sayfa', String(page));
  const s = qs.toString();
  return s ? `${base}?${s}` : base;
}

/** Sayfalama düğmeleri: ilk, son, geçerli sayfa ve iki yanındakiler; aralar null (…). */
export function pageWindow(page, pages) {
  const keep = new Set([1, pages, page - 1, page, page + 1].filter((p) => p >= 1 && p <= pages));
  const out = [];
  let prev = 0;
  for (const p of [...keep].sort((a, b) => a - b)) {
    if (p - prev > 1) out.push(null);
    out.push(p);
    prev = p;
  }
  return out;
}
