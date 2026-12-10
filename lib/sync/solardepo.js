// solardepo.com fiyatları: eşleme listesindeki Soleron ve Pantec ürünlerinin fiyatı, solardepo.com'daki
// satış fiyatından SOLARDEPO_INDIRIM (varsayılan %3) düşülerek yazılır. Okunamayan ürünün fiyatı kendi kaynağından kalır.
import MAP from './solardepo-map.js';

const BASE = 'https://www.solardepo.com/';
const BRANDS = new Set(['soleron', 'pantec']);
const round2 = (n) => Math.round(n * 100) / 100;

export function discountRate() {
  const v = Number(process.env.SOLARDEPO_INDIRIM ?? 3);
  return Number.isFinite(v) && v >= 0 && v < 50 ? v : 3;
}

/** Ürün sayfasındaki schema.org Product bilgisinden marka, kod, fiyat okur. Bulunamazsa null. */
export function parseProductPage(html) {
  const blocks = String(html || '').matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi);
  for (const [, body] of blocks) {
    let j;
    try {
      j = JSON.parse(body);
    } catch {
      continue;
    }
    for (const p of Array.isArray(j) ? j : [j]) {
      if (!p || p['@type'] !== 'Product') continue;
      const offer = Array.isArray(p.offers) ? p.offers[0] : p.offers;
      // Yalnızca "17160", "17160.00" ya da "17160,5" biçimi kabul edilir; "17.160" gibi binlik ayraçlı değer 17,16 TL okunmasın.
      const raw = String(offer?.price ?? '').trim().replace(',', '.');
      const price = /^\d+(\.\d{1,2})?$/.test(raw) ? Number(raw) : NaN;
      const brand = String(p.brand?.name ?? p.brand ?? '').trim();
      if (!(price > 0) || (offer?.priceCurrency && offer.priceCurrency !== 'TRY')) return null;
      return { brand, sku: String(p.sku ?? ''), price };
    }
  }
  return null;
}

/** Eşleme listesindeki ürünlerin fiyatlarını okur: Map(SITE_KODU → { price, listPrice, url }). Hatalar listede döner. */
export async function fetchSolardepoPrices({ map = MAP, fetchImpl = fetch } = {}) {
  const rate = discountRate();
  const out = new Map();
  const errors = [];
  const entries = Object.entries(map);
  const one = async ([sku, path]) => {
    const url = BASE + path;
    try {
      const res = await fetchImpl(url, {
        headers: { 'user-agent': 'pesinkaca-sync/1.0 (+https://pesinkaca.com)' },
        signal: AbortSignal.timeout(30_000),
        redirect: 'follow',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      // Ürün kaldırılıp başka sayfaya yönlendirildiyse (ör. benzer ürün, kategori) o sayfanın fiyatı alınmaz.
      if (res.url && decodeURI(new URL(res.url).pathname).replace(/^\/|\/$/g, '') !== decodeURI(path)) throw new Error(`yönlendirildi (${res.url})`);
      const p = parseProductPage(await res.text());
      if (!p) throw new Error('fiyat bulunamadı');
      if (!BRANDS.has(p.brand.toLowerCase())) throw new Error(`beklenmeyen marka (${p.brand})`);
      out.set(sku.toUpperCase(), { price: round2(p.price * (1 - rate / 100)), listPrice: p.price, url });
    } catch (err) {
      errors.push(`${sku}: ${err.message}`);
    }
  };
  for (let i = 0; i < entries.length; i += 4) await Promise.all(entries.slice(i, i + 4).map(one));
  return { prices: out, errors, rate };
}
