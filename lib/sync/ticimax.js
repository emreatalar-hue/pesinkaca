// Ticimax mağazaları için ortak saf ayrıştırma + istek oturumu (karfoshop.com: lib/sync/karfo.js, dekamarine.com: lib/sync/deka.js).
// Her kaynak ticimaxSource({ ... }) ile kendi ayarlarını bağlar; karfoshop davranışı bu ayrıştırmadan önceki kodla birebir aynıdır
// (test/karfo.test.mjs değişmeden geçer).
// - Liste uç noktası (/api/product/GetProductList; tüm katalog, sayfa sayfa), tam ve tutarlı okunmayan liste geçersizdir (validateListing).
// - Fiyat: sitede gösterilen sepet fiyatı (productCartPriceStr, TL); "+ KDV" gösterilen üründe (kdvIncluded false) net + KDV. Gösterilen
//   tutar sayısal alanla ±1 TL tutmalı. Ürünün kendi para birimi TRY değilse karfoshop'ta yazılmaz; dekamarine (ürünler USD/EUR,
//   gösterilen fiyat TL'ye çevrilmiş) için `foreignOk` ile gösterilen TL tutarı okunur (yalnız ₺/TL yazan tutar).
// - Ürün sayfası (productDetailModel): barkod, kategori yolu, fotoğraflar, açıklama (yalnız yeniden yazım kaynağı; kaynağın metni sitede
//   yayınlanmaz) ve açıklama görselleri (yalnız izinli kaynaklar).
// - robots.txt yasakları (/Print/, /Handlers/, /Uploads/languages/, /Templates/, /cdn-cgi/) hiç istenmez; yalnız kaynağın kendi alan adı
//   (yönlendirmeler de denetlenir); her istek kapıdan (lib/source-gate.js) geçer; 429/503'te Retry-After (≥ 60 sn); tarayıcı kimliği dürüst.
import he from 'he';
import sanitizeHtml from 'sanitize-html';
import { localUrl, isLocalSource } from '../image-cache.js';
import { validGtin } from '../merchant-feed.js';

export const TICIMAX_UA = 'pesinkaca-sync/1.0 (+https://pesinkaca.com)';
// Ticimax mağazalarının ortak robots.txt yasakları (karfoshop 2026-12-28, dekamarine 2026-12-30 aynı).
export const ROBOTS_DISALLOW = Object.freeze(['/print/', '/handlers/', '/uploads/languages/', '/templates/', '/cdn-cgi/']);

/** robots.txt'e göre istenebilir yol mu (büyük/küçük harf duyarsız; şüphede istenmez). */
export const allowedPath = (pathname) => {
  const p = String(pathname || '/').toLowerCase();
  return !ROBOTS_DISALLOW.some((d) => p.startsWith(d) || p === d.slice(0, -1));
};

export const text = (s) => he.decode(String(s ?? '')).normalize('NFC').replace(/\s+/g, ' ').trim();
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

/** "47.996,00 ₺" / "₺938,95" / "47.996,00 TL" → sayı (TL işareti yoksa ya da sayı değilse null). */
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

/** Açıklama düz metni (yayın denetimi ve testler için): etiketler atılır, boşluklar sadeleşir. */
export const plainText = (html) => text(sanitizeHtml(String(html || '').replace(/<(br|\/p|\/li|\/h\d|\/tr)\s*\/?>/gi, '\n'), { allowedTags: [], allowedAttributes: {} }));

/**
 * Yayındaki metin kaynaktan cümle taşıyor mu: kaynağın 8 kelimelik herhangi bir dizisi yayındaki metinde geçiyorsa birebir sayılır.
 */
export function copiesSource(shown, source, n = 8) {
  const words = (s) => plainText(s).toLocaleLowerCase('tr-TR').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
  const src = words(source);
  if (src.length < n) return false;
  const hay = ` ${words(shown).join(' ')} `;
  for (let i = 0; i + n <= src.length; i++) if (hay.includes(` ${src.slice(i, i + n).join(' ')} `)) return true;
  return false;
}

const imgTag = (src, alt) => `<img src="${localUrl(src)}" alt="${he.encode(String(alt || ''), { useNamedReferences: false })}">`;

/**
 * Yeniden yazılana kadar sitede görünen açıklama: kaynak metinden HİÇBİR cümle içermez. Yalnız bizim yazdığımız kısa ürün bilgisi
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

/** Katalogda birden çok üründe geçen stok kodları (BÜYÜK). */
export function duplicateCodes(items) {
  const n = new Map();
  for (const i of items) {
    const k = String(i.code || '').trim().toUpperCase();
    if (k) n.set(k, (n.get(k) || 0) + 1);
  }
  return new Set([...n].filter(([, v]) => v > 1).map(([k]) => k));
}

/**
 * Bir Ticimax kaynağının ayarları → ayrıştırıcılar ve oturum.
 * host: 'www.karfoshop.com'; store: Ticimax mağaza numarası (static.ticimax.cloud/<store>/...); name: günlükteki kaynak adı ('karfo');
 * imagePrefixes: açıklama görselleri için izinli adres önekleri (lib/img-src.js); maxDescImages: açıklama görseli üst sınırı;
 * foreignOk: ürünün para birimi TRY değilse de gösterilen TL tutarı okunsun mu; orderBy: liste sıralaması (null: Ticimax varsayılanı);
 * maxPages: liste sayfa sayısı üst sınırı (aşarsa tarama geçersiz).
 */
export function ticimaxSource({ host, store, name, imagePrefixes = [], maxDescImages = 30, foreignOk = false, orderBy = 'KATEGORISIRA', maxPages = 50, pageSize = 100 }) {
  const BASE = `https://${host}`;
  const storeRe = new RegExp(`^https:\\/\\/static\\.ticimax\\.cloud\\/${store}\\/uploads\\/urunresimleri\\/(?:buyuk\\/)?[^/?#]+\\.(?:jpe?g|png|webp|gif)$`, 'i');
  const storeFix = new RegExp(`\\/${store}\\/uploads\\/urunresimleri\\/(?:buyuk\\/)?`, 'i');

  /** Tüm katalog listesinin N. sayfası (GET /api/product/GetProductList). */
  function listUrl(page, size = pageSize) {
    const paging = orderBy ? { PageItemCount: size, PageNumber: page, OrderBy: orderBy, OrderDirection: 'ASC' } : { PageItemCount: size, PageNumber: page };
    const q = new URLSearchParams({ c: '1', FilterJson: JSON.stringify(FILTER), PagingJson: JSON.stringify(paging) });
    return `${BASE}/api/product/GetProductList?${q}`;
  }

  /** Ürün resmi adresi: yalnız Ticimax deposundaki büyük hâli (cdn-cgi küçültme adresleri kullanılmaz). */
  const photoUrl = (u) => {
    const s = String(u || '').trim();
    if (!storeRe.test(s)) return null;
    // Liste uç noktası "Uploads/UrunResimleri" yazar, ürün sayfası küçük harf: aynı fotoğraf iki kez kaydedilmesin.
    return s.replace(storeFix, `/${store}/uploads/urunresimleri/buyuk/`);
  };

  /**
   * Liste kaydı → { id, code, title, brand (ham), url, category, price, inStock, stock, image } (+ categoryId, categoryUrl, barcode,
   * currency, net yalnız foreignOk kaynaklarda). Fiyat sepet fiyatıdır (KDV dahil); sayısal alanla 1 TL'den çok farklıysa ya da para
   * birimi uygun değilse null (yazılmaz). Stok: Ticimax "inStock" ve toplam stok > 0 ve fiyat okundu.
   */
  function toListItem(p) {
    if (!p || !Number.isInteger(Number(p.productId)) || Number(p.productId) <= 0) return null;
    const shown = parseTL(p.productCartPriceStr);
    const net = Number(p.productCartPrice);
    const vat = Number(p.productCartPriceKDV);
    const numeric = net + vat;
    const cur = String(p.currencyISOCode || '').toUpperCase();
    // foreignOk: ürün USD/EUR fiyatlı olsa da sitede gösterilen tutar TL'dir (₺ işaretli olmalı; parseTL başka para birimini okumaz).
    const tryOk = (cur === 'TRY' || (foreignOk && /^[A-Z]{3}$/.test(cur))) && p.showPrice !== false && Boolean(shown);
    let price = null;
    // "+ KDV" gösterilen ürünler (kdvIncluded false): gösterilen tutar KDV hariçtir; kaynağın "KDV Dahil" tutarı (net + KDV) yazılır.
    // Gösterilen tutar sayısal net fiyatla ±1 TL tutmazsa yazılmaz.
    if (tryOk && p.kdvIncluded === false && Number.isFinite(numeric) && vat > 0 && Math.abs(net - shown) <= 1) price = Math.round(numeric * 100) / 100;
    else if (tryOk && p.kdvIncluded !== false && Number.isFinite(numeric) && Math.abs(numeric - shown) <= 1) price = shown;
    const stock = Number(p.totalStockAmount) || 0;
    const url = String(p.url || p.defaultUrl || '');
    const out = {
      id: Number(p.productId),
      code: text(p.stockCode).slice(0, 70),
      title: text(p.name),
      brand: text(p.brand),
      url: /^\/[^/]/.test(url) ? `${BASE}${url}` : null,
      category: text(p.category),
      price,
      inStock: p.inStock === true && stock > 0 && price !== null,
      stock,
      image: photoUrl(p.imageThumbPath?.replace(/\/thumb\//i, '/buyuk/')) || null,
    };
    if (foreignOk) {
      out.categoryId = Number(p.categoryId) || 0;
      out.categoryUrl = String(p.categoryUrl || '').toLowerCase().replace(/^\/+/, '');
      out.barcode = text(p.barcode);
      out.currency = cur;
      out.kdvIncluded = p.kdvIncluded !== false;
    }
    return out;
  }

  /** Liste yanıtı → { total, items } (biçim tanınmazsa hata). */
  function parseListPage(json) {
    if (!json || typeof json !== 'object' || json.isError || !Array.isArray(json.products)) throw new Error(`liste yanıtı tanınmadı${json?.errorMessage ? ` (${json.errorMessage})` : ''}`);
    const total = Number(json.totalProductCount);
    if (!Number.isInteger(total) || total < 0) throw new Error('liste yanıtında toplam ürün sayısı yok');
    return { total, items: json.products.map(toListItem).filter(Boolean) };
  }

  /**
   * Listenin geçerliliği (yarım / bozuk tarama hiçbir şey yazmaz): her sayfa okundu, okunan tekil ürün sayısı toplamla aynı (±%2), önceki
   * geçerli taramanın en az %70'i, ürünlerin en az yarısı fiyatlı. Geçersizse hata atar.
   */
  function validateListing({ items, total, prevTotal = 0 }) {
    if (!total || !items.length) throw new Error('liste boş');
    const ids = new Set(items.map((i) => i.id));
    if (ids.size < total * 0.98 || ids.size > total * 1.02) throw new Error(`liste eksik okundu (${ids.size}/${total})`);
    if (prevTotal >= 50 && ids.size < prevTotal * 0.7) throw new Error(`yalnızca ${ids.size} ürün listelendi (önceki tarama ${prevTotal})`);
    const priced = items.filter((i) => i.price > 0).length;
    if (priced < items.length * 0.5) throw new Error(`ürünlerin yalnızca ${priced}/${items.length} tanesinin fiyatı okundu`);
    return true;
  }

  /**
   * İstek oturumu: yalnız kaynağın alan adı, robots.txt yasağı olmayan yollar; yönlendirmeler elle izlenir (her adım yeniden denetlenir ve
   * kapıdan geçer). 429/503'te Retry-After (en az 60 sn) kadar beklenip en çok 2 kez yeniden denenir.
   */
  function makeSession({ fetchImpl = fetch, gate = async () => {}, sleep = sleepMs, timeoutMs = 60_000, maxRedirects = 3 } = {}) {
    const request = async (url, accept) => {
      let u = String(url);
      for (let hop = 0, retry = 0; hop <= maxRedirects; ) {
        const parsed = new URL(u);
        if (parsed.protocol !== 'https:' || parsed.hostname !== host) throw new Error(`başka adrese yönlendi (${parsed.hostname})`);
        if (!allowedPath(parsed.pathname)) throw new Error(`robots.txt yasağı (${parsed.pathname})`);
        await gate();
        const res = await fetchImpl(u, { headers: { 'user-agent': TICIMAX_UA, accept, 'accept-language': 'tr-TR,tr;q=0.9' }, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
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
  async function crawlListing({ session, prevTotal = 0, size = pageSize, log = () => {} }) {
    const first = parseListPage(await session.getJson(listUrl(1, size)));
    const pages = Math.max(1, Math.ceil(first.total / size));
    if (pages > maxPages) throw new Error(`beklenmeyen sayfa sayısı (${pages})`);
    const byId = new Map(first.items.map((i) => [i.id, i]));
    for (let n = 2; n <= pages; n++) {
      const r = parseListPage(await session.getJson(listUrl(n, size)));
      if (r.total !== first.total) throw new Error(`tarama sırasında toplam değişti (${first.total} → ${r.total})`);
      for (const i of r.items) byId.set(i.id, i);
    }
    const items = [...byId.values()];
    validateListing({ items, total: first.total, prevTotal });
    log(`${name}: liste ${pages} sayfada okundu (${items.length}/${first.total} ürün).`);
    return { items, total: first.total, pages };
  }

  /**
   * Ürün sayfası → { id, code, barcode, gtin, title, brand, breadcrumb: [{ id, name, url }] (kökten yaprağa), images, descHtml (ham),
   * specs, active, stock } (+ path: kategori yolu adları, foreignOk kaynaklarda) ya da null (sayfa ürün sayfası değil).
   */
  function parseDetail(html) {
    const d = scriptJson(html, 'productDetailModel');
    if (!d || !Number(d.productId)) return null;
    const p = d.product || {};
    const raw = (Array.isArray(d.breadCrumb) ? d.breadCrumb : []).filter((b) => text(b.tanim));
    const crumbs = raw.map((b) => ({ id: Number(b.id) || 0, name: text(b.tanim), url: String(b.urlKod || '').toLowerCase().replace(/^\/+/, '') })).reverse();
    const images = [...new Set((Array.isArray(d.productImages) ? d.productImages : []).filter((x) => x?.active !== false).sort((x, y) => (x.imageOrder || 0) - (y.imageOrder || 0)).map((x) => photoUrl(x.bigImagePath)).filter(Boolean))];
    const barcode = text(p.barkod);
    const out = {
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
    // Kategori yolu (Ticimax "kod": "Üst|Alt|Yaprak"; en derin kategorininki, adlarla). Ana sayfa satırı atılır.
    if (foreignOk) out.path = text(raw[0]?.kod || '').split('|').map((s) => text(s)).filter(Boolean);
    return out;
  }

  /**
   * Açıklamadaki görseller: yalnız izinli görsel kaynaklarından (imagePrefixes + lib/img-src.js yol kuralı) https resim adresleri, tekil,
   * en çok maxDescImages. Göreli adresler kaynağa göre çözülür; robots.txt yasağı olan yollar alınmaz.
   */
  function descImages(descHtml) {
    const out = [];
    for (const m of String(descHtml || '').matchAll(/<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi)) {
      let u;
      try {
        u = new URL(he.decode(m[1]).trim(), `${BASE}/`);
      } catch {
        continue;
      }
      if (u.hostname === host && !allowedPath(u.pathname)) continue;
      u.hash = '';
      const href = u.href;
      if (!imagePrefixes.some((p) => href.startsWith(p)) || !isLocalSource(href) || out.includes(href)) continue;
      out.push(href);
      if (out.length >= maxDescImages) break;
    }
    return out;
  }

  /**
   * Yeniden yazım kaynağı (products.source_desc_html; sitede gösterilmez): açıklamanın düz metni (paragraf/liste yapısıyla) ve açıklama
   * görselleri bizim adreslerimizle (/img/<kimlik>; alt = bizim ürün adımız). lib/rewrite.js bu metinden özgün açıklama yazar.
   */
  function sourceDesc(descHtml, title) {
    const body = sanitizeHtml(String(descHtml || ''), {
      allowedTags: ['p', 'br', 'ul', 'ol', 'li', 'h2', 'h3', 'h4', 'strong', 'table', 'tr', 'td', 'th'],
      allowedAttributes: {},
      transformTags: { h1: 'h2', b: 'strong' },
    })
      .replace(/<p>(?:\s|&nbsp;|<br\s*\/?>)*<\/p>/gi, '')
      .replace(/<(h[234]|strong)>\s*<\/\1>/gi, '')
      .trim();
    return body + descImages(descHtml).map((u) => `<p>${imgTag(u, title)}</p>`).join('');
  }

  return { BASE, listUrl, toListItem, parseListPage, validateListing, makeSession, crawlListing, parseDetail, descImages, sourceDesc, photoUrl };
}
