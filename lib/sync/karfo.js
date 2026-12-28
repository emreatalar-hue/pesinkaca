// karfoshop.com (Karfo Karacasulu, resmi distribütör; Ticimax) kaynağı: saf ayrıştırma + istek oturumu (Emre'nin kararları, 2026-12-28:
// "buradaki tüm ürünleri al", fiyat birebir, stok buradan, açıklamalar hepsi özgün, açıklamadaki görseller kalsın).
// - Fiyat/stok: Ticimax ürün listesi uç noktası (/api/product/GetProductList; tüm katalog 100'lük sayfalarla ≈ 6 istek). Fiyat = sitede
//   gösterilen satış (sepet) fiyatı (productCartPriceStr, TL, KDV dahil; üstü çizili fiyat yazılmaz). Yalnız TRY.
// - Ürün sayfası (productDetailModel): barkod (GTIN), kategori yolu, fotoğraflar, açıklama (yalnız yeniden yazım kaynağı ve açıklama
//   görselleri için; karfoshop metni sitede yayınlanmaz).
// - robots.txt yasakları (/Print/, /Handlers/, /Uploads/languages/, /Templates/, /cdn-cgi/) hiç istenmez; her istek süreçler arası kapıdan
//   (lib/source-gate.js) en az KARFO_DELAY_MS (≥ 3 sn) arayla geçer; tarayıcı kimliği dürüsttür (pesinkaca-sync/1.0).
import he from 'he';
import sanitizeHtml from 'sanitize-html';
import { feedTitleCase, isKnownWord, ACRONYMS } from '../feed-title.js';
import { localUrl, isLocalSource } from '../image-cache.js';
import { KARFO_PREFIXES } from '../img-src.js';
import { validGtin } from '../merchant-feed.js';

export const KARFO_HOST = 'www.karfoshop.com';
export const KARFO_BASE = `https://${KARFO_HOST}`;
export const KARFO_UA = 'pesinkaca-sync/1.0 (+https://pesinkaca.com)';
export const PAGE_SIZE = 100;
export const MAX_DESC_IMAGES = 30; // lib/rewrite.js compose() de en çok 30 açıklama görseli ekler (Emre: açıklama görselleri kalsın)
// robots.txt (2026-12-28): Disallow /Print/ /Handlers/ /Uploads/languages/ /Templates/ /cdn-cgi/ (Crawl-delay yok).
export const ROBOTS_DISALLOW = Object.freeze(['/print/', '/handlers/', '/uploads/languages/', '/templates/', '/cdn-cgi/']);

/** İstekler arası en kısa süre (ms): KARFO_DELAY_MS, en az 3.000. */
export const karfoDelay = (env = process.env) => Math.max(3000, Math.floor(Number(env.KARFO_DELAY_MS)) || 3000);

/** robots.txt'e göre istenebilir yol mu (büyük/küçük harf duyarsız; şüphede istenmez). */
export const allowedPath = (pathname) => {
  const p = String(pathname || '/').toLowerCase();
  return !ROBOTS_DISALLOW.some((d) => p.startsWith(d) || p === d.slice(0, -1));
};

const text = (s) => he.decode(String(s ?? '')).normalize('NFC').replace(/\s+/g, ' ').trim();
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

/** "47.996,00 ₺" / "47.996,00 TL" → 47996 (TL işareti yoksa ya da sayı değilse null). */
export function parseTL(str) {
  const s = String(str ?? '').trim();
  if (!/(₺|\bTL\b)/.test(s)) return null;
  const m = /(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d{1,2}))?/.exec(s.replace(/\s/g, ''));
  if (!m) return null;
  const n = Number(`${m[1].replace(/\./g, '')}.${m[2] || '0'}`);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

// Ticimax ürün listesi süzgeci (ticimax.structureV2 createProductFilterModel ile aynı alanlar; kategori yok = tüm katalog).
const FILTER = {
  CategoryIdList: [], BrandIdList: [], SupplierIdList: [], TagIdList: [], TagId: -1, FilterObject: [], MinStockAmount: -1, IsShowcaseProduct: -1,
  IsOpportunityProduct: -1, FastShipping: -1, IsNewProduct: -1, IsBestSeller: -1, IsDiscountedProduct: -1, IsShippingFree: -1, IsProductCombine: -1,
  MinPrice: 0, MaxPrice: 0, Point: -1, SearchKeyword: '', StrProductIds: '', IsSimilarProduct: false, RelatedProductId: 0, ProductKeyword: '',
  PageContentId: 0, StrProductIDNotEqual: '', IsVariantList: -1, IsVideoProduct: -1, ShowBlokVideo: -1, VideoSetting: { ShowProductVideo: 0, AutoPlayVideo: -1 },
  ShowList: 1, VisibleImageCount: 0, ShowCounterProduct: -1, ImageSliderActive: false, ProductListPageId: 0, ShowGiftHintActive: false, IsInStock: false,
  IsPriceRequest: true, NonStockShowEnd: 1,
};

/** Tüm katalog listesinin N. sayfası (GET /api/product/GetProductList). */
export function listUrl(page, size = PAGE_SIZE) {
  const q = new URLSearchParams({
    c: '1',
    FilterJson: JSON.stringify(FILTER),
    PagingJson: JSON.stringify({ PageItemCount: size, PageNumber: page, OrderBy: 'KATEGORISIRA', OrderDirection: 'ASC' }),
  });
  return `${KARFO_BASE}/api/product/GetProductList?${q}`;
}

/** Ürün resmi adresi: yalnız Ticimax deposundaki büyük hâli (cdn-cgi küçültme adresleri kullanılmaz). */
const photoUrl = (u) => {
  const s = String(u || '').trim();
  if (!/^https:\/\/static\.ticimax\.cloud\/1545\/uploads\/urunresimleri\/(?:buyuk\/)?[^/?#]+\.(?:jpe?g|png|webp|gif)$/i.test(s)) return null;
  // Liste uç noktası "Uploads/UrunResimleri" yazar, ürün sayfası küçük harf: aynı fotoğraf iki kez kaydedilmesin.
  return s.replace(/\/1545\/uploads\/urunresimleri\/(?:buyuk\/)?/i, '/1545/uploads/urunresimleri/buyuk/');
};

/**
 * Liste kaydı → { id, code, title, brand (ham), url, category, price, inStock, stock, image }.
 * Fiyat sepet fiyatıdır (indirimli fiyat dahil, KDV dahil); sayısal alanla (KDV hariç + KDV) 1 TL'den çok farklıysa ya da para birimi TRY
 * değilse null (yazılmaz). Stok: Ticimax "inStock" ve toplam stok > 0 ve fiyat gösteriliyor ve fiyat okundu.
 */
export function toListItem(p) {
  if (!p || !Number.isInteger(Number(p.productId)) || Number(p.productId) <= 0) return null;
  const shown = parseTL(p.productCartPriceStr);
  const net = Number(p.productCartPrice);
  const vat = Number(p.productCartPriceKDV);
  const numeric = net + vat;
  const tryOk = String(p.currencyISOCode || '').toUpperCase() === 'TRY' && p.showPrice !== false && Boolean(shown);
  let price = null;
  // "+ KDV" gösterilen ürünler (kdvIncluded false; ör. DJI Enterprise): gösterilen tutar KDV hariçtir; karfoshop'un "KDV Dahil" tutarı
  // (net + KDV) yazılır. Gösterilen tutar sayısal net fiyatla ±1 TL tutmazsa yazılmaz.
  if (tryOk && p.kdvIncluded === false && Number.isFinite(numeric) && vat > 0 && Math.abs(net - shown) <= 1) price = Math.round(numeric * 100) / 100;
  else if (tryOk && p.kdvIncluded !== false && Number.isFinite(numeric) && Math.abs(numeric - shown) <= 1) price = shown;
  const stock = Number(p.totalStockAmount) || 0;
  const url = String(p.url || p.defaultUrl || '');
  return {
    id: Number(p.productId),
    code: text(p.stockCode).slice(0, 70),
    title: text(p.name),
    brand: text(p.brand),
    url: /^\/[^/]/.test(url) ? `${KARFO_BASE}${url}` : null,
    category: text(p.category),
    price,
    inStock: p.inStock === true && stock > 0 && price !== null,
    stock,
    image: photoUrl(p.imageThumbPath?.replace(/\/thumb\//i, '/buyuk/')) || null,
  };
}

/** Liste yanıtı → { total, items } (biçim tanınmazsa hata). */
export function parseListPage(json) {
  if (!json || typeof json !== 'object' || json.isError || !Array.isArray(json.products)) throw new Error(`liste yanıtı tanınmadı${json?.errorMessage ? ` (${json.errorMessage})` : ''}`);
  const total = Number(json.totalProductCount);
  if (!Number.isInteger(total) || total < 0) throw new Error('liste yanıtında toplam ürün sayısı yok');
  return { total, items: json.products.map(toListItem).filter(Boolean) };
}

/**
 * Listenin geçerliliği (yarım / bozuk tarama hiçbir şey yazmaz): her sayfa okundu, okunan tekil ürün sayısı toplamla aynı (±%2), önceki
 * geçerli taramanın en az %70'i, ürünlerin en az yarısı fiyatlı. Geçersizse hata atar.
 */
export function validateListing({ items, total, prevTotal = 0 }) {
  if (!total || !items.length) throw new Error('liste boş');
  const ids = new Set(items.map((i) => i.id));
  if (ids.size < total * 0.98 || ids.size > total * 1.02) throw new Error(`liste eksik okundu (${ids.size}/${total})`);
  if (prevTotal >= 50 && ids.size < prevTotal * 0.7) throw new Error(`yalnızca ${ids.size} ürün listelendi (önceki tarama ${prevTotal})`);
  const priced = items.filter((i) => i.price > 0).length;
  if (priced < items.length * 0.5) throw new Error(`ürünlerin yalnızca ${priced}/${items.length} tanesinin fiyatı okundu`);
  return true;
}

/**
 * İstek oturumu: yalnız www.karfoshop.com, robots.txt yasağı olmayan yollar; yönlendirmeler elle izlenir (her adım yeniden denetlenir ve
 * kapıdan geçer). 429/503'te Retry-After (en az 60 sn) kadar beklenip en çok 2 kez yeniden denenir.
 */
export function makeSession({ fetchImpl = fetch, gate = async () => {}, sleep = sleepMs, timeoutMs = 60_000, maxRedirects = 3 } = {}) {
  const request = async (url, accept) => {
    let u = String(url);
    for (let hop = 0, retry = 0; hop <= maxRedirects; ) {
      const parsed = new URL(u);
      if (parsed.protocol !== 'https:' || parsed.hostname !== KARFO_HOST) throw new Error(`başka adrese yönlendi (${parsed.hostname})`);
      if (!allowedPath(parsed.pathname)) throw new Error(`robots.txt yasağı (${parsed.pathname})`);
      await gate();
      const res = await fetchImpl(u, { headers: { 'user-agent': KARFO_UA, accept, 'accept-language': 'tr-TR,tr;q=0.9' }, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
      const loc = res.headers?.get?.('location');
      if (res.status >= 300 && res.status < 400 && loc) {
        await res.body?.cancel?.().catch(() => {});
        u = new URL(loc, u).toString();
        hop++;
        continue;
      }
      if ((res.status === 429 || res.status === 503) && retry < 2) {
        await res.body?.cancel?.().catch(() => {});
        retry++;
        await sleep(Math.max(60, Number(res.headers?.get?.('retry-after')) || 0) * 1000);
        continue;
      }
      return { status: res.status, url: u, body: res.status === 404 || res.status === 410 ? '' : await res.text() };
    }
    throw new Error('çok fazla yönlendirme');
  };
  return {
    getJson: async (url) => {
      const r = await request(url, 'application/json');
      if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
      try {
        return JSON.parse(r.body);
      } catch {
        throw new Error('JSON okunamadı');
      }
    },
    getHtml: (url) => request(url, 'text/html,application/xhtml+xml'),
  };
}

/** Tüm katalog listesi (sayfa sayfa). Dönüş: { items (tekil, id'ye göre), total, pages }. Geçersizse hata atar (validateListing). */
export async function crawlListing({ session, prevTotal = 0, size = PAGE_SIZE, log = () => {} }) {
  const first = parseListPage(await session.getJson(listUrl(1, size)));
  const pages = Math.max(1, Math.ceil(first.total / size));
  if (pages > 50) throw new Error(`beklenmeyen sayfa sayısı (${pages})`);
  const byId = new Map(first.items.map((i) => [i.id, i]));
  for (let n = 2; n <= pages; n++) {
    const r = parseListPage(await session.getJson(listUrl(n, size)));
    if (r.total !== first.total) throw new Error(`tarama sırasında toplam değişti (${first.total} → ${r.total})`);
    for (const i of r.items) byId.set(i.id, i);
  }
  const items = [...byId.values()];
  validateListing({ items, total: first.total, prevTotal });
  log(`karfo: liste ${pages} sayfada okundu (${items.length}/${first.total} ürün).`);
  return { items, total: first.total, pages };
}

/** Sayfadaki `var <ad> = {...}` JSON nesnesi (yoksa null). */
export function scriptJson(html, name) {
  const key = `var ${name} = `;
  const i = String(html).indexOf(key);
  if (i < 0) return null;
  const s = String(html).slice(i + key.length);
  // Dize içindeki parantezleri sayarak nesnenin sonunu bulur.
  let depth = 0;
  let str = false;
  let esc = false;
  for (let k = 0; k < s.length; k++) {
    const c = s[k];
    if (str) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') str = false;
      continue;
    }
    if (c === '"') str = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) {
      try {
        return JSON.parse(s.slice(0, k + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** Ürün açıklaması: ilk #divTabOzellikler > .urunTabAlt bloğunun iç HTML'i (iç içe div'ler sayılarak). */
export function descriptionBlock(html) {
  const s = String(html || '');
  const a = s.indexOf('id="divTabOzellikler"');
  if (a < 0) return '';
  const b = s.indexOf('<div class="urunTabAlt"', a);
  if (b < 0 || b - a > 400) return '';
  const start = s.indexOf('>', b) + 1;
  const re = /<\/?div\b[^>]*>/gi;
  re.lastIndex = start;
  let depth = 1;
  for (let m; (m = re.exec(s)); ) {
    depth += m[0][1] === '/' ? -1 : 1;
    if (depth === 0) return s.slice(start, m.index).trim();
  }
  return '';
}

/** Teknik detaylar (customTechnicalDetails) → { ad: değer } (boşsa {}). */
function specsOf(list) {
  const out = {};
  for (const t of Array.isArray(list) ? list : []) {
    const k = text(t?.tanim || t?.ozellikTanim || t?.name).slice(0, 60);
    const vals = (Array.isArray(t?.degerler) ? t.degerler : []).map((d) => text(d?.tanim || d?.deger || d)).filter(Boolean);
    if (k && vals.length) out[k] = vals.join(', ').slice(0, 200);
  }
  return out;
}

/**
 * Ürün sayfası → { id, code, barcode, gtin, title, brand, breadcrumb: [{ id, name, url }] (kökten yaprağa), images, descHtml (ham),
 * specs, active, stock } ya da null (sayfa ürün sayfası değil).
 */
export function parseDetail(html) {
  const d = scriptJson(html, 'productDetailModel');
  if (!d || !Number(d.productId)) return null;
  const p = d.product || {};
  const crumbs = (Array.isArray(d.breadCrumb) ? d.breadCrumb : [])
    .map((b) => ({ id: Number(b.id) || 0, name: text(b.tanim), url: String(b.urlKod || '').toLowerCase().replace(/^\/+/, '') }))
    .filter((b) => b.name)
    .reverse();
  const images = [...new Set((Array.isArray(d.productImages) ? d.productImages : []).filter((x) => x?.active !== false).sort((x, y) => (x.imageOrder || 0) - (y.imageOrder || 0)).map((x) => photoUrl(x.bigImagePath)).filter(Boolean))];
  const barcode = text(p.barkod);
  return {
    id: Number(d.productId),
    code: text(p.stokKodu || d.stockCode).slice(0, 70),
    barcode,
    gtin: validGtin(barcode),
    title: text(d.productName || p.urunAdi),
    brand: text(d.brandName),
    breadcrumb: crumbs,
    images,
    descHtml: descriptionBlock(html),
    specs: specsOf(d.customTechnicalDetails),
    active: d.productActive !== false && p.aktif !== false,
    stock: Number(d.totalStockAmount) || 0,
  };
}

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

/**
 * Açıklamadaki görseller: yalnız karfoshop görsel kaynaklarından (lib/img-src.js KARFO_PREFIXES + yol kuralı) https resim adresleri, tekil, en çok
 * MAX_DESC_IMAGES. Göreli adresler karfoshop'a göre çözülür; robots.txt yasağı olan yollar alınmaz.
 */
export function descImages(descHtml) {
  const out = [];
  for (const m of String(descHtml || '').matchAll(/<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi)) {
    let u;
    try {
      u = new URL(he.decode(m[1]).trim(), `${KARFO_BASE}/`);
    } catch {
      continue;
    }
    if (u.hostname === KARFO_HOST && !allowedPath(u.pathname)) continue;
    u.hash = '';
    const href = u.href;
    if (!KARFO_PREFIXES.some((p) => href.startsWith(p)) || !isLocalSource(href) || out.includes(href)) continue;
    out.push(href);
    if (out.length >= MAX_DESC_IMAGES) break;
  }
  return out;
}

const imgTag = (src, alt) => `<img src="${localUrl(src)}" alt="${he.encode(String(alt || ''), { useNamedReferences: false })}">`;

/**
 * Yeniden yazım kaynağı (products.source_desc_html; sitede gösterilmez): karfoshop açıklamasının düz metni (paragraf/liste yapısıyla) ve
 * açıklama görselleri bizim adreslerimizle (/img/<kimlik>; alt = bizim ürün adımız). lib/rewrite.js bu metinden özgün açıklama yazar ve
 * görselleri (en çok 30) yeni metnin sonuna ekler.
 */
export function sourceDesc(descHtml, name) {
  const body = sanitizeHtml(String(descHtml || ''), {
    allowedTags: ['p', 'br', 'ul', 'ol', 'li', 'h2', 'h3', 'h4', 'strong', 'table', 'tr', 'td', 'th'],
    allowedAttributes: {},
    transformTags: { h1: 'h2', b: 'strong' },
  })
    .replace(/<p>(?:\s|&nbsp;|<br\s*\/?>)*<\/p>/gi, '')
    .replace(/<(h[234]|strong)>\s*<\/\1>/gi, '')
    .trim();
  return body + descImages(descHtml).map((u) => `<p>${imgTag(u, name)}</p>`).join('');
}

/**
 * Yeniden yazılana kadar sitede görünen açıklama: karfoshop metninden HİÇBİR cümle içermez. Yalnız bizim yazdığımız kısa ürün bilgisi
 * (marka, ürün kodu, kategori, barkod) ve açıklama görselleri (sunucumuzdan).
 */
export function minimalDesc({ name, brand, code, gtin, category, images = [] }) {
  const esc = (s) => he.encode(String(s || ''), { useNamedReferences: false });
  const rows = [
    brand && `<li><strong>Marka:</strong> ${esc(brand)}</li>`,
    code && `<li><strong>Ürün kodu:</strong> ${esc(code)}</li>`,
    gtin && `<li><strong>Barkod (GTIN):</strong> ${esc(gtin)}</li>`,
    category && `<li><strong>Kategori:</strong> ${esc(category)}</li>`,
  ].filter(Boolean);
  const intro = `<p>${esc(name)} ürününün ayrıntılı tanıtımı hazırlanıyor. Ürün bilgileri:</p>`;
  return intro + (rows.length ? `<ul>${rows.join('')}</ul>` : '') + images.map((u) => `<p>${imgTag(u, name)}</p>`).join('');
}

/** Açıklama düz metni (yayın denetimi ve testler için): etiketler atılır, boşluklar sadeleşir. */
export const plainText = (html) => text(sanitizeHtml(String(html || '').replace(/<(br|\/p|\/li|\/h\d|\/tr)\s*\/?>/gi, '\n'), { allowedTags: [], allowedAttributes: {} }));

/**
 * Yayındaki metin kaynaktan cümle taşıyor mu: kaynağın 8 kelimelik herhangi bir dizisi yayındaki metinde geçiyorsa birebir sayılır.
 * (Sitede gösterilen her karfo açıklaması bu denetimden geçer; tests/karfo.test.mjs.)
 */
export function copiesSource(shown, source, n = 8) {
  const words = (s) => plainText(s).toLocaleLowerCase('tr-TR').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
  const src = words(source);
  if (src.length < n) return false;
  const hay = ` ${words(shown).join(' ')} `;
  for (let i = 0; i + n <= src.length; i++) if (hay.includes(` ${src.slice(i, i + n).join(' ')} `)) return true;
  return false;
}

/** Ürün kodu (SKU): karfoshop stok kodu; boşsa ya da katalogda birden çok üründe aynıysa KARFO-<ürün kimliği>. */
export function skuFor(item, dupCodes = new Set()) {
  const c = String(item.code || '').trim();
  if (!c || dupCodes.has(c.toUpperCase())) return `KARFO-${item.id}`;
  return c;
}

/** Katalogda birden çok üründe geçen stok kodları (BÜYÜK). */
export function duplicateCodes(items) {
  const n = new Map();
  for (const i of items) {
    const k = String(i.code || '').trim().toUpperCase();
    if (k) n.set(k, (n.get(k) || 0) + 1);
  }
  return new Set([...n].filter(([, v]) => v > 1).map(([k]) => k));
}
