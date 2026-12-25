// marintek.store (Marintek Deniz ve Yat Malzemeleri Ticaret A.Ş.): tüm ürün kataloğunun fiyat, stok ve yeni ürün kaynağı
// (Emre'nin kararları: X-Cape şişme botları 2026-12-18, tüm katalog 2026-12-21). Kapatmak için MARINTEK=0.
// - Tarama (crawlMarintek): ürün listesi sitemap'ten (sitemap-urunler.xml, ?p=N), kategori ağacı /tr/kategoriler/'den; ürün sayfaları
//   sırayla, aralıklı (MARINTEK_DELAY_MS, varsayılan 1200 ms) okunur; 429/5xx'te geri çekilinir. robots.txt'te yasak yollar (sepet,
//   hesap, ödeme, giriş, sipariş, teklif, arama ...) istenmez; yalnız sitemap, /tr/kategoriler/ ve /tr/urun/<ad>/ sayfaları okunur.
//   Takvim ve kayıt: lib/sync/marintek-store.js, scripts/sync.mjs.
// - Her çeşidin (varyant) gerçek kodu (ör. 2250511B, 5058030), özellikleri, döviz fiyatı ("$ 749,15 + KDV" ya da "€ 0,84 + KDV"),
//   TL KDV dahil fiyatı ve stoğu ("Stokta") alınır. Doğrulama: TL ≈ döviz × 1,20 × kur (±%1). Bizim fiyat = döviz × 1,20 × kur ×
//   (1 − MARINTEK_INDIRIM/100); kur TCMB today.xml efektif satış (BanknoteSelling; USD ya da EUR), alınamazsa sayfalardaki TL/döviz
//   oranından türetilen kur (ortanca). Yalnız TL fiyatı olan çeşitte fiyat = TL × (1 − indirim/100). "Teklif ile" (fiyatsız) ve
//   "Tükendi" çeşitler satılmaz.
// Ayrıştırıcılar ve karar (planMarintek) saftır (ağ yok); birim testleri test/marintek.test.mjs'te.

import { parseTrPrice, text } from './irhal.js';
import { fixName } from './marintek-cats.js';
import { feedTitleCase, isKnownWord } from '../feed-title.js';

export const MARINTEK_BASE = 'https://marintek.store';
export const MARINTEK_CATEGORY = '/tr/kategori/sisme-bot-sisme-bot/';
export const MARINTEK_TREE_PATH = '/tr/kategoriler/';
export const MARINTEK_SITEMAP = '/sitemap.xml';
export const TCMB_URL = 'https://www.tcmb.gov.tr/kurlar/today.xml';
export const KDV = 0.2;
export const CHECK_TOLERANCE = 0.01; // TL fiyatı ile döviz × 1,20 × kur arasındaki en büyük göreli fark
export const CURRENCIES = ['USD', 'EUR'];
export const MARINTEK_UA = 'pesinkaca-sync/1.0 (+https://pesinkaca.com)';
const UA = MARINTEK_UA;
const round2 = (n) => Math.round(n * 100) / 100;

/** Gösterilecek indirim yüzdesi (MARINTEK_INDIRIM, varsayılan 5). Geçersiz, negatif ya da %50 ve üstüyse 5. */
export function marintekRate() {
  const raw = process.env.MARINTEK_INDIRIM;
  const v = Number(raw ?? 5);
  return raw !== undefined && String(raw).trim() !== '' && Number.isFinite(v) && v >= 0 && v < 50 ? v : 5;
}

/** "$ 749,15 + KDV" → { cur: 'USD', amount: 749.15 }; "€ 0,84 + KDV" → { cur: 'EUR', amount: 0.84 }. Okunamazsa null. */
export function parseFx(s) {
  const t = text(String(s || '').replace(/<s\b[\s\S]*?<\/s>/gi, ' ')); // üstü çizili eski fiyat okunmaz
  const cur = /\$|\bUSD\b/i.test(t) ? 'USD' : /€|\bEUR\b/i.test(t) ? 'EUR' : null;
  if (!cur) return null;
  const amount = parseTrPrice(t.replace(/\$|€|USD|EUR/gi, ''));
  return amount ? { cur, amount } : null;
}

/** "$ 749,15 + KDV" / "$ 1.234,5" → 749.15 / 1234.5. Dolar değilse ya da okunamazsa null. */
export function parseUsd(s) {
  const f = parseFx(s);
  return f && f.cur === 'USD' ? f.amount : null;
}

/** KDV dahil TL fiyat (kuruş yuvarlamalı): döviz × 1,20 × kur. */
export const grossTry = (fx, rate) => round2(Number(fx) * (1 + KDV) * Number(rate));

/** Bizim fiyatımız: döviz × 1,20 × kur × (1 − indirim/100). Geçersiz girdi → null (0 asla yazılmaz). */
export function marintekPrice(fx, rate, indirim = marintekRate()) {
  const u = Number(fx);
  const r = Number(rate);
  if (!(u > 0) || !(r > 0)) return null;
  const p = round2(u * (1 + KDV) * r * (1 - indirim / 100));
  return p > 0 ? p : null;
}

/**
 * Marintek'in TL fiyatı döviz + KDV'nin bu kurla karşılığı mı? Fark TL fiyatının %1'ini (tol) ya da dövizin kuruş yuvarlamasından
 * doğabilecek farkı (0,006 döviz × 1,20 × kur; küçük tutarlı parçalarda) aşmamalı.
 */
export function checkVat(fx, tl, rate, tol = CHECK_TOLERANCE) {
  const u = Number(fx);
  const t = Number(tl);
  const r = Number(rate);
  if (!(u > 0) || !(t > 0) || !(r > 0)) return false;
  return Math.abs(u * (1 + KDV) * r - t) <= Math.max(tol * t, 0.006 * (1 + KDV) * r);
}

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return Math.round((s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) * 10000) / 10000;
};
/** Sayfalardaki TL/döviz oranından türetilen kurlar (KDV ayrılarak, ortanca): { USD, EUR } (okunamayan para birimi yok). */
export function derivedRates(variants) {
  const out = {};
  for (const cur of CURRENCIES) {
    // Küçük tutarlarda (< 20) dövizin kuruş yuvarlaması oranı bozar; oran yalnız büyük tutarlardan, yoksa hepsinden.
    const all = (variants || []).filter((v) => (v.cur || (v.usd > 0 ? 'USD' : null)) === cur && (v.fx ?? v.usd) > 0 && v.tl > 0);
    const big = all.filter((v) => (v.fx ?? v.usd) >= 20);
    const xs = (big.length ? big : all).map((v) => v.tl / (1 + KDV) / (v.fx ?? v.usd)).filter((x) => x >= 1 && x <= 1000);
    const m = median(xs);
    if (m) out[cur] = m;
  }
  return out;
}
/** Yalnız USD için türetilen kur (eski arayüz). */
export const derivedRate = (variants) => derivedRates(variants).USD ?? null;

/** TCMB today.xml → { USD, EUR, date } efektif satış (BanknoteSelling). Hiçbiri okunamazsa null. */
export function parseTcmb(xml) {
  const s = String(xml || '');
  const out = {};
  for (const cur of CURRENCIES) {
    const block = s.match(new RegExp(`<Currency\\b[^>]*CurrencyCode="${cur}"[^>]*>([\\s\\S]*?)<\\/Currency>`, 'i'))?.[1];
    const v = Number(block?.match(/<BanknoteSelling>\s*([0-9.]+)\s*<\/BanknoteSelling>/i)?.[1]);
    if (v >= 1 && v <= 1000) out[cur] = v;
  }
  if (!Object.keys(out).length) return null;
  return { ...out, date: s.match(/<Tarih_Date\b[^>]*\bTarih="([0-9.]+)"/)?.[1] || null };
}
/** TCMB today.xml → USD efektif satış (eski arayüz): { rate, date } ya da null. */
export function parseTcmbUsd(xml) {
  const t = parseTcmb(xml);
  return t?.USD ? { rate: t.USD, date: t.date } : null;
}

// Ürün adresi: https://marintek.store/tr/urun/<ad>/ (çeşit sayfaları /tr/urun/<ad>/<kod>/ ürün listesine girmez).
const PRODUCT_PATH = /^\/tr\/urun\/([a-z0-9-]+)\/$/;
export function parseProductUrl(href) {
  try {
    const u = new URL(text(href), MARINTEK_BASE);
    if (u.origin !== MARINTEK_BASE) return null;
    const m = PRODUCT_PATH.exec(u.pathname);
    return m ? { url: `${MARINTEK_BASE}${u.pathname}`, slug: m[1] } : null;
  } catch {
    return null;
  }
}

/** Site haritası dizini → ürün site haritalarının adresleri (sitemap-urunler.xml, ?p=N; yalnız marintek.store). */
export function parseSitemapIndex(xml) {
  const out = [];
  for (const m of String(xml || '').matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)) {
    const loc = m[1].replace(/&amp;/g, '&');
    try {
      const u = new URL(loc);
      if (u.origin === MARINTEK_BASE && u.pathname === '/sitemap-urunler.xml' && (!u.search || /^\?p=\d{1,3}$/.test(u.search))) out.push(`${MARINTEK_BASE}${u.pathname}${u.search}`);
    } catch {
      /* geçersiz adres */
    }
  }
  return [...new Set(out)];
}

/** Ürün site haritası → Türkçe ürün sayfaları [{ url, slug }] (İngilizce /en/ ve çeşit sayfaları alınmaz). */
export function parseProductSitemap(xml) {
  const out = new Map();
  for (const m of String(xml || '').matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)) {
    const u = parseProductUrl(m[1]);
    if (u) out.set(u.slug, u);
  }
  return [...out.values()];
}

const jsonScripts = (html) =>
  [...String(html || '').matchAll(/<script\b[^>]*type="application\/(?:ld\+)?json"[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => {
    try {
      return JSON.parse(m[1]);
    } catch {
      return null;
    }
  });
const graphOf = (html) => jsonScripts(html).flatMap((j) => (j && Array.isArray(j['@graph']) ? j['@graph'] : j && j['@type'] ? [j] : []));

/**
 * Kategori sayfası → { products: [{ url, slug }], expected: JSON-LD ItemList numberOfItems (yoksa null) }.
 * Ürünler JSON-LD listesinden ve kart bağlantılarından toplanır (tekrarsız).
 */
export function parseMarintekCategory(html) {
  const out = new Map();
  let expected = null;
  for (const g of graphOf(html)) {
    if (g?.['@type'] !== 'ItemList') continue;
    if (Number.isInteger(g.numberOfItems)) expected = g.numberOfItems;
    for (const it of g.itemListElement || []) {
      const u = parseProductUrl(it?.url);
      if (u) out.set(u.slug, u);
    }
  }
  for (const m of String(html || '').matchAll(/<a\b[^>]*href="(\/tr\/urun\/[a-z0-9-]+\/)"[^>]*class="(?:ad|foto)"/gi)) {
    const u = parseProductUrl(m[1]);
    if (u) out.set(u.slug, u);
  }
  return { products: [...out.values()], expected };
}

// Ürün fotoğrafı: /media/urun/<2>/<64 hex>-<genişlik>.webp → 800 piksellik sürüm.
const MEDIA = /^\/media\/urun\/[0-9a-f]{2}\/[0-9a-f]{64}-(?:200|400|800)\.webp$/;
export function mediaUrl(src) {
  try {
    const u = new URL(text(src), MARINTEK_BASE);
    if (u.origin !== MARINTEK_BASE || !MEDIA.test(u.pathname)) return null;
    return `${MARINTEK_BASE}${u.pathname.replace(/-(?:200|400)\.webp$/, '-800.webp')}`;
  } catch {
    return null;
  }
}

const inStockLd = (offer) => /InStock$/.test(String(offer?.availability || ''));
const cleanCode = (s) => text(s).toUpperCase().replace(/\s+/g, '');
// Gerçek çeşit kodu: harf, rakam ve . - / _ + (ör. 2250511B, 5058030, VED/STM0051, 1210-0001-P).
const CODE = /^[0-9A-Z][0-9A-Z./_+-]{2,39}$/;

/** `<div class="metin">` içeriği (iç içe div'ler dahil, dengeli). Yoksa ''. */
function metinBlock(h) {
  const start = h.search(/<div\b[^>]*class="metin"[^>]*>/i);
  if (start < 0) return '';
  const open = h.indexOf('>', start) + 1;
  const re = /<(\/?)div\b[^>]*>/gi;
  re.lastIndex = open;
  let depth = 1;
  for (let m; (m = re.exec(h)); ) {
    depth += m[1] ? -1 : 1;
    if (!depth) return h.slice(open, m.index);
  }
  return '';
}

/**
 * Ürün açıklaması satırları (birebir; düz metin). Sayfadaki açıklama kutusundan (div.metin; <br>, div, p, li satır sonu sayılır),
 * yoksa JSON-LD açıklamasından. Bağlantı içeren ve "linke/bağlantıya tıklayın" satırları atılır (dış bağlantı verilmez).
 */
export function descLines(html, fallback = '') {
  const block = metinBlock(String(html || ''));
  const raw = block ? block.split(/<br\s*\/?>|<\/(?:div|p|li|h\d)>|<(?:p|li|div)\b[^>]*>/i) : [String(fallback || '')];
  return raw
    .map((l) => fixDots(text(l)))
    .filter((l) => l && !/https?:\/\/|www\.|\b(?:linke|linkten|bağlantıya|bağlantıdan)\b.*tıkla/i.test(l))
    .slice(0, 80)
    .map((l) => l.slice(0, 1500));
}

/** Yol (breadcrumb): marintek kategori adresleri ve adları, üstten alta: [{ mt, name }]. */
export function parseCrumbs(graph) {
  const bc = graph.find((g) => g?.['@type'] === 'BreadcrumbList');
  const out = [];
  for (const it of bc?.itemListElement || []) {
    const m = /^https:\/\/marintek\.store\/tr\/kategori\/([a-z0-9-]+)\/$/.exec(String(it?.item || ''));
    if (m) out.push({ mt: m[1], name: text(it?.name) });
  }
  return out;
}

/**
 * Ürün sayfasını ayrıştırır. İki biçim:
 * - Çeşit listesi (<article class="cesit">): her çeşidin kodu, stoğu, özellikleri (<dl>), döviz ve TL fiyatı.
 * - Tek ürün (script#varyantlar JSON): kod, cur + fx_sale (döviz), price (TL KDV dahil), stock ('in' = stokta, 'out', 'quote').
 * Stok: yalnız "Stokta" yazan (JSON'da 'in') ve JSON-LD'de InStock görünen çeşit stoktadır.
 * Dönüş: { slug, url, title, brand, description, desc: [satır], crumbs: [{ mt, name }], props: [[ad, değer]], images[], variants:
 * [{ sku, attrs: [[ad, değer]], cur ('USD' | 'EUR' | 'TRY' | null), fx, usd, tl, inStock, stockText, images[] }] } ya da ürün sayfası
 * değilse null. cur 'TRY': yalnız TL fiyatı var; null: fiyat yok ("Teklif ile").
 */
export function parseMarintekProduct(html, url) {
  const h = String(html || '');
  const u = parseProductUrl(url);
  const graph = graphOf(h);
  const node = graph.find((g) => g?.['@type'] === 'ProductGroup' || g?.['@type'] === 'Product');
  const title = text(node?.name) || text(h.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1]);
  if (!title) return null;
  const brand = text(node?.brand?.name || h.match(/Marka:\s*<a[^>]*>([\s\S]*?)<\/a>/i)?.[1]);
  const description = text(node?.description);
  const props = (node?.additionalProperty || []).map((p) => [text(p?.name), text(p?.value)]).filter(([k, v]) => k && v);
  // JSON-LD çeşitleri: kod → { offer, image }.
  const ld = new Map();
  if (node?.['@type'] === 'ProductGroup') for (const v of node.hasVariant || []) ld.set(cleanCode(v?.sku || v?.offers?.sku), { offer: v?.offers, image: v?.image });
  else if (node) ld.set(cleanCode(node.sku || node.offers?.sku), { offer: node.offers, image: null });
  const groupImages = [...new Set([].concat(node?.image || []).map(mediaUrl).filter(Boolean))];
  const variant = (sku, attrs, fx, tl, stockText, inStock, images) => {
    const cur = fx ? fx.cur : tl ? 'TRY' : null;
    return { sku, attrs, cur, fx: fx ? fx.amount : null, usd: fx?.cur === 'USD' ? fx.amount : null, tl, stockText, inStock, images };
  };
  const variants = [];
  const cards = h.split(/<article\b[^>]*class="cesit"[^>]*>/i).slice(1).map((c) => c.split(/<\/article>/i)[0]);
  if (cards.length) {
    for (const c of cards) {
      const sku = cleanCode(c.match(/class="cesit-kod"[^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i)?.[1]);
      if (!CODE.test(sku)) continue;
      const stockText = text(c.match(/<p\b[^>]*class="cesit-stok[^"]*"[^>]*>([\s\S]*?)<\/p>/i)?.[1]);
      const attrs = [...(c.match(/<dl\b[^>]*class="cesit-ozellik"[^>]*>([\s\S]*?)<\/dl>/i)?.[1] || '').matchAll(/<dt>([\s\S]*?)<\/dt>\s*<dd>([\s\S]*?)<\/dd>/gi)].map((m) => [text(m[1]), text(m[2])]).filter(([k, v]) => k && v);
      const fx = parseFx(c.match(/<p\b[^>]*class="fx"[^>]*>([\s\S]*?)<\/p>/i)?.[1]);
      const tl = parseTrPrice(text(c.match(/<p\b[^>]*class="tl"[^>]*>\s*<b>([\s\S]*?)<\/b>/i)?.[1]).replace(/<s\b[\s\S]*?<\/s>/gi, ''));
      const l = ld.get(sku);
      const imgs = [l?.image, c.match(/class="cesit-foto"[\s\S]*?<img[^>]*src="([^"]+)"/i)?.[1]].map(mediaUrl).filter(Boolean);
      variants.push(variant(sku, attrs, fx, tl, stockText, stockText === 'Stokta' && (!l || inStockLd(l.offer)), [...new Set(imgs)]));
    }
  } else {
    const raw = h.match(/<script\b[^>]*id="varyantlar"[^>]*>([\s\S]*?)<\/script>/i)?.[1];
    let list = [];
    try {
      list = JSON.parse(raw || '[]');
    } catch {
      list = [];
    }
    for (const v of Array.isArray(list) ? list : []) {
      const sku = cleanCode(v?.sku);
      if (!CODE.test(sku)) continue;
      const l = ld.get(sku);
      const attrs = (Array.isArray(v.axes) ? v.axes : []).map((a) => [text(a?.name ?? a?.ad ?? a?.[0]), text(a?.value ?? a?.deger ?? a?.[1])]).filter(([k, x]) => k && x);
      const cur = String(v.cur || '').toUpperCase();
      const fx = CURRENCIES.includes(cur) ? parseFx(`${cur} ${text(v.fx_sale).replace(/[$€]/g, '')}`) : null;
      const stockText = v.stock === 'in' ? 'Stokta' : v.stock === 'out' ? 'Tükendi' : v.stock === 'quote' ? 'Teklif ile' : String(v.stock || '');
      const imgs = [...(Array.isArray(v.imgs) ? v.imgs : []), ...groupImages].map(mediaUrl).filter(Boolean);
      variants.push(variant(sku, attrs, fx, parseTrPrice(text(v.price)), stockText, v.stock === 'in' && (!l || inStockLd(l.offer)), [...new Set(imgs)]));
    }
  }
  const descImages = [...h.matchAll(/<img\b[^>]*class="aciklama-gorsel"[^>]*src="([^"]+)"/gi)].map((m) => mediaUrl(m[1])).filter(Boolean);
  return {
    slug: u?.slug || null,
    url: u?.url || String(url || ''),
    title,
    brand,
    description,
    desc: descLines(h, description),
    crumbs: parseCrumbs(graph),
    props,
    images: [...new Set([...groupImages, ...descImages])],
    variants,
  };
}

const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

/** TCMB USD ve EUR efektif satış kuru: { USD, EUR, date }; alınamazsa null (hata atmaz). */
export async function fetchTcmb({ fetchImpl = fetch, timeoutMs = 20_000 } = {}) {
  try {
    const res = await fetchImpl(TCMB_URL, { headers: { 'user-agent': UA, accept: 'application/xml,text/xml' }, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    return parseTcmb(await res.text());
  } catch {
    return null;
  }
}
/** Eski arayüz: { rate, date } (USD). */
export async function fetchTcmbUsd(opts) {
  const t = await fetchTcmb(opts);
  return t?.USD ? { rate: t.USD, date: t.date } : null;
}

/** Çeşidin sakladığımız kısa hâli (tarama kaydı; plan bunu kullanır). */
export const compactVariant = (p, v) => ({ sku: v.sku, slug: p.slug, cur: v.cur, fx: v.fx, usd: v.usd, tl: v.tl, inStock: !!v.inStock, brand: p.brand || '', name: variantName(p, v) });

/**
 * Tüm katalog taraması (veritabanına bağlanmaz; her ürün okunduğunda onPage çağrılır, sonuçlar bellekte birikmez).
 * - Sırayla: site haritası dizini → ürün site haritaları → kategori ağacı (/tr/kategoriler/) → ürün sayfaları; her istekten önce delayMs.
 * - 429 / 503: Retry-After (en çok 5 dk) ya da artan bekleme ile yeniden denenir. Ağ hatası / 5xx / ayrıştırılamayan sayfa: retries
 *   kez yeniden denenir, sonra failed. 404/410 ya da ürün olmayan adrese yönlenme: gone.
 * - Geçersiz tur (throw): ürün listesi okunamazsa, liste önceki taramanın (prevTotal) %70'inden kısaysa, art arda `maxStreak` sayfa
 *   okunamazsa (site kapalı / engellendi). Okunamayan sayfa sayısı sonuçta döner; eşik kararı çağırana aittir (invalidScan).
 * onPage({ slug, status: 'ok' | 'gone' | 'failed', product?, error? }) — await edilir.
 * Dönüş: { total, ok, gone, failed, failedSlugs, tree (kategori sayfası HTML'i ya da null), variants (sayı) }.
 */
export async function crawlMarintek({
  fetchImpl = fetch,
  delayMs = Number(process.env.MARINTEK_DELAY_MS) >= 500 ? Number(process.env.MARINTEK_DELAY_MS) : 1200,
  timeoutMs = 30_000,
  retries = 2,
  sleep = sleepMs,
  prevTotal = 0,
  maxStreak = 25,
  limit = 0,
  onPage = async () => {},
  log = () => {},
} = {}) {
  const get = async (url, accept = 'text/html') => {
    const res = await fetchImpl(url, { headers: { 'user-agent': UA, accept }, signal: AbortSignal.timeout(timeoutMs), redirect: 'follow' });
    if (res.url && !String(res.url).startsWith(`${MARINTEK_BASE}/`)) throw new Error(`başka adrese yönlendi (${res.url})`);
    return res;
  };
  // Bekleme: 429/503'te Retry-After (saniye, en çok 300) ya da 30 sn × deneme.
  const backoff = async (res, attempt) => {
    const ra = Number(res?.headers?.get?.('retry-after'));
    await sleep(Math.min(300_000, ra > 0 ? ra * 1000 : 30_000 * (attempt + 1)));
  };
  const index = await get(`${MARINTEK_BASE}${MARINTEK_SITEMAP}`, 'application/xml');
  if (!index.ok) throw new Error(`site haritası HTTP ${index.status}`);
  const maps = parseSitemapIndex(await index.text());
  if (!maps.length) throw new Error('site haritasında ürün listesi yok');
  const list = new Map();
  for (const m of maps) {
    await sleep(delayMs);
    const r = await get(m, 'application/xml');
    if (!r.ok) throw new Error(`ürün site haritası HTTP ${r.status} (${m})`);
    for (const p of parseProductSitemap(await r.text())) list.set(p.slug, p);
  }
  if (!list.size) throw new Error('site haritasında ürün bulunamadı');
  if (prevTotal >= 100 && list.size < prevTotal * 0.7) throw new Error(`site haritasında yalnız ${list.size} ürün var (önceki tarama ${prevTotal})`);
  await sleep(delayMs);
  let tree = null;
  try {
    const t = await get(`${MARINTEK_BASE}${MARINTEK_TREE_PATH}`);
    if (t.ok) tree = await t.text();
  } catch {
    tree = null;
  }
  const urls = [...list.values()].slice(0, limit > 0 ? limit : undefined);
  let ok = 0;
  let variants = 0;
  let streak = 0;
  const gone = [];
  const failedSlugs = [];
  for (const [i, u] of urls.entries()) {
    await sleep(delayMs);
    let done = false;
    let lastErr = '';
    for (let attempt = 0; attempt <= retries && !done; attempt++) {
      try {
        const res = await get(u.url);
        const moved = res.url && String(res.url).split('#')[0] !== u.url && !parseProductUrl(String(res.url).split('#')[0]);
        if (res.status === 404 || res.status === 410 || (res.ok && moved)) {
          gone.push(u.slug);
          await onPage({ slug: u.slug, status: 'gone' });
          done = true;
          break;
        }
        if (res.status === 429 || res.status === 503) {
          lastErr = `HTTP ${res.status}`;
          await res.body?.cancel?.().catch(() => {});
          if (attempt < retries) await backoff(res, attempt);
          continue;
        }
        if (!res.ok) {
          lastErr = `HTTP ${res.status}`;
          if (attempt < retries) await sleep(delayMs * 2);
          continue;
        }
        const p = parseMarintekProduct(await res.text(), u.url);
        if (!p || !p.variants.length) {
          lastErr = 'sayfa ayrıştırılamadı';
          if (attempt < retries) await sleep(delayMs * 2);
          continue;
        }
        p.slug = u.slug;
        p.url = u.url;
        ok++;
        variants += p.variants.length;
        await onPage({ slug: u.slug, status: 'ok', product: p });
        done = true;
      } catch (err) {
        lastErr = err.message;
        if (attempt < retries) await sleep(delayMs * 2);
      }
    }
    if (done) streak = 0;
    else {
      failedSlugs.push(u.slug);
      await onPage({ slug: u.slug, status: 'failed', error: lastErr });
      if (++streak >= maxStreak) throw new Error(`art arda ${streak} ürün sayfası okunamadı (son: ${u.slug}: ${lastErr}); tarama durduruldu`);
    }
    if ((i + 1) % 500 === 0) log(`marintek tarama: ${i + 1}/${urls.length} sayfa (okunan ${ok}, kaldırılmış ${gone.length}, okunamayan ${failedSlugs.length})`);
  }
  return { total: urls.length, ok, gone: gone.length, goneSlugs: gone, failed: failedSlugs.length, failedSlugs, tree, variants };
}

/** Tarama geçersiz mi: okunamayan sayfa max(20, toplamın %5'i)'ni aşarsa. Geçersiz taramayla hiçbir ürün değişmez. */
export const invalidScan = ({ total, failed }) => failed > Math.max(20, Math.ceil(total * 0.05));

/** Toplu kapatma koruması: stoktaki `live` üründen `closing` tanesi kapanacaksa ve bu en az 50 ve %20'den fazlaysa true (hiçbiri kapanmaz). */
export const massClose = (live, closing) => closing > Math.max(50, Math.ceil(live * 0.2));

/** Mevcut fiyata göre şüpheli mi (yarısının altı ya da iki katının üstü). Mevcut fiyat yoksa false. */
export const oddPrice = (cur, next) => Number(cur) > 0 && (next < Number(cur) * 0.5 || next > Number(cur) * 2);

/** Sitedeki X-Cape ürünü mü (marka ya da ad). */
export const isXCape = (r) => /^x-?cape$/i.test(String(r?.brand || '').trim()) || /^x-?cape\b/i.test(String(r?.name || '').trim()) || r?.source === 'marintek';

/** Kur tablosu: { USD, EUR } (yalnız sayı verilmişse USD). */
const ratesOf = (r) => (r && typeof r === 'object' ? r : r > 0 ? { USD: Number(r) } : {});

/**
 * Çeşidin fiyatı: { valid, price, why }. Döviz: önce TL ≈ döviz × 1,20 × kur doğrulanır (checkRates), sonra fiyat = döviz × 1,20 ×
 * kur (rates) × (1 − indirim). Yalnız TL: TL × (1 − indirim). Fiyat yoksa ("Teklif ile") valid=false, why='fiyat yok'.
 */
export function variantPrice(v, rates, checkRates = rates, indirim = marintekRate()) {
  const cur = v.cur || (v.usd > 0 ? 'USD' : v.tl > 0 ? 'TRY' : null);
  const fx = v.fx ?? v.usd;
  if (!cur) return { valid: false, price: null, why: 'fiyat yok' };
  if (cur === 'TRY') {
    const p = v.tl > 0 ? round2(v.tl * (1 - indirim / 100)) : null;
    return p > 0 ? { valid: true, price: p, why: '' } : { valid: false, price: null, why: 'fiyat yok' };
  }
  const r = ratesOf(rates)[cur];
  const c = ratesOf(checkRates)[cur] || r;
  if (!(r > 0)) return { valid: false, price: null, why: `${cur} kuru yok` };
  if (!checkVat(fx, v.tl, c)) return { valid: false, price: null, why: 'KDV tutmadı' };
  const price = marintekPrice(fx, r, indirim);
  return price > 0 ? { valid: true, price, why: '' } : { valid: false, price: null, why: 'fiyat yok' };
}
const priceText = (v) => `${v.cur === 'EUR' ? '€' : v.cur === 'TRY' ? '' : '$'}${v.fx ?? v.usd ?? '?'}${v.cur === 'TRY' ? '' : ' + KDV'} / TL ${v.tl ?? '?'}`;

/**
 * Karar (saf). ours: marintek'in otorite olduğu site ürünleri [{ sku, name, source, price, in_stock }] ('marintek' satırları ve tüm
 * X-Cape ürünleri); variants: marintek çeşitleri (slug'lı, compactVariant).
 * - rates / checkRates: fiyatta ve doğrulamada kullanılacak kurlar { USD, EUR } (eski arayüz: rate / checkRate sayı = USD).
 * - failedSlugs: okunamayan ürün sayfaları; prevMap: son başarılı turun { KOD: slug } haritası. Okunamayan sayfaya ait bilinen kodlar
 *   son durumda kalır; son yeri bilinmeyen kod, okunamayan sayfa varken kapatılmaz (o sayfada olabilir).
 * - fresh: false ise (bu turda yeni tarama yok, son tarama kullanılıyor) yeni ürün eklenmez.
 * - blocked: Map(KOD → neden): başka kaynaktaki ürünle çakışan kodlar; eklenmez (o ürüne dokunulmaz).
 * Dönüş: { prices: Map(KOD → { price, listPrice: null }), stock: Map(KOD → bool), add: [çeşit + price], warnings: [], rows: [tablo
 *   satırı], map: { KOD: slug }, counts }. prices/stock'ta olmayan site ürünü bu turda kaynağının verisiyle kalır.
 */
export function planMarintek({ ours, variants, rate, rates = ratesOf(rate), checkRate, checkRates = checkRate ? ratesOf(checkRate) : rates, indirim = marintekRate(), failedSlugs = [], prevMap = {}, removed = new Set(), fresh = true, blocked = new Map(), maxWarnings = 200 }) {
  const prices = new Map();
  const stock = new Map();
  const warnings = [];
  const rows = [];
  const map = {};
  const add = [];
  const counts = { quote: 0, checkFail: 0, noRate: 0, blocked: 0, removed: 0 };
  const warn = (m) => warnings.length < maxWarnings && warnings.push(m);
  const failed = new Set(failedSlugs);
  const byCode = new Map();
  for (const v of variants) if (!byCode.has(v.sku)) byCode.set(v.sku, v);
  const mine = new Map(ours.map((r) => [String(r.sku).toUpperCase(), r]));
  const pin = (k, r) => {
    prices.set(k, { price: Number(r.price), listPrice: null });
    stock.set(k, !!r.in_stock);
  };
  const count = (why) => {
    if (why === 'fiyat yok') counts.quote++;
    else if (why === 'KDV tutmadı') counts.checkFail++;
    else counts.noRate++;
  };
  for (const [k, r] of mine) {
    const v = byCode.get(k);
    const row = { sku: k, name: r.name, source: r.source, cur: v?.cur ?? null, fx: v?.fx ?? v?.usd ?? null, usd: v?.usd ?? null, tl: v?.tl ?? null, check: '', price: null, current: Number(r.price) || null, stock: '' };
    rows.push(row);
    if (!v) {
      const last = prevMap[k];
      if ((last && failed.has(last)) || (!last && failed.size)) {
        pin(k, r);
        row.check = 'sayfa okunamadı';
        row.stock = 'korundu';
        if (last) map[k] = last;
      } else {
        stock.set(k, false);
        row.check = "marintek'te yok";
        row.stock = 'kapat';
      }
      continue;
    }
    map[k] = v.slug;
    const { valid, price, why } = variantPrice(v, rates, checkRates, indirim);
    row.check = valid ? 'tutarlı' : why === 'KDV tutmadı' ? 'TUTMADI' : why;
    if (!valid || !(price > 0)) {
      count(why);
      if (why !== 'fiyat yok') warn(`${k}: marintek ${priceText(v)} (${why}); fiyat yazılmadı`);
      // Fiyat yazılmaz (mevcut fiyat kalır), stok marintek'ten (fiyatsız "Teklif ile" çeşit satışta olmaz).
      prices.set(k, { price: Number(r.price), listPrice: null });
      stock.set(k, v.inStock && why !== 'fiyat yok' && Number(r.price) > 0);
      row.stock = stock.get(k) ? 'açık' : 'kapat';
      continue;
    }
    row.price = price;
    if (oddPrice(r.price, price)) {
      warn(`${k}: şüpheli fiyat (${r.price} → ${price}); bu turda dokunulmadı`);
      pin(k, r);
      row.check = 'şüpheli fiyat';
      row.stock = 'korundu';
      continue;
    }
    prices.set(k, { price, listPrice: null });
    stock.set(k, v.inStock);
    row.stock = v.inStock ? 'açık' : 'kapat';
  }
  for (const v of byCode.values()) {
    if (mine.has(v.sku)) continue;
    const { valid, price, why } = variantPrice(v, rates, checkRates, indirim);
    const row = { sku: v.sku, name: v.name || '', source: '', cur: v.cur ?? null, fx: v.fx ?? v.usd ?? null, usd: v.usd ?? null, tl: v.tl, check: valid ? 'tutarlı' : why === 'KDV tutmadı' ? 'TUTMADI' : why, price, current: null, stock: '' };
    rows.push(row);
    if (removed.has(v.sku)) {
      counts.removed++;
      row.stock = 'eklenmez (kaldırılmış)';
      continue;
    }
    if (blocked.has(v.sku)) {
      counts.blocked++;
      row.stock = `eklenmez (${blocked.get(v.sku)})`;
      continue;
    }
    if (!fresh) {
      row.stock = 'eklenmez (son tarama)';
      continue;
    }
    if (!valid || !(price > 0)) {
      count(why);
      if (why !== 'fiyat yok') warn(`${v.sku}: marintek ${priceText(v)} (${why}); yeni ürün eklenmedi`);
      row.stock = `eklenmez (${why})`;
      continue;
    }
    map[v.sku] = v.slug;
    add.push({ ...v, price });
    row.stock = v.inStock ? 'ekle (stokta)' : 'ekle (stok dışı)';
  }
  return { prices, stock, add, warnings, rows, map, counts };
}

// Türkçe baş harf büyütme: "X-Cape Ahşap tabanlı şişme bot" → "X-Cape Ahşap Tabanlı Şişme Bot".
const titleCase = (s) =>
  text(s)
    .split(' ')
    .map((w) => (w ? w[0].toLocaleUpperCase('tr-TR') + w.slice(1) : w))
    .join(' ');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fold = (s) => text(s).replace(/İ/g, 'i').replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const isXCapeBrand = (b) => /^x-?cape$/i.test(String(b || '').trim());

/** Noktadan sonra boşluğu unutulmuş yazım: "göstergesi.24V" → "göstergesi. 24V" (yalnız küçük harfli kelime + nokta + büyük harf / rakam). */
export const fixDots = (s) => String(s || '').replace(/(\p{Ll}{2,})\.(?=[\p{Lu}\d])/gu, '$1. ');

/**
 * Başlık düzeninden sonra model kodu sayılan kısa harf kümeleri asıl (büyük) hâline döner: sözlükte olmayan, Türkçe harfsiz 2–3 harflik bir kelimenin
 * hemen ardından rakam içeren bir kelime geliyorsa ("MKA 43", "ALM 2", "UC H12", "AS EC 30E"; "BABA AISI316", "DIŞ ÇAP 10MM" Türkçe
 * olduğu için dönüşür). Kelime sırası iki metinde aynıdır.
 */
export function keepCodes(raw, cased) {
  if (raw === cased) return cased;
  const re = /[\p{L}\p{N}][\p{L}\p{N}.+_-]*/gu;
  const a = [...raw.matchAll(re)];
  const b = [...cased.matchAll(re)];
  if (a.length !== b.length) return cased;
  const keep = new Set();
  for (let i = a.length - 1; i >= 0; i--) {
    const w = a[i][0];
    if (!/^[A-Z]{2,3}$/.test(w) || isKnownWord(w)) continue;
    const next = a[i + 1]?.[0] || '';
    if (/\d/.test(next) || (keep.has(i + 1) && /^[A-Z]{2,3}$/.test(next))) keep.add(i);
  }
  if (!keep.size) return cased;
  let out = '';
  let last = 0;
  b.forEach((m, i) => {
    out += cased.slice(last, m.index) + (keep.has(i) ? a[i][0] : m[0]);
    last = m.index + m[0].length;
  });
  return out + cased.slice(last);
}

/**
 * Ürünün sitedeki temel adı: başlık (ilk harf büyük; tamamen BÜYÜK harfliyse lib/feed-title.js Türkçe başlık düzeni, emin olunamayan
 * kelime olduğu gibi); marka başlıkta geçmiyorsa başa eklenir ("Star Brite Krom, paslanmaz cilası"). Başlık markanın ilk kelimesiyle
 * başlıyorsa marka eklenmez ("Hella UPL150 …", marka "Hella Marine").
 */
export function baseName(p) {
  const raw = fixDots(text(p.title));
  const t = keepCodes(raw, feedTitleCase(raw));
  const title = t ? t[0].toLocaleUpperCase('tr-TR') + t.slice(1) : '';
  const b = text(p.brand);
  const ft = fold(title);
  const fb = fold(b);
  const first = fb.split(' ')[0];
  const has = !fb || ` ${ft} `.includes(` ${fb} `) || ft.replace(/ /g, '').includes(fb.replace(/ /g, '')) || (first.length >= 3 && ft.split(' ')[0] === first);
  return has ? title : `${b} ${title}`;
}

/**
 * Ürün adındaki inç işareti (Emre'nin kararı, 2026-12-25): sayıdan sonraki ¨ “ ” „ ″ ˝ ´´ ’’ '' → " (1/2¨ → 1/2", 1¨¼ → 1¼").
 * Açılmış “…” tırnağının kapanışı ("“Model 2”") ve boşluktan sonra açılan tırnak ("Tip 2 “Mini”") inç sayılmaz. Yalnız ada uygulanır; açıklama metni birebir kalır.
 */
export const inchMarks = (s) =>
  String(s || '')
    .replace(/([\d¼½¾⅛⅜⅝⅞])(?!\s[“„”][\p{L}\d])\s?(´´|’’|''|[“”„¨″˝])/gu, (m, d, q, i, all) => (/(?:^|[\s(])[“„][^“”„]*$/.test(all.slice(0, i + 1)) ? m : `${d}"`))
    .replace(/(\d)"([¼½¾⅛⅜⅝⅞])/gu, '$1$2"');

/**
 * Çeşidin sitedeki adı. X-Cape: ürün adı + boy + renk (ör. "X-Cape Ahşap Tabanlı Şişme Bot 300 cm Lacivert-Açık Gri"; eski düzen).
 * Diğer: temel ad + çeşitler arasında değişen özellikler ("MJ38 Jig Yem - Boy 15cm, Renk 01"); özellikler ayırt etmiyorsa kod eklenir.
 */
export function variantName(p, v) {
  const many = (p.variants || []).length > 1;
  if (isXCapeBrand(p.brand)) {
    const a = Object.fromEntries(v.attrs || []);
    const boy = Object.entries(a).find(([k]) => /^boy\b/i.test(k))?.[1];
    const renk = a.Renk || a.renk;
    return [titleCase(p.title), many && boy ? `${boy} cm` : '', many && renk ? renk : ''].filter(Boolean).join(' ');
  }
  const base = inchMarks(baseName(p));
  if (!many) return base;
  const vs = p.variants || [];
  const val = (x, k) => (x.attrs || []).find(([kk]) => kk === k)?.[1] ?? '';
  const keys = [...new Set(vs.flatMap((x) => (x.attrs || []).map(([k]) => k)))];
  // Çeşitleri ayırt eden özellikler (sayfadaki sırayla, değeri 40 karakteri aşmayanlar): tüm çeşitler birbirinden ayrılana kadar en çok
  // 3 özellik eklenir. Ayrılmayan çeşidin adına kodu eklenir.
  const sigOf = (ks, x) => ks.map((k) => val(x, k)).join('|');
  const distinct = (ks) => new Set(vs.map((x) => sigOf(ks, x))).size;
  const cands = keys.filter((k) => vs.every((x) => val(x, k).length <= 40) && new Set(vs.map((x) => val(x, k))).size > 1);
  const differs = [];
  for (const k of cands) {
    if (differs.length >= 3 || distinct(differs) === vs.length) break;
    if (distinct([...differs, k]) > distinct(differs)) differs.push(k);
  }
  const short = (s) => (s.length > 40 ? `${s.slice(0, 39).trim()}…` : s);
  const parts = differs.filter((k) => val(v, k)).map((k) => `${k} ${short(val(v, k))}`);
  const unique = parts.length && vs.filter((x) => sigOf(differs, x) === sigOf(differs, v)).length === 1;
  return `${base}${parts.length ? ` - ${inchMarks(parts.join(', '))}` : ''}${unique ? '' : ` (${v.sku})`}`.slice(0, 250);
}

/**
 * Sade açıklama HTML'i (aynı ürünün çeşitlerinde ortak metin + çeşidin özellikleri); görsel ve bağlantı yoktur.
 * X-Cape: JSON-LD açıklaması, "•" ile ayrılmış maddeler listeye çevrilir (eski düzen; yeniden yazılmış metinler korunsun).
 * Diğer: sayfadaki açıklama satırları birebir; "•" / "-" ile başlayan ve kısa "Ad: değer" satırları liste olur.
 */
export function variantDesc(p, v) {
  let html = '';
  if (isXCapeBrand(p.brand) || !Array.isArray(p.desc)) {
    const parts = String(p.description || '').split(/\s*•\s*/).map((s) => s.trim()).filter(Boolean);
    const [intro, ...items] = parts;
    html = intro ? `<p>${esc(intro)}</p>` : '';
    if (items.length) html += `<ul>${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`;
  } else {
    // "Ad: değer" biçimindeki kısa satırlar (teknik değer listeleri) liste olur; "•" / "-" ile başlayan satırlar da.
    let list = [];
    const flush = () => {
      if (list.length) html += `<ul>${list.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`;
      list = [];
    };
    for (const line of p.desc) {
      const m = /^(?:[•·▪●*]|-\s)\s*(.+)$/.exec(line);
      if (m) list.push(m[1]);
      else if (line.length <= 140 && /^[^:.!?]{2,45}:\s*\S/.test(line)) list.push(line);
      else {
        flush();
        html += `<p>${esc(line)}</p>`;
      }
    }
    flush();
  }
  const specs = [...(p.props || []), ...(v.attrs || [])];
  if (specs.length) html += `<h2>Teknik bilgiler</h2><ul>${specs.map(([k, x]) => `<li>${esc(k)}: ${esc(x)}</li>`).join('')}</ul>`;
  return html;
}

/**
 * Marintek çeşidini kaynak ürününe çevirir ('marintek' kaynağı; ürün kodu marintek'in gerçek çeşit kodu, önek yok).
 * place: { group, subgroup } (lib/sync/marintek-cats.js placeMarintek; verilmezse şişme bot). local: fotoğrafı yerel adrese çevirir.
 */
export function toMarintekItem(p, v, price, { local = (x) => x, place = { group: 'sisme-bot', subgroup: null } } = {}) {
  const sources = [...new Set([...(v.images || []), ...(p.images || [])])].slice(0, 6);
  const images = sources.map(local);
  const brand = text(p.brand) || null;
  // Marintek kategori yolu (üstten alta, tekrarsız; ana sayfa "Yedek Parça" süzgeci bunu kullanır: lib/catalog.js MARINE_PARTS_SQL).
  const path = [...new Set((p.crumbs || []).map((c) => fixName(c.name || '')).filter(Boolean))];
  return {
    source: 'marintek',
    imageSources: sources,
    sku: v.sku,
    name: variantName(p, v),
    desc: variantDesc(p, v),
    short: '',
    price,
    listPrice: null,
    label: 'havale fiyatı',
    inStock: !!v.inStock && price > 0,
    images,
    thumb: images[0] || null,
    attrs: brand ? { Marka: [brand] } : {},
    brand,
    subcategories: path.length ? path : place.group === 'sisme-bot' ? ['Şişme Bot'] : [],
    group: place.group,
    subgroup: place.subgroup || null,
    url: `${p.url}${v.sku.toLowerCase()}/`,
  };
}
