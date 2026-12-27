// data/removed.json: sitede hiç listelenmeyecek ürünler (ürün kodu → neden), ör. aynı ürünün mükerrer kayıtları.
// Bu ürünler her eşitlemeden sonra gizlenir (pending = true, in_stock = false): listelerde, aramada, site haritasında, Google
// feed'inde ve sepette görünmez; ürün sayfası 404 döner. data/removed-redirects.json'da karşılığı (kaldırılan kod → kalan kod) varsa
// 404 yerine eski adres kalan ürüne kalıcı yönlenir (slug_redirects; app/urun/[slug]/page.js). Kaynak beslemede kalsalar da eşitleme onları yeniden açmaz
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

/** Kaldırılan mükerrer kayıt → sitede kalan kayıt: [{ from, to }] (BÜYÜK harf). Yalnız data/removed.json'da da olan kodlar geçerlidir. */
export async function removedRedirects() {
  try {
    const data = JSON.parse(await readFile(new URL('../data/removed-redirects.json', import.meta.url), 'utf8'));
    const removed = new Set(await removedSkus());
    return Object.entries(data && typeof data === 'object' && !Array.isArray(data) ? data : {})
      .map(([from, to]) => ({ from: String(from).trim().toUpperCase(), to: String(to).trim().toUpperCase() }))
      .filter((x) => x.from && x.to && removed.has(x.from) && !removed.has(x.to));
  } catch {
    return [];
  }
}

/** data/removed.json'daki ürünleri gizler; gizlenen (değişen) satır sayısını döner. */
export async function applyRemovedProducts(log = () => {}) {
  // Saçar'dan yeniden eklenip yerine geçilen eski ürünler (source 'replaced', lib/sync/sacar-apply.js SACAR_REPLACE) de her turda gizlenir.
  const skus = await removedSkus();
  const { query } = await import('./db.js');
  const r = await query(
    `UPDATE products SET pending = true, in_stock = false, updated_at = now()
      WHERE (upper(sku) = ANY($1::text[]) OR id IN (SELECT product_id FROM sku_aliases WHERE source = 'sacar' AND old_key = ANY($1::text[])) OR source = 'replaced') AND (NOT coalesce(hold_pending, pending) OR coalesce(source_in_stock, in_stock))`,
    [skus]
  );
  if (r.rowCount) log(`Kaldırılan ürünler: ${r.rowCount} ürün gizlendi (data/removed.json, yerine yenisi eklenenler).`);
  // Kalan ürün görünürken eski adres ona yönlenir. Her turda güvenle çalışır (değişiklik yoksa yazmaz).
  const pairs = await removedRedirects();
  if (pairs.length) {
    const d = await query(
      `INSERT INTO slug_redirects (old_slug, new_slug, reason)
       SELECT o.slug, n.slug, 'Mükerrer: ' || n.sku || ' kalır' FROM unnest($1::text[], $2::text[]) AS x(f, t)
         JOIN products o ON upper(o.sku) = x.f AND o.pending JOIN products n ON upper(n.sku) = x.t AND NOT n.pending
       ON CONFLICT (old_slug) DO UPDATE SET new_slug = EXCLUDED.new_slug, reason = EXCLUDED.reason WHERE slug_redirects.new_slug <> EXCLUDED.new_slug`,
      [pairs.map((x) => x.from), pairs.map((x) => x.to)]
    );
    if (d.rowCount) log(`Mükerrer ürün yönlendirmesi: ${d.rowCount} eski adres kalan ürüne yönlendirildi.`);
  }
  return r.rowCount;
}
