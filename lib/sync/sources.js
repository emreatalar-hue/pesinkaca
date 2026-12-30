// Ürün kaynakları: kadmec.com kataloğunun tamamı (grup nutmec.com'dan ya da kadmec.com kategorilerinden), sualtiscooter.com ve
// magaza.atalarmakina.com listeleri. Her kaynak aynı biçimde ürün dizisi döner.
import { XMLParser } from 'fast-xml-parser';
import sanitizeHtml from 'sanitize-html';
import he from 'he';
import groups from './groups.js';
import { batiGroup } from './bati-map.js';
import { fixImageUrl } from './images.js';
import { kadmecGroupForPath } from './kadmec-map.js';
import { localUrl, isLocalSource } from '../image-cache.js';
import { linesToHtml } from '../meta.js';

const UA = { 'user-agent': 'pesinkaca-sync/1.0 (+https://pesinkaca.com)' };
const cfg = () => ({
  kadmecFeed: process.env.KADMEC_FEED || 'https://kadmec.com/?merchant-xml',
  nutmecApi: process.env.NUTMEC_API || 'https://nutmec.com/wp-json/wc/store/v1/products',
  suFeed: process.env.SU_FEED ?? 'https://www.sualtiscooter.com/xml-cikti/google_merchant',
  suHavale: Number(process.env.SU_HAVALE ?? 4),
  atFeed: process.env.AT_FEED ?? 'https://magaza.atalarmakina.com/xml-bayi/?xml=xml',
  atHavale: Number(process.env.AT_HAVALE ?? 3),
  atBrands: process.env.AT_BRANDS || 'dalle, suca, fenglin, hustil, gardenpro, garden pro, husqvarna, goldmoto, tomking',
  batiFeed: process.env.BATI_FEED ?? 'https://batiteknoloji.com/xml-cikti/google-merchant?all=1',
  batiHavale: Number(process.env.BATI_HAVALE ?? 6),
});

async function get(url, { json = false, timeout = 60_000 } = {}) {
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(timeout), redirect: 'follow' });
  if (!res.ok) throw new Error(`${new URL(url).host} HTTP ${res.status}`);
  return json ? res.json() : res.text();
}

const ascii = (s) => String(s || '').replace(/ı/g, 'i').replace(/İ/g, 'I').normalize('NFD').replace(/[̀-ͯ]/g, '');
const norm = (s) => ascii(s).toLowerCase().replace(/[^a-z0-9]/g, '');
// 110 karakterde kesilen adres tireyle bitmez (birleştirilince "--" oluşmasın).
export const slugify = (s) => ascii(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 110).replace(/-+$/, '');
const text = (s) => he.decode(String(s ?? '')).trim();
const round2 = (n) => Math.round(n * 100) / 100;

/** Kaynak açıklamalarını temizler: betik ve tehlikeli etiketler atılır, kaynak sitelere giden bağlantılar kaldırılır. */
export function cleanHtml(html) {
  const out = sanitizeHtml(String(html || ''), {
    allowedTags: ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 'ul', 'ol', 'li', 'h2', 'h3', 'h4', 'h5', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'img', 'a', 'span'],
    allowedAttributes: { img: ['src', 'alt', 'width', 'height'], a: ['href', 'rel'] },
    allowedSchemes: ['https'],
    // kadmec.com, sucagarden.com.tr, irhaltarim.com.tr ve sacarmakina.com.tr fotoğrafları açıklama içinden de gösterilmez (hotlink yok; yalnızca
    // listelerdeki ürün fotoğrafları sunucuya indirilip /img/... adresinden sunulur).
    exclusiveFilter: (frame) => frame.tag === 'img' && (/(?:^|\/\/)(?:www\.)?(?:kadmec\.com|sucagarden\.com\.tr|irhaltarim\.com\.tr)\//i.test(frame.attribs.src || '') || /(?:^|\/\/)(?:www\.)?sacarmakina\.com\.tr\//i.test(frame.attribs.src || '')),
    transformTags: {
      a: (tagName, attribs) => (/kadmec\.com|nutmec\.com|sualtiscooter\.com|atalarmakina\.com|batiteknoloji\.com|sucagarden\.com\.tr|irhaltarim\.com\.tr|marintek\.store|sacarmakina\.com\.tr/i.test(attribs.href || '') ? { tagName: 'span', attribs: {} } : { tagName: 'a', attribs: { href: attribs.href || '', rel: 'nofollow noopener' } }),
    },
  });
  return out
    .replace(/<p>(?:\s|&nbsp;|<br\s*\/?>)*<\/p>/gi, '')
    .replace(/(?:https?:\/\/)?(?:www\.)?kadmec\.com(?![/\w.-]*\.(?:jpe?g|png|webp|gif))/gi, 'pesinkaca.com')
    .trim();
}

export function groupFor(slugs) {
  const hay = slugs.join(' ');
  for (const g of groups) {
    if (g.pattern && new RegExp(g.pattern).test(hay)) return g.slug;
  }
  return 'aksesuar';
}

/** nutmec.com ürün kodları: Map(BÜYÜK KOD -> vitrin grubu) */
export async function fetchNutmecSkus() {
  const map = new Map();
  for (let page = 1; page <= 40; page++) {
    const rows = await get(`${cfg().nutmecApi}?per_page=100&page=${page}&_fields=sku,categories`, { json: true });
    for (const r of rows) {
      if (r.sku) map.set(String(r.sku).trim().toUpperCase(), groupFor((r.categories || []).map((c) => c.slug)));
    }
    if (rows.length < 100) break;
  }
  if (!map.size) throw new Error('nutmec.com ürün listesi boş döndü.');
  return map;
}

/** nutmec.com listesi yeniden okunabiliyor mu? Tek ürünlük tek istek; okunamıyorsa hata fırlatır. */
export async function probeNutmec() {
  const rows = await get(`${cfg().nutmecApi}?per_page=1&page=1&_fields=sku,categories`, { json: true, timeout: 20_000 });
  if (!Array.isArray(rows) || !rows.length) throw new Error('nutmec.com ürün listesi boş döndü');
}

const kadmecXml = new XMLParser({ ignoreAttributes: true, removeNSPrefix: true, parseTagValue: false, trimValues: true, isArray: (name) => ['item', 'additional_image_link'].includes(name) });

/** Düz metin açıklamayı paragraflara böler (satır sonları korunur). */
const paragraphs = (plain) =>
  plain
    .split(/\n+/)
    .map((l) => sanitizeHtml(l.trim(), { allowedTags: [], allowedAttributes: {} }))
    .filter(Boolean)
    .map((l) => `<p>${l}</p>`)
    .join('')
    .replace(/(?:https?:\/\/)?(?:www\.)?kadmec\.com(?![/\w.-]*\.(?:jpe?g|png|webp|gif))/gi, 'pesinkaca.com');

export async function fetchKadmec(skus) {
  // kadmec.com Google Merchant listesi (?merchant-xml): fiyat, stok, açıklama ve fotoğraflar buradan, fiyat olduğu gibi alınır.
  // Vitrin grubu `skus`'ta varsa oradan (nutmec.com listesi; okunamadıysa ürünün sitedeki grubu), yoksa listedeki kategori yolundan bulunur.
  const body = await get(cfg().kadmecFeed, { timeout: 120_000 });
  const items = [];
  for (const m of body.matchAll(/<item\b[\s\S]*?<\/item>/g)) {
    const e = kadmecXml.parse(m[0])?.item?.[0];
    if (!e) continue;
    const sku = text(e.id);
    const name = text(e.title);
    const price = round2(amount(e.sale_price) > 0 && amount(e.sale_price) < amount(e.price) ? amount(e.sale_price) : amount(e.price));
    const currency = String(e.price || '').match(/[A-Z]{3}/)?.[0];
    if (!sku || !name || !(price > 0) || (currency && currency !== 'TRY')) continue;
    const path = text(e.product_type).split('>').map((x) => x.trim()).filter(Boolean);
    // Fotoğraflar kadmec.com'dan gösterilmez (hotlink yok): bizde saklanan kopyanın yerel adresi kullanılır.
    const imageSources = [...new Set([e.image_link, ...(e.additional_image_link || [])].map(fixImageUrl).filter(Boolean))].slice(0, 6);
    const images = imageSources.map(localUrl);
    const brand = text(e.brand);
    items.push({
      source: 'kadmec',
      imageSources,
      sku: sku.slice(0, 80),
      name,
      desc: paragraphs(text(e.description)),
      short: '',
      price,
      listPrice: null,
      label: 'havale fiyatı',
      inStock: /^in[ _]stock$/i.test(String(e.availability || '').trim()),
      images,
      thumb: images[0] || null,
      attrs: brand ? { Marka: [brand] } : {},
      brand: brand || null,
      subcategories: path,
      group: skus.get(sku.toUpperCase()) || kadmecGroupForPath(path.map(slugify)),
      url: e.link || null,
      // Merchant feed tanımlayıcıları (listede varsa; doğrulama eşitlemede). Kadıoğlu üreticinin kendisidir: mpn listede yoksa feed
      // ürün kodunu MPN olarak kullanır (lib/merchant-feed.js productMpn).
      gtin: text(e.gtin) || null,
      mpn: text(e.mpn) || null,
    });
  }
  // Boş ya da yarım liste "ürün kalmadı" sayılmaz; aksi halde tüm ürünler satıştan kalkardı.
  if (items.length < 100) throw new Error(`kadmec.com listesi eksik döndü (${items.length} ürün).`);
  return items;
}

const xml = new XMLParser({ ignoreAttributes: true, removeNSPrefix: true, parseTagValue: false, trimValues: true, isArray: (name) => ['entry', 'additional_image_link', 'urun', 'resim'].includes(name) });
// Büyük listeler tek seferde ağaca çevrilmez: her <entry>/<urun> ayrı ayrı okunur (bellek tepe değeri düşük kalır).
const parseEach = (body, tag) => {
  const out = [];
  for (const m of body.matchAll(new RegExp(`<(?:g:)?${tag}\\b[\\s\\S]*?</(?:g:)?${tag}>`, 'g'))) {
    const x = xml.parse(m[0])?.[tag];
    if (x) out.push(...x);
  }
  return out;
};
const amount = (v) => Number(String(v ?? '').replace(/[^0-9.]/g, '')) || 0;
// "10.333,33" (Türkçe) ve "10333.33" biçimlerinin ikisini de okur.
const trAmount = (v) => {
  const s = String(v ?? '').trim();
  return Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s) || 0;
};

export async function fetchSu() {
  const c = cfg();
  if (!c.suFeed) return [];
  const entries = parseEach(await get(c.suFeed), 'entry');
  if (!entries.length) throw new Error('sualtiscooter.com listesi boş döndü.');
  const map = [['şişme bot', 'sisme-bot'], ['elektrikli deniz motoru', 'deniz-motoru'], ['sup kano', 'deniz-motoru'], ['su altı kamera', 'su-alti-kamera'], ['su altı scooter', 'su-alti-scooter']];
  return entries.map((e) => {
    const price = amount(e.price);
    const sale = amount(e.sale_price);
    const base = sale > 0 && sale < price ? sale : price;
    const type = text(e.product_type);
    const lower = type.toLocaleLowerCase('tr-TR');
    const images = [...new Set([e.image_link, ...(e.additional_image_link || [])].map(fixImageUrl).filter(Boolean))].slice(0, 6);
    const plain = text(text(e.description)); // metin çift kodlanmış gelir
    const brand = text(e.brand);
    return {
      source: 'su',
      sku: String(e.mpn || `SAS-${e.id}`).trim(),
      // g:gtin varsa (denetim basamağı eşitlemede doğrulanır). g:mpn mağazanın stok kodudur, üretici parça no değildir.
      gtin: text(e.gtin) || null,
      name: text(e.title),
      desc: plain ? `<p>${sanitizeHtml(plain, { allowedTags: [], allowedAttributes: {} })}</p>` : '',
      short: '',
      price: round2(base * (1 - c.suHavale / 100)),
      listPrice: base,
      label: 'havale fiyatı',
      inStock: /^in[ _]stock$/i.test(String(e.availability || '').trim()),
      images,
      thumb: images[0] || null,
      attrs: brand ? { Marka: [brand] } : {},
      brand: brand || null,
      subcategories: type.split('>').map((s) => s.trim()).filter(Boolean),
      group: (map.find(([needle]) => lower.startsWith(needle)) || [null, 'su-alti-scooter'])[1],
      url: e.link || null,
    };
  }).filter((i) => i.price > 0);
}

/** Mağazanın kendi kullandığı kur: dövizli bir ürünün sayfasındaki TL fiyatından hesaplanır. */
async function atRate(sample) {
  const html = await get(sample.url, { timeout: 30_000 });
  const m = /product:price:amount"\s+content="([0-9.]+)"/.exec(html);
  const rate = m ? Number(m[1]) / sample.gross : 0;
  if (!(rate >= 1 && rate <= 1000)) throw new Error('kur okunamadı');
  return rate;
}

/**
 * magaza.atalarmakina.com: seçili markalar tüm verileriyle ve havale fiyatıyla alınır.
 * Kadıoğlu / Kadmec / Nutmec ürünlerinden yalnızca fotoğraflar alınır; `skus` null ise (nutmec.com listesi okunamadı) fotoğraf
 * eşleştirilmez, mevcut fotoğraflar kalır.
 * @returns { items, photos: Map(BÜYÜK KOD -> [adres]), skippedFx }
 */
export async function fetchAtalar(skus, lastRates = {}) {
  const c = cfg();
  if (!c.atFeed) return { items: [], photos: new Map(), rates: lastRates, skippedFx: 0, skippedSkus: [] };
  const list = parseEach(await get(c.atFeed, { timeout: 120_000 }), 'urun');
  if (!list.length) throw new Error('magaza.atalarmakina.com listesi boş döndü.');
  const brands = new Set(c.atBrands.split(',').map(norm).filter(Boolean));
  const tops = { tarim: 'tarim', bahce: 'bahce', gucurunleri: 'guc-urunleri', gidaisleme: 'gida-isleme', deniz: 'deniz-motoru' };
  const photos = new Map();
  const raw = [];
  const samples = {};

  for (const u of list) {
    const sku = String(u.stok_kodu ?? '').trim();
    const brand = text(u.marka);
    const name = text(u.isim);
    const images = [...new Set((u.resimler?.resim || []).map(fixImageUrl).filter(Boolean))].slice(0, 8);
    const nb = norm(brand);

    if (['kadioglu', 'kadmec', 'nutmec'].some((o) => nb.includes(o) || norm(name).startsWith(o))) {
      // Yalnızca fotoğraf: ürün koduyla, yoksa adında geçen tek ürün koduyla eşleştirilir.
      if (!skus) continue;
      let key = sku.toUpperCase();
      if (!skus.has(key)) {
        const hits = new Set(ascii(name).toUpperCase().split(/[^A-Z0-9.\-]+/).filter((t) => t.length >= 3 && /\d/.test(t) && skus.has(t)));
        key = hits.size === 1 ? [...hits][0] : '';
      }
      // Kaynak adresleri döner; eşitleme bunları sunucuya indirip /img/... adresleriyle yazar (yalnız yerel saklanabilenler).
      const own = images.filter(isLocalSource).slice(0, 6);
      if (key && own.length) photos.set(key, own);
      continue;
    }
    if (!sku || String(u.durum).trim() !== '1' || !brands.has(nb)) continue;

    const price = trAmount(u.fiyat);
    const sale = trAmount(u.indirimli_fiyat);
    const cur = String(u.pb || 'TL').trim().toUpperCase();
    const gross = (sale > 0 && sale < price ? sale : price) * (1 + trAmount(u.kdv) / 100);
    const url = String(u.url || '').trim();
    if (cur !== 'TL' && !samples[cur] && price > 0 && !(sale > 0) && url) samples[cur] = { url, gross };
    raw.push({ sku, brand, name, images, gross, cur, url, tree: text(u.kategori_tree).split('>').map((s) => s.trim()).filter(Boolean), desc: String(u.aciklama ?? ''), stock: trAmount(u.stok) > 0, warranty: String(u.garanti ?? '').trim() });
  }

  const rates = { ...lastRates, TL: 1 };
  for (const [cur, sample] of Object.entries(samples)) {
    try {
      rates[cur] = await atRate(sample);
    } catch {
      /* son bilinen kur kullanılır; o da yoksa bu para birimindeki ürünler bu turda atlanır */
    }
  }

  const items = [];
  let skippedFx = 0;
  const skippedSkus = []; // kuru okunamayan ürünler: bu turda dokunulmaz, satıştan da kaldırılmaz
  for (const r of raw) {
    const rate = rates[r.cur];
    if (!rate) {
      skippedFx++;
      skippedSkus.push(r.sku);
      continue;
    }
    const listPrice = round2(r.gross * rate);
    if (!(listPrice > 0)) continue;
    const group = tops[norm(r.tree[0])] || 'aksesuar';
    let desc = cleanHtml(r.desc);
    let short = '';
    // Tomking deniz motorları: açıklamaya "Liman kaydı yapılmaz" ibaresi.
    if (norm(r.brand) === 'tomking' && (group === 'deniz-motoru' || /dıştan takma|tekne motoru|deniz motoru|tuzlu su motoru/i.test(r.name))) {
      short = '<p><strong>Liman kaydı yapılmaz.</strong></p>';
      desc = short + desc;
    }
    const attrs = { Marka: [r.brand] };
    if (Number(r.warranty) > 0) attrs.Garanti = [`${r.warranty} yıl`];
    items.push({ source: 'at', sku: r.sku, name: r.name, desc, short, price: round2(listPrice * (1 - c.atHavale / 100)), listPrice, label: 'havale fiyatı', inStock: r.stock, images: r.images.slice(0, 6), thumb: r.images[0] || null, attrs, brand: r.brand, subcategories: r.tree, group, url: r.url || null });
  }
  return { items, photos, rates, skippedFx, skippedSkus };
}

/**
 * batiteknoloji.com Google Merchant listesi. Fiyat: sitede ilk görünen fiyat (indirimli fiyat varsa o)
 * eksi BATI_HAVALE yüzdesi (varsayılan %6). Kadıoğlu / Kadmec / Nutmec ürünleri alınmaz (bu ürünler kadmec.com'dan gelir).
 */
export async function fetchBati() {
  const c = cfg();
  if (!c.batiFeed) return [];
  const entries = parseEach(await get(c.batiFeed, { timeout: 240_000 }), 'entry');
  if (entries.length < 100) throw new Error(`batiteknoloji.com listesi eksik döndü (${entries.length} ürün).`);
  const items = [];
  for (const e of entries) {
    const brand = text(e.brand);
    const name = text(e.title);
    if (!name || ['kadioglu', 'kadmec', 'nutmec'].some((o) => norm(brand).includes(o) || norm(name).includes(o))) continue;
    const price = amount(e.price);
    const sale = amount(e.sale_price);
    const base = sale > 0 && sale < price ? sale : price;
    if (!(base > 0)) continue;
    const path = text(e.product_type).split('>').map((x) => x.trim()).filter(Boolean);
    const images = [...new Set([e.image_link, ...(e.additional_image_link || [])].map(fixImageUrl).filter(Boolean))].slice(0, 6);
    const plain = text(text(e.description)).replace(/\\(?=['"&])/g, '');
    const sku = String(e.mpn || '').trim() || `BT-${String(e.id).trim()}`;
    items.push({
      source: 'bati',
      sku: sku.slice(0, 80),
      // g:gtin çoğunlukla stok koduyla aynıdır; yalnız denetim basamağı doğru barkodlar yazılır (eşitlemede). g:mpn dağıtıcı stok kodudur
      // (ARN/PCB/NTX/PRS... önekli), üretici parça no olarak kullanılmaz.
      gtin: text(e.gtin) || null,
      name,
      // Satır sonları <br> olarak korunur ("Ürün Adı: … Kategori: …" satırları birbirine yapışmaz); HTML etiketleri atılır, metin kaçırılır.
      desc: linesToHtml(plain),
      short: '',
      price: round2(base * (1 - c.batiHavale / 100)),
      listPrice: base,
      label: 'havale fiyatı',
      inStock: /^in[ _]stock$/i.test(String(e.availability || '').trim()),
      images,
      thumb: images[0] || null,
      attrs: brand ? { Marka: [brand] } : {},
      brand: brand || null,
      subcategories: path,
      group: batiGroup(path),
      url: e.link || null,
    });
  }
  return items;
}
