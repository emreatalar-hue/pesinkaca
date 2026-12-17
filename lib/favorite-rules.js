// Favori listesi kuralları (tarayıcıda ve sunucuda kullanılır; veritabanına bağlanmaz).
// Liste ürün kimliklerinden (uuid) oluşur: ürün adresi (slug) değişse de favori kaybolmaz.

export const FAV_MAX = 100;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Geçersizler ve tekrarlar atılır, küçük harfe çevrilir, en çok FAV_MAX kimlik kalır (sıra korunur). */
export function cleanFavIds(list, max = FAV_MAX) {
  const out = [];
  const seen = new Set();
  for (const v of Array.isArray(list) ? list : []) {
    const id = typeof v === 'string' ? v.trim().toLowerCase() : '';
    if (!UUID_RE.test(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= max) break;
  }
  return out;
}

/** Ekler ya da çıkarır (yeni eklenen başa). Liste doluysa eklenmez: { list, full: true }. */
export function toggleFav(list, id) {
  const cur = cleanFavIds(list);
  const key = String(id || '').toLowerCase();
  if (cur.includes(key)) return { list: cur.filter((x) => x !== key), full: false, on: false };
  if (!UUID_RE.test(key)) return { list: cur, full: false, on: false };
  if (cur.length >= FAV_MAX) return { list: cur, full: true, on: false };
  return { list: [key, ...cur], full: false, on: true };
}
