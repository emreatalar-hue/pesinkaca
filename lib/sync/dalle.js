// dalle.com.tr fiyatları: sitedeki Dalle ürünlerinin fiyatı, dalle.com.tr'deki havale/EFT fiyatına eşitlenir.
// Havale fiyatı = dalle.com.tr satış fiyatı - %DALLE_HAVALE_INDIRIM (dalle.com.tr'de şu an %5). Kapatmak için DALLE=0.
// Ürünler WooCommerce Store API'den okunur; eşleme önce ürün kodu (SKU'nun rakam kısmı), sonra başlıktaki model koduyla yapılır.
// Eşleşmeyen ya da birden fazla farklı fiyatlı adaya düşen ürünün fiyatı kendi kaynağından kalır.

const API = 'https://www.dalle.com.tr/wp-json/wc/store/v1/products';
const round2 = (n) => Math.round(n * 100) / 100;

export function havaleRate() {
  const v = Number(process.env.DALLE_HAVALE_INDIRIM ?? 5);
  return Number.isFinite(v) && v >= 0 && v < 50 ? v : 5;
}

const decode = (s) =>
  String(s || '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, '&');

/** Başlıktaki model kodları (ör. SS-116H, LT-900, DZ-400/2SD, DL-AF558T1), tiresiz büyük harfle. */
export function modelCodes(title) {
  const t = decode(title).toLocaleUpperCase('tr-TR').replace(/İ/g, 'I');
  const out = new Set();
  for (const m of t.matchAll(/(?<![A-Z0-9])([A-Z]{1,4}(?:-[A-Z]{1,4})?-?[A-Z]{0,3}\d{1,4}[A-Z0-9]*(?:\/\d?[A-Z]+)?(?:-[A-Z](?![A-Z0-9]))?)(?![A-Z0-9])/g)) {
    const code = m[1].replace(/-/g, '');
    if (/^\d/.test(code) || !/\d/.test(code) || !/[A-Z]/.test(code)) continue;
    if (/^\d+(W|LT|KG|CM|HP|V|KW|MT)$/.test(code)) continue;
    out.add(code);
  }
  return [...out];
}

/** Hediyeli ya da ek makineli/airfryer'lı paket mi (aynı modelin tekli satışından ayrı tutulur). */
const isBundle = (title) => /hediyeli|\+\s*(?:elektrikli\s+dilimleme|airfryer)/i.test(decode(title));
/** Yedek tepsi, örtü gibi aksesuar mı (aynı model kodlu makineyle karışmasın). */
const isAccessory = (title) => /\d+\s*[x×]\s*\d+\s*cm|örtü/i.test(decode(title));
const kind = (title) => `${isBundle(title) ? 'b' : ''}${isAccessory(title) ? 'a' : ''}`;
const skuDigits = (sku) => {
  const m = String(sku || '').toUpperCase().match(/^(?:PRS|ATALAR|ZENTRA|BATI-?)?(\d{4,})$/);
  return m ? m[1] : null;
};

/** dalle.com.tr ürünlerini okur: [{ sku, title, price (satış), url, inStock }]. */
export async function fetchDalleProducts({ fetchImpl = fetch } = {}) {
  const all = [];
  for (let page = 1; page <= 20; page++) {
    const res = await fetchImpl(`${API}?per_page=100&page=${page}`, {
      headers: { 'user-agent': 'pesinkaca-sync/1.0 (+https://pesinkaca.com)', accept: 'application/json' },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const list = await res.json();
    if (!Array.isArray(list)) throw new Error('beklenmeyen yanıt');
    for (const p of list) {
      const minor = Number(p?.prices?.currency_minor_unit ?? 2);
      const raw = Number(p?.prices?.price);
      if (p?.prices?.currency_code && p.prices.currency_code !== 'TRY') continue;
      if (!(raw > 0)) continue;
      // Varyasyonlu ürünlerde prices.price en düşük varyasyonun fiyatıdır; tek bir ürüne eşlenemez.
      if (p?.prices?.price_range || (p?.type && p.type !== 'simple')) continue;
      all.push({ sku: String(p.sku || '').trim(), title: decode(p.name), price: raw / 10 ** minor, url: p.permalink, inStock: !!p.is_in_stock });
    }
    if (list.length < 100) break;
  }
  if (all.length < 10) throw new Error(`yalnızca ${all.length} ürün okundu`);
  return all;
}

/**
 * Bizim Dalle ürünlerimizi ([{ sku, name }]) dalle.com.tr ürünleriyle eşler.
 * Sonuç: { prices: Map(SITE_KODU → { price (havale), listPrice, url }), unmatched: [sku] }.
 */
export function matchDalle(ours, theirs, rate = havaleRate()) {
  const bySku = new Map(theirs.filter((t) => t.sku).map((t) => [t.sku.toUpperCase(), t]));
  const byCode = new Map();
  for (const t of theirs) for (const c of modelCodes(t.title)) (byCode.get(c) || byCode.set(c, []).get(c)).push(t);
  const prices = new Map();
  const unmatched = [];
  for (const o of ours) {
    let hit = null;
    const d = skuDigits(o.sku);
    if (d && bySku.has(d)) hit = bySku.get(d);
    if (!hit) {
      const k = kind(o.name);
      for (const c of modelCodes(o.name)) {
        const cands = (byCode.get(c) || []).filter((t) => kind(t.title) === k);
        const distinct = new Set(cands.map((t) => t.price));
        if (cands.length && distinct.size === 1) {
          hit = cands[0];
          break;
        }
      }
    }
    if (!hit) {
      unmatched.push(o.sku);
      continue;
    }
    prices.set(o.sku.toUpperCase(), { price: round2(hit.price * (1 - rate / 100)), listPrice: round2(hit.price), url: hit.url });
  }
  return { prices, unmatched };
}
