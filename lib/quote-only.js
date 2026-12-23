// Fiyatı gösterilmeyen, "fiyat teklifi al" ile satılan ürünler (Emre'nin kararı, 2026-12-23: Honda, Yamaha, Tohatsu, Parsun, Suzuki
// dıştan takma motorları; lib/sync/teklif.js). Saf modül: veritabanına dokunmaz (testler doğrudan kullanır).
//
// Kural: products.quote_only = true olan ürünün fiyatı 0'dır (eşitleme yazar; yönetici elle fiyat giremez). Ürün sayfada, kategoride,
// aramada ve site haritasında görünür, "satışta" sayılır; ama fiyatı gösterilmez, sepete eklenemez (sepet/sipariş fiyatsız satırı reddeder,
// lib/price-guard.js), Google Merchant feed'ine, ana sayfaya, vitrinlere, karşılaştırmaya ve "benzer ürünler"e girmez (hepsi price > 0
// ister), ürün JSON-LD'si yazılmaz (Offer.price zorunlu; lib/seo.js), kargo / kargoya veriliş / havale kutusu gösterilmez.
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
export const quoteWhatsappText = (p, url) => `Merhaba, ${p.name} (Kod: ${shownCode(p)}) için fiyat teklifi almak istiyorum. ${url}`;

// Teklif kataloğu ürün kodu (lib/sync/teklif.js teklifSku): MARKA-MODELKODU. Müşteriye bu iç biçim gösterilmez (Emre'nin kararı, 2026-12-23):
// "Kod" satırında marka + model kodu yazar ("Yamaha F20GMHS"); ürün adı tam hâliyle (şaft, marş, kumanda) kalır.
export const TEKLIF_PREFIXES = Object.freeze({ HONDA: 'Honda', YAMAHA: 'Yamaha', TOHATSU: 'Tohatsu', PARSUN: 'Parsun', SUZUKI: 'Suzuki' });
const TEKLIF_SKU_RE = /^(HONDA|YAMAHA|TOHATSU|PARSUN|SUZUKI)-([A-Z0-9][A-Z0-9./-]{1,39})$/;

/**
 * Müşteriye gösterilen ürün kodu. x: SKU metni ya da ürün satırı ({ sku, source }). Satırın kaynağı biliniyorsa yalnız 'teklif'
 * ürünlerinde, bilinmiyorsa (sipariş satırı, e-posta) yalnız teklif SKU biçiminde "Marka MODEL" yazılır; diğer kodlar olduğu gibi.
 */
export function shownCode(x) {
  const sku = typeof x === 'string' ? x : String(x?.sku ?? '');
  if (x && typeof x === 'object' && x.source && x.source !== 'teklif') return sku;
  const m = TEKLIF_SKU_RE.exec(sku);
  return m ? `${TEKLIF_PREFIXES[m[1]]} ${m[2]}` : sku;
}
