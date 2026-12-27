// Aynı adlı ürünlerin arama başlığını ayırt eder. Sırayla: açıklamadaki "Ad: değer" satırlarından (Renk, Ebat, OEM parça no ...)
// adaşlarından farklı olan ilk değer; açıklamanın adaşlarda geçmeyen kısa ifadesi ("Sarı", "Mercury (1998 ve sonrası)"); ürün kodu. Yalnız <title> için kullanılır; ürün adı, h1, adres ve feed değişmez.
// Saf modül: veritabanına dokunmaz (testler doğrudan kullanır).
import { htmlToLines as toLines } from './meta.js';

// Çok uzun açıklamada yalnız baş kısım okunur (başlık için yeter; işlem süresi sınırlı kalır).
const HTML_MAX = 8000;
const cut = (html) => String(html || '').slice(0, HTML_MAX);
const htmlToLines = (html) => toLines(cut(html));

export const LABEL_MAX = 40;
// Alıcının aradığı ayırt edici özellikler önce gelir; listede olmayanlar sayfadaki sırayla sonra denenir.
const FIRST = ['renk', 'ebat', 'ölçü', 'ölçüler', 'boy', 'uzunluk', 'genişlik', 'çap', 'ø', 'kapasite', 'hacim', 'güç', 'amper', 'oem parça no'];
// Üründen çok satış koşulunu ya da stok kaydını anlatan alanlar başlığa yazılmaz.
const SKIP = /^(marka|kategori|ürün adı|ürün tipi|ürün kodu|stok kodu|kod|ean|gtin|barkod|garanti|satış garanti|menşei?|üretim yeri|ağırlık|volt|gerilim|çalışma ger|çalışma volt|giriş ger|besleme|malzeme|not|uyarı|fiyat|kargo|stok)/;

const low = (s) => String(s || '').toLocaleLowerCase('tr-TR').replace(/\s+/g, ' ').trim();
/** Karşılaştırma anahtarı: yazım farkları ("18x60 CM" / "18x60 cm", "7,5" / "7.5") farklı değer sayılmaz. */
const norm = (s) => low(s).replace(/(\d),(\d)/g, '$1.$2').replace(/[\s"'’]+/g, '').replace(/[.;]+$/, '');

/** Metindeki sayılar ve ölçüler: "55 x 37 mm" → 55x37, "12/24V" → 12/24. */
const numbers = (s) => low(s).replace(/(\d),(\d)/g, '$1.$2').replace(/(\d)\s*[x×*]\s*(?=\d)/g, '$1x').match(/\d+(?:[.x/]\d+)*/g) || [];

/** Açıklamadaki kısa "Ad: değer" satırları → Map(küçük harfli ad → { key, value }). Aynı ad iki kez geçerse belirsizdir, atılır. */
export function specLines(html) {
  const out = new Map();
  const twice = new Set();
  for (const line of htmlToLines(html)) {
    const m = /^([^:]{1,30}):\s*(\S.*)$/.exec(line);
    if (!m) continue;
    const key = m[1].trim();
    const value = m[2].replace(/[.;,\s]+$/, '').trim();
    const k = low(key);
    if (!value || SKIP.test(k)) continue;
    if (out.has(k)) twice.add(k);
    out.set(k, { key, value });
  }
  for (const k of twice) out.delete(k);
  return out;
}

// Tam cümle (yüklemle biten) ya da satış dili başlığa yazılmaz.
const SENTENCE = /(d[iıuü]r|t[iıuü]r|[iıuü]r|[ae]r|[iıuü]yor|m[ae]z|yoktur|vardır|değil|gerekir)$/;
const FRAG_SKIP = /garanti|kampanya|indirim|ücretsiz|adet stok|teknik bilgiler|^set$|^komple$|görsel|ideal|kaliteli|ithal|fiyat|https?:|www\./;

// Serbest ifadeden yalnız ölçü/hacim, renk ve uyumlu motor markası alınır. Voltaj (12/24V ile 10–30V örtüşür) ve malzeme ("sarı" ile
// "pirinç" aynıdır) fark gibi yazılmaz.
const MEASURE = /\d\s*(mm|cm|m|metre|lt|litre|ml|kg)(?![\p{L}\p{N}])/u;
const COLOR = /^(siyah|beyaz|kırmızı|mavi|lacivert|yeşil|gri|turuncu|bej|kahverengi|pembe|mor)$/;
const ENGINE = /^(johnson|evinrude|yamaha|mercury|mercruiser|volvo|honda|suzuki|tohatsu)(?![\p{L}])/u;
const VOLT = /\d\s*v(?![\p{L}])|volt/u;

// Tek başına ayırt edici olmayan dolgu sözcükleri.
const FILLER = /^(malzeme|versiyon|sürüm|model|ürün|tip|seri|ve|ile|için|veya)/;

/** Açıklamadaki kısa ifadeler (en çok 5 kelime, "Ad: değer" ve tam cümle değil; ara başlıklar atılır), sayfadaki sırayla. */
export function fragments(html) {
  const out = [];
  for (const line of htmlToLines(cut(html).replace(/<h[1-6]\b[^>]*>[\s\S]*?<\/h[1-6]\s*>/gi, '\n'))) {
    if (line.includes(':')) continue;
    for (const raw of line.split(/[.;](?=\s|$)/)) {
      const f = raw.replace(/\s+/g, ' ').trim();
      const l = low(f);
      if (f.length < 3 || f.length > LABEL_MAX || f.split(' ').length > 5 || SENTENCE.test(l) || FRAG_SKIP.test(l)) continue;
      if ((f.match(/\(/g) || []).length !== (f.match(/\)/g) || []).length) continue;
      out.push(f);
    }
  }
  return out;
}

/**
 * p: ürün, twins: aynı adlı diğer ürünler ({ description_html }), code: gösterilen ürün kodu.
 * Dönüş: "Renk: Mavi" / "Sarı" / "Kod: 3329123"; adaşı yoksa ''. Bir özellik ancak bütün adaşlarda da yazıyor ve hepsinden farklıysa kullanılır.
 */
export function twinLabel(p, twins, code) {
  if (!twins?.length) return '';
  const own = specLines(p?.description_html);
  const others = twins.map((t) => specLines(t.description_html));
  const rank = (k) => (FIRST.includes(k) ? FIRST.indexOf(k) : FIRST.length);
  const keys = [...own.keys()].sort((a, b) => rank(a) - rank(b));
  for (const k of keys) {
    const { key, value } = own.get(k);
    const label = `${key}: ${value}`;
    if (label.length > LABEL_MAX) continue;
    if (low(value).includes(low(key).slice(0, 8)) && key.length > 3) continue; // "Çözünürlük: 1MP görüntü çözünürlüğü"
    if (others.every((o) => o.has(k) && norm(o.get(k).value) !== norm(value))) return label;
  }
  const name = norm(p?.name);
  const texts = twins.map((t) => norm(htmlToLines(t.description_html).join(' ')));
  const twinWords = twins.flatMap((t) => low(htmlToLines(t.description_html).join(' ')).split(/[^\p{L}\p{N}]+/u)).filter(Boolean);
  const twinNums = new Set(twins.flatMap((t) => numbers(htmlToLines(t.description_html).join(' '))));
  let spoken = '';
  const words = new Set(low(p?.name).split(/[^\p{L}\p{N}]+/u));
  for (const raw of fragments(p?.description_html)) {
    // "Epifanes tiner, 5 litre" → "5 litre"; adı başka sözcüklerle yineleyen ifade ayırt edici sayılmaz.
    const f = low(raw).startsWith(low(p?.name)) ? raw.slice(String(p.name).trim().length).replace(/^[\s,–-]+/, '') : raw;
    if (f.length < 3) continue;
    const w = low(f).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    if (w.filter((x) => words.has(x)).length * 2 > w.length) continue;
    const n = norm(f);
    if (name.includes(n) || texts.some((t) => t.includes(n))) continue;
    // Rakamlı ifade (ölçü, volt, model) hemen kullanılır. Sözel ifadede anlamlı sözcüklerden biri bile bir adaşta geçiyorsa
    // ("Çekmeli versiyon" / "çekmeli sürüm") diğeri öyle değilmiş izlenimi doğar: ifade kullanılmaz.
    const l = low(f);
    if (VOLT.test(l) || !(MEASURE.test(l) || COLOR.test(l) || ENGINE.test(l))) continue;
    const nums = numbers(f);
    if (nums.length) {
      if (nums.some((x) => !twinNums.has(x))) return f; // "12V DC çalışma": adaşta da 12 V yazıyorsa fark değildir
      continue;
    }
    const real = w.filter((x) => !FILLER.test(x));
    if (!spoken && real.length && !real.some((x) => twinWords.some((t) => t.startsWith(x.slice(0, 5))))) spoken = f;
  }
  if (spoken) return spoken;
  return code ? `Kod: ${code}` : '';
}
