// irhaltarim.com.tr: Suca marka ürünlerinin fiyat, stok ve yeni ürün kaynağı (Emre'nin kararı, 2026-12-12; sucagarden.com.tr'nin
// yerine). Kapatmak için SUCA=0.
// - Ürün listesi /sitemap.xml'den alınır (adresi /urun/<ad>/<sayı> olan ve adında "suca" geçen ürünler); ürün sayfaları sırayla,
//   aralıklı (IRHAL_DELAY_MS, varsayılan 1200 ms) okunur. robots.txt'te yasak yollar (/ajax, /listeler, /sepetekle, /yorum,
//   /tavsiye, /iletisim/onsiparis) istenmez. Çok sayfa okunamazsa tur bütünüyle iptal edilir (yarım liste "ürün kalktı" sayılmaz).
// - Fiyat: sayfada gösterilen fiyattan düşük bir havale fiyatı varsa o; yoksa (ya da havale = gösterilen fiyat) gösterilen fiyat
//   - %IRHAL_INDIRIM (varsayılan 5). Liste (üstü çizili) fiyat yazılmaz.
// - Marka sayfada "Marka: SUCA" olmalıdır; başka markalı (ör. Gardenpro) ürünler yalnızca sitedeki Suca adlı bir ürünle eşlenirse
//   fiyatı için kullanılır, yeni ürün olarak eklenmez.
// Ayrıştırıcılar saftır (ağ yok); birim testleri test/irhal.test.mjs'te.

import { sucaGroup, matchSuca } from './suca.js';

export const IRHAL_BASE = 'https://www.irhaltarim.com.tr';
const UA = 'pesinkaca-sync/1.0 (+https://pesinkaca.com)';
const round2 = (n) => Math.round(n * 100) / 100;

/** Gösterilen fiyattan düşülecek yüzde (IRHAL_INDIRIM, varsayılan 5). Geçersiz, negatif ya da %50 ve üstüyse 5. */
export function irhalRate() {
  const raw = process.env.IRHAL_INDIRIM;
  const v = Number(raw ?? 5);
  return raw !== undefined && String(raw).trim() !== '' && Number.isFinite(v) && v >= 0 && v < 50 ? v : 5;
}

/**
 * Sitede listelenecek fiyat. Havale fiyatı gösterilen fiyattan düşükse havale fiyatı; değilse gösterilen fiyat - %rate.
 * Gösterilen fiyat okunamadıysa yalnızca havale fiyatı kullanılır. Geçerli fiyat yoksa null (0 asla yazılmaz).
 */
export function irhalPrice(price, havale, rate = irhalRate()) {
  const p = Number(price);
  const h = Number(havale);
  if (p > 0) return h > 0 && h < p ? round2(h) : round2(p * (1 - rate / 100));
  return h > 0 ? round2(h) : null;
}

/** Türkçe biçimli tutar: "10.296,00 TL" → 10296; "468 TL" → 468. Okunamazsa null. */
export function parseTrPrice(s) {
  const m = String(s || '').replace(/&nbsp;|\u00a0/g, ' ').match(/\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?/); // binlik ayraçlı ("10.296,00") ya da ayraçsız ("1234,00")
  if (!m) return null;
  const n = Number(m[0].replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? round2(n) : null;
}

// HTML varlıkları (büyük/küçük harf duyarlı; &Uuml; → Ü).
const NAMED = {
  amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', ndash: '–', mdash: '—', times: '×', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…',
  ccedil: 'ç', Ccedil: 'Ç', ouml: 'ö', Ouml: 'Ö', uuml: 'ü', Uuml: 'Ü', iacute: 'í', Iacute: 'Í', acirc: 'â', Acirc: 'Â', icirc: 'î', ucirc: 'û', deg: '°',
};
const cp = (n) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '');
/** Düz metin: etiketler atılır, varlıklar çözülür, boşluklar sadeleşir. */
export const text = (s) =>
  String(s || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => cp(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => cp(parseInt(n, 16)))
    .replace(/&([a-zA-Z]+);/g, (m, n) => NAMED[n] ?? m)
    .replace(/\s+/g, ' ')
    .trim();

const fold = (s) => text(s).replace(/İ/g, 'i').replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const PRODUCT_URL = /^https:\/\/www\.irhaltarim\.com\.tr\/urun\/([a-z0-9-]+)\/(\d+)$/;
/** Ürün adresi { url, slug, id } ya da null. Yalnızca /urun/<ad>/<sayı> biçimi. */
export function parseProductUrl(url) {
  const m = PRODUCT_URL.exec(String(url || '').trim());
  return m ? { url: m[0], slug: m[1], id: m[2] } : null;
}

/** sitemap.xml → adında "suca" geçen ürün adresleri [{ url, slug, id }] (tekrarsız, kimliğe göre). */
export function parseIrhalSitemap(xml, { filter = (u) => /(?:^|-)suca(?:-|$)/.test(u.slug) } = {}) {
  const out = new Map();
  for (const m of String(xml || '').matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
    const u = parseProductUrl(text(m[1]));
    if (u && filter(u) && !out.has(u.id)) out.set(u.id, u);
  }
  return [...out.values()];
}

// Ürün galerisindeki fotoğraf: /Images/Urun/<ad>.(webp|jpg|png). Sitenin logosu (/Images/Firma/...) ve ilgili ürün kartlarındaki
// fotoğraflar galeri bloğunun dışında kalır.
const IMG = /^\/images\/urun\/[a-z0-9_-]+\.(?:webp|jpe?g|png)$/i;
const absImage = (src) => {
  const s = text(src).replace(/^https:\/\/www\.irhaltarim\.com\.tr/i, '');
  return IMG.test(s) ? `${IRHAL_BASE}${s}` : null;
};

/** İki işaret arasındaki parça (bulunamazsa ''). */
const between = (html, start, ends) => {
  const i = html.indexOf(start);
  if (i < 0) return '';
  let j = -1;
  for (const e of ends) {
    const k = html.indexOf(e, i + start.length);
    if (k >= 0 && (j < 0 || k < j)) j = k;
  }
  return html.slice(i, j < 0 ? undefined : j);
};

/**
 * Ürün sayfasını ayrıştırır. Dönüş: { id, sku, url, title, brand, isSuca, price (gösterilen), havale, tek, ourPrice, listPrice: null,
 * inStock, images[], descriptionHtml, categories[] } ya da sayfa ürün sayfası değilse null.
 * - Stok: ana blokta "Sepete Ekle" düğmesi var ve "Stoklar Tükendi" / "Gelince Haber Ver" (/listeler/stok/ekle/) yoksa stokta.
 * - Havale: Ödeme Seçenekleri sekmesindeki (#navs-top-odeme) "Havale" satırı; yoksa ana bloktaki.
 */
export function parseIrhalProduct(html, url, { rate = irhalRate() } = {}) {
  const h = String(html || '');
  const u = parseProductUrl(url);
  // Ana blok: galeri başından ürün sekmelerine kadar (ilgili ürünler ve alt kısım dışarıda kalır).
  const main = between(h, 'id="urun-foto-gallery"', ['id="urun-tabs"', 'id="navs-top-urun"']);
  if (!main) return null;
  const title = text(main.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1]);
  const id = u?.id || main.match(/\/listeler\/(?:fiyat|stok)\/ekle\/(\d+)\//)?.[1] || main.match(/data-id="(\d+)"/)?.[1];
  if (!title || !id) return null;
  const brand = text(main.match(/Marka:\s*<\/span>\s*<span[^>]*>([\s\S]*?)<\/span>/i)?.[1]);
  const price = parseTrPrice(text(main.match(/class="fiyat-son[^"]*"[^>]*>([\s\S]*?)<\/h6>/i)?.[1]));
  const odeme = between(h, 'id="navs-top-odeme" role', ['id="navs-top-yorum" role', 'id="navs-top-soru" role']);
  const row = (label, part) => {
    const m = part.match(new RegExp(`<span[^>]*>\\s*${label}\\s*</span>([\\s\\S]*?)</span>`, 'i'));
    return m ? parseTrPrice(text(m[1].split(/<span/i)[0])) : null;
  };
  const havale = row('Havale', odeme) ?? row('Havale', main);
  const tek = row('Tek Çekim', odeme);
  const soldOut = /Stoklar\s*<br\s*\/?>\s*Tükendi/i.test(main) || /\/listeler\/stok\/ekle\//.test(main) || /Gelince Haber Ver/i.test(main);
  const canBuy = /btn-sepete-ekle-detay/.test(main) || />\s*(?:<i[^>]*><\/i>\s*)?Sepete Ekle\s*</i.test(main);
  // Galeri: büyük fotoğraf (foto-zoom bağlantısı); yoksa galerideki <img>.
  const gallery = between(main, 'id="urun-foto-gallery"', ['class="fotobardetay"', 'swiper-button-next', 'swiperFotoThumbs']);
  let imgs = [...gallery.matchAll(/<a[^>]*class="[^"]*foto-zoom[^"]*"[^>]*href="([^"]+)"/gi)].map((m) => absImage(m[1]));
  if (!imgs.some(Boolean)) imgs = [...gallery.matchAll(/<img[^>]*src="([^"]+)"/gi)].map((m) => absImage(m[1]));
  const images = [...new Set(imgs.filter(Boolean))];
  // Açıklama: "Ürün Bilgisi" sekmesi (#navs-top-urun) — sonraki sekmenin açılış etiketine kadar.
  let desc = '';
  const di = h.search(/<div[^>]*id="navs-top-urun"[^>]*>/);
  if (di >= 0) {
    const start = h.indexOf('>', di) + 1;
    const next = h.indexOf('id="navs-top-odeme" role', start);
    const end = next >= 0 ? h.lastIndexOf('<div', next) : -1;
    desc = h.slice(start, end > start ? end : undefined).trim();
  }
  const crumbs = between(h, 'class="breadcrumb ', ['</ol>']);
  const categories = [...crumbs.matchAll(/<li class="breadcrumb-item"[^>]*>\s*<a[^>]*>([\s\S]*?)<\/a>/gi)].map((m) => text(m[1])).filter(Boolean);
  const inStock = canBuy && !soldOut;
  return {
    id: String(id),
    sku: `IRHAL-${id}`,
    url: u?.url || `${IRHAL_BASE}/urun/x/${id}`,
    title,
    brand,
    isSuca: fold(brand) === 'suca',
    price,
    havale,
    tek,
    ourPrice: irhalPrice(price, havale, rate),
    listPrice: null,
    inStock,
    images,
    descriptionHtml: desc,
    categories,
  };
}

const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * irhaltarim.com.tr Suca ürünlerini okur: önce sitemap, sonra ürün sayfaları sırayla (her istekten sonra delayMs beklenir).
 * - 404 / 410: ürün kaldırılmış; listeye girmez, hata sayılmaz.
 * - Ağ hatası / 5xx / 429 / ayrıştırılamayan sayfa: en çok `retries` kez yeniden denenir; sonra hata sayılır. Hata sayısı
 *   max(5, %10) sınırını aşarsa tur iptal edilir (throw). Okunan ürün `min`'den azsa da iptal.
 * - Başka bir irhaltarim sayfasına (ör. ana sayfa) yönlenen ürün adresi kaldırılmış sayılır (404 gibi); başka alan adına yönlenme hata.
 * Dönüş: { products, gone: [kimlik], failed: ['kimlik (neden)'], failedIds: [kimlik], total }. Okunamayan sayfaların ürünleri
 * run.js'te son çekimdeki gibi korunur (satıştan kalkmaz, fiyat/stok sabit).
 */
export async function fetchIrhalProducts({
  fetchImpl = fetch,
  delayMs = Number(process.env.IRHAL_DELAY_MS) >= 500 ? Number(process.env.IRHAL_DELAY_MS) : 1200,
  timeoutMs = 30_000,
  retries = 1,
  min = 100,
  rate = irhalRate(),
  sleep = sleepMs,
} = {}) {
  const get = async (url, accept) => {
    const res = await fetchImpl(url, { headers: { 'user-agent': UA, accept }, signal: AbortSignal.timeout(timeoutMs), redirect: 'follow' });
    // Yönlendirme başka bir alan adına gittiyse kabul edilmez.
    if (res.url && !String(res.url).startsWith(`${IRHAL_BASE}/`)) throw new Error(`başka adrese yönlendi (${res.url})`);
    return res;
  };
  const sm = await get(`${IRHAL_BASE}/sitemap.xml`, 'application/xml,text/xml');
  if (!sm.ok) throw new Error(`sitemap HTTP ${sm.status}`);
  const list = parseIrhalSitemap(await sm.text());
  if (list.length < min) throw new Error(`sitemap'te yalnızca ${list.length} Suca ürünü bulundu`);
  const maxFail = Math.max(5, Math.ceil(list.length * 0.1));
  const products = [];
  const gone = [];
  const failed = [];
  const failedIds = [];
  for (const u of list) {
    await sleep(delayMs);
    let done = false;
    let lastErr = '';
    for (let attempt = 0; attempt <= retries && !done; attempt++) {
      if (attempt) await sleep(delayMs * 2);
      try {
        const res = await get(u.url, 'text/html');
        // Kaldırılan ürün: 404/410 ya da /urun/ dışı bir sayfaya (ana sayfa, kategori) yönlendirme.
        const moved = res.url && String(res.url) !== u.url && !parseProductUrl(String(res.url).split('#')[0]);
        if (res.status === 404 || res.status === 410 || (res.ok && moved)) {
          gone.push(u.id);
          done = true;
          break;
        }
        if (!res.ok) {
          lastErr = `HTTP ${res.status}`;
          continue;
        }
        const p = parseIrhalProduct(await res.text(), u.url, { rate });
        if (!p || !(p.price > 0 || p.havale > 0)) {
          lastErr = 'sayfa ayrıştırılamadı';
          continue;
        }
        products.push(p);
        done = true;
      } catch (err) {
        lastErr = err.message;
      }
    }
    if (!done) {
      failed.push(`${u.id} (${lastErr})`);
      failedIds.push(u.id);
      if (failed.length > maxFail) throw new Error(`${failed.length} ürün sayfası okunamadı (${failed.slice(0, 3).join(', ')}); tur iptal edildi`);
    }
  }
  if (products.length < min) throw new Error(`yalnızca ${products.length} ürün okundu`);
  return { products, gone, failed, failedIds, total: list.length };
}

/**
 * Elle eşleme (Emre'nin kararları): BİZİM ÜRÜN KODU (büyük harf) → irhaltarim ürün kimliği. Otomatik eşlemenin önünde uygulanır.
 * - S6ADF4C7B6954D: başlığında akü kapasitesi yazmayan "SC 8638A ... 38 mm"; Emre'nin teyidiyle 16.8V 4 Ah sürümü (22900).
 * - ATALAR8611-5803: kodunda 5803 geçse de başlığı "SC 8611 + 5808 Akülü Budama Makası ve Testere" (21053).
 * - PRS8750: "SC 8601-8603-8604-8607-8610 ... Yedek Akü" (20955; başlık birebir aynı).
 * - PRS8749: "8601-8603-8610 ... Bıçak Takımı 25 mm" (13877; irhaltarim başlığında "25 mm" yazmıyor).
 * PRS kodlu ürünlerin kodu sucagarden ürün koduyla aynıdır (PRS + kod); aşağıdakilerde o sucagarden ürününün başlığı ve fiyatı
 * irhaltarim'deki ürünle birebir aynıdır, bizdeki başlık farklı yazılmıştır (2026-12-12 verisiyle doğrulandı):
 * - PRS2978735 "8612 ... Batarya 25.2v" → 21068 "8612-8645 ... Batarya 25.2v" (3640 TL)
 * - PRS172768926 "Dişli Gövdesi -8601-8603-8604-8608-8614" → 20263 "8601-8603-8604 ... Dişli Gövdesi" (728 TL)
 * - PRS904427112 "SC 7612 Uzatma Aparatı (SC 8612A Uyumlu) 2.7 mt" → 20790 "SC 8645 Budama Makası Uzatma Aparatı 2.7 mt"
 * - PRS904427111 "SC 7612 Uzatma Aparatı (8611-8612-8614 Uyumlu)" → 20789 "SC 7612 Uzatma Aparatı (8635A-8638-8640 Uyumlu)"
 * - PRS4235357 "8602-8605 ... Lityum Yedek Akü" → 20425 "8602-8605 ... Lityum Batarya 21V" (2548 TL)
 * - PRS1727552309 "8611 ... Bıçak Hareket Dişlisi" → 21621 "SC 8611-SC 8640 ... Bıçak Hareket Dişlisi" (1091,48 TL)
 * - PRS4235360 "8602-8605 ... Bıçak Hareket Dişlisi" → 20427 "8605-8611-8640 ... Bıçak Hareket Dişlisi" (1362,40 TL)
 * - PRS875141334 "8608-8614 ... Şarj Adaptörü" → 21119 "8608A-8614A - 8635A ... Şarj Adaptörü" (1456 TL)
 * - PRS343106351 "SC-8611 ... Yedek Akü" → 13878 "SC 8611 - SC 8640 ... Bataryası 21v 4 Ah" (3005,60 TL)
 * Önceki kaynaktan (sucagarden.com.tr) eklenmiş 'suca' satırları (kodları sucagarden ürün kodudur):
 * - 8903-14: "Sc-8101 Asma Bağlama Makası – Bağlama Bandı Ve Zımba Hediyeli" (13494; başlık aynı, kodundaki 8903 model sanılıyor).
 * - 935920074840: "SC 8638 Budama Makası ve SC 5805 Budama Testere Seti" (23073 "SC 8638A ... Testere Seti").
 * - 935920074842: "SC 8635 ... Testere Seti Uzatma Aparatlı" (23075 "SC 8635A ... Testere Seti Uzatma Aparatlı").
 */
export const IRHAL_MANUAL_MATCH = Object.freeze({
  S6ADF4C7B6954D: '22900',
  'ATALAR8611-5803': '21053',
  PRS8750: '20955',
  PRS8749: '13877',
  PRS2978735: '21068',
  PRS172768926: '20263',
  PRS904427112: '20790',
  PRS904427111: '20789',
  PRS4235357: '20425',
  PRS1727552309: '21621',
  PRS4235360: '20427',
  PRS875141334: '21119',
  PRS343106351: '13878',
  '8903-14': '13494',
  '935920074840': '23073',
  '935920074842': '23075',
  S692D9368C8553: '20551', // Suca SC 8610 LED Ekranlı ... = irhaltarim SC 8610A 32 mm (Emre onayladı)
  'SC-8601-K': '13496', // Suca SC-8601 Akülü Şarjlı Budama Makası 2,5cm = SC-8601 2 Bataryalı (Emre onayladı)
});

/**
 * Sahibine sorusu açık olan irhaltarim ürünleri: karar verilene kadar yeni ürün olarak EKLENMEZ (olası mükerrer). Kimlik → neden.
 */
export const IRHAL_NO_ADD = Object.freeze({
  23074: "Eski 'suca' satırı 935920074841 ('SC 8635 ... Testere Seti') ile aynı ürün olabilir",
});

/**
 * Sitedeki Suca ürünlerini ([{ sku, name }]) irhaltarim ürünleriyle eşler (kurallar lib/sync/suca.js matchSuca: model kodu
 * kümesi, varyant imzası, kapasite/voltaj/ölçü çelişkisi; belirsizse eşlenmez). irhaltarim parça başlıkları çoğu zaman uyduğu tüm
 * modelleri sayar ("SC 8611-SC 8640 ... Tetik Kartı"); bu yüzden parçalarda alt küme eşlemesi açıktır (subsetParts). Kodu
 * IRHAL-<kimlik> olduğundan
 * bizim kodlarımızla kodla eşleşme olmaz; elle eşleme tablosu kimlikle yazılır.
 */
export function matchIrhal(ours, products, manual = IRHAL_MANUAL_MATCH) {
  const theirs = products.map((p) => Object.assign(p, { sku: p.sku || `IRHAL-${p.id}` }));
  const m = Object.fromEntries(Object.entries(manual).map(([k, v]) => [String(k).toUpperCase(), `IRHAL-${v}`]));
  return matchSuca(ours, theirs, m, { subsetParts: true });
}

/** irhaltarim ürününü kaynak ürününe çevirir ('suca' kaynağı). clean: açıklama temizleyici; local: fotoğrafı yerel adrese çevirir. */
export function toIrhalItem(p, { clean = (x) => x, local = (x) => x } = {}) {
  // Açıklamadaki görseller ve bağlantılar atılır (hotlink yok; irhaltarim'in göreli bağlantıları bizim sitede bozuk olur).
  const strip = (x) => String(x || '').replace(/<img\b[^>]*>/gi, '').replace(/<\/?a\b[^>]*>/gi, '');
  const sources = p.images.slice(0, 6);
  const images = sources.map(local);
  return {
    source: 'suca',
    imageSources: sources,
    sku: p.sku,
    name: p.title,
    desc: strip(clean(strip(p.descriptionHtml))),
    short: '',
    price: p.ourPrice,
    listPrice: null,
    label: 'havale fiyatı',
    inStock: p.inStock && p.ourPrice > 0,
    images,
    thumb: images[0] || null,
    attrs: { Marka: ['Suca'] },
    brand: 'Suca',
    subcategories: p.categories.filter((c) => fold(c) !== 'bahce'),
    group: sucaGroup(p.categories, p.title),
    url: p.url,
  };
}

/** Mevcut fiyata göre şüpheli mi (yarısının altı ya da iki katının üstü). Mevcut fiyat yoksa false. */
export const oddPrice = (cur, next) => Number(cur) > 0 && (next < Number(cur) * 0.5 || next > Number(cur) * 2);
