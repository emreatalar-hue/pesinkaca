// Ürün kodu takma adları (sku_aliases): kodu değişen ürünlerin eski kodları (Emre'nin kararı, 2026-12-22: Saçar'la kesin eşleşen Atalar
// ürünlerinin kodu Saçar'ın stok koduna çevrilir; lib/sync/sacar-apply.js). Eski kodla gelen her şey (tarayıcıdaki sepet, paylaşılan
// sepet, data/descriptions.json, data/images.json, data/removed.json) aynı ürüne (kimlik) yönlenir; sipariş satırlarındaki kod geçmiş
// kayıttır, değişmez. Anahtar old_key = BÜYÜK eski kod.
import { many } from './db.js';

/** SQL: ürün bu kodu (ya da eski kodu olarak) taşıyor mu. param: tek kod parametresi ("$1"); t: tablo öneki. */
// Yalnız kodu değişen aynı ürün (source 'sacar'); silinip yerine yeni ürün eklenen ürünlerin eski kodu ('replace') elle açıklama /
// fotoğraf / kaldırma girdilerini yeni ürüne taşımaz (yeni ürün Saçar'dan sıfırdan gelir).
export const SKU_IS = (param, t = '') => `(upper(${t}sku) = upper(${param}) OR ${t}id IN (SELECT product_id FROM sku_aliases WHERE source = 'sacar' AND old_key = upper(${param})))`;
/** SQL: ürün kodlarından biri (BÜYÜK harfli dizi parametresi) bu ürünün kodu ya da eski kodu mu. */
export const SKU_IN = (param, t = '') => `(upper(${t}sku) = ANY(${param}) OR ${t}id IN (SELECT product_id FROM sku_aliases WHERE source = 'sacar' AND old_key = ANY(${param})))`;

/**
 * Kodları bugünkü ürünlere çözer (sepet, paylaşılan sepet; tüm takma adlar: kodu değişen ürün ve yerine yeni ürün eklenen ürün): Map(verilen kod → { id, sku (bugünkü kod), renamed }). Sitede olmayan kod haritada yoktur.
 * where: ek SQL koşulu (ör. "NOT p.pending"); cols: ek sütunlar.
 */
export async function resolveSkus(skus, { where = 'true', cols = '' } = {}) {
  const list = [...new Set((skus || []).map((s) => String(s)))];
  if (!list.length) return new Map();
  const up = list.map((s) => s.toUpperCase());
  const rows = await many(
    `SELECT p.id, p.sku${cols ? `, ${cols}` : ''}, a.old_key FROM products p LEFT JOIN sku_aliases a ON a.product_id = p.id AND a.old_key = ANY($2)
      WHERE (p.sku = ANY($1) OR a.old_key IS NOT NULL) AND ${where}`,
    [list, up]
  );
  const bySku = new Map(rows.map((r) => [r.sku, r]));
  const byOld = new Map(rows.filter((r) => r.old_key).map((r) => [r.old_key, r]));
  const out = new Map();
  for (const s of list) {
    const r = bySku.get(s) || byOld.get(s.toUpperCase());
    if (r) out.set(s, { ...r, renamed: r.sku !== s });
  }
  return out;
}
