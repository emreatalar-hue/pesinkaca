// www.solarpanelim.com (IdeaSoft mağazası, herkese açık, giriş yok): Lexron, Soleron, Pantec, Chisage ve Deye ürünlerinin FİYAT kaynağı
// (Emre'nin kararları, 2026-12-28). Kapatmak için SOLARPANELIM=0.
// - Yalnız fiyat: stok, fotoğraf, açıklama, kategori ve adres ürünün kendi kaynağından gelir; yeni ürün eklenmez.
// - Fiyat = solarpanelim'de gösterilen KDV dahil satış fiyatı, olduğu gibi (kâr/indirim yok), kuruşa yuvarlı. Yalnız TL: sayfanın
//   `siteCurrency`'si TL değilse tarama geçersiz. Kartta gösterilen fiyat IdeaSoft'un `showcaseItems` satış fiyatıyla (salePrice) kuruşu
//   kuruşuna tutmalı; tutmayan / okunamayan fiyat yazılmaz.
// - Kaynak yalnız marka liste sayfaları (/marka/<ad>, ?tp=N): her sayfada 30 ürün kartı + `var showcaseItems = [...]` (id, stok kodu,
//   ad, marka, satış fiyatı). Ürün sayfaları okunmaz (tur başına ~11 istek). parseProductPage yalnız tek ürün denetimi içindir.
// - robots.txt: Crawl-delay 30 → solarpanelim'e her istek (yönlendirme adımları dahil) en az 30 sn arayla (süreçler arası kapı,
//   lib/source-gate.js); yalnız /marka/ ve /urun/ adresleri istenir (robots.txt yasakları — /uye-girisi, /sepet, /hesabim ... — asla).
// - Eşleme (matchSolarpanelim): aynı marka şart. Önce elle eşleme (SOLARPANELIM_MANUAL_MATCH), sonra birebir stok kodu, sonra
//   normalleştirilmiş kod (büyük/küçük harf, boşluk, tire, nokta, solarpanelim'in "ep_" öneki ve bizim ATALAR/ZENTRA/BATI/PRS önek-sonekleri
//   yok sayılır), en son ad. Her adımda iki yönde tekil olmalı; belirsizse eşlenmez, sahibin incelemesine listelenir.
// Ayrıştırıcılar, eşleme ve karar saftır; tarayıcı ağ işlevini (fetchImpl) ve bekleme kapısını (gate) dışarıdan alır.
// Birim testleri: test/solarpanelim.test.mjs.
import { parseTrPrice, text } from './irhal.js';
import { codeKey as sacarCodeKey, oddPrice } from './sacar.js';
import { parseSchedule, marintekDue, TZ } from './marintek-schedule.js';

export const SP_BASE = 'https://www.solarpanelim.com';
export const SP_HOST = 'www.solarpanelim.com';
export const MIN_DELAY_MS = 30_000;
// Dürüst tarayıcı kimliği (diğer kaynaklarla aynı; başka tarayıcı taklidi yapılmaz).
export const SP_UA = 'pesinkaca-sync/1.0 (+https://pesinkaca.com)';
// Taranan markalar: solarpanelim marka sayfası adresi ve eşlemedeki marka anahtarı (aynı).
export const BRANDS = Object.freeze(['lexron', 'soleron', 'pantec', 'chisage', 'deye']);
// Elle eşleme (sahibin onayıyla): { 'BİZİM KOD': 'solarpanelim stok kodu (birebir)' }. Marka denetimi atlanır, diğer kuralların önündedir.
export const SOLARPANELIM_MANUAL_MATCH = Object.freeze({});
export { oddPrice };

const round2 = (n) => Math.round(n * 100) / 100;
const fold = (s) => text(s).replace(/İ/g, 'i').replace(/I/g, 'ı').toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Bekleme süresi: SOLARPANELIM_DELAY_MS (robots.txt Crawl-delay 30 nedeniyle en az 30 sn). */
export function spDelay(env = process.env) {
  const v = Number(env.SOLARPANELIM_DELAY_MS);
  return Number.isFinite(v) && v >= MIN_DELAY_MS ? v : MIN_DELAY_MS;
}

/** Son geçerli taramanın en çok kaç gün kullanılacağı (SOLARPANELIM_MAX_AGE_DAYS, varsayılan 8; 1–60). */
export function spMaxAgeDays(env = process.env) {
  const v = Number(env.SOLARPANELIM_MAX_AGE_DAYS);
  return Number.isFinite(v) && v >= 1 && v <= 60 ? v : 8;
}

// Tarama takvimi: her gün 05:40 İstanbul (SOLARPANELIM_SCHEDULE, "1,2,3,4,5,6,7@05:40"; gün 1 = Pazartesi). Kaçırılan dilim, deneme
// sayısı ve telafi kuralları marintek/Saçar ile aynıdır (lib/sync/marintek-schedule.js).
export const DEFAULT_SCHEDULE = '1,2,3,4,5,6,7@05:40';
const SCHED_RE = /^\s*[1-7](?:\s*,\s*[1-7])*\s*@\s*(?:[01]?\d|2[0-3]):[0-5]\d\s*$/;
export const spSchedule = (s = process.env.SOLARPANELIM_SCHEDULE) => parseSchedule(SCHED_RE.test(String(s || '')) ? s : DEFAULT_SCHEDULE);
/** Tarama zamanı geldi mi: { due, slot, reason } (scans: son taramalar, yeniden eskiye). */
export const spDue = (now = new Date(), scans = [], sched = spSchedule(), tz = TZ) => marintekDue(now, scans, sched, tz);

/** "5.807,30 TL" → 5807.3; yalnız TL (ya da ₺) yazan fiyat: "86,00 USD", "€ 5", para birimsiz, "0,00 TL", boş → null (yazılmaz). */
export function parsePrice(s) {
  const t = text(s);
  if (!/(?:^|[\s\d])(?:TL|TRY)\b|₺/i.test(t) || /USD|EUR|GBP|\$|€|£/i.test(t)) return null;
  return parseTrPrice(t);
}
/** Sayfanın para birimi (IdeaSoft `siteCurrency = 'TL'`); yazmıyorsa null. */
export const pageCurrency = (html) => String(html || '').match(/\bsiteCurrency\s*=\s*'([A-Z]{2,3})'/)?.[1] || null;
const isTl = (c) => c === 'TL' || c === 'TRY';

/** Marka anahtarı: "SOLERON" / "Soleron" → 'soleron'; beş markadan biri değilse ''. */
export function brandKey(s) {
  const b = fold(s).replace(/[^a-z0-9]/g, '');
  return BRANDS.includes(b) ? b : '';
}

/** Ürün adresi /urun/<ad> → tam adres (başka adresler null). */
export function productUrl(href) {
  try {
    const u = new URL(text(href), SP_BASE);
    if (u.hostname !== SP_HOST) return null;
    return /^\/urun\/[a-z0-9-]{1,200}$/.test(u.pathname) ? `${SP_BASE}${u.pathname}` : null;
  } catch {
    return null;
  }
}
/** Marka sayfası N için adres (?tp=N; 1. sayfa sorgusuz). */
export const brandUrl = (slug, page = 1) => `${SP_BASE}/marka/${slug}${page > 1 ? `?tp=${page}` : ''}`;

/** `var showcaseItems = [...]` (IdeaSoft vitrin verisi; tek satır JSON). Okunamazsa null. */
function showcaseItems(h) {
  const raw = h.match(/\bvar\s+showcaseItems\s*=\s*(\[[^\n]*\])\s*;?\s*(?:\n|<\/script>)/)?.[1];
  if (!raw) return null;
  try {
    const j = JSON.parse(raw);
    return Array.isArray(j) ? j : null;
  } catch {
    return null;
  }
}

/**
 * Marka (liste) sayfası: { total ("Toplam N ürün"; yoksa null), hasNext (rel="next" ya da data-is-page-finish="false"), currency,
 * dataOk (showcaseItems okundu), items: [{ id, sku, title, brand, price (gösterilen TL fiyat, salePrice ile tutuyorsa; yoksa null),
 * salePrice, url, inStock, problem }] }. Ürün verisi showcaseItems'tan, adres / gösterilen fiyat / stok ürün kartından (data-product-id ile).
 */
export function parseListing(html) {
  const h = String(html || '');
  const total = Number(text(h.match(/Toplam\s*([\d.]+)\s*ürün/i)?.[1] || '').replace(/\./g, '')) || null;
  const finish = h.match(/data-is-page-finish="(true|false)"/i)?.[1];
  const hasNext = /<link\b[^>]*rel="next"/i.test(h) || finish === 'false';
  const cards = new Map();
  for (const card of h.split(/<div\b[^>]*class="showcase(?:\s[^"]*)?"[^>]*>/i).slice(1)) {
    const id = card.match(/data-selector="add-my-favorites"[^>]*\bdata-product-id="(\d+)"/i)?.[1] || card.match(/\bdata-product-id="(\d+)"/i)?.[1];
    if (!id || cards.has(id)) continue;
    const href = card.match(/class="(?:sp-card-title|showcase-title)[^"]*"[^>]*\bhref="([^"]+)"/i)?.[1] || card.match(/\bhref="(\/urun\/[^"]+)"/i)?.[1];
    const shownRaw = card.match(/class="(?:sp-card-price-new|showcase-price-new)[^"]*"[^>]*>([\s\S]*?)<\/(?:span|div)>/i)?.[1];
    const soldOut = /class="[^"]*\b(?:sp-card-soldout|no-stock-button)\b/i.test(card);
    const cart = /data-selector="add-to-cart"/i.test(card);
    cards.set(id, { url: productUrl(href), shown: parsePrice(shownRaw), inStock: cart && !soldOut });
  }
  const data = showcaseItems(h);
  const items = [];
  for (const d of data || []) {
    const id = String(d?.id ?? '');
    const sku = text(d?.sku);
    if (!/^\d+$/.test(id) || !sku) continue;
    const c = cards.get(id);
    const sale = Number(d.salePrice);
    const salePrice = Number.isFinite(sale) && sale > 0 ? round2(sale) : null;
    let problem = null;
    if (!c) problem = 'ürün kartı yok';
    else if (!c.shown) problem = 'gösterilen fiyat okunamadı';
    else if (!salePrice) problem = 'satış fiyatı yok';
    else if (Math.abs(c.shown - salePrice) > 0.011) problem = `gösterilen fiyat (${c.shown}) satış fiyatıyla (${salePrice}) tutmadı`;
    items.push({
      id,
      sku,
      title: text(d.fullName || d.name),
      brand: text(d.brandName),
      price: problem ? null : c.shown,
      salePrice,
      url: c?.url || null,
      inStock: !!c?.inStock,
      problem,
    });
  }
  return { total, hasNext, currency: pageCurrency(h), dataOk: Array.isArray(data), cards: cards.size, items };
}

/**
 * Ürün sayfası (tek ürün denetimi için; taramada kullanılmaz): IdeaSoft `pageParams = {product: {...}}` + gösterilen fiyat.
 * Dönüş: { id, sku, title, brand, currency, salePrice, shown, price (TL ve gösterilenle tutuyorsa, yoksa null) } ya da ürün sayfası değilse null.
 */
export function parseProductPage(html) {
  const h = String(html || '');
  const body = h.match(/pageParams\s*=\s*\{\s*product\s*:\s*\{([^{}]*)\}\s*\}/)?.[1];
  if (!body) return null;
  const f = {};
  for (const m of body.matchAll(/(\w+)\s*:\s*("(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?|null)/g)) {
    try {
      f[m[1]] = JSON.parse(m[2]);
    } catch {
      /* atla */
    }
  }
  if (!f.sku) return null;
  const at = h.search(/<div\b[^>]*class="product-price"[^>]*>/i);
  const block = at < 0 ? '' : h.slice(at, at + 1500);
  const shown = parsePrice(block.match(/class="product-price-new"[^>]*>([\s\S]*?)<\/div>/i)?.[1]) ?? parsePrice(block.match(/class="product-price-old"[^>]*>([\s\S]*?)<\/div>/i)?.[1]);
  const sale = Number(f.salePrice);
  const salePrice = Number.isFinite(sale) && sale > 0 ? round2(sale) : null;
  const tl = isTl(f.currency) && isTl(pageCurrency(h));
  const price = tl && shown && salePrice && Math.abs(shown - salePrice) <= 0.011 ? shown : null;
  return { id: String(f.id ?? ''), sku: text(f.sku), title: text(f.fullName), brand: text(f.brandName), currency: f.currency || null, salePrice, shown, price };
}

// --- Eşleme ----------------------------------------------------------------------------------------------------------------
/** Birebir kod: kırpılmış, büyük harf, iç boşluklar tek. */
export const exactKey = (s) => text(s).toUpperCase().replace(/\s+/g, ' ');
/**
 * Normalleştirilmiş kod: solarpanelim "ep_" öneki atılır; büyük/küçük harf, boşluk, tire, nokta yok sayılır; bizim tedarikçi önek/sonekleri
 * (ATALAR/ZENTRA/BATI/PRS ...; lib/sync/sacar.js codeKey) atılır. "ep_LXR-HC-750MPLT" → "LXRHC750MPLT". Kısa ise ''.
 */
export const spCodeKey = (s) => sacarCodeKey(text(s).replace(/^ep[_-]/i, ''));
/** Kodla eşlemeye yeter mi: en az 5 karakter (birebir kodda 4), harf ve rakam birlikte ("242536", "BRKR" gibi kodlar yalnız adla eşlenir). */
const strong = (k, min = 5) => k.length >= min && /[A-Z]/.test(k) && /\d/.test(k);
// Birebir kodda 4 karakter yeter ("LXR7"); normalleştirilmiş kodda en az 5.
const strongExact = (e) => strong(spCodeKey(e), 4);

const BRAND_WORDS = new Set(BRANDS);
/**
 * Ad anahtarı: Türkçe harfsiz küçük harf, marka adları ve verilen kodlar atılır, sözcükler sıralanır ("2000W-12V MODİFİYE SİNÜS İNVERTER"
 * ile "Soleron 12V 2000W Modifiye Sinüs İnverter" aynı). En az 3 sözcük ve rakamlı bir sözcük yoksa '' (çok genel adla eşlenmez).
 */
export function spNameKey(name, codes = []) {
  const drop = new Set(codes.map((c) => fold(c).replace(/[^a-z0-9]/g, '')).filter(Boolean));
  const words = fold(name)
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !BRAND_WORDS.has(w) && !drop.has(w));
  if (words.length < 3 || !words.some((w) => /\d/.test(w))) return '';
  return words.sort().join(' ');
}

/** Sitedeki ürünün markası (beş markadan biri ya da ''): marka alanı; marka alanı boşsa adda geçen tek marka. */
export function ourBrand(r) {
  const b = brandKey(r.brand);
  if (b) return b;
  if (text(r.brand)) return ''; // başka marka: eşlemeye girmez
  const found = new Set(fold(r.name).split(/[^a-z0-9]+/).filter((w) => BRAND_WORDS.has(w)));
  return found.size === 1 ? [...found][0] : '';
}

const add = (m, k, v) => k && (m.get(k) || m.set(k, []).get(k)).push(v);

// Kod öneki → marka ailesi. solarpanelim Lexron kodlu kopyaları (ep_LXR12100L ...) SOLERON markasıyla da listeliyor: kodu başka markanın
// önekiyle başlayan ürün adla eşlenmez (kodla eşleme zaten marka denetimlidir).
const CODE_FAMILY = [[/^LXR?/, 'lexron'], [/^SLR/, 'soleron'], [/^PNT/, 'pantec'], [/^CHS/, 'chisage']];
/** Kodun önekinden marka ailesi ('' bilinmiyor). */
export function codeFamily(sku) {
  const k = text(sku).toUpperCase().replace(/^EP[_-]/, '').replace(/[^A-Z0-9]/g, '');
  for (const [re, b] of CODE_FAMILY) if (re.test(k)) return b;
  return '';
}
const uniq = (a) => [...new Set(a)];
// solarpanelim ürünleri kimlikle tekil (aynı ürün iki kez verilse de bir aday sayılır).
const uniqItems = (a) => [...new Map(a.map((t) => [t.id || t, t])).values()];

/**
 * Sitedeki ürünleri ([{ sku, name, brand, mpn }]) solarpanelim ürünleriyle (parseListing items) eşler (saf). Aynı marka şart (elle eşleme
 * hariç). Sıra: elle → birebir kod (sku ya da mpn = solarpanelim stok kodu) → normalleştirilmiş kod → ad. Her adımda solarpanelim tarafında
 * tek aday ve bizim tarafta o anahtarı taşıyan tek ürün olmalı; birden çok aday, aynı kodun başka markada da bulunması ya da iki ürünümüzün
 * aynı solarpanelim ürününe düşmesi belirsizdir (eşlenmez). Kod tutup marka tutmazsa eşlenmez (brandMismatch).
 * Dönüş: { matches: Map(BİZİM KOD → { item, by: 'elle' | 'kod' | 'kod*' | 'ad' }), ambiguous: [{ sku, why }], brandMismatch: [{ sku, why }],
 *   unmatched: [sku], twins: [{ sku, used, other, prices }] (birebir kodla eşlenip farklı fiyatlı ikizi olanlar), unmatchedTheirs: [solarpanelim kodu] }.
 * Adla eşlemeye girmeyenler (belirsiz sayılır): solarpanelim'de aynı normalleştirilmiş kodla birden çok listelenen ürünler (ikizler) ve kodu başka
 * markanın önekiyle başlayan ürünler (ör. SOLERON markalı ep_LXR12100L).
 */
export function matchSolarpanelim(ours, theirs, manual = SOLARPANELIM_MANUAL_MATCH) {
  const items = theirs.filter((t) => brandKey(t.brand));
  const T = { exact: new Map(), code: new Map(), name: new Map() };
  // İkizler: normalleştirilmiş kodu solarpanelim'de birden çok üründe geçen ürünler (ep_X ve X; çoğu farklı fiyatlı). Adla eşlenmez.
  const codeCount = new Map();
  for (const t of items) {
    const k = spCodeKey(t.sku);
    if (k) codeCount.set(k, (codeCount.get(k) || 0) + 1);
  }
  const nameBlock = new Map(); // solarpanelim ürünü → adla eşlenmeme nedeni
  for (const t of items) {
    const k = spCodeKey(t.sku);
    const fam = codeFamily(t.sku);
    if (k && codeCount.get(k) > 1) nameBlock.set(t, `solarpanelim'de aynı kodlu ikiz listeleme var (${t.sku})`);
    else if (fam && fam !== brandKey(t.brand)) nameBlock.set(t, `${t.sku} kodu ${fam} önekli ama ${t.brand} markasıyla listelenmiş`);
  }
  for (const t of items) {
    const e = exactKey(t.sku);
    if (strongExact(e)) add(T.exact, e, t);
    const k = spCodeKey(t.sku);
    if (strong(k)) add(T.code, k, t);
    const n = spNameKey(t.title, [t.sku, t.sku.replace(/^ep[_-]/i, '')]);
    if (n) add(T.name, `${brandKey(t.brand)}|${n}`, t);
  }
  const rows = ours.map((r) => ({ r, sku: String(r.sku).toUpperCase(), brand: ourBrand(r) })).filter((x) => x.brand);
  const O = { exact: new Map(), code: new Map(), name: new Map() };
  const exactOf = (x) => uniq([x.r.sku, x.r.mpn].filter(Boolean).map(exactKey).filter(strongExact));
  const codeOf = (x) => uniq([x.r.sku, x.r.mpn].filter(Boolean).map(spCodeKey).filter(strong));
  const nameOf = (x) => {
    const n = spNameKey(x.r.name, [x.r.sku, x.r.mpn].filter(Boolean));
    return n ? `${x.brand}|${n}` : '';
  };
  for (const x of rows) {
    for (const e of exactOf(x)) add(O.exact, e, x);
    for (const k of codeOf(x)) add(O.code, k, x);
    add(O.name, nameOf(x), x);
  }
  const byExactSku = new Map();
  for (const t of theirs) add(byExactSku, exactKey(t.sku), t);
  const found = new Map(); // BİZİM KOD → { item, by }
  const ambiguous = [];
  const brandMismatch = [];
  const unmatched = [];
  const twins = [];
  const list = (a) => a.slice(0, 4).map((t) => `${t.sku} (${t.brand})`).join(', ');
  // Bir adım: anahtarlar → solarpanelim adayları. Dönüş: 'eşlendi' | 'durdu' (belirsiz/marka) | 'yok' (sonraki adıma geç).
  const step = (x, keys, tIdx, oIdx, by) => {
    const cands = uniqItems(keys.flatMap((k) => tIdx.get(k) || []));
    if (!cands.length) return 'yok';
    const same = cands.filter((t) => brandKey(t.brand) === x.brand);
    if (!same.length) {
      brandMismatch.push({ sku: x.sku, why: `${by}: aynı kod farklı markada (bizde ${x.brand}; solarpanelim ${list(cands)})` });
      return 'durdu';
    }
    if (by === 'ad') {
      const why = cands.map((t) => nameBlock.get(t)).find(Boolean);
      if (why) {
        ambiguous.push({ sku: x.sku, why: `ad: ${why}; adla eşlenmedi` });
        return 'durdu';
      }
    }
    if (cands.length > 1) {
      ambiguous.push({ sku: x.sku, why: `${by}: birden çok solarpanelim ürünü: ${list(cands)}` });
      return 'durdu';
    }
    const mine = uniq(keys.flatMap((k) => oIdx.get(k) || []));
    if (mine.length > 1) {
      ambiguous.push({ sku: x.sku, why: `${by}: aynı anahtar bizde birden çok üründe (${mine.map((m) => m.sku).slice(0, 4).join(', ')}) → ${list(cands)}` });
      return 'durdu';
    }
    found.set(x.sku, { item: cands[0], by });
    // Birebir kodla eşlenen üründe farklı fiyatlı ikiz (ep_X / X) varsa hangi listelemenin kullanıldığı kaydedilir.
    if (by === 'kod') {
      const k = spCodeKey(cands[0].sku);
      for (const o of uniqItems(k ? T.code.get(k) || [] : [])) {
        if (o !== cands[0] && o.id !== cands[0].id && Number(o.price) !== Number(cands[0].price)) twins.push({ sku: x.sku, used: cands[0].sku, other: o.sku, prices: [cands[0].price, o.price] });
      }
    }
    return 'eşlendi';
  };
  const manualUp = Object.fromEntries(Object.entries(manual || {}).map(([k, v]) => [String(k).toUpperCase(), v]));
  for (const x of rows) {
    if (manualUp[x.sku]) {
      const c = uniqItems(byExactSku.get(exactKey(manualUp[x.sku])) || []);
      if (c.length === 1) found.set(x.sku, { item: c[0], by: 'elle' });
      else ambiguous.push({ sku: x.sku, why: `elle eşleme: solarpanelim kodu ${manualUp[x.sku]} ${c.length ? 'birden çok üründe' : 'listede yok'}` });
      continue;
    }
    let r = step(x, exactOf(x), T.exact, O.exact, 'kod');
    if (r === 'yok') r = step(x, codeOf(x), T.code, O.code, 'kod*');
    if (r === 'yok') {
      const n = nameOf(x);
      r = n ? step(x, [n], T.name, O.name, 'ad') : 'yok';
    }
    if (r === 'yok') unmatched.push(x.sku);
  }
  // İki ürünümüz aynı solarpanelim ürününe düştüyse (ör. biri kodla, öteki adla) hiçbiri eşlenmez (elle eşleme hariç).
  const perItem = new Map();
  for (const [sku, f] of found) add(perItem, f.item, sku);
  const matches = new Map();
  for (const [sku, f] of found) {
    const same = perItem.get(f.item);
    if (same.length > 1 && f.by !== 'elle') ambiguous.push({ sku, why: `${f.by}: solarpanelim ${f.item.sku} birden çok ürünümüze düştü (${same.join(', ')})` });
    else matches.set(sku, f);
  }
  const used = new Set([...matches.values()].map((f) => f.item));
  return { matches, ambiguous, brandMismatch, unmatched, twins: twins.filter((t) => matches.has(t.sku)), unmatchedTheirs: items.filter((t) => !used.has(t)).map((t) => t.sku) };
}

/**
 * Karar (saf). matches: matchSolarpanelim sonucu; existing: Map(BÜYÜK KOD → { price (kaynak fiyatı), list_price }).
 * - Fiyat geçerli ve mevcut fiyatın %50–%200'ü içinde → yazılır ({ price, listPrice: null }; liste/üstü çizili fiyat yazılmaz).
 * - Fiyat yok/okunamadı (0 asla yazılmaz) ya da %50/%200 dışı → ürünün mevcut fiyatı sabitlenir (pinned): eşlenen ürüne başka kaynak
 *   (solardepo, dalle, irhaltarim, kendi kaynağı) fiyat yazamaz; UYARI listelenir.
 * Dönüş: { prices: Map(BÜYÜK KOD → { price, listPrice }), matched: { BİZİM KOD: solarpanelim kodu }, warnings, counts }.
 */
export function planSolarpanelim({ matches, existing, maxWarnings = 200 }) {
  const prices = new Map();
  const matched = {};
  const warnings = [];
  const counts = { applied: 0, changed: 0, unpriced: 0, odd: 0, byCode: 0, byName: 0, byHand: 0 };
  const warn = (m) => warnings.length < maxWarnings && warnings.push(m);
  for (const [sku, { item, by }] of matches) {
    const k = sku.toUpperCase();
    matched[k] = item.sku;
    if (by === 'elle') counts.byHand++;
    else if (by === 'ad') counts.byName++;
    else counts.byCode++;
    const row = existing.get(k);
    const cur = Number(row?.price);
    const pin = () => cur > 0 && prices.set(k, { price: cur, listPrice: row?.list_price == null ? null : Number(row.list_price) });
    const price = Number(item.price) > 0 ? round2(Number(item.price)) : null;
    if (!price) {
      counts.unpriced++;
      warn(`${k} ↔ ${item.sku}: fiyat okunamadı (${item.problem || 'yok'}); mevcut fiyat korundu`);
      pin();
      continue;
    }
    if (oddPrice(cur, price)) {
      counts.odd++;
      warn(`${k} ↔ ${item.sku}: şüpheli fiyat (${cur} → ${price}); yazılmadı, mevcut fiyat korundu`);
      pin();
      continue;
    }
    counts.applied++;
    if (cur !== price) counts.changed++;
    prices.set(k, { price, listPrice: null });
  }
  return { prices, matched, warnings, counts };
}

// --- Tarayıcı --------------------------------------------------------------------------------------------------------------
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
// İstenebilecek yollar (robots.txt yasakları hiç istenmez; yönlendirme bunların dışına giderse istek yapılmaz).
const ALLOWED = /^\/(?:marka|urun)\/[a-z0-9-]{1,200}$/;

/** Bellekte bekleme kapısı: iki istek arasında en az ms (testler; süreçler arası kapı lib/source-gate.js). */
export function memoryGate(ms = spDelay(), sleep = sleepMs, now = () => Date.now()) {
  let last = null;
  return async () => {
    const wait = last === null ? 0 : last + ms - now();
    if (wait > 0) await sleep(wait);
    last = now();
  };
}

/** Oturumsuz okuyucu: her istek (yönlendirme adımları dahil) gate() ile aralıklı; yalnız www.solarpanelim.com /marka/ ve /urun/. */
export function makeReader({ fetchImpl = fetch, gate = memoryGate(), timeoutMs = 60_000, maxRedirects = 3 } = {}) {
  return async (url) => {
    let u = String(url);
    for (let hop = 0; hop <= maxRedirects; hop++) {
      const p = new URL(u);
      if (p.hostname !== SP_HOST) throw new Error(`başka adrese yönlendi (${p.hostname})`);
      if (!ALLOWED.test(p.pathname)) throw new Error(`izin verilmeyen adres (${p.pathname})`);
      await gate();
      const res = await fetchImpl(u, {
        headers: { 'user-agent': SP_UA, accept: 'text/html,application/xhtml+xml', 'accept-language': 'tr-TR,tr;q=0.9' },
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
      });
      const loc = res.headers?.get?.('location');
      if (res.status >= 300 && res.status < 400 && loc) {
        await res.body?.cancel?.().catch(() => {});
        u = new URL(loc, u).toString();
        continue;
      }
      return { status: res.status, url: u, html: res.status === 200 ? await res.text() : '', retryAfter: Number(res.headers?.get?.('retry-after')) || 0 };
    }
    throw new Error('çok fazla yönlendirme');
  };
}

/**
 * Fiyat taraması: her markanın liste sayfaları (?tp=1..N; ~11 sayfa ≈ 5–6 dk). Ürünler solarpanelim kimliğiyle tekilleşir.
 * Geçersiz tur (throw; hiçbir şey yazılmaz): sayfa okunamadı, vitrin verisi (showcaseItems) yok, sayfa TL değil, marka "Toplam N"inden
 * belirgin eksik, liste önceki taramanın %70'inden kısa, ürünlerin yarısından çoğunun fiyatı okunamadı.
 * Dönüş: { items, pages, totals: { marka: N }, problems: [metin] }.
 */
export async function crawlBrands({ read, brands = BRANDS, prevTotal = 0, retries = 2, maxPages = 20, sleep = sleepMs, log = () => {} } = {}) {
  const items = new Map();
  const totals = {};
  const problems = [];
  let pages = 0;
  const fetchPage = async (url) => {
    let last = '';
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const r = await read(url);
        if (r.status === 429 || r.status === 503) {
          last = `HTTP ${r.status}`;
          await sleep(Math.min(300_000, Math.max(60, r.retryAfter || 60) * 1000));
          continue;
        }
        if (r.status !== 200) {
          last = `HTTP ${r.status}`;
          continue;
        }
        const parsed = parseListing(r.html);
        if (parsed.currency && !isTl(parsed.currency)) throw new Error(`sayfa para birimi ${parsed.currency} (TL bekleniyor)`);
        if (!parsed.currency) throw new Error('sayfa para birimi okunamadı (siteCurrency)');
        if (!parsed.dataOk) {
          last = 'vitrin verisi (showcaseItems) okunamadı';
          continue;
        }
        return parsed;
      } catch (err) {
        if (/para birimi/.test(err.message)) throw err;
        last = err.message;
      }
    }
    throw new Error(`liste sayfası okunamadı (${url}): ${last}`);
  };
  for (const brand of brands) {
    const ids = new Set();
    for (let page = 1; page <= maxPages; page++) {
      const r = await fetchPage(brandUrl(brand, page));
      pages++;
      if (page === 1) totals[brand] = r.total;
      for (const it of r.items) {
        ids.add(it.id);
        if (!items.has(it.id)) items.set(it.id, it);
        if (it.problem) problems.push(`${it.sku}: ${it.problem}`);
      }
      if (!r.items.length || (totals[brand] && ids.size >= totals[brand]) || !r.hasNext) break;
    }
    const want = totals[brand];
    if (!want && !ids.size) throw new Error(`${brand}: marka sayfasında ürün yok (sayfa biçimi değişmiş olabilir)`);
    if (want && ids.size < want - Math.max(1, Math.ceil(want * 0.02))) throw new Error(`${brand}: ${want} ürünün yalnız ${ids.size} tanesi okundu`);
    log(`solarpanelim: ${brand}: ${ids.size} ürün${want ? ` (sitede toplam ${want})` : ''}.`);
  }
  const list = [...items.values()];
  if (!list.length) throw new Error('hiç ürün okunamadı');
  if (prevTotal >= 50 && list.length < prevTotal * 0.7) throw new Error(`yalnız ${list.length} ürün okundu (önceki tarama ${prevTotal})`);
  const unpriced = list.filter((i) => !(i.price > 0)).length;
  if (list.length >= 10 && unpriced > list.length / 2) throw new Error(`${list.length} ürünün ${unpriced} tanesinin fiyatı okunamadı (sayfa biçimi değişmiş olabilir)`);
  return { items: list, pages, totals, problems };
}
