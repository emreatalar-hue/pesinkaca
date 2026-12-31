// Fiyatı gösterilmeyen, "fiyat teklifi al" ile satılan ürünler (Emre'nin kararı, 2026-12-23: Honda, Yamaha, Tohatsu, Parsun, Suzuki
// dıştan takma motorları; lib/sync/teklif.js). Saf modül: veritabanına dokunmaz (testler doğrudan kullanır).
//
// Kural: products.quote_only = true olan ürünün fiyatı 0'dır (eşitleme yazar; yönetici elle fiyat giremez). Ürün sayfada, kategoride,
// aramada ve site haritasında görünür, "satışta" sayılır; ama fiyatı gösterilmez, sepete eklenemez (sepet/sipariş fiyatsız satırı reddeder,
// lib/price-guard.js), Google Merchant feed'ine, ana sayfaya, vitrinlere ve karşılaştırmaya girmez (hepsi price > 0 ister); "benzer
// ürünler"de yalnız başka bir teklif ürününün sayfasında görünür (lib/catalog.js relatedProducts), ürün JSON-LD'si yazılmaz (Offer.price zorunlu; lib/seo.js), kargo / kargoya veriliş / havale kutusu gösterilmez.
// Fiyat listesi (data/marine-outboard-prices.json) bir koda fiyat verince ürün normal fiyatlı ürüne döner (quote_only = false).

/** Ürün satırı (veritabanı ya da paketlenmiş satır) teklif ürünü mü? */
export const isQuoteOnly = (p) => Boolean(p && (p.quote_only === true || p.quote === true));

/** Sitede listelenen ürünler: fiyatlı olanlar ve teklif ürünleri. t: tablo öneki ("p."). */
export const LISTED_SQL = (t = '') => `(${t}price > 0 OR ${t}quote_only)`;

/** Kartta ve ürün sayfasında fiyat yerine yazan metin. */
export const QUOTE_LABEL = 'Fiyat için teklif alın';
export const QUOTE_BADGE = 'Satışta';

/** WhatsApp numarası: WHATSAPP_NUMARA (yalnız rakam, ülke koduyla, ör. 905xxxxxxxxx) yoksa satıcının mobil hattı (SATICI_GSM). */
export function quoteWhatsapp(seller = {}, env = process.env) {
  const own = String(env.WHATSAPP_NUMARA || '').replace(/\D/g, '');
  if (own.length >= 10 && own.length <= 15) return own;
  return String(seller.mobile || '').trim();
}

/** WhatsApp'a hazır mesaj: ürün adı, kodu ve adresi. */
// WhatsApp açılış metni Emre'nin kalıbıyla (2026-12-31): "Merhaba Pesinkaça! … hakkında bilgi alabilir miyim?"
export const quoteWhatsappText = (p, url) => `Merhaba Pesinkaça! ${p.name} hakkında bilgi alabilir miyim? ${url}`;

// Teklif kataloğu ürün kodu (lib/sync/teklif.js teklifSku): MARKA-MODELKODU. Müşteriye bu iç biçim gösterilmez (Emre'nin kararı, 2026-12-23):
// "Kod" satırında marka + model kodu yazar ("Yamaha F20GMHS"); ürün adı tam hâliyle (şaft, marş, kumanda) kalır.
export const TEKLIF_PREFIXES = Object.freeze({ HONDA: 'Honda', YAMAHA: 'Yamaha', TOHATSU: 'Tohatsu', PARSUN: 'Parsun', SUZUKI: 'Suzuki' });
const TEKLIF_SKU_RE = /^(HONDA|YAMAHA|TOHATSU|PARSUN|SUZUKI)-([A-Z0-9][A-Z0-9./-]{1,39})$/;

/**
 * Müşteriye gösterilen ürün kodu. x: ürün / sepet / sipariş satırı. Önce satırdaki hazır değer (codeShown; sipariş satırında sipariş anında
 * saklanan shown_code), yoksa yalnız kaynağı 'teklif' olan ürünün SKU'su "Marka MODEL" olur; diğer her şeyde SKU olduğu gibi. Kaynağı
 * bilinmeyen düz metin (yalnız SKU) hiçbir zaman çevrilmez (başka kaynağın "SUZUKI-..." kodu yanlışlıkla değişmesin).
 */
export function shownCode(x) {
  if (!x || typeof x !== 'object') return String(x ?? '');
  if (x.codeShown) return String(x.codeShown);
  if (x.shown_code) return String(x.shown_code);
  const sku = String(x.sku ?? '');
  if (x.source !== 'teklif') return sku;
  const m = TEKLIF_SKU_RE.exec(sku);
  return m ? `${TEKLIF_PREFIXES[m[1]]} ${m[2]}` : sku;
}
/** Satıra eklenecek gösterim kodu: yalnız SKU'dan farklıysa (teklif ürünü) değer, yoksa undefined (satır büyümesin). */
export const codeShownOf = (r) => {
  const c = shownCode(r);
  return c !== String(r?.sku ?? '') ? c : undefined;
};
