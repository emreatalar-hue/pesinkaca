// Arama motoru yardımcıları: ürün başlığı, ürün ve kategori yapılandırılmış verisi (JSON-LD), kategori meta açıklaması.
// Saf modül: veritabanına ve dış paketlere dokunmaz (testler doğrudan kullanır).
import { priceText } from './format.js';
import { isPriced } from './price-guard.js';
import { SITE_NAME, SITE_ALT_NAMES } from './brand.js';
import { isShippingExtra, isAutoPart, unitShippingFee, SHIPPING_FEE, HANDLING_DAYS, TRANSIT_DAYS } from './shipping.js';

export const META_MAX = 155;
export const TITLE_MAX = 60;
export const TITLE_SUFFIX = ' | pesinkaca.com'; // app/layout.js başlık şablonu ('%s | pesinkaca.com') ile aynı

export { isPriced };

/**
 * Ürün sayfası başlığı. "{ad} fiyatı: X TL | pesinkaca.com" ~60 karakteri aşarsa site eki atılır ({ absolute } ile şablon
 * uygulanmaz); marka og:site_name ile verilir. Fiyatı olmayan üründe fiyat yazılmaz.
 * label: aynı adlı başka ürün varsa ayırt edici bilgi (lib/twin-title.js) → "{ad} ({label}) fiyatı: X TL".
 */
export function productTitle(name, price, label = '') {
  const n = `${String(name || '')}${label ? (/[()]/.test(label) ? ` – ${label}` : ` (${label})`) : ''}`.replace(/\s+/g, ' ').trim();
  const base = isPriced(price) ? `${n} fiyatı: ${priceText(Number(price))}` : n;
  return (base + TITLE_SUFFIX).length > TITLE_MAX ? { absolute: base } : base;
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
/** HTML'den düz metin: script/style içeriği ve etiketler atılır, yaygın karakter kodları çözülür, boşluklar sadeleşir. */
export function plainText(html) {
  return String(html || '')
    .replace(/<(script|style|noscript|textarea)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
      if (e[0] === '#') {
        const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
        return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ' ';
      }
      return ENT[e.toLowerCase()] ?? m;
    })
    .replace(/[\s ]+/g, ' ')
    .trim();
}

/** Kelime sınırında en çok `max` karaktere kısaltır; kısaltılırsa "…" ile biter (lib/meta.js clip ile aynı kural). */
export function clipText(text, max = META_MAX) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const room = s.slice(0, max - 1);
  const space = s[max - 1] === ' ' ? room.length : room.lastIndexOf(' ');
  const base = (space > 0 ? room.slice(0, space) : room).replace(/[\s,;:.\-–—]+$/, '');
  return `${base}…`;
}

/** Kategori / alt kategori meta açıklaması: kategori yazısının düz metni (≤155); metin yoksa verilen şablon. */
export function categoryDescription(htmlOrText, fallback) {
  const text = plainText(htmlOrText);
  return text.length >= 30 ? clipText(text) : fallback;
}

export const SUB_TITLE_MAX = 65;
/**
 * Alt kategori sayfa başlığı: "{ad} fiyatları · {grup} | pesinkaca.com". SUB_TITLE_MAX aşılırsa grup atılır; aynı adlı alt kategori
 * (ya da kategori) başka yerde de varsa (twin) başlıklar aynı kalmasın diye grup kalır, site eki atılır. Yine uzunsa site eki de atılır.
 */
export function subCategoryTitle(name, group, { twin = false, suffix = '' } = {}) {
  const fits = (t) => (t + TITLE_SUFFIX).length <= SUB_TITLE_MAX;
  const full = `${name} fiyatları · ${group}${suffix}`;
  if (fits(full)) return full;
  if (twin) return { absolute: full };
  const short = `${name} fiyatları${suffix}`;
  return fits(short) ? short : { absolute: short };
}

const tl = (n) => `${Math.ceil(Number(n)).toLocaleString('tr-TR')} TL`;
const joinTr = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} ve ${list[list.length - 1]}` : list.join(''));
/**
 * Kendi yazısı olmayan alt kategorinin meta açıklaması (90–155 karakter), canlı veriden (lib/catalog.js subgroupStats):
 * "Halat (Yelken, tekne malzemeleri): stokta 14 ürün, 245 TL'den başlayan KDV dahil peşin fiyatlar. Markalar: A, B ve C. …"
 * Bilinmeyen parça atlanır. Fiyat kuruşsuz yazılır; kuruş yukarı yuvarlanır (yazılandan pahalı "en düşük fiyat" olmasın).
 */
export function subCategoryDescription({ name, group, marine = false, stats = null, page = 1 }) {
  const { stock = 0, quote = 0, min = null, brands = [], brandCount = 0 } = stats || {};
  const where = marine && !/tekne/i.test(group) ? `${group}, tekne malzemeleri` : group;
  // Teklif ürünü olan kategoride sayfadaki sayılar "satışta" diye yazılır (components/CategoryView.js).
  const count = stock > 0 ? `${quote > 0 ? 'satışta' : 'stokta'} ${stock.toLocaleString('tr-TR')} ürün` : '';
  const from = isPriced(min) ? (stock === 1 ? `KDV dahil peşin fiyatı ${tl(min)}` : `${tl(min)}'den başlayan KDV dahil peşin fiyatlar`) : 'KDV dahil güncel peşin fiyatlar';
  const lead = `${name} (${where}): ${[count, from].filter(Boolean).join(', ')}.`;
  const names = brands.filter((b) => b.length <= 24).slice(0, 3);
  const brandText = !names.length ? '' : brandCount === 1 ? `Marka: ${names[0]}.` : brandCount > names.length ? `Öne çıkan ${names.length > 1 ? 'markalar' : 'marka'}: ${joinTr(names)}.` : `Markalar: ${joinTr(names)}.`;
  const pageText = page > 1 ? `Sayfa ${page}.` : '';
  let out = lead;
  for (const part of [pageText, brandText, 'Ödeme havale/EFT ile.', 'Fiyat ve stok bilgisi düzenli olarak güncellenir.']) {
    if (part && `${out} ${part}`.length <= META_MAX) out += ` ${part}`;
  }
  return clipText(out);
}

/** Mağaza (kuruluş) yapılandırılmış verisi: tüm sayfalar ve rehberlerde yazar / yayıncı. */
export function organizationLd(seller, base) {
  return {
    '@context': 'https://schema.org',
    '@type': 'OnlineStore',
    name: SITE_NAME,
    alternateName: [...SITE_ALT_NAMES],
    url: base,
    logo: `${base}/logo.png`,
    image: `${base}/icon-512.png`,
    legalName: seller.title || undefined,
    telephone: seller.phone || seller.mobile || undefined,
    email: seller.email || undefined,
    address: seller.address ? { '@type': 'PostalAddress', streetAddress: seller.address, addressCountry: 'TR' } : undefined,
  };
}

/**
 * Sayfanın openGraph verisi: og:url canonical ile aynı adrestir. Sayfadaki openGraph kök düzendekinin (app/layout.js) yerine geçer, bu
 * yüzden site bilgileri ve paylaşım görseli burada yeniden verilir; başlık ve açıklama sayfanınkinden kendiliğinden alınır.
 */
export const pageOpenGraph = (url) => ({
  type: 'website',
  siteName: SITE_NAME,
  locale: 'tr_TR',
  url,
  images: [{ url: '/opengraph-image.png', width: 1200, height: 630, type: 'image/png', alt: 'peşin kaça? — KDV dahil peşin fiyatlar' }],
});

/** Kurumsal / yasal bilgi sayfası BreadcrumbList: Ana sayfa > Sayfa. */
export const infoCrumbLd = (base, name, path) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: [{ name: 'Ana sayfa', item: `${base}/` }, { name, item: `${base}${path}` }].map((x, i) => ({ '@type': 'ListItem', position: i + 1, ...x })),
});

/** Kategori sayfası BreadcrumbList: Ana sayfa > Kategori (> Alt kategori). */
export function categoryCrumbLd(base, category, sub = null) {
  const items = [
    { name: 'Ana sayfa', item: `${base}/` },
    { name: category.name, item: `${base}/kategori/${category.slug}` },
    ...(sub ? [{ name: sub.name, item: `${base}/kategori/${category.slug}/${sub.slug}` }] : []),
  ];
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((x, i) => ({ '@type': 'ListItem', position: i + 1, ...x })),
  };
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((d) => `https://schema.org/${d}`);
const days = (r) => ({ '@type': 'QuantitativeValue', minValue: r.min, maxValue: r.max, unitCode: 'DAY' });

/**
 * Kargo ayrıntısı: ücret (lib/shipping.js kuralı), Türkiye, hazırlık + taşıma süresi (iş günü, Pzt–Cum).
 * Ücret, ürünün tek başına (bir adet) alınmasındaki kargodur; otomotiv parçasında productJsonLd fee/extra'yı
 * sepete tek kargo kuralından verir (unitShippingFee).
 */
export function shippingDetails(price, { handling = HANDLING_DAYS, transit = TRANSIT_DAYS, fee = SHIPPING_FEE, extra = isShippingExtra(price) } = {}) {
  return {
    '@type': 'OfferShippingDetails',
    shippingRate: { '@type': 'MonetaryAmount', value: extra ? fee : 0, currency: 'TRY' },
    shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'TR' },
    deliveryTime: {
      '@type': 'ShippingDeliveryTime',
      handlingTime: days(handling),
      transitTime: days(transit),
      businessDays: { '@type': 'OpeningHoursSpecification', dayOfWeek: WEEKDAYS },
    },
  };
}

/**
 * İade politikası: mesafeli satış sözleşmesi Madde 5 / ön bilgilendirme formu 5. bölüm ile birebir. Teslimden itibaren 14 gün
 * cayma hakkı, ürün kargo ile geri gönderilir; iade kargo ücreti alıcıdan alınmaz, iade firmasını satıcı bildirir (FreeReturn).
 * Metinlerin tek kaynağı lib/legal-docs.js.
 */
export const RETURN_POLICY = Object.freeze({
  '@type': 'MerchantReturnPolicy',
  applicableCountry: 'TR',
  returnPolicyCountry: 'TR',
  returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
  merchantReturnDays: 14,
  returnMethod: 'https://schema.org/ReturnByMail',
  returnFees: 'https://schema.org/FreeReturn',
});

/**
 * Ürün JSON-LD'si. Fiyatı 0 / geçersiz olan üründe fiyat yazılmaz: teklif "stokta yok" olarak, fiyatsız verilir.
 * p: ürün satırı (veritabanı), base: site adresi, description: düz metin açıklama.
 */
export function productJsonLd(p, base, description, ratings = {}) {
  const priced = isPriced(p.price);
  const price = Number(p.price);
  const url = `${base}/urun/${p.slug}`;
  // Fiyatsız üründe Product verisi hiç yazılmaz: Google'a göre Offer.price zorunludur.
  if (!priced) return null;
  const offer = {
        '@type': 'Offer',
        price: price.toFixed(2),
        priceCurrency: 'TRY',
        availability: p.in_stock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
        itemCondition: 'https://schema.org/NewCondition',
        url,
        shippingDetails: isAutoPart(p) ? shippingDetails(price, { fee: unitShippingFee(price, true), extra: unitShippingFee(price, true) > 0 }) : shippingDetails(price),
        hasMerchantReturnPolicy: { ...RETURN_POLICY },
      };
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: p.name,
    sku: p.sku,
    // Yerel fotoğraflar (/img/...) göreli adrestir; yapılandırılmış veride tam adres gerekir.
    image: (p.images || []).map((u) => (String(u).startsWith('/') ? `${base}${u}` : u)),
    description,
    ...(p.brand ? { brand: { '@type': 'Brand', name: p.brand } } : {}),
    offers: offer,
    // Doğrulanmış alıcı yorumları (lib/review-rules.js reviewJsonLd): yalnız yayında yorum varsa aggregateRating + en çok 5 review.
    ...(ratings?.aggregateRating ? { aggregateRating: ratings.aggregateRating, review: ratings.review || [] } : {}),
  };
}

/** Site haritası için tarih: geçerli bir tarih değilse undefined (alan yazılmaz). */
export const lastMod = (v) => {
  if (!v) return undefined;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : d;
};
