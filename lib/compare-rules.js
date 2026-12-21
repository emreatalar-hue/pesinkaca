// Ürün karşılaştırma: liste kuralları ve tablo satırları. Hem tarayıcıda hem sunucuda kullanılır (veritabanına bağlanmaz).

export const COMPARE_MAX = 4;
export const SLUG_RE = /^[a-z0-9-]{1,160}$/;

/** Ürün adresi listesini temizler: geçersizler ve tekrarlar atılır, en fazla COMPARE_MAX ürün kalır. */
export function cleanSlugs(list) {
  const out = [];
  for (const s of Array.isArray(list) ? list : []) {
    if (typeof s === 'string' && SLUG_RE.test(s) && !out.includes(s)) out.push(s);
    if (out.length >= COMPARE_MAX) break;
  }
  return out;
}

/** "?s=a,b,c" değerini okur. Geçersiz ürün adresi varsa null döner (istek reddedilir). */
export function parseSlugParam(value) {
  const parts = String(value || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!parts.length || parts.length > COMPARE_MAX || parts.some((s) => !SLUG_RE.test(s))) return null;
  return [...new Set(parts)];
}

/** Listeye ekler ya da listeden çıkarır. Liste doluysa eklenmez: { list, full: true }. */
export function toggleSlug(list, slug) {
  const cur = cleanSlugs(list);
  if (cur.includes(slug)) return { list: cur.filter((s) => s !== slug), full: false };
  if (cur.length >= COMPARE_MAX) return { list: cur, full: true };
  return { list: SLUG_RE.test(slug) ? [...cur, slug] : cur, full: false };
}

const text = (v) => (v == null ? '' : [].concat(v).map((x) => String(x ?? '').trim()).filter(Boolean).join(', '));
const norm = (s) => s.toLocaleLowerCase('tr-TR').replace(/\s+/g, ' ').trim();

/**
 * Özellik satırları: ürünlerin tüm özellik adlarının birleşimi (ilk görülme sırasıyla). Değeri olmayan hücre "—" olur.
 * "Marka" özelliği atlanır: tablonun kendi Marka satırı vardır (iki kez görünmesin).
 * differs: en az iki ürün varken değerler (büyük-küçük harf ve boşluk farkı gözetmeksizin) birbirinden farklıysa true.
 */
export function attrRows(products) {
  const keys = [];
  for (const p of products) for (const k of Object.keys(p.attrs || {})) if (!keys.includes(k) && norm(k) !== 'marka') keys.push(k);
  return keys.map((k) => {
    const values = products.map((p) => text(p.attrs?.[k]) || '—');
    return { key: k, values, differs: differs(values) };
  });
}

export function differs(values) {
  return values.length > 1 && new Set(values.map((v) => norm(String(v)))).size > 1;
}
