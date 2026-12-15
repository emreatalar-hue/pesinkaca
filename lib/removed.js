// data/removed.json: sitede hiç listelenmeyecek ürünler (ürün kodu → neden), ör. aynı ürünün mükerrer kayıtları.
// Bu ürünler her eşitlemeden sonra gizlenir (pending = true, in_stock = false): listelerde, aramada, site haritasında, Google
// feed'inde ve sepette görünmez; ürün sayfası 404 döner. Kaynak beslemede kalsalar da eşitleme onları yeniden açmaz
// (pending yalnız açıklama yazılınca kalkar; yeniden yazım bu ürünleri atlar). Satır silinmez: kod listeden çıkarılırsa ürün
// bir sonraki eşitleme/yeniden yazımda geri gelir.
import { readFile } from 'node:fs/promises';

/** Gizlenecek ürün kodları (BÜYÜK harf). Dosya yoksa ya da bozuksa boş liste. */
export async function removedSkus() {
  try {
    const data = JSON.parse(await readFile(new URL('../data/removed.json', import.meta.url), 'utf8'));
    return Object.keys(data && typeof data === 'object' && !Array.isArray(data) ? data : {})
      .map((s) => String(s).trim().toUpperCase())
      .filter(Boolean);
  } catch {
    return [];
  }
}

/** data/removed.json'daki ürünleri gizler; gizlenen (değişen) satır sayısını döner. */
export async function applyRemovedProducts(log = () => {}) {
  const skus = await removedSkus();
  if (!skus.length) return 0;
  const { query } = await import('./db.js');
  const r = await query(
    `UPDATE products SET pending = true, in_stock = false, updated_at = now()
      WHERE upper(sku) = ANY($1::text[]) AND (NOT coalesce(hold_pending, pending) OR coalesce(source_in_stock, in_stock))`,
    [skus]
  );
  if (r.rowCount) log(`Kaldırılan ürünler: ${r.rowCount} ürün gizlendi (data/removed.json).`);
  return r.rowCount;
}
