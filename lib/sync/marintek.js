// marintek.store (Marintek Deniz ve Yat Malzemeleri Ticaret A.Ş.): X-Cape şişme botlarının fiyat, stok ve yeni ürün kaynağı
// (Emre'nin kararı, 2026-12-18). Kapatmak için MARINTEK=0.
// - Okunan sayfalar: şişme bot kategorisi (MARINTEK_CATEGORY) ve oradaki ürün sayfaları; sırayla, aralıklı (MARINTEK_DELAY_MS,
//   varsayılan 1200 ms), en sık MARINTEK_INTERVAL_HOURS (varsayılan 2) saatte bir. robots.txt'te yasak yollar (sepet, hesap, ödeme,
//   arama, teklif ...) istenmez; yalnız /tr/kategori/ ve /tr/urun/ sayfaları okunur.
// - Her çeşidin (varyant) kodu, özellikleri (renk, boy ...), USD fiyatı ("$ 749,15 + KDV"), TL KDV dahil fiyatı ve stoğu ("Stokta")
//   alınır. Doğrulama: TL KDV dahil ≈ USD × 1,20 × kur (±%1). Bizim fiyat = USD × 1,20 × kur × (1 − MARINTEK_INDIRIM/100); kur TCMB
//   today.xml USD efektif satış (BanknoteSelling), alınamazsa sayfalardaki TL/USD oranından türetilen kur (ortanca).
// Ayrıştırıcılar ve karar (planMarintek) saftır (ağ yok); birim testleri test/marintek.test.mjs'te.

import { parseTrPrice, text } from './irhal.js';

export const MARINTEK_BASE = 'https://marintek.store';
export const MARINTEK_CATEGORY = '/tr/kategori/sisme-bot-sisme-bot/';
export const TCMB_URL = 'https://www.tcmb.gov.tr/kurlar/today.xml';
export const KDV = 0.2;
export const CHECK_TOLERANCE = 0.01; // TL fiyatı ile USD × 1,20 × kur arasındaki en büyük göreli fark
const UA = 'pesinkaca-sync/1.0 (+https://pesinkaca.com)';
const round2 = (n) => Math.round(n * 100) / 100;

/** Gösterilecek indirim yüzdesi (MARINTEK_INDIRIM, varsayılan 5). Geçersiz, negatif ya da %50 ve üstüyse 5. */
export function marintekRate() {
  const raw = process.env.MARINTEK_INDIRIM;
  const v = Number(raw ?? 5);
  return raw !== undefined && String(raw).trim() !== '' && Number.isFinite(v) && v >= 0 && v < 50 ? v : 5;
}

/** "$ 749,15 + KDV" / "$ 1.234,5" → 749.15 / 1234.5. Okunamazsa null. */
export function parseUsd(s) {
  const t = text(s);
  if (!/\$|USD/i.test(t)) return null;
  return parseTrPrice(t.replace(/\$|USD/gi, ''));
}

/** KDV dahil TL fiyat (kuruş yuvarlamalı): USD × 1,20 × kur. */
export const grossTry = (usd, rate) => round2(Number(usd) * (1 + KDV) * Number(rate));

/** Bizim fiyatımız: USD × 1,20 × kur × (1 − indirim/100). Geçersiz girdi → null (0 asla yazılmaz). */
export function marintekPrice(usd, rate, indirim = marintekRate()) {
  const u = Number(usd);
  const r = Number(rate);
  if (!(u > 0) || !(r > 0)) return null;
  const p = round2(u * (1 + KDV) * r * (1 - indirim / 100));
  return p > 0 ? p : null;
}

/** Marintek'in TL fiyatı USD + KDV'nin bu kurla karşılığı mı (±tol)? */
export function checkVat(usd, tl, rate, tol = CHECK_TOLERANCE) {
  const u = Number(usd);
  const t = Number(tl);
  const r = Number(rate);
  if (!(u > 0) || !(t > 0) || !(r > 0)) return false;
  return Math.abs(u * (1 + KDV) * r - t) / t <= tol;
}

/** Sayfalardaki TL/USD oranından türetilen kur (KDV ayrılarak): ortanca; okunamazsa null. */
export function derivedRate(variants) {
  const xs = (variants || [])
    .filter((v) => v.usd > 0 && v.tl > 0)
    .map((v) => v.tl / (1 + KDV) / v.usd)
    .filter((x) => x >= 1 && x <= 1000)
    .sort((a, b) => a - b);
  if (!xs.length) return null;
  const m = xs.length >> 1;
  return Math.round((xs.length % 2 ? xs[m] : (xs[m - 1] + xs[m]) / 2) * 10000) / 10000;
}

/** TCMB today.xml → USD efektif satış (BanknoteSelling). Okunamazsa null. */
export function parseTcmbUsd(xml) {
  const block = String(xml || '').match(/<Currency\b[^>]*CurrencyCode="USD"[^>]*>([\s\S]*?)<\/Currency>/i)?.[1];
  const v = Number(block?.match(/<BanknoteSelling>\s*([0-9.]+)\s*<\/BanknoteSelling>/i)?.[1]);
  const date = String(xml || '').match(/<Tarih_Date\b[^>]*\bTarih="([0-9.]+)"/)?.[1] || null;
  return v >= 1 && v <= 1000 ? { rate: v, date } : null;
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
const CODE = /^[0-9A-Z][0-9A-Z.-]{2,30}$/;

/**
 * Ürün sayfasını ayrıştırır. İki biçim:
 * - Çeşit listesi (<article class="cesit">): her çeşidin kodu, stoğu, özellikleri (<dl>), USD ve TL fiyatı.
 * - Tek ürün (script#varyantlar JSON): kod, fx_sale (USD), price (TL KDV dahil), stock ('in' = stokta).
 * Stok: yalnız "Stokta" yazan (JSON'da 'in') ve JSON-LD'de InStock görünen çeşit stoktadır.
 * Dönüş: { slug, url, title, brand, description, props: [[ad, değer]], images[], variants: [{ sku, attrs: [[ad, değer]], usd, tl,
 * inStock, stockText, images[] }] } ya da ürün sayfası değilse null.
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
  const variants = [];
  const cards = h.split(/<article\b[^>]*class="cesit"[^>]*>/i).slice(1).map((c) => c.split(/<\/article>/i)[0]);
  if (cards.length) {
    for (const c of cards) {
      const sku = cleanCode(c.match(/class="cesit-kod"[^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i)?.[1]);
      if (!CODE.test(sku)) continue;
      const stockText = text(c.match(/<p\b[^>]*class="cesit-stok[^"]*"[^>]*>([\s\S]*?)<\/p>/i)?.[1]);
      const attrs = [...(c.match(/<dl\b[^>]*class="cesit-ozellik"[^>]*>([\s\S]*?)<\/dl>/i)?.[1] || '').matchAll(/<dt>([\s\S]*?)<\/dt>\s*<dd>([\s\S]*?)<\/dd>/gi)].map((m) => [text(m[1]), text(m[2])]).filter(([k, v]) => k && v);
      const usd = parseUsd(c.match(/<p\b[^>]*class="fx"[^>]*>([\s\S]*?)<\/p>/i)?.[1]);
      const tl = parseTrPrice(text(c.match(/<p\b[^>]*class="tl"[^>]*>\s*<b>([\s\S]*?)<\/b>/i)?.[1]));
      const l = ld.get(sku);
      const imgs = [l?.image, c.match(/class="cesit-foto"[\s\S]*?<img[^>]*src="([^"]+)"/i)?.[1]].map(mediaUrl).filter(Boolean);
      variants.push({ sku, attrs, usd, tl, stockText, inStock: stockText === 'Stokta' && (!l || inStockLd(l.offer)), images: [...new Set(imgs)] });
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
      const usd = String(v.cur || '').toUpperCase() === 'USD' ? parseUsd(v.fx_sale) : null;
      const stockText = v.stock === 'in' ? 'Stokta' : String(v.stock || '');
      const imgs = [...(Array.isArray(v.imgs) ? v.imgs : []), ...groupImages].map(mediaUrl).filter(Boolean);
      variants.push({ sku, attrs, usd, tl: parseTrPrice(text(v.price)), stockText, inStock: v.stock === 'in' && (!l || inStockLd(l.offer)), images: [...new Set(imgs)] });
    }
  }
  const descImages = [...h.matchAll(/<img\b[^>]*class="aciklama-gorsel"[^>]*src="([^"]+)"/gi)].map((m) => mediaUrl(m[1])).filter(Boolean);
  return { slug: u?.slug || null, url: u?.url || String(url || ''), title, brand, description, props, images: [...new Set([...groupImages, ...descImages])], variants };
}

const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

/** TCMB USD efektif satış kuru; alınamazsa null (hata atmaz). */
export async function fetchTcmbUsd({ fetchImpl = fetch, timeoutMs = 20_000 } = {}) {
  try {
    const res = await fetchImpl(TCMB_URL, { headers: { 'user-agent': UA, accept: 'application/xml,text/xml' }, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    return parseTcmbUsd(await res.text());
  } catch {
    return null;
  }
}

/**
 * Kategori ve ürün sayfalarını sırayla okur (her istekten önce delayMs beklenir).
 * - Kategori okunamazsa, hiç ürün yoksa ya da listelenen ürün sayısı JSON-LD'deki sayıdan azsa: throw (tur geçersiz).
 * - Ürün sayfası 404/410: ürün kaldırılmış (gone). Ağ hatası / 5xx / ayrıştırılamayan sayfa: bir kez yeniden denenir, sonra failed.
 *   Okunamayan sayfa yarıdan fazlaysa throw.
 * Dönüş: { products, variants (düz liste; her çeşide slug eklenir), gone: [slug], failed: ['slug (neden)'], failedSlugs, total }.
 */
export async function fetchMarintek({
  fetchImpl = fetch,
  delayMs = Number(process.env.MARINTEK_DELAY_MS) >= 500 ? Number(process.env.MARINTEK_DELAY_MS) : 1200,
  timeoutMs = 30_000,
  retries = 1,
  sleep = sleepMs,
  category = MARINTEK_CATEGORY,
} = {}) {
  const get = async (url) => {
    const res = await fetchImpl(url, { headers: { 'user-agent': UA, accept: 'text/html' }, signal: AbortSignal.timeout(timeoutMs), redirect: 'follow' });
    if (res.url && !String(res.url).startsWith(`${MARINTEK_BASE}/`)) throw new Error(`başka adrese yönlendi (${res.url})`);
    return res;
  };
  const cat = await get(`${MARINTEK_BASE}${category}`);
  if (!cat.ok) throw new Error(`kategori HTTP ${cat.status}`);
  const { products: list, expected } = parseMarintekCategory(await cat.text());
  if (!list.length) throw new Error('kategoride ürün bulunamadı');
  if (expected != null && list.length < expected) throw new Error(`kategoride ${expected} ürün yazıyor, ${list.length} ürün bağlantısı okundu`);
  const products = [];
  const gone = [];
  const failed = [];
  const failedSlugs = [];
  for (const u of list) {
    await sleep(delayMs);
    let done = false;
    let lastErr = '';
    for (let attempt = 0; attempt <= retries && !done; attempt++) {
      if (attempt) await sleep(delayMs * 2);
      try {
        const res = await get(u.url);
        const moved = res.url && String(res.url).split('#')[0] !== u.url && !parseProductUrl(String(res.url).split('#')[0]);
        if (res.status === 404 || res.status === 410 || (res.ok && moved)) {
          gone.push(u.slug);
          done = true;
          break;
        }
        if (!res.ok) {
          lastErr = `HTTP ${res.status}`;
          continue;
        }
        const p = parseMarintekProduct(await res.text(), u.url);
        if (!p || !p.variants.length) {
          lastErr = 'sayfa ayrıştırılamadı';
          continue;
        }
        p.slug = u.slug;
        products.push(p);
        done = true;
      } catch (err) {
        lastErr = err.message;
      }
    }
    if (!done) {
      failed.push(`${u.slug} (${lastErr})`);
      failedSlugs.push(u.slug);
    }
  }
  if (failed.length > list.length / 2) throw new Error(`${failed.length}/${list.length} ürün sayfası okunamadı (${failed.slice(0, 3).join(', ')})`);
  const variants = products.flatMap((p) => p.variants.map((v) => ({ ...v, slug: p.slug, brand: p.brand, name: variantName(p, v) })));
  return { products, variants, gone, failed, failedSlugs, total: list.length };
}

/** Mevcut fiyata göre şüpheli mi (yarısının altı ya da iki katının üstü). Mevcut fiyat yoksa false. */
export const oddPrice = (cur, next) => Number(cur) > 0 && (next < Number(cur) * 0.5 || next > Number(cur) * 2);

/** Sitedeki X-Cape ürünü mü (marka ya da ad). */
export const isXCape = (r) => /^x-?cape$/i.test(String(r?.brand || '').trim()) || /^x-?cape\b/i.test(String(r?.name || '').trim()) || r?.source === 'marintek';

/**
 * Karar (saf). ours: sitedeki X-Cape ürünleri [{ sku, name, source, price, in_stock }]; variants: marintek çeşitleri (slug'lı).
 * - rate: fiyatta kullanılacak kur; checkRate: doğrulamada kullanılacak kur (varsayılan rate).
 * - failedSlugs: okunamayan ürün sayfaları; prevMap: son başarılı turun { KOD: slug } haritası. Okunamayan sayfaya ait bilinen kodlar
 *   son durumda kalır; okunamayan sayfa varken marintek'te bulunmayan kod da kapatılmaz (o sayfada olabilir).
 * - fresh: false ise (bu turda sayfa okunmadı, son çekim kullanılıyor) yeni ürün eklenmez.
 * Dönüş: { prices: Map(KOD → { price, listPrice: null }), stock: Map(KOD → bool), add: [çeşit], warnings: [], rows: [tablo satırı],
 *   map: { KOD: slug } }. prices/stock'ta olmayan site ürünü bu turda kaynağının verisiyle kalır.
 */
export function planMarintek({ ours, variants, rate, checkRate = rate, indirim = marintekRate(), failedSlugs = [], prevMap = {}, removed = new Set(), fresh = true }) {
  const prices = new Map();
  const stock = new Map();
  const warnings = [];
  const rows = [];
  const map = {};
  const add = [];
  const failed = new Set(failedSlugs);
  const byCode = new Map();
  for (const v of variants) if (!byCode.has(v.sku)) byCode.set(v.sku, v);
  const mine = new Map(ours.map((r) => [String(r.sku).toUpperCase(), r]));
  const pin = (k, r) => {
    prices.set(k, { price: Number(r.price), listPrice: null });
    stock.set(k, !!r.in_stock);
  };
  const priceOf = (v) => {
    const valid = rate > 0 && checkVat(v.usd, v.tl, checkRate);
    return { valid, price: valid ? marintekPrice(v.usd, rate, indirim) : null };
  };
  for (const [k, r] of mine) {
    const v = byCode.get(k);
    const row = { sku: k, name: r.name, source: r.source, usd: v?.usd ?? null, tl: v?.tl ?? null, check: '', price: null, current: Number(r.price) || null, stock: '' };
    rows.push(row);
    if (!v) {
      const last = prevMap[k];
      if ((last && failed.has(last)) || failed.size) {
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
    const { valid, price } = priceOf(v);
    row.check = valid ? 'tutarlı' : 'TUTMADI';
    if (!valid || !(price > 0)) {
      warnings.push(`${k}: marintek TL ${v.tl ?? '?'} ≠ USD ${v.usd ?? '?'} + KDV (kur ${checkRate}); fiyat yazılmadı`);
      // Fiyat yazılmaz (mevcut fiyat kalır), stok marintek'ten.
      prices.set(k, { price: Number(r.price), listPrice: null });
      stock.set(k, v.inStock && Number(r.price) > 0);
      row.stock = v.inStock ? 'açık' : 'kapat';
      continue;
    }
    row.price = price;
    if (oddPrice(r.price, price)) {
      warnings.push(`${k}: şüpheli fiyat (${r.price} → ${price}); bu turda dokunulmadı`);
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
    const { valid, price } = priceOf(v);
    const row = { sku: v.sku, name: v.name || '', source: '', usd: v.usd, tl: v.tl, check: valid ? 'tutarlı' : 'TUTMADI', price, current: null, stock: '' };
    rows.push(row);
    if (removed.has(v.sku)) {
      row.stock = 'eklenmez (kaldırılmış)';
      continue;
    }
    if (!fresh) {
      row.stock = 'eklenmez (son çekim)';
      continue;
    }
    if (!/^x-?cape$/i.test(String(v.brand || '').trim())) {
      row.stock = 'eklenmez (marka X-Cape değil)';
      continue;
    }
    if (!valid || !(price > 0)) {
      warnings.push(`${v.sku}: marintek TL ${v.tl ?? '?'} ≠ USD ${v.usd ?? '?'} + KDV; yeni ürün eklenmedi`);
      row.stock = 'eklenmez (fiyat doğrulanamadı)';
      continue;
    }
    map[v.sku] = v.slug;
    add.push({ ...v, price });
    row.stock = v.inStock ? 'ekle (stokta)' : 'ekle (stok dışı)';
  }
  return { prices, stock, add, warnings, rows, map };
}

// Türkçe baş harf büyütme: "X-Cape Ahşap tabanlı şişme bot" → "X-Cape Ahşap Tabanlı Şişme Bot".
const titleCase = (s) =>
  text(s)
    .split(' ')
    .map((w) => (w ? w[0].toLocaleUpperCase('tr-TR') + w.slice(1) : w))
    .join(' ');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Çeşidin sitedeki adı: ürün adı + boy + renk (ör. "X-Cape Ahşap Tabanlı Şişme Bot 300 cm Lacivert-Açık Gri"). */
export function variantName(p, v) {
  const a = Object.fromEntries(v.attrs || []);
  const boy = Object.entries(a).find(([k]) => /^boy\b/i.test(k))?.[1];
  const renk = a.Renk || a.renk;
  const many = (p.variants || []).length > 1;
  return [titleCase(p.title), many && boy ? `${boy} cm` : '', many && renk ? renk : ''].filter(Boolean).join(' ');
}

/**
 * Sade açıklama HTML'i (aynı ürünün çeşitlerinde ortak metin + çeşidin özellikleri). Metin JSON-LD açıklamasından gelir: "•" ile
 * ayrılmış maddeler listeye çevrilir; görsel ve bağlantı yoktur.
 */
export function variantDesc(p, v) {
  const parts = String(p.description || '').split(/\s*•\s*/).map((s) => s.trim()).filter(Boolean);
  const [intro, ...items] = parts;
  let html = intro ? `<p>${esc(intro)}</p>` : '';
  if (items.length) html += `<ul>${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`;
  const specs = [...(p.props || []), ...(v.attrs || [])];
  if (specs.length) html += `<h2>Teknik bilgiler</h2><ul>${specs.map(([k, x]) => `<li>${esc(k)}: ${esc(x)}</li>`).join('')}</ul>`;
  return html;
}

/** Marintek çeşidini kaynak ürününe çevirir ('marintek' kaynağı). local: fotoğrafı yerel adrese çevirir. */
export function toMarintekItem(p, v, price, { local = (x) => x } = {}) {
  const sources = [...new Set([...(v.images || []), ...(p.images || [])])].slice(0, 6);
  const images = sources.map(local);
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
    attrs: { Marka: ['X-Cape'] },
    brand: 'X-Cape',
    subcategories: ['Şişme Bot'],
    group: 'sisme-bot',
    url: `${p.url}${v.sku.toLowerCase()}/`,
  };
}
