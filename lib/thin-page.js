// Zayıf stoksuz ürün sayfaları (Emre'nin kararı, 2026-12-16): stokta OLMAYAN ve açıklaması boş ya da başlıkla aynı olan ürün
// sayfaları arama dizinine alınmaz (robots: noindex, follow). Sayfa açık kalır ve 200 döner; stoktaki ya da açıklamalı ürünler
// değişmez. Site haritası zaten yalnız stoktaki ürünleri içerir (app/sitemap.js).

const plain = (html) =>
  String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
// Karşılaştırma için: küçük harf (tr-TR), yalnız harf ve rakamlar.
const key = (s) => String(s || '').toLocaleLowerCase('tr-TR').replace(/[^\p{L}\p{N}]+/gu, '');

/** Ürünün açıklaması (description_html, yoksa short_html) boş ya da yalnız başlığın tekrarı mı? */
export function hasThinDescription(p) {
  const text = plain(p?.description_html) || plain(p?.short_html);
  if (!text) return true;
  return key(text) === key(p?.name);
}

/** Bu ürün sayfası noindex olmalı mı: stokta değil ve açıklaması zayıf. */
export const isThinOutOfStock = (p) => Boolean(p) && !p.in_stock && hasThinDescription(p);
