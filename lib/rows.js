// Ürün satırlarını sıkıştırılmış dizilere çevirir (anahtar adları her satırda tekrar etmez); istemci geri açar.
// auto: otomotiv parçası (kartta "sepete tek kargo" notu; lib/shipping.js isAutoPart).
// rc / ra: yayındaki yorum sayısı ve ortalama puan (kartta yıldız). quote: fiyatı gösterilmeyen teklif ürünü, codeShown: müşteriye gösterilen kod (lib/quote-only.js).
const KEYS = ['id', 'sku', 'name', 'price', 'inStock', 'group', 'slug', 'thumb', 'label', 'auto', 'rc', 'ra', 'quote', 'codeShown'];
export const FIRST_ROWS = 240; // sayfanın ilk açılışta gönderdiği ürün sayısı; kalanı arka planda yüklenir

export const packRows = (rows) => rows.map((r) => KEYS.map((k) => r[k] ?? null));
export const unpackRows = (packed) =>
  (Array.isArray(packed) ? packed : []).filter(Array.isArray).map((a) => Object.fromEntries(KEYS.map((k, i) => [k, a[i]]).filter(([k, v]) => (k !== 'quote' || v === true) && (k !== 'codeShown' || (typeof v === 'string' && v)))));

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

// Marka anahtarı (?marka=): Türkçe harfler sadeleşmiş, küçük harf, tek boşluk (veritabanında lib/catalog.js aynı biçime çevirir).
const KEY_FROM = 'ıİIişŞğĞüÜöÖçÇâÂîÎûÛ';
const KEY_TO = 'iiiissgguuooccaaiiuu';
export function brandKey(s) {
  let out = String(s || '');
  for (let i = 0; i < KEY_FROM.length; i++) out = out.split(KEY_FROM[i]).join(KEY_TO[i]);
  return out.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 40);
}
export const MAX_BRANDS = 12; // adreste en çok bu kadar marka seçilebilir

/**
 * Kategori süzgeci (?fiyat=…&sirala=…&q=…&marka=…&stok=1): yalnız tanımlı değerler kabul edilir, diğerleri varsayılana döner.
 * marka (çoklu seçim, anahtar listesi) ve stok ("Yalnız stokta olanlar", varsayılan kapalı) yalnız seçildiklerinde bulunur.
 */
export function parseCatFilters(sp = {}) {
  const fiyat = String(one(sp.fiyat) ?? '');
  const sirala = String(one(sp.sirala) ?? '');
  const out = {
    fiyat: BANDS.some(([v]) => v === fiyat) ? fiyat : '0-0',
    sirala: SORTS.includes(sirala) ? sirala : 'rec',
    q: String(one(sp.q) ?? '').replace(/\s+/g, ' ').trim().slice(0, 60),
  };
  const raw = sp.marka == null ? [] : (Array.isArray(sp.marka) ? sp.marka : [sp.marka]);
  const marka = [...new Set(raw.flatMap((v) => String(v).split(',')).map(brandKey).filter((k) => k && /^[a-z0-9][a-z0-9 .&+'-]*$/.test(k)))].sort().slice(0, MAX_BRANDS);
  if (marka.length) out.marka = marka;
  if (String(one(sp.stok) ?? '') === '1') out.stok = true;
  return out;
}
export const isFiltered = (f) => Boolean(f && (f.fiyat !== '0-0' || f.sirala !== 'rec' || f.q || f.marka?.length || f.stok || f.grup));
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
  if (filters?.grup) qs.set('grup', filters.grup);
  for (const m of filters?.marka || []) qs.append('marka', m);
  if (filters?.stok) qs.set('stok', '1');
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
