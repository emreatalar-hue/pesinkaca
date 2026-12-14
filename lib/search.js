// Site araması: ürün adında ya da kodunda geçen tüm kelimeler (Türkçe harfler ve büyük/küçük harf farkı gözetilmez).
import { many } from './db.js';
import { memoize } from './memo.js';
import { isAutoPart } from './shipping.js';

// 'I' de açıkça 'i' yapılır: veritabanı tr_TR yerel ayarındaysa lower('I') = 'ı' olur ve JS ile eşleşmez.
export const FOLD_FROM = 'ıİIişŞğĞüÜöÖçÇâÂîÎûÛ';
export const FOLD_TO = 'iiiissgguuoocc' + 'aaiiuu';
// Veritabanındaki translate(...) ile aynı eşleme: önce Türkçe harfler sadeleşir, sonra küçük harfe çevrilir.
const fold = (s) => {
  let out = String(s || '');
  for (let i = 0; i < FOLD_FROM.length; i++) out = out.split(FOLD_FROM[i]).join(FOLD_TO[i]);
  return out.toLowerCase();
};

/** Arama terimleri: en fazla 6 kelime, her biri 1-40 karakter; LIKE özel karakterleri kaçırılır. */
export function searchTerms(q) {
  return fold(String(q || '').slice(0, 120))
    .split(/[^a-z0-9.,/-]+/)
    .map((t) => t.replace(/[.,/-]+$/g, '').slice(0, 40))
    .filter((t) => t.length >= 2 || /\d/.test(t))
    .slice(0, 6)
    .map((t) => t.replace(/[\\%_]/g, '\\$&'));
}

// Aynı arama 60 sn süreç içinde saklanır (en çok 100 farklı arama); anahtar sadeleştirilmiş terimlerdir.
const cachedSearch = memoize((key) => runSearch(...JSON.parse(key)), { ttlMs: 60_000, max: 100 });

export async function searchProducts(q, limit = 300) {
  const terms = searchTerms(q);
  if (!terms.length) return [];
  return cachedSearch(JSON.stringify([terms, Math.max(1, Math.min(500, Number(limit) || 300))]));
}

async function runSearch(terms, limit) {
  const hay = `lower(translate(name || ' ' || sku, $1, $2))`;
  const conds = terms.map((_, i) => `${hay} LIKE '%' || $${i + 3} || '%'`).join(' AND ');
  const rows = await many(
    `SELECT id, sku, name, price, in_stock, group_slug, slug, thumb, price_label, source FROM products
      WHERE price > 0 AND NOT pending AND ${conds}
      ORDER BY in_stock DESC, (lower(translate(name, $1, $2)) LIKE $${terms.length + 3} || '%') DESC, price DESC
      LIMIT ${limit}`,
    [FOLD_FROM, FOLD_TO, ...terms, terms[0]]
  );
  return rows.map((r) => ({ id: r.id, sku: r.sku, name: r.name, price: Number(r.price), inStock: r.in_stock, group: r.group_slug, slug: r.slug, thumb: r.thumb, label: r.price_label, auto: isAutoPart(r) }));
}
