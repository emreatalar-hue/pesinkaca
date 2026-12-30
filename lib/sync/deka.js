// dekamarine.com (Deka Marine; Ticimax, mağaza 59002) kaynağı: saf ayrıştırma + kurallar (Emre'nin kararı, 2026-12-30: "dekamarine.com'daki
// tüm ürünleri çek, fiyat %5 indirimli koy, stok takibini aynı Marintek gibi takip et"). Kapatmak için DEKA=0.
// - Liste/ürün sayfası ayrıştırması ve istek oturumu ortak Ticimax modülünden (lib/sync/ticimax.js; karfoshop ile aynı kod).
// - Fiyat: dekamarine'de gösterilen müşteri fiyatı (ürünler USD/EUR fiyatlı, sitede TL'ye çevrilmiş ve "+ KDV" gösteriliyor → net + KDV
//   = ürün sayfasındaki "KDV Dahil" tutar) × (1 − DEKA_INDIRIM/100, varsayılan %5), kuruşa yuvarlı. Liste (üstü çizili) fiyat yazılmaz
//   (marintek gibi). Yalnız TL tutar okunur; 0 / okunamayan fiyat yazılmaz.
// - Stok (marintek gibi): yalnız dekamarine'de satın alınabilir (inStock), stok adedi > 0, fiyatı okunan ve sayfası etkin ürün stoktadır.
// - robots.txt yasakları (/Print/, /Handlers/, /Uploads/languages/, /Templates/, /cdn-cgi/) hiç istenmez; yalnız www.dekamarine.com; her
//   istek süreçler arası kapıdan en az DEKA_DELAY_MS (varsayılan 4 sn, en az 3 sn); tarayıcı kimliği dürüst (pesinkaca-sync/1.0).
// - Açıklama: dekamarine metni sitede YAYINLANMAZ (karfoshop gibi); yalnız yeniden yazım kaynağıdır. Yeniden yazım istemine bu kaynağa özgü
//   yapı notu eklenir (dekaRewriteNote; atalarmarine.com da dekamarine ürünlerini kullanıyor, metinler farklı olmalı).
import { ticimaxSource, TICIMAX_UA, ROBOTS_DISALLOW, allowedPath, minimalDesc, plainText, copiesSource, duplicateCodes, text } from './ticimax.js';
import { baseName, inchMarks } from './marintek.js';
import { validGtin } from '../merchant-feed.js';
import { DEKA_PREFIXES } from '../img-src.js';

export const DEKA_HOST = 'www.dekamarine.com';
export const DEKA_BASE = `https://${DEKA_HOST}`;
export const DEKA_UA = TICIMAX_UA;
export const DEKA_STORE = 59002;
export const PAGE_SIZE = 100;
export const MAX_DESC_IMAGES = 30;
export { ROBOTS_DISALLOW, allowedPath, minimalDesc, plainText, copiesSource, duplicateCodes };

/** İstekler arası en kısa süre (ms): DEKA_DELAY_MS (varsayılan 4.000), en az 3.000. atalarmarine.com da aynı siteyi okuyor: nazik olalım. */
export const dekaDelay = (env = process.env) => Math.max(3000, Math.floor(Number(env.DEKA_DELAY_MS)) || 4000);

/** İndirim yüzdesi (DEKA_INDIRIM, varsayılan 5). Geçersiz, negatif ya da %50 ve üstüyse 5. */
export function dekaRate(env = process.env) {
  const raw = env.DEKA_INDIRIM;
  const v = Number(raw ?? 5);
  return raw !== undefined && String(raw).trim() !== '' && Number.isFinite(v) && v >= 0 && v < 50 ? v : 5;
}

// dekamarine: ürünler USD/EUR fiyatlı, gösterilen tutar TL (foreignOk); ~6.600 ürün = 67 sayfa (en çok 150); Ticimax varsayılan sıralaması
// (2026-12-30 denemesinde 67 sayfada 6.598 tekil ürün, tekrar/eksik yok).
const T = ticimaxSource({ host: DEKA_HOST, store: DEKA_STORE, name: 'deka', imagePrefixes: DEKA_PREFIXES, maxDescImages: MAX_DESC_IMAGES, foreignOk: true, orderBy: null, maxPages: 150, pageSize: PAGE_SIZE });
export const { listUrl, toListItem, parseListPage, validateListing, makeSession, crawlListing, parseDetail, descImages, sourceDesc } = T;

const round2 = (n) => Math.round(n * 100) / 100;

/** Bizim fiyatımız: dekamarine KDV dahil TL fiyatı × (1 − indirim/100), kuruşa yuvarlı. Geçersiz girdi → null (0 asla yazılmaz). */
export function dekaPrice(shown, indirim = dekaRate()) {
  const n = Number(shown);
  if (!(n > 0)) return null;
  const p = round2(n * (1 - indirim / 100));
  return p > 0 ? p : null;
}

// --- Marka ve ad ---------------------------------------------------------------------------------------------------------------

const fold = (s) => text(s).replace(/ı/g, 'i').replace(/İ/g, 'I').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
export const brandKey = (s) => fold(s).replace(/ /g, '');

// dekamarine'de büyük harfle ya da farklı yazılan markaların sitedeki yazımı (marintek ürünlerindeki yazımla aynı olsun; marka süzgeci
// bölünmesin). Tabloda olmayan marka, sitedeki marintek markalarından aynı yazılanı (siteBrands) ya da başlık düzenini alır.
const BRAND_FIX = {
  QUICKSIGMAR: 'Quick', MARKASIZ: '', KWINGMETAL: 'Kwing Metal', VICTRONENERGY: 'Victron Energy', MANSHIP: 'Manship', FIREBOYXINTEX: 'Fireboy-Xintex',
  EWPRODUCTS: 'E&W Products', I2SYSTEMS: 'I2Systems', PSSSHAFTSEAL: 'PSS Shaft Seal', SEAWORLD: 'Seaworld', TMC: 'TMC', MSI: 'MSI', MAGICEZY: 'MagicEzy',
  HEROSAS: 'Hero SAS', POLYFORMUS: 'Polyform', SEAHAWK: 'Sea Hawk', CLINAZUR: 'Clin Azur', MARINETOWN: 'Marine Town', ADECOSRL: 'Adeco SRL', HAHNGASFEDERN: 'Hahn Gasfedern', KORDIPLIK: 'Kord İplik', TELLARINIPOMPE: 'Tellarini Pompe', LUMISHORE: 'Lumishore',
};

/** Sitedeki marka adı. siteBrands: Map(brandKey → sitedeki yazım) (marintek ürünlerinin markaları). "Markasız" → '' (marka yok). */
export function dekaBrand(raw, siteBrands = new Map()) {
  const k = brandKey(raw);
  if (!k) return '';
  if (Object.hasOwn(BRAND_FIX, k)) return BRAND_FIX[k];
  if (siteBrands.has(k)) return siteBrands.get(k);
  return text(raw)
    .split(/\s+/)
    // Kısa kısaltmalar (TMC, SRL) büyük kalır; Türkçe harfli kelime Türkçe, diğerleri İngilizce küçük harfle ("MARINE" → "Marine").
    .map((w) => (Array.from(w).length <= 3 && /^[\p{Lu}\d&-]+$/u.test(w) ? w : w[0] + w.slice(1).toLocaleLowerCase(/[ÇĞİÖŞÜçğöşü]/.test(w) ? 'tr-TR' : 'en')))
    .join(' ');
}

/** Ürünün sitedeki adı: marintek ad kuralı (marka başlıkta yoksa başa; tamamen BÜYÜK başlık Türkçe başlık düzeni; inç işareti düz tırnak). */
export const dekaName = (title, brand) => inchMarks(baseName({ title: String(title || '').replace(/\s+/g, ' '), brand: brand || '' })).slice(0, 250);

/** Ürün kodu (SKU): dekamarine stok kodu; boş, 4 karakterden kısa, katalogda tekrarlanan ya da sitede başka üründe kullanılan kodda DEKA-<kimlik>. */
export function skuFor(item, dupCodes = new Set(), taken = new Set()) {
  const c = String(item.code || '').trim();
  if (!c || c.length < 4 || /\s/.test(c) || dupCodes.has(c.toUpperCase()) || taken.has(c.toUpperCase())) return `DEKA-${item.id}`;
  return c;
}

/** Barkod (listede ya da ürün sayfasında; denetim basamağı doğruysa). */
export const dekaGtin = (it, d) => validGtin(d?.gtin || d?.barcode || it?.barcode) || null;

// --- Yeniden yazım (lib/rewrite.js) -----------------------------------------------------------------------------------------------

/**
 * dekamarine ürünlerine özgü yazım notu (Emre, 2026-12-30: atalarmarine.com da aynı ürünleri dekamarine'den alıyor; iki sitenin metinleri
 * farklı olmalı). pesinkaca'nın kendi istem düzenine (lib/rewrite.js SYSTEM / lib/rewrite-short.js) eklenir; kurallar (uydurma yok,
 * kaynak cümlesi kopyalanmaz) aynen geçerlidir.
 */
export const DEKA_NOTE = `Bu ürün için yazım düzeni (pesinkaca.com'a özgü):
- Girişte ürünün teknede ne işe yaradığını, hangi işte kullanıldığını anlat (yalnız kaynaktaki bilgiyle).
- Ardından "Öne çıkan özellikler" bölümünde temel teknik bilgileri <ul> listesiyle ver (kaynaktaki ölçü ve değerlerle, birimleri değiştirmeden).
- Sonda "Seçerken dikkat" başlıklı kısa bir bölümde uyum, ölçü ya da kullanım için dikkat edilecek noktayı yalnız kaynaktaki bilgilerden yaz; kaynakta yoksa bu bölümü yazma.
- Cümle başlarını çeşitlendir; her cümleye ürün adıyla ya da "Bu ürün" ile başlama.
- Kaynak metindeki hiçbir cümleyi ya da 8 kelimelik diziyi aynen kullanma.`;
export const DEKA_NOTE_SHORT = 'Ek not (pesinkaca.com düzeni): metne ürünün teknede ne işe yaradığıyla başla; cümle başlarını çeşitlendir; kaynak cümleleri aynen kullanma.';

/** Yazım istemi: dekamarine ürününde nota eklenmiş istem, diğer kaynaklarda istem aynen. */
export const dekaRewriteNote = (p, prompt, short = false) => (p?.source === 'deka' ? `${prompt}\n\n${short ? DEKA_NOTE_SHORT : DEKA_NOTE}` : prompt);
