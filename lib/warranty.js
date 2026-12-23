// Ürün sayfası güven listesindeki garanti satırı (Emre'nin kararı, 2026-12-16).
// Kadıoğlu / Kadmec / Nutmec ürünleri (kaynak 'kadmec' ya da markası bunlardan biri) ve KBK otomotiv parçaları (kaynak 'kbk')
// üretici garantilidir; marintek.store kaynaklı ürünlerde (kaynak 'marintek') ve markası X-Cape olan tüm ürünlerde (hangi kaynaktan
// gelirse gelsin; X-Cape'in fiyat/stok otoritesi marintek) "Türkiye distribütörü garantili ürünler" (Emre'nin kararı, 2026-12-21); diğer ürünlerde "Resmi dağıtıcı garantili ürünler" yazar. Saf modül (veritabanına dokunmaz).

const ascii = (s) => String(s || '').replace(/ı/g, 'i').replace(/İ/g, 'I').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const MAKER_BRANDS = ['kadioglu', 'kadmec', 'nutmec'];
export const MAKER_SOURCES = Object.freeze(['kadmec', 'kbk']);

/** Ürün üretici garantili mi? p: { source, brand } (veritabanı satırı). */
export function isMakerWarranty(p) {
  if (!p) return false;
  if (MAKER_SOURCES.includes(p.source)) return true;
  const b = ascii(p.brand).replace(/[^a-z0-9]/g, '');
  return Boolean(b) && MAKER_BRANDS.some((m) => b.includes(m));
}

/** Güven listesindeki satır: { strong, rest } — "<strong>Üretici</strong> garantili ürünler." */
export const DISTRIBUTOR_SOURCES = Object.freeze(['marintek']);
/** Türkiye distribütörü garantili mi: kaynak marintek ya da marka X-Cape. */
export const isDistributorWarranty = (p) => Boolean(p) && (DISTRIBUTOR_SOURCES.includes(p.source) || /^x-?cape$/i.test(String(p.brand || '').trim()));
// Teklif kataloğu (source 'teklif', dıştan takma motorlar): "Türkiye distribütörü garantili ürünler" (marintek ile aynı; Emre'nin kararı,
// 2026-12-23). null yapılırsa satır gösterilmez.
export const TEKLIF_WARRANTY = Object.freeze({ strong: 'Türkiye distribütörü', rest: 'garantili ürünler.' });
/** Ürün sayfası güven listesindeki satır ya da null (satır gösterilmez). */
export const warrantyLine = (p) =>
  p?.source === 'teklif'
    ? TEKLIF_WARRANTY
    : isDistributorWarranty(p)
    ? { strong: 'Türkiye distribütörü', rest: 'garantili ürünler.' }
    : isMakerWarranty(p)
      ? { strong: 'Üretici', rest: 'garantili ürünler.' }
      : { strong: 'Resmi dağıtıcı', rest: 'garantili ürünler.' };
