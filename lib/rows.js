// Ürün satırlarını sıkıştırılmış dizilere çevirir (anahtar adları her satırda tekrar etmez); istemci geri açar.
const KEYS = ['id', 'sku', 'name', 'price', 'inStock', 'group', 'slug', 'thumb', 'label'];
export const FIRST_ROWS = 240; // sayfanın ilk açılışta gönderdiği ürün sayısı; kalanı arka planda yüklenir

export const packRows = (rows) => rows.map((r) => KEYS.map((k) => r[k] ?? null));
export const unpackRows = (packed) =>
  (Array.isArray(packed) ? packed : []).filter(Array.isArray).map((a) => Object.fromEntries(KEYS.map((k, i) => [k, a[i]])));
