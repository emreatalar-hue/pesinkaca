// Dar kutularda kesilmeyen yer tutucu: sığan ilk (en uzun) metin seçilir. Tarayıcıda ve sunucuda çalışır (Node modülü yok).

/** Başlıktaki arama kutusunun yer tutucuları (uzundan kısaya). */
export const SEARCH_PLACEHOLDERS = Object.freeze(['Ürün, marka ya da kod ara', 'Ürün ya da kod ara', 'Ürün ara']);

/** avail: kullanılabilir genişlik (px); measure(metin) → metnin genişliği (px). Hiçbiri sığmazsa en kısası. */
export function pickFit(avail, measure, list = SEARCH_PLACEHOLDERS) {
  for (const t of list) if (measure(t) <= avail - 1) return t;
  return list[list.length - 1];
}

/** Kategori içi arama kutusu. */
export const CATEGORY_PLACEHOLDERS = Object.freeze(['Bu kategoride ürün ya da kod ara', 'Ürün ya da kod ara', 'Ürün ara']);
/** Ana sayfa "Tüm ürünler" arama kutusu. */
export const LIST_PLACEHOLDERS = Object.freeze(['Ürün adı ya da ürün kodu ara', 'Ürün ya da kod ara', 'Ürün ara']);
