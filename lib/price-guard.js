// Fiyat koruması (Emre'nin kararı, 2026-12: "fiyatı 0 olanları stok dışı yaparak koru"). Fiyatı 0, negatif, boş ya da sayı
// olmayan ürün hiçbir yerde satılmaz: eşitleme stok dışı kaydeder (lib/sync/run.js), sepet/sipariş reddeder (lib/shop.js),
// ürün sayfası fiyat yerine iletişim notu gösterir, site haritası ve JSON-LD fiyat yazmaz. Saf modül (testler doğrudan kullanır).

/** Fiyat satışa uygun mu? */
export const isPriced = (price) => {
  if (price === null || price === undefined || price === '') return false;
  const n = Number(price);
  return Number.isFinite(n) && n > 0;
};

export const UNPRICED_ERROR = 'Sepetinizdeki bazı ürünlerin fiyatı belirlenmemiş; bu ürünler sipariş edilemez. Fiyat bilgisi için bize ulaşın ya da ürünü sepetten çıkarıp tekrar deneyin.';

/** Sepet satırları: fiyatsız satır stokta sayılmaz (ara toplama ve kargoya girmez) ve unpriced olarak işaretlenir. */
export function guardLines(lines) {
  for (const l of lines) {
    if (!isPriced(l.price)) {
      l.unpriced = true;
      l.inStock = false;
    }
  }
  return lines;
}

/**
 * Eşitleme: kaynaktan gelen ürünün fiyatı 0 / negatif / boşsa ürün stok dışı kaydedilir; fiyat sütunu boş olamadığı için 0
 * yazılır. Kaynakta fiyat yeniden gelince ürün kendiliğinden satışa açılır. Dönüş: ürün korumaya alındıysa true.
 */
export function guardPrice(it) {
  if (isPriced(it.price)) {
    it.price = Number(it.price);
    return false;
  }
  it.price = 0;
  it.inStock = false;
  return true;
}
