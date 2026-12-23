// Teklif kataloğu: Türkiye'de satılan Honda, Yamaha, Tohatsu, Parsun ve Suzuki dıştan takma motorları (Emre'nin kararı, 2026-12-23).
// Kaynak, depodaki data/marine-outboards.json dosyasıdır (özgün Türkçe içerik; fotoğraflar Türkiye distribütörlerinin sitelerinden).
// Eşitlemede `teklif` kaynağı olarak işlenir (lib/sync/run.js):
//   - SKU = marka öneki + model kodu (YAMAHA-F20GMHS); mpn = model kodu birebir; marka Honda / Yamaha / Tohatsu / Parsun / Suzuki
//     (sitenin marka düzeni: üretici adı; "Marine" eki marka süzgecini bölmesin diye markaya yazılmaz, ad ve açıklamada geçebilir).
//   - Kategori deniz-motoru; alt kategori benzinli / elektrikli (yakıt alanından; başlık kuralları değiştirmez).
//   - Fiyat gösterilmez (quote_only, fiyat 0, satışta; lib/quote-only.js). data/marine-outboard-prices.json'da { kod: TL KDV dahil }
//     fiyatı olan model normal fiyatlı ürüne döner (sepet, feed, kargo kuralları). Listede olup katalogda olmayan kodlar raporlanır.
//   - Açıklama verilen özgün metin (paragraflar \n\n); yeniden yazma kuyruğuna girmez, bekletilmez.
//   - Fotoğraflar gösterildikçe iner (lib/img-src.js TEKLIF_PHOTO_HOSTS; izinli olmayan adres atılır).
//   - Başka kaynakta aynı model (aynı kod / kod = mpn / aynı ad / aynı marka + model kodu / aynı marka motor adında kod) varsa eklenmez,
//     çakışma olarak raporlanır (stats.teklif.conflicts). Kaldırılanlar (data/removed.json) eklenmez.
// Kapatmak için TEKLIF=0. Dosya yolları TEKLIF_FILE / TEKLIF_PRICES ile değiştirilebilir (testler).
import { readFile, readdir } from 'node:fs/promises';
import { skuKey, nameKey, modelKey } from './dedupe.js';
import { findConflicts } from './marintek-apply.js';
import { isLocalSource } from '../img-src.js';

export const TEKLIF_GROUP = 'deniz-motoru';
export const DEFAULT_FILE = new URL('../../data/marine-outboards.json', import.meta.url);
export const DEFAULT_PRICES = new URL('../../data/marine-outboard-prices.json', import.meta.url);
export const MAX_IMAGES = 6;
export const PRICE_MAX = 20_000_000;
// Fiyat listesinde 1.000 TL altı değer motor fiyatı olamaz (yazım hatası sayılır, yazılmaz).
export const PRICE_MIN = 1000;
// Sahibin sağladığı fotoğraflar: public/teklif-foto/<SKU>/*.jpg|jpeg|png|webp (ör. public/teklif-foto/SUZUKI-DF2.5S/1.webp), ad sırasıyla.
export const OWN_PHOTO_DIR = new URL('../../public/teklif-foto/', import.meta.url);
export const OWN_PHOTO_URL = '/teklif-foto/';

const fold = (s) =>
  String(s || '')
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'i')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/** Katalogdaki marka yazımları → { name: sitede marka, prefix: SKU öneki }. */
export const BRANDS = Object.freeze({
  honda: { name: 'Honda', prefix: 'HONDA' },
  'honda marine': { name: 'Honda', prefix: 'HONDA' },
  yamaha: { name: 'Yamaha', prefix: 'YAMAHA' },
  'yamaha marine': { name: 'Yamaha', prefix: 'YAMAHA' },
  tohatsu: { name: 'Tohatsu', prefix: 'TOHATSU' },
  parsun: { name: 'Parsun', prefix: 'PARSUN' },
  suzuki: { name: 'Suzuki', prefix: 'SUZUKI' },
  'suzuki marine': { name: 'Suzuki', prefix: 'SUZUKI' },
});
export const brandOf = (raw) => BRANDS[fold(raw)] || null;

/** Model kodu: boşluksuz, büyük harf; yalnız A-Z 0-9 . - / (2–40 karakter). Geçersizse ''. */
export function cleanCode(raw) {
  // Türkçe harfler sadeleşir ("F20A İpli" → F20AIPLI), ondalık virgül noktaya döner ("DF 2,5 S" → DF2.5S).
  const c = String(raw ?? '')
    .trim()
    .replace(/[İı]/g, 'I')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/\s+/g, '');
  return /^[A-Z0-9][A-Z0-9./-]{1,39}$/.test(c) ? c : '';
}
/** Karşılaştırma anahtarı: yalnız harf ve rakam (F20 GMHS = F20-GMHS = f20gmhs). */
export const codeKey = (raw) => String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const teklifSku = (prefix, code) => `${prefix}-${code}`;

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Düz metin açıklama → HTML paragraflar (\n\n paragraf, tek satır sonu boşluk). */
export const descHtml = (text) =>
  String(text || '')
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, ' ').replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .map((p) => `<p>${esc(p)}</p>`)
    .join('');

/**
 * Fiyat: sayı ya da Türkçe yazım ("123.456,78", "123456,78", "123456.78", "₺ 95.000"). Geçersiz / 0 / aşırı değer → null.
 */
export function parsePrice(v, min = 0) {
  let n;
  if (typeof v === 'number') n = v;
  else {
    let s = String(v ?? '').replace(/[^\d.,]/g, '');
    if (!s) return null;
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    n = Number(s);
  }
  if (!Number.isFinite(n) || n <= 0 || n < min || n > PRICE_MAX) return null;
  return Math.round(n * 100) / 100;
}

/** Fiyat listesi: { KOD: fiyat } ya da [{ code, price }]. Dönüş: { prices: Map(codeKey → { code, price }), invalid: [kod] }. */
export function parsePriceList(data) {
  const prices = new Map();
  const invalid = [];
  const entries = Array.isArray(data) ? data.map((r) => [r?.code ?? r?.kod, r?.price ?? r?.fiyat]) : Object.entries(data && typeof data === 'object' ? data : {});
  for (const [code, raw] of entries) {
    if (String(code).startsWith('_')) continue; // "_not" gibi açıklama alanları
    const k = codeKey(code);
    const price = parsePrice(raw, PRICE_MIN);
    if (!k || price === null) {
      invalid.push(String(code));
      continue;
    }
    prices.set(k, { code: String(code), price });
  }
  return { prices, invalid };
}

const num = (v) => String(v).replace('.', ',');
// Katalogdaki küçük harfli değerler ("kısa", "ipli ve marşlı", "uzaktan kumandalı") cümle düzenine çevrilir.
const sentence = (v) => {
  const t = String(v ?? '').replace(/\s+/g, ' ').trim();
  return t ? t[0].toLocaleUpperCase('tr-TR') + t.slice(1) : '';
};
const FUEL = { benzinli: 'Benzinli', elektrikli: 'Elektrikli', lpg: 'LPG' };
const LABELS = [
  // Katalogda "Maksimum güç" (kW) varsa burada yalnız beygir gücü yazılır (aynı değer iki satırda tekrar etmesin).
  ['Güç', (r, specs) => (r.hp ? `${num(r.hp)} Hp${r.kw && !Object.keys(specs).some((k) => /guc/.test(fold(k))) ? ` (${num(r.kw)} kW)` : ''}` : '')],
  ['Motor tipi', (r) => (r.stroke ? (/^\d+$/.test(String(r.stroke)) ? `${r.stroke} zamanlı` : sentence(r.stroke)) : '')],
  ['Yakıt', (r) => FUEL[r.fuel] || ''],
  ['Şaft boyu', (r) => sentence(r.shaft)],
  ['Marş', (r) => sentence(r.start)],
  ['Kumanda', (r) => sentence(r.control)],
];
const OPTION_LABELS = { shaft: 'Şaft seçenekleri', start: 'Marş seçenekleri', control: 'Kumanda seçenekleri' };
// Seçenek satırı, ana satır ("Şaft boyu", "Marş", "Kumanda") seçeneklerin hepsini zaten yazıyorsa eklenmez.
const OPTION_BASE = { shaft: 'Şaft boyu', start: 'Marş', control: 'Kumanda' };

/**
 * Özellik tablosu (products.attrs: { ad: [değer] }): Marka, Model kodu, alanlardan türeyenler (katalogda aynı ad ya da aynı değer yoksa;
 * katalogdaki özellikler önceliklidir), seçenekler ve katalog özellikleri.
 */
export function attrsOf(r, brand, code, variants) {
  const specs = r.specs && typeof r.specs === 'object' && !Array.isArray(r.specs) ? r.specs : {};
  const has = new Set(Object.keys(specs).map(fold));
  const vals = new Set(Object.values(specs).flat().map((v) => fold(v)));
  const out = { Marka: [brand], 'Model kodu': [[code, ...variants].join(', ')] };
  for (const [label, get] of LABELS) {
    const v = get(r, specs).trim();
    if (v && !has.has(fold(label)) && !vals.has(fold(v))) out[label] = [v];
  }
  const opts = r.options && typeof r.options === 'object' && !Array.isArray(r.options) ? r.options : {};
  for (const [k, list] of Object.entries(opts)) {
    const label = OPTION_LABELS[k];
    const items = [].concat(list).map(sentence).filter(Boolean);
    const v = items.join(', ');
    const baseKey = Object.keys(specs).find((x) => fold(x) === fold(OPTION_BASE[k] || ''));
    const base = fold([].concat(baseKey ? specs[baseKey] : out[OPTION_BASE[k]] || []).join(' '));
    const covered = items.length > 0 && items.every((o) => base.includes(fold(o)));
    if (label && v && !covered && !has.has(fold(label))) out[label] = [v.slice(0, 300)];
  }
  for (const [k, v] of Object.entries(specs)) {
    const key = String(k).replace(/\s+/g, ' ').trim().slice(0, 60);
    const val = [].concat(v).map((x) => String(x ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean).join(', ').slice(0, 300);
    if (key && val && !Object.hasOwn(out, key)) out[key] = [val];
  }
  return out;
}

/** Fotoğraf temsili mi: katalogda representativeImage = true ya da notlarda başka modelin / temsili görsel kullanıldığı yazıyorsa. */
export const isRepresentative = (r) => r?.representativeImage === true || /temsil|gorsel|fotograf/.test(fold([].concat(r?.notes ?? []).join(' ')));

/**
 * Katalog satırını eşitleme ürününe çevirir. prices: parsePriceList().prices. Dönüş: { item } ya da { error }.
 * local: kaynak fotoğraf adresi → /img/<kimlik> (lib/image-cache.js localUrl).
 */
export function toTeklifItem(r, { prices = new Map(), local = (u) => u, ownPhotos = () => [] } = {}) {
  const b = brandOf(r?.brand);
  if (!b) return { error: `bilinmeyen marka (${r?.brand})` };
  const code = cleanCode(r.code);
  if (!code) return { error: `geçersiz model kodu (${r?.code})` };
  // Varyant kodları ve katalogdaki eşleme anahtarı (matchKey; fiyat listesindeki yazım) da bu modele eşlenir.
  // Varyant kodları (Model kodu satırında gösterilir) ve katalogdaki eşleme anahtarı (matchKey; yalnız fiyat listesi / mükerrer eşlemesi).
  const shownVariants = [...new Set((Array.isArray(r.variants) ? r.variants : []).map(cleanCode).filter((v) => v && codeKey(v) !== codeKey(code)))];
  const variants = [...new Set([...shownVariants, cleanCode(r.matchKey)].filter((v) => v && codeKey(v) !== codeKey(code)))];
  const rawName = String(r.name || '').replace(/\s+/g, ' ').trim();
  if (rawName.length < 4) return { error: `${code}: ad yok` };
  const name = (fold(rawName).startsWith(fold(b.name)) ? rawName : `${b.name} ${rawName}`).slice(0, 200);
  const desc = descHtml(r.description);
  if (!desc) return { error: `${code}: açıklama yok` };
  const all = (Array.isArray(r.images) ? r.images : []).map((u) => String(u || '').trim()).filter(Boolean);
  const imageSources = [...new Set(all.filter(isLocalSource))].slice(0, MAX_IMAGES);
  // Sahibin sağladığı fotoğraflar (public/teklif-foto/<SKU>/) önce gelir; distribütör fotoğrafları ardından.
  const own = (ownPhotos(teklifSku(b.prefix, code)) || []).slice(0, MAX_IMAGES);
  const images = [...own, ...imageSources.map(local)].slice(0, MAX_IMAGES);
  const hit = [code, ...variants].map((c) => prices.get(codeKey(c))).find(Boolean);
  const price = hit ? hit.price : 0;
  return {
    item: {
      source: 'teklif',
      sku: teklifSku(b.prefix, code),
      mpn: code,
      code,
      variants,
      imageSources,
      badImages: all.length - imageSources.length,
      name,
      desc,
      short: '',
      price,
      listPrice: null,
      quote: !hit,
      priceCode: hit ? hit.code : null,
      label: hit ? 'havale fiyatı' : 'fiyat teklifi',
      inStock: true,
      images,
      thumb: images[0] || null,
      attrs: attrsOf(r, b.name, code, shownVariants),
      ownPhotos: own.length,
      slugName: codeKey(name).includes(codeKey(code)),
      // Fotoğraf kapısı: sahibin fotoğrafı yoksa ürün, distribütör fotoğrafı sunucuya inene kadar gizli eklenir (lib/sync/run.js releaseTeklifPhotos).
      holdPhoto: own.length === 0,
      meta: { ...(isRepresentative(r) ? { representativeImage: true } : {}), ...(typeof r.seoTitle === 'string' && r.seoTitle.trim() ? { seoTitle: r.seoTitle.replace(/\s+/g, ' ').trim().slice(0, 120) } : {}) },
      brand: b.name,
      subcategories: ['Dıştan takma motor'],
      group: TEKLIF_GROUP,
      // LPG'li motorlar içten yanmalı: benzinli alt kategorisinde.
      subgroup: r.fuel === 'elektrikli' ? 'elektrikli' : 'benzinli',
      url: /^https:\/\//.test(String(r.sourceUrl || '')) ? String(r.sourceUrl).slice(0, 500) : null,
    },
  };
}

// Ad parçaları ve bitişik ikililer ("F20 GMHS" → F20, GMHS, F20GMHS).
function nameTokens(name) {
  const parts = fold(name).toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
  const out = new Set(parts);
  for (let i = 0; i + 1 < parts.length; i++) out.add(parts[i] + parts[i + 1]);
  return out;
}
const brandFold = (o) => fold(o.brand) || fold(String(o.name || '').split(/\s+/)[0]);
// Mükerrer denetiminde "motor" sayılan ürün: Deniz Motorları kategorisinde ve adında aksesuar / parça sözcüğü yok
// ("Yamaha F2.5BMHS motor yakıt filtresi", "Honda BF2.3 uyumlu pervane" motoru engellemez).
const ACCESSORY = /filtre|pervane|yedek|parca|conta|keçe|kece|kapak|kilif|uyumlu|tamir|bakim kiti|yag|buji|anot|anod|kablo|kumanda kolu|gosterge|tank|hortum|braket|baglanti|aparat|tutucu|sigorta|rulman|segman|piston|karburator|impeller|cark|pompa|kayis|zincir/;
export const isEngineRow = (o) => o?.group_slug === TEKLIF_GROUP && !ACCESSORY.test(fold(o.name));

/**
 * Başka kaynaktaki aynı modeller (saf). items: toTeklifItem ürünleri; others: [{ sku, name, brand, mpn, source, group_slug }]
 * (source <> 'teklif'). Kurallar: aynı ürün kodu / kod = mpn / aynı ad (tüm ürünler) ve aynı marka + model kodu (yalnız motorlar;
 * lib/sync/marintek-apply.js findConflicts; varyant kodları da denenir) ve aynı markanın motor ürününün adında model kodu (en az 4
 * karakter) geçmesi.
 * Dönüş: Map(SKU → { reason, sku, source, name }).
 */
export function teklifConflicts(items, others) {
  const probes = [];
  for (const it of items) for (const c of [it.code, ...it.variants]) probes.push({ sku: c, name: it.name, brand: it.brand, of: it.sku });
  const out = new Map();
  const motors = others.filter(isEngineRow);
  // Kod / mpn / ad: tüm ürünlerle; marka + model kodu: yalnız motorlarla ("Honda BF2.3 uyumlu pervane" motoru engellemez).
  const MODEL = 'aynı marka + model';
  for (const [list, keep] of [[others, (c) => c.reason !== MODEL], [motors, () => true]]) {
    for (const [code, c] of findConflicts(probes, list)) {
      const p = probes.find((x) => x.sku === code);
      if (p && !out.has(p.of) && keep(c)) out.set(p.of, c);
    }
  }
  const toks = motors.map((o) => ({ o, b: brandFold(o), t: nameTokens(o.name) }));
  for (const it of items) {
    if (out.has(it.sku)) continue;
    const bf = fold(it.brand);
    for (const c of [it.code, ...it.variants]) {
      const k = codeKey(c);
      if (k.length < 4 || !/\d/.test(k)) continue;
      const m = toks.find((x) => x.b.startsWith(bf) && x.t.has(k));
      if (m) {
        out.set(it.sku, { reason: 'aynı marka motor adında model kodu', sku: m.o.sku, source: m.o.source, name: m.o.name });
        break;
      }
    }
  }
  return out;
}

export { skuKey, nameKey, modelKey };

async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return undefined;
    throw new Error(`${String(file).split('/').pop()} okunamadı (${err.message})`);
  }
}

/**
 * Eşitlemeye girecek teklif ürünleri. others: başka kaynaklardaki ürünler; known: sitede zaten bulunan teklif SKU'ları (BÜYÜK; çakışma
 * yalnız yeni ürünü engeller); removed: kaldırılan SKU'lar (BÜYÜK). Katalog dosyası yoksa { missing: true } döner (kaynak atlanır).
 */
/** public/teklif-foto altındaki klasörler: Map(SKU (BÜYÜK) → ['/teklif-foto/<klasör>/<dosya>', ...]). Klasör yoksa boş. */
export async function loadOwnPhotos(dir = OWN_PHOTO_DIR) {
  const out = new Map();
  let names = [];
  try {
    names = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const d of names) {
    if (!d.isDirectory() || !/^[A-Z0-9][A-Z0-9._-]{1,60}$/i.test(d.name)) continue;
    const files = (await readdir(new URL(`${encodeURIComponent(d.name)}/`, dir)).catch(() => []))
      .filter((f) => /^[A-Za-z0-9._-]{1,80}\.(?:jpe?g|png|webp)$/i.test(f))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    if (files.length) out.set(d.name.toUpperCase(), files.map((f) => `${OWN_PHOTO_URL}${d.name}/${f}`));
  }
  return out;
}
/** SKU'nun klasör adı (kod içindeki "/" klasör adında "_" olur). */
export const ownPhotoKey = (sku) => String(sku).toUpperCase().replace(/\//g, '_');

export async function fetchTeklif({ others = [], known = new Set(), removed = new Set(), local, file = process.env.TEKLIF_FILE || DEFAULT_FILE, pricesFile = process.env.TEKLIF_PRICES || DEFAULT_PRICES, photoDir = process.env.TEKLIF_PHOTO_DIR ? new URL(`file://${process.env.TEKLIF_PHOTO_DIR.replace(/\/?$/, '/')}`) : OWN_PHOTO_DIR } = {}) {
  const data = await readJson(file);
  if (data === undefined) return { missing: true, items: [] };
  const rows = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : null;
  if (!rows) throw new Error('marine-outboards.json: ürün listesi (dizi) yok');
  const priceData = await readJson(pricesFile);
  const { prices, invalid } = parsePriceList(priceData || {});
  const own = await loadOwnPhotos(photoDir);
  const ownPhotos = (sku) => own.get(ownPhotoKey(sku)) || [];
  const rejected = [];
  const duplicates = [];
  const seen = new Set();
  const items = [];
  let badImages = 0;
  for (const r of rows) {
    const x = toTeklifItem(r, { prices, local, ownPhotos });
    if (x.error) {
      rejected.push(x.error);
      continue;
    }
    const it = x.item;
    const keys = [it.code, ...it.variants].map(codeKey);
    if (keys.some((k) => seen.has(`${it.brand}:${k}`))) {
      duplicates.push(it.sku);
      continue;
    }
    for (const k of keys) seen.add(`${it.brand}:${k}`);
    badImages += it.badImages;
    items.push(it);
  }
  if (!items.length) throw new Error(`marine-outboards.json: geçerli ürün yok${rejected.length ? ` (${rejected.slice(0, 3).join('; ')})` : ''}; ürünlere dokunulmadı`);
  const fresh = items.filter((it) => !known.has(it.sku.toUpperCase()));
  const conflicts = teklifConflicts(fresh, others);
  // Sitede zaten teklif ürünü olan bir motor sonradan başka kaynakta da listelenirse: teklif ürünü kalır, sahibine raporlanır.
  const later = teklifConflicts(items.filter((it) => known.has(it.sku.toUpperCase())), others);
  const kept = items.filter((it) => !conflicts.has(it.sku) && !removed.has(it.sku.toUpperCase()));
  const used = new Set(kept.filter((it) => !it.quote).flatMap((it) => [it.code, ...it.variants].map(codeKey)));
  const all = new Set(items.flatMap((it) => [it.code, ...it.variants].map(codeKey)));
  const unknownPrices = [...prices].filter(([k]) => !all.has(k)).map(([, v]) => v.code);
  return {
    items: kept,
    report: {
      catalog: rows.length,
      items: kept.length,
      quote: kept.filter((it) => it.quote).length,
      priced: kept.filter((it) => !it.quote).length,
      priceList: prices.size,
      pricedUnused: [...prices].filter(([k]) => all.has(k) && !used.has(k)).map(([, v]) => v.code).slice(0, 100),
      unknownPrices: unknownPrices.slice(0, 300),
      invalidPrices: invalid.slice(0, 100),
      conflicts: [...conflicts].slice(0, 300).map(([k, c]) => ({ teklif: k, reason: c.reason, source: c.source, sku: c.sku, ours: c.name })),
      alsoElsewhere: [...later].slice(0, 300).map(([k, c]) => ({ teklif: k, reason: c.reason, source: c.source, sku: c.sku, ours: c.name })),
      ownPhotos: kept.filter((it) => it.ownPhotos > 0).length,
      noPhoto: kept.filter((it) => !it.images.length).length,
      removed: items.filter((it) => removed.has(it.sku.toUpperCase())).map((it) => it.sku),
      rejected: rejected.slice(0, 100),
      duplicates: duplicates.slice(0, 100),
      badImages,
    },
  };
}
