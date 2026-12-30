// karfoshop.com (Karfo Karacasulu, resmi distribütör; Ticimax) kaynağı: saf ayrıştırma + istek oturumu (Emre'nin kararları, 2026-12-28:
// "buradaki tüm ürünleri al", fiyat birebir, stok buradan, açıklamalar hepsi özgün, açıklamadaki görseller kalsın).
// - Fiyat/stok: Ticimax ürün listesi uç noktası (/api/product/GetProductList; tüm katalog 100'lük sayfalarla ≈ 6 istek). Fiyat = sitede
//   gösterilen satış (sepet) fiyatı (productCartPriceStr, TL, KDV dahil; üstü çizili fiyat yazılmaz). Yalnız TRY.
// - Ürün sayfası (productDetailModel): barkod (GTIN), kategori yolu, fotoğraflar, açıklama (yalnız yeniden yazım kaynağı ve açıklama
//   görselleri için; karfoshop metni sitede yayınlanmaz).
// - robots.txt yasakları (/Print/, /Handlers/, /Uploads/languages/, /Templates/, /cdn-cgi/) hiç istenmez; her istek süreçler arası kapıdan
//   (lib/source-gate.js) en az KARFO_DELAY_MS (≥ 3 sn) arayla geçer; tarayıcı kimliği dürüsttür (pesinkaca-sync/1.0).
import { feedTitleCase, isKnownWord, ACRONYMS } from '../feed-title.js';
import { KARFO_PREFIXES } from '../img-src.js';
import { ticimaxSource, TICIMAX_UA, ROBOTS_DISALLOW as TICIMAX_DISALLOW, allowedPath as ticimaxAllowed, parseTL as ticimaxParseTL, scriptJson as ticimaxScriptJson, descriptionBlock as ticimaxDescriptionBlock, plainText as ticimaxPlainText, copiesSource as ticimaxCopiesSource, minimalDesc as ticimaxMinimalDesc, duplicateCodes as ticimaxDuplicateCodes, text } from './ticimax.js';

// Ortak Ticimax ayrıştırıcısı (lib/sync/ticimax.js; dekamarine.com da kullanır). Davranış bu ayrıştırmadan önceki karfo kodu ile birebir aynı.
export const KARFO_HOST = 'www.karfoshop.com';
export const KARFO_BASE = `https://${KARFO_HOST}`;
export const KARFO_UA = TICIMAX_UA;
export const PAGE_SIZE = 100;
export const MAX_DESC_IMAGES = 30; // lib/rewrite.js compose() de en çok 30 açıklama görseli ekler (Emre: açıklama görselleri kalsın)
// robots.txt (2026-12-28): Disallow /Print/ /Handlers/ /Uploads/languages/ /Templates/ /cdn-cgi/ (Crawl-delay yok).
export const ROBOTS_DISALLOW = TICIMAX_DISALLOW;

/** İstekler arası en kısa süre (ms): KARFO_DELAY_MS, en az 3.000. */
export const karfoDelay = (env = process.env) => Math.max(3000, Math.floor(Number(env.KARFO_DELAY_MS)) || 3000);

/** robots.txt'e göre istenebilir yol mu (büyük/küçük harf duyarsız; şüphede istenmez). */
export const allowedPath = ticimaxAllowed;
/** "47.996,00 ₺" / "47.996,00 TL" → 47996 (TL işareti yoksa ya da sayı değilse null). */
export const parseTL = ticimaxParseTL;

// karfoshop: mağaza 1545, yalnız TRY fiyatlı ürünler (foreignOk yok), liste "KATEGORISIRA" sıralı, en çok 50 sayfa.
const T = ticimaxSource({ host: KARFO_HOST, store: 1545, name: 'karfo', imagePrefixes: KARFO_PREFIXES, maxDescImages: MAX_DESC_IMAGES, pageSize: PAGE_SIZE });

/** Tüm katalog listesinin N. sayfası (GET /api/product/GetProductList). */
export const listUrl = T.listUrl;
/** Liste kaydı → { id, code, title, brand (ham), url, category, price, inStock, stock, image } (lib/sync/ticimax.js). */
export const toListItem = T.toListItem;
/** Liste yanıtı → { total, items } (biçim tanınmazsa hata). */
export const parseListPage = T.parseListPage;
/** Listenin geçerliliği (yarım / bozuk tarama hiçbir şey yazmaz). Geçersizse hata atar. */
export const validateListing = T.validateListing;
/** İstek oturumu: yalnız www.karfoshop.com, robots.txt yasağı olmayan yollar; 429/503'te Retry-After. */
export const makeSession = T.makeSession;
/** Tüm katalog listesi (sayfa sayfa). Dönüş: { items, total, pages }. Geçersizse hata atar. */
export const crawlListing = T.crawlListing;
/** Sayfadaki `var <ad> = {...}` JSON nesnesi (yoksa null). */
export const scriptJson = ticimaxScriptJson;
/** Ürün açıklaması: ilk #divTabOzellikler > .urunTabAlt bloğunun iç HTML'i. */
export const descriptionBlock = ticimaxDescriptionBlock;
/** Ürün sayfası → { id, code, barcode, gtin, title, brand, breadcrumb, images, descHtml, specs, active, stock } ya da null. */
export const parseDetail = T.parseDetail;

// --- Marka ve ad -------------------------------------------------------------------------------------------------------------

// Markaların resmi yazımı (karfoshop'ta büyük harfle yazılıyor). "SLR" ve "DURBUN" karfoshop'ta marka alanına yanlış girilmiş Nikon ürünleridir:
// marka başlıktan bulunur.
export const BRANDS = Object.freeze({ NIKON: 'Nikon', DJI: 'DJI', POLAROID: 'Polaroid', XGIMI: 'XGIMI', SANDISK: 'SanDisk', ACTON: 'Acton', EZVIZ: 'EZVIZ', PGYTECH: 'PGYTECH' });
const fold = (s) => String(s || '').replace(/ı/g, 'i').replace(/İ/g, 'I').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();

/** Sitedeki marka adı: bilinen markalarda resmi yazım; marka alanı bilinen bir marka değilse başlığın ilk kelimesi denenir. */
export function brandName(raw, title = '') {
  const k = fold(raw).replace(/ /g, '');
  if (BRANDS[k]) return BRANDS[k];
  const first = fold(title).split(' ')[0];
  if (BRANDS[first]) return BRANDS[first];
  // Başlıkta marka yok ama ürün ailesi belli (DJI'nin karfoshop'ta markasız yazılan ürünleri: "D-RTK 3 ...", "TB65 ...").
  if (/^(D RTK|TB\d+|ZENMUSE|MATRICE|MAVIC|OSMO|RONIN|AVATA)\b/.test(fold(title))) return 'DJI';
  const t = text(raw);
  return t ? t[0].toLocaleUpperCase('tr-TR') + t.slice(1).toLocaleLowerCase('tr-TR') : '';
}

// Ada özgü, büyük kalacak kısaltmalar (lib/feed-title.js ACRONYMS'e ek).
const KEEP = new Set('DJI FPV RTK D-RTK GNSS OM EB RC TX RX ND CPL VND MCC PSDK DSLR SLR DX FX VR ED NIKKOR UHD ISO HDR LED AC USB-C USB SD UV PD GPS IP NFC 4K 8K HD FHD II III IV RS SE AF AF-S AF-P OA M2 XL LTE WB IR CS UFM IMAX GL SDC MC4'.split(' '));

/**
 * Ürünün sitedeki adı: tamamen büyük yazılmış kelimeler Türkçe/İngilizce başlık düzenine (lib/feed-title.js) çevrilir; model kodları,
 * ölçüler ve kısaltmalar korunur; marka resmi yazımıyla başta durur (başlıkta yoksa eklenir). "35MM" → "35mm", "8X25" → "8x25".
 */
export function karfoName(title, brand) {
  let t = text(title)
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/\s+([,.])/g, '$1');
  t = t.replace(/[\p{L}\p{N}][\p{L}\p{N}.+_/-]*/gu, (tok) => {
    const b = BRANDS[fold(tok).replace(/ /g, '')];
    if (b) return b;
    if (/\p{Ll}/u.test(tok)) return tok; // karışık yazılmış kelime (ör. microSD, f1.8) olduğu gibi
    // Model kodu (MH-33, CP-1, CS-HP2, RC-N3): rakamlı, tireli ve harf öbekleri kısa.
    if (/\d/.test(tok) && !/^\d/.test(tok) && tok.includes('-') && tok.split(/[-/]/).every((x) => /\d/.test(x) || x.length <= 4)) return tok;
    return tok
      .split(/([/.-])/)
      .map((part) => {
        if (!part || part === '/' || part === '-' || part === '.') return part;
        if (KEEP.has(part) || ACRONYMS.has(part) || /\d/.test(part) || Array.from(part).length < 2) return part;
        // İki harfli kelimeler (GO, LI ...): baş harf büyük, ikincisi küçük.
        if (Array.from(part).length === 2) return part[0] + part.slice(1).toLocaleLowerCase(/[ÇĞİÖŞÜ]/.test(part) ? 'tr-TR' : 'en');
        // "İ" ile yazılmış İngilizce kelime ("İNSTANT"): Türkçe sözlükte yoksa I sayılır.
        if (part.includes('İ') && !/[ÇĞÖŞÜ]/.test(part) && !isKnownWord(part)) part = part.replace(/İ/g, 'I');
        // Türkçe harfli ya da Türkçe sözlükte bilinen kelime: lib/feed-title.js; diğerleri (İngilizce ürün adları) baş harf büyük.
        if (/[ÇĞİÖŞÜ]/.test(part) || (Array.from(part).length > 2 && isKnownWord(part))) {
          const c = feedTitleCase(part);
          if (c !== part) return c;
        }
        return part[0] + part.slice(1).toLocaleLowerCase('en');
      })
      .join('');
  });
  t = t
    .replace(/(\d)\s?MM\b/g, '$1mm')
    .replace(/(\d)MAH\b/g, '$1mAh')
    .replace(/\bL[iİI]-[İI]on\b/gu, 'Li-ion')
    .replace(/MB\/S\b/g, 'MB/s')
    .replace(/\b(\d+)X(\d+)\b/g, '$1x$2')
    .replace(/\s+/g, ' ')
    .trim();
  const b = String(brand || '').trim();
  if (b && !fold(t).split(' ').includes(fold(b))) t = `${b} ${t}`;
  return t ? t[0].toLocaleUpperCase('tr-TR') + t.slice(1) : t;
}

// --- Açıklama ------------------------------------------------------------------------------------------------------------------

/** Açıklamadaki görseller: yalnız karfoshop görsel kaynaklarından (lib/img-src.js KARFO_PREFIXES), tekil, en çok MAX_DESC_IMAGES. */
export const descImages = T.descImages;
/** Yeniden yazım kaynağı (products.source_desc_html; sitede gösterilmez). */
export const sourceDesc = T.sourceDesc;
/** Yeniden yazılana kadar sitede görünen açıklama: karfoshop metninden HİÇBİR cümle içermez. */
export const minimalDesc = ticimaxMinimalDesc;
/** Açıklama düz metni (yayın denetimi ve testler için). */
export const plainText = ticimaxPlainText;
/** Yayındaki metin kaynaktan cümle taşıyor mu (8 kelimelik dizi). Sitede gösterilen her karfo açıklaması bu denetimden geçer. */
export const copiesSource = ticimaxCopiesSource;

/** Ürün kodu (SKU): karfoshop stok kodu; boşsa ya da katalogda birden çok üründe aynıysa KARFO-<ürün kimliği>. */
export function skuFor(item, dupCodes = new Set()) {
  const c = String(item.code || '').trim();
  if (!c || dupCodes.has(c.toUpperCase())) return `KARFO-${item.id}`;
  return c;
}

/** Katalogda birden çok üründe geçen stok kodları (BÜYÜK). */
export const duplicateCodes = ticimaxDuplicateCodes;
