// Google Merchant Center ürün feed'i (RSS 2.0 + g: ad alanı) için saf yardımcılar: veritabanına ve Node'a özgü API'lere
// dokunmaz; testler doğrudan kullanır (test/feed.test.mjs). Veriyi okuyan ve yanıtı veren: app/feed/google.xml/route.js.
// Kurulum notu (Merchant Center'a kayıt): docs/merchant-center.md.
//
// Ürün kuralları:
// - Yalnız sitede görünen ürünler (FEED_WHERE): onay beklemeyen (NOT pending), fiyatı > 0, adresi (slug) olan ve en az
//   bir fotoğrafı olan ürünler. Stokta olmayanlar da girer (availability = out_of_stock): ürün sayfaları açık kalır ve
//   sayfadaki yapılandırılmış veri de OutOfStock der; feed ile sayfa çelişmez, stoka girince ürün geçmişi korunur.
// - g:id = SKU (değişmez). Google en çok 50 karakter kabul eder; daha uzun SKU'lu ürün atlanır (kesmek kimliği bozar).
// - Fiyat sitedeki fiyattır (KDV dahil). Kargo lib/shipping.js kuralıyla: birim fiyat eşiğin altındaysa KARGO_UCRETI,
//   değilse 0 TRY. Otomotiv parçalarında (source 'kbk', "sepete tek kargo") g:shipping, ürünün tek başına alınmasındaki
//   ücrettir: fiyat eşiğin altındaysa KARGO_UCRETI_OTOMOTIV (varsayılan KARGO_UCRETI), değilse 0. Google g:shipping'i tek
//   ürünlük sipariş için ister; aynı sepette başka otomotiv parçasıyla ücret tek kez alınır ya da düşer, hiçbir zaman artmaz.
// - Tanımlayıcılar: g:gtin yalnız denetim basamağı doğru 8/12/13/14 haneli barkod (products.gtin: kaynak listesindeki g:gtin,
//   ya da attrs içindeki GTIN/EAN/barkod). g:mpn yalnız üreticinin kendi parça numarası olan kaynakta: kadmec.com (Kadıoğlu /
//   Kadmec üreticinin kendi listesi; ürün kodu üretici kodudur) ya da products.mpn. Dağıtıcı stok kodları (batiteknoloji "mpn"
//   alanındaki ARN/PCB/NTX/PRS... önekli kodlar, sualtiscooter / atalarmakina stok kodları) MPN değildir, yazılmaz.
//   gtin ya da (marka + mpn) varsa g:identifier_exists yazılmaz; yoksa g:identifier_exists = no.
// - Görseller: Google 500 × 500 px kuralı (lib/feed-image-rule.js; Emre'nin kararı, 2026-12-28): kenarı 500 altı ana görsel yerine
//   500+ ek görsel ya da beslemeye özel kare sürüm (/img/g/<kimlik>); hiçbiri olmuyorsa ürün feed'e girmez. Ek görsellerde 500 altı atılır.
// - Başlık: tamamen büyük harfli başlıklara Türkçe başlık harf düzeni uygulanır (lib/feed-title.js); sitedeki ad değişmez.
import groups from './sync/groups.js';
import { subgroupName } from './sync/subgroups.js';
import { isAutoPart, shippingConfig, unitShippingFee } from './shipping.js';
import { feedTitleCase } from './feed-title.js';
import { PHOTO_READY_SQL } from './photo-ready.js';
import { feedImageRule, pickFeedImages } from './feed-image-rule.js';

export const TITLE_MAX = 150;
export const DESC_MAX = 5000;
export const ID_MAX = 50;
export const BRAND_MAX = 70;
export const EXTRA_IMAGES_MAX = 10;
export const IMAGE_URL_MAX = 2000;
export const PRODUCT_TYPE_MAX = 750;

/** Feed'e girecek ürünlerin SQL koşulu (katalog/site haritası ile aynı görünürlük kuralı + en az bir fotoğraf). */
// Teklif ürünleri (quote_only, fiyatsız) feed'e girmez: Google fiyat ister.
export const FEED_WHERE = `NOT pending AND price > 0 AND NOT quote_only AND slug <> ''
  AND (jsonb_array_length(images) > 0 OR coalesce(thumb, '') <> '') AND ${PHOTO_READY_SQL()}`;
/** Feed'in okuduğu sütunlar. */
export const FEED_COLS = 'id, sku, feed_id, slug, name, brand, group_slug, subgroup, description_html, short_html, images, thumb, price, in_stock, attrs, source, gtin, mpn';
export const MPN_MAX = 70;

/** Sitenin taban adresi: ürün sayfasıyla aynı kural (APP_URL, yoksa https://pesinkaca.com); sondaki "/" atılır. */
export const baseUrl = (env = process.env.APP_URL) => String(env || 'https://pesinkaca.com').trim().replace(/\/+$/, '') || 'https://pesinkaca.com';

// XML 1.0'da geçersiz karakterler (eşlenmemiş vekil yarımları dahil) ve C0/C1 denetim karakterleri (sekme/satır sonu hariç).
const BAD_CHARS = /[^\t\n\r -~ -퟿-�\u{10000}-\u{10FFFF}]/gu;
/** Geçersiz/denetim karakterlerini atar. */
export const stripControl = (s) => String(s ?? '').replace(BAD_CHARS, '');

/** XML metni için kaçırma (önce geçersiz karakterler atılır). */
export function xmlEscape(s) {
  return stripControl(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
}

const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', shy: '', ndash: '–', mdash: '—', hellip: '…', bull: '•', middot: '·',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', deg: '°', plusmn: '±', times: '×', divide: '÷', micro: 'µ',
  sup2: '²', sup3: '³', frac12: '½', frac14: '¼', frac34: '¾', euro: '€', copy: '©', reg: '®', trade: '™', para: '¶', sect: '§',
  ccedil: 'ç', Ccedil: 'Ç', ouml: 'ö', Ouml: 'Ö', uuml: 'ü', Uuml: 'Ü', scaron: 'š', Scaron: 'Š', iuml: 'ï', euml: 'ë', auml: 'ä',
  Auml: 'Ä', acirc: 'â', Acirc: 'Â', icirc: 'î', Icirc: 'Î', ucirc: 'û', Ucirc: 'Û', eacute: 'é', Eacute: 'É', aacute: 'á', oacute: 'ó',
  iacute: 'í', uacute: 'ú', egrave: 'è', agrave: 'à', ntilde: 'ñ', szlig: 'ß', ge: '≥', le: '≤', ne: '≠', asymp: '≈', Oslash: 'Ø', oslash: 'ø',
};
/** HTML karakter kodlarını çözer (sayısal kodlar ve yaygın adlı kodlar; bilinmeyenler olduğu gibi kalır). */
export function decodeEntities(s) {
  return String(s ?? '').replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z][a-z0-9]{1,31});/gi, (m, code) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '';
    }
    return Object.prototype.hasOwnProperty.call(NAMED, code) ? NAMED[code] : m;
  });
}

const NON_TEXT = /<(script|style|textarea|option|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const BLOCK = /<\/?(?:p|div|li|ul|ol|dl|dt|dd|h[1-6]|tr|table|thead|tbody|tfoot|caption|blockquote|pre|section|article|header|footer|aside|nav|figure|figcaption|hr|br)\b[^>]*>/gi;

/** HTML'i düz metne çevirir: etiketler atılır, bloklar satır sonu olur, kodlar çözülür, boşluklar sadeleşir. */
export function htmlToText(html) {
  const text = String(html ?? '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(NON_TEXT, ' ')
    .replace(BLOCK, '\n')
    .replace(/<\/?(?:td|th)\b[^>]*>/gi, ' ')
    .replace(/<\/?[a-z][^>]*>/gi, '');
  return stripControl(decodeEntities(text))
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/[ \t\f\v  -​  　]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

/** Metni en çok max karaktere (kod noktası) kısaltır; mümkünse kelime sınırında keser, "…" ekler. */
export function truncate(s, max) {
  const chars = Array.from(String(s ?? ''));
  if (chars.length <= max) return chars.join('');
  const cut = chars.slice(0, max - 1).join('');
  const sp = cut.search(/\s\S*$/);
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:.\-–—]+$/, '') + '…';
}

/** Tek satır temiz metin (başlık, marka): kodlar çözülür, etiketler ve fazla boşluk atılır. */
export const cleanLine = (s) => htmlToText(s).replace(/\s+/g, ' ').trim();

export const cleanTitle = (name) => truncate(feedTitleCase(cleanLine(name)), TITLE_MAX);

/** Açıklama: description_html, yoksa short_html; ikisi de boşsa başlık. En çok DESC_MAX karakter. */
export function cleanDescription(p) {
  const text = htmlToText(p.description_html) || htmlToText(p.short_html) || cleanLine(p.name);
  return truncate(text, DESC_MAX);
}

/** Fotoğraf adresini mutlak https adresine çevirir: "/img/..." → taban + yol, "//x" → "https://x". Geçersizse null. */
export function absoluteImage(u, base) {
  const s = stripControl(typeof u === 'string' ? u : u?.url ?? '').trim();
  if (!s) return null;
  let url = null;
  if (s.startsWith('//')) url = `https:${s}`;
  else if (s.startsWith('/')) url = `${base}${s}`;
  else if (/^https?:\/\//i.test(s)) url = s;
  if (!url || url.length > IMAGE_URL_MAX || /\s/.test(url)) return null;
  try {
    return new URL(url).href;
  } catch {
    return null;
  }
}

/** Ürünün fotoğrafları (tekrarsız, mutlak): images dizisi, boşsa thumb. */
export function productImages(p, base) {
  return productImageList(p, base, EXTRA_IMAGES_MAX + 1).map((x) => x.abs);
}

/** Ürünün fotoğrafları sırayla: [{ raw, abs }] (raw: verideki adres, abs: mutlak adres; mutlak adrese göre tekrarsız, en çok max). */
export function productImageList(p, base, max = 40) {
  const list = Array.isArray(p.images) && p.images.length ? p.images : [p.thumb];
  const out = [];
  const seen = new Set();
  for (const u of list) {
    const abs = absoluteImage(u, base);
    if (!abs || seen.has(abs)) continue;
    seen.add(abs);
    out.push({ raw: stripControl(typeof u === 'string' ? u : u?.url ?? '').trim(), abs });
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Feed görselleri (lib/feed-image-rule.js kuralı): { image, extraImages, scaled, swapped } ya da kullanılabilir görsel yoksa null.
 * dims: Map(kimlik → { width, height }) (lib/image-cache.js storedDims); verilmezse boyut denetimi yapılmaz (eski davranış).
 */
export function feedImages(p, base, dims, rule = feedImageRule()) {
  const list = productImageList(p, base);
  if (!list.length) return null;
  const absOf = new Map(list.map((x) => [x.raw, x.abs]));
  const pick = pickFeedImages(list.map((x) => x.raw), dims, rule);
  if (!pick) return null;
  const abs = (u) => absOf.get(u) ?? absoluteImage(u, base);
  return { image: abs(pick.main), extraImages: pick.extras.map(abs).filter(Boolean).slice(0, EXTRA_IMAGES_MAX), scaled: pick.scaled, swapped: pick.swapped };
}

/** GTIN denetim basamağı (GTIN-8/12/13/14). */
export function validGtin(v) {
  const s = String(v ?? '').replace(/[\s-]/g, '');
  if (!/^(\d{8}|\d{12}|\d{13}|\d{14})$/.test(s) || /^0+$/.test(s)) return null;
  const digits = s.split('').map(Number);
  const check = digits.pop();
  const sum = digits.reverse().reduce((t, d, i) => t + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check ? s : null;
}

const GTIN_KEY = /^(gtin|ean|ean-?13|ean kodu|upc|barkod|barkod no|barkod numarası|barcode)$/i;
/** Ürün özelliklerinde (attrs) geçerli bir GTIN varsa döner, yoksa null. */
export function findGtin(attrs) {
  if (!attrs || typeof attrs !== 'object' || Array.isArray(attrs)) return null;
  for (const [k, v] of Object.entries(attrs)) {
    if (!GTIN_KEY.test(String(k).trim())) continue;
    for (const x of [].concat(v)) {
      const g = validGtin(x);
      if (g) return g;
    }
  }
  return null;
}

// Üretici parça numarası: harf/rakam ve - . / _ işaretleri, en az bir rakam ya da 3+ karakter.
const MPN_RE = /^[\p{L}\p{N}][\p{L}\p{N} ./_-]*$/u;
const cleanMpn = (v) => {
  const s = cleanLine(v);
  return s && Array.from(s).length <= MPN_MAX && MPN_RE.test(s) ? s : null;
};
/** Ürünün üretici parça numarası: products.mpn, yoksa kadmec.com (üreticinin kendi listesi) ürün kodu; diğer kaynaklarda null. */
export function productMpn(p) {
  if (!p) return null;
  const own = cleanMpn(p.mpn);
  if (own) return own;
  if (p.source === 'kadmec' && cleanLine(p.brand)) return cleanMpn(p.sku);
  return null;
}

const groupNames = Object.fromEntries(groups.map((g) => [g.slug, g.name]));
/** Sitedeki kategori yolu: "Kategori > Alt kategori" ("Diğer" alt kategorisi yazılmaz). */
export function productType(group, subgroup) {
  const parts = [groupNames[group]];
  if (subgroup && subgroup !== 'diger') parts.push(subgroupName(group, subgroup));
  return truncate(parts.filter(Boolean).map(cleanLine).join(' > '), PRODUCT_TYPE_MAX);
}

/** "1234.5" → "1234.50 TRY". */
export const money = (n) => `${(Math.round(Number(n) * 100) / 100).toFixed(2)} TRY`;

/** Bu fiyattaki ürünün (tek başına) kargo ücreti (lib/shipping.js kuralı); auto: otomotiv parçası (sepete tek kargo). */
export const shippingPrice = (price, cfg = shippingConfig(), auto = false) => unitShippingFee(price, auto, cfg);

/**
 * Tek ürünün feed alanları (düz nesne) ya da feed'e giremiyorsa null. cfg: kargo ayarı (test için).
 * opts.dims: inmiş yerel fotoğrafların boyutları (Google 500 × 500 px kuralı, lib/feed-image-rule.js); opts.stats: sayaç nesnesi
 * (imageExcluded: görseli 500 px kuralını karşılamadığı için feed dışı; scaled: beslemeye özel sürüm; swapped: ek görsel ana oldu).
 */
export function feedItem(p, base = baseUrl(), cfg = shippingConfig(), opts = {}) {
  if (!p) return null;
  // Kodu değişen üründe (Saçar kodu) feed kimliği eski koddur (products.feed_id): Merchant Center geçmişi korunur.
  const id = stripControl(p.feed_id || p.sku).trim();
  const slug = String(p.slug ?? '');
  const price = Number(p.price);
  if (!id || Array.from(id).length > ID_MAX) return null;
  if (!/^[a-z0-9-]{1,160}$/.test(slug)) return null; // ürün sayfasının kabul ettiği adres biçimi
  if (!Number.isFinite(price) || price <= 0 || p.pending) return null;
  const title = cleanTitle(p.name);
  if (!title) return null;
  const imgs = feedImages(p, base, opts.dims, opts.rule);
  if (!imgs) {
    if (opts.stats && productImageList(p, base, 1).length) opts.stats.imageExcluded = (opts.stats.imageExcluded || 0) + 1;
    return null;
  }
  if (opts.stats) {
    if (imgs.scaled) opts.stats.scaled = (opts.stats.scaled || 0) + 1;
    if (imgs.swapped) opts.stats.swapped = (opts.stats.swapped || 0) + 1;
  }
  const brand = truncate(cleanLine(p.brand), BRAND_MAX);
  // Stok koduyla aynı "barkod" (kontrol hanesi tesadüfen tutan dağıtıcı kodu) yazılmaz.
  const sameAsCode = (g) => g && [p.sku, p.mpn].some((c) => String(c ?? '').replace(/[\s-]/g, '') === g);
  const own = validGtin(p.gtin);
  const gtin = (own && !sameAsCode(own) ? own : null) || findGtin(p.attrs);
  const mpn = productMpn(p);
  return {
    id,
    title,
    description: cleanDescription(p),
    link: `${base}/urun/${slug}`,
    image: imgs.image,
    extraImages: imgs.extraImages,
    availability: p.in_stock ? 'in_stock' : 'out_of_stock',
    price: money(price),
    brand: brand || null,
    gtin,
    mpn,
    productType: productType(p.group_slug, p.subgroup) || null,
    shipping: money(shippingPrice(price, cfg, isAutoPart(p))),
  };
}

const tag = (name, value) => `<g:${name}>${xmlEscape(value)}</g:${name}>`;

/** Ürün alanlarını <item> XML'ine çevirir. */
export function itemXml(it) {
  const lines = [
    tag('id', it.id),
    tag('title', it.title),
    tag('description', it.description),
    tag('link', it.link),
    tag('image_link', it.image),
    ...it.extraImages.map((u) => tag('additional_image_link', u)),
    tag('availability', it.availability),
    tag('price', it.price),
    tag('condition', 'new'),
    ...(it.brand ? [tag('brand', it.brand)] : []),
    ...(it.gtin ? [tag('gtin', it.gtin)] : []),
    // Google kuralı: gtin ya da marka + mpn varsa identifier_exists yazılmaz; markasız mpn yazılmaz (identifier_exists = no ile çelişir).
    ...(it.mpn && (it.gtin || it.brand) ? [tag('mpn', it.mpn)] : []),
    ...(it.gtin || (it.brand && it.mpn) ? [] : [tag('identifier_exists', 'no')]),
    ...(it.productType ? [tag('product_type', it.productType)] : []),
    `<g:shipping><g:country>TR</g:country><g:service>Standart</g:service><g:price>${xmlEscape(it.shipping)}</g:price></g:shipping>`,
  ];
  return `<item>\n${lines.join('\n')}\n</item>\n`;
}

/** Feed'in başı (kanal bilgileri). */
export function feedHead(base = baseUrl()) {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">\n<channel>\n' +
    `<title>${xmlEscape('peşin kaça?')}</title>\n` +
    `<link>${xmlEscape(base + '/')}</link>\n` +
    `<description>${xmlEscape('peşin kaça? ürün listesi — KDV dahil peşin fiyatlar')}</description>\n`
  );
}
export const FEED_TAIL = '</channel>\n</rss>\n';

/** Ürün listesinden tam feed metni (küçük listeler ve testler için; sunucu ürünleri parça parça işler). */
export function buildFeed(products, base = baseUrl(), cfg = shippingConfig(), opts = {}) {
  let out = feedHead(base);
  for (const p of products) {
    const it = feedItem(p, base, cfg, opts);
    if (it) out += itemXml(it);
  }
  return out + FEED_TAIL;
}
