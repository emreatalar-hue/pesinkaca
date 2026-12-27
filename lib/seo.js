// Arama motoru yardımcıları: ürün başlığı, ürün ve kategori yapılandırılmış verisi (JSON-LD), kategori meta açıklaması.
// Saf modül: veritabanına ve dış paketlere dokunmaz (testler doğrudan kullanır).
import { priceText } from './format.js';
import { isPriced } from './price-guard.js';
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
