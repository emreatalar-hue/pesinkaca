// Suca ürünleri için ortak eşleme kuralları (model kodu, varyant imzası, kapasite/voltaj/ölçü çelişkisi) ve son-tur koruması.
// Fiyat/stok/yeni ürün kaynağı irhaltarim.com.tr'dir (lib/sync/irhal.js; Emre'nin kararı, 2026-12-12). Önceki kaynak
// sucagarden.com.tr artık okunmaz (fiyat, ürün ve fotoğraf alınmaz); o dönemde indirilen fotoğraflar ürünlerde kalır.
// Saf işlevlerdir; birim testleri doğrular.

const cp = (n) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '');
const NAMED = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', ndash: '–', mdash: '—', times: '×', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…' };
/** HTML varlıklarını çözer (&#8211; &#x2013; &amp; ...). */
export const decode = (s) =>
  String(s || '')
    .replace(/&#(\d+);/g, (_, n) => cp(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => cp(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => NAMED[n.toLowerCase()] ?? m)
    .replace(/\s+/g, ' ')
    .trim();

/** Türkçe harfler ve aksanlar atılır, küçük harf; harf, rakam, boşluk, nokta, tire, bölü ve artı kalır. */
const fold = (s) =>
  decode(s)
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'i')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 .\-/+]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Ürün kodu anahtarı: tedarikçi önek/sonekleri (PRS, ATALAR, ZENTRA, BATI, ARN, SUCA) atılır; 4 haneden kısaysa boş. */
export function sucaSkuKey(sku) {
  const AFFIX = /^(?:BATI|ZENTRA|ATALAR|PRS|ARN|SUCA)+|ATALAR$/;
  const k = fold(sku).toUpperCase().replace(/[^A-Z0-9]/g, '').replace(AFFIX, '').replace(AFFIX, '');
  return k.length >= 4 ? k : '';
}

// Ayrı yazılmış ölçü/adet ("25 mm", "2 li", "4000 mah") model kodu sayılmaz.
const SPACED_UNIT = /(?<![a-z0-9])\d+\s+(?:v|volt|w|watt|ah|mah|wh|mm|cm|m|mt|metre|lt|litre|l|kg|gr|g|cc|hp|kw|bg|derece|adet|li|lu|bar|nm|inc|inch|rpm|devir|dk|dis)\b/g;
// Bitişik ölçüler (250mm, 4000mah, 30x40).
const UNIT = /^\d+(?:v|w|ah|mah|wh|mm|cm|m|mt|lt|l|kg|gr|g|cc|hp|kw|bg|bar|nm|inc|inch|rpm|x\d+)$/;

/**
 * Başlıktaki model kodları. "SC 8611", "SC-8611", "8611" → 8611; "8601-8603-8610" → üç ayrı kod; kısa ekler önceki koda
 * bitişir ("SC-8801-3" → 88013, "8602B-M" → 8602bm). En az 3 ardışık rakam içermeyen parçalar, ondalıklı sayılar ve ölçüler
 * kod sayılmaz.
 */
export function sucaCodes(title) {
  const t = fold(title)
    .replace(/[+()]/g, ' ')
    .replace(/\bsc\b/g, ' ')
    .replace(/(?<![a-z0-9])\d+[.,]\d+/g, ' ')
    .replace(SPACED_UNIT, ' ');
  const out = new Set();
  for (const raw of t.split(/\s+/)) {
    const groups = [];
    for (const piece of raw.split(/[-/.]+/).filter(Boolean)) {
      if (groups.length && (piece.length < 3 || !/\d/.test(piece))) groups[groups.length - 1] += piece;
      else groups.push(piece);
    }
    for (const g of groups) if (/\d{3}/.test(g) && !UNIT.test(g)) out.add(g);
  }
  return [...out].sort();
}

/** Akü / batarya sayısı: "2 akülü", "3 bataryalı", "2'li akü", "çift akülü" → sayı; "akü hariç", "solo" → 0; belirtilmemişse ''. */
export function batteryCount(title) {
  const t = fold(title);
  const m = t.match(/(?<![a-z0-9.,])(\d{1,2})\s*(?:adet\s+)?(?:li\s+|lu\s+)?(?:aku|akulu|akuler|batarya|bataryali|bataryalar|pil|pilli)\b/);
  if (m) return m[1];
  if (/\bcift\s+(?:aku|akulu|batarya|bataryali)\b/.test(t)) return '2';
  if (/\btek\s+(?:aku|akulu|batarya|bataryali)\b/.test(t)) return '1';
  if (/(?:aku|batarya)(?:\s+ve\s+sarj\s+cihazi)?\s+(?:haric|dahil degil)|\bakusuz\b|\bbataryasiz\b|\bsolo\b/.test(t)) return '0';
  return '';
}

// Parça / aksesuar sözcükleri (başlığın "+" ve parantez öncesi kısmında aranır). Bunlardan biri geçmeyen ürün makine/set sayılır.
const PART = /\b(?:yedek|govde(?:si)?|cene(?:si)?|disli(?:si|leri)?|yatagi|kart(?:i)?|motoru|tetik|tetigi|bicak(?:i|lari)?|bataryasi|lityum (?:aku|batarya)|batarya \d|aku \d|adaptor(?:u)?|kablo(?:su)?|kilif(?:i)?|canta(?:si)?|pompa(?:si)?|kapag(?:i)|zincir(?:i)?|kilavuz(?:u)?|vida|sanziman|uzatma (?:aparati|kolu|borusu)|band(?:i)|tel(?:i)|zimba|eldiven|bere|yelek)\b/;
const head = (title) => fold(String(decode(title)).split(/\s*\+\s*|\s*\(/)[0]).replace(/\bve uzatma aparat\w*/g, ' ');

/** Paket adedi ("10 Adet", "10.000 Adet") ya da ''. */
const packCount = (t) => t.match(/(?<![\d.,])(\d+(?:[.,]\d+)?)\s*adet\b/)?.[1] || '';

/**
 * Varyant imzası: aynı model kodlu farklı ürünleri ayırır. İki başlığın imzası birebir aynı değilse eşlenmez.
 * kind (p: parça/aksesuar, m: makine/set) | akü sayısı | uzatma/teleskopik | set (+, set, takım, kit, "ve uzatma aparatı") |
 * hediye | paket adedi
 */
export function variantSignature(title) {
  const t = fold(title);
  return [
    PART.test(head(title)) ? 'p' : 'm',
    `b${batteryCount(title)}`,
    /\buzatma(?:li|si)?\b|\bteleskopik\b|\buzun sap/.test(t) ? 'x' : '',
    /\+|\bset(?:i|li)?\b|\btakim(?:i|li)?\b|\bkit(?:i)?\b|\bpaket(?:i)?\b|\bve uzatma aparat/.test(t) ? 's' : '',
    /\bhediye/.test(t) ? 'h' : '',
    `q${packCount(t)}`,
  ].join('|');
}

// Parça başlıklarında karşılaştırılan tanım sözcükleri (marka, kodlar, sayılar ve genel sözcükler hariç).
const GENERIC = new Set(['suca', 'sc', 've', 'ile', 'icin', 'model', 'yeni', 'orijinal', 'orjinal', 'akulu', 'budama', 'makasi', 'makas', 'makasinin', 'uyumlu', 'logolu']);
const partWords = (title) => {
  const codes = new Set(sucaCodes(title));
  return [...new Set(fold(title).replace(/[+()]/g, ' ').split(/[\s\-/]+/).filter((w) => w && !GENERIC.has(w) && !/\d/.test(w) && !codes.has(w)))].sort().join(' ');
};

/**
 * Başlıkta açıkça yazan teknik değerler: akü kapasitesi (Ah; mAh → Ah), voltaj (V) ve ölçü (mm; cm → mm). Yoksa null.
 * "2Ah", "4 Ahx2", "4000 mAh", "16.8V", "25.2 V", "40 mm", "4 cm", "2,5cm".
 */
export function titleSpecs(title) {
  const t = decode(title).replace(/İ/g, 'i').replace(/ı/g, 'i').toLowerCase();
  const num = (x) => Number(String(x).replace(',', '.'));
  const mah = t.match(/(?<![\d.,])(\d+(?:[.,]\d+)?)\s*mah(?![a-z])/);
  const ah = t.match(/(?<![\d.,])(\d+(?:[.,]\d+)?)\s*ah(?=x|[^a-z]|$)/);
  const v = t.match(/(?<![\d.,])(\d+(?:[.,]\d+)?)\s*v(?:olt)?(?![a-z])/);
  const mm = t.match(/(?<![\d.,])(\d+(?:[.,]\d+)?)\s*mm(?![a-z])/);
  const cm = t.match(/(?<![\d.,])(\d+(?:[.,]\d+)?)\s*cm(?![a-z])/);
  return {
    ah: ah ? num(ah[1]) : mah ? num(mah[1]) / 1000 : null,
    v: v ? num(v[1]) : null,
    mm: mm ? num(mm[1]) : cm ? num(cm[1]) * 10 : null,
  };
}
/** İki başlıkta da yazan kapasite / voltaj / ölçü farklı mı (ölçüde ±3 mm tolerans). */
export function specsConflict(a, b) {
  const x = titleSpecs(a);
  const y = titleSpecs(b);
  if (x.ah !== null && y.ah !== null && x.ah !== y.ah) return true;
  if (x.v !== null && y.v !== null && x.v !== y.v) return true;
  if (x.mm !== null && y.mm !== null && Math.abs(x.mm - y.mm) > 3) return true;
  return false;
}

const STOP = new Set(['suca', 've', 'ile', 'icin', 'model', 'yeni', 'orijinal', 'orjinal', 'adet', '-', '+']);
/** Başlığın sözcük kümesi (sıra ve marka önemsiz); model kodu olmayan ürünlerde kullanılır. */
const wordKey = (title) => [...new Set(fold(title).replace(/\+/g, ' + ').split(/\s+/).filter((w) => w && !STOP.has(w)))].sort().join(' ');

/** Bizim ürün kodundaki 4 haneli model numaraları (ör. ATALAR8611-5803 → 8611, 5803); başlıktaki kodlarla çelişirse eşlenmez. */
// Yalnızca model numarasıyla başlayan kodlarda bakılır (S6adf5487f0642 gibi rastgele kodlardaki rakamlar model numarası değildir).
const skuModelNumbers = (sku) => {
  const s = String(sku).toUpperCase().replace(/^(?:ATALAR|PRS|ZENTRA|BATI|ARN)+/, '').replace(/^SC-?/, '');
  if (!/^\d{4}(?!\d)/.test(s)) return [];
  return (s.replace(/ATALAR/g, ' ').match(/\d+/g) || []).filter((d) => d.length === 4);
};

// Renk adları: sitelerden biri rengi başlığa yazmamış olabilir; parça tanımı karşılaştırılırken fark sayılmaz.
const COLORS = new Set(['yesil', 'kirmizi', 'siyah', 'mavi', 'sari', 'beyaz', 'turuncu', 'gri', 'mor', 'pembe', 'kahverengi']);
/** İki parça tanımı aynı mı (yalnızca renk sözcüğü farkına izin verilir). */
const sameWords = (a, b) => {
  if (a === b) return true;
  const A = new Set(a.split(' ').filter(Boolean));
  const B = new Set(b.split(' ').filter(Boolean));
  const diff = [...A].filter((w) => !B.has(w)).concat([...B].filter((w) => !A.has(w)));
  return diff.every((w) => COLORS.has(w));
};

/**
 * Sitedeki Suca ürünlerini ([{ sku, name }]) kaynak ürünleriyle ([{ sku, title }]) eşler. manual: BÜYÜK site kodu → kaynak
 * ürün kodu (otomatik eşlemenin önünde; tablodaki ürün belirsiz sayılmaz; kaynakta kod yoksa otomatik eşlemeye düşülür).
 * 1) Ürün kodu: önek/sonek atılmış kod birebir aynıysa (kaynakta o kod tek üründeyse; 6 karakterden kısa kodda varyant
 *    kod, imza ve parça sözcükleri de başlık testindeki gibi aynı olmalı).
 * 2) Başlık: model kodu kümesi birebir aynı, varyant imzası aynı (bkz. variantSignature), parçalarda tanım sözcükleri de aynı;
 *    model kodu yoksa sözcük kümesi aynı. Tam olarak tek aday olmalı; bizim ürün kodundaki 4 haneli model numarası adayın
 *    kodlarıyla çelişmemeli. Aksi halde eşlenmez.
 * 3) Yalnız { subsetParts: true } ile (irhaltarim): başlık eşi yoksa, yedek parça/aksesuarda bizim model kodlarımız kaynağın
 *    kodlarının alt kümesiyse (ör. bizde "8611 Tetik Kartı", kaynakta "SC 8611-SC 8640 Tetik Kartı": aynı parça birden çok
 *    modele uyar) ve imza, tanım sözcükleri, kapasite/voltaj/ölçü uyuyorsa; tam olarak tek aday olmalı.
 * Sonuç: {
 *   matches: Map(BÜYÜK SITE KODU → { item, by: 'elle' | 'sku' | 'baslik' | 'baslik-alt' }),
 *   matchedTheirs: Set(kaynak ürünü),             // bunlar yeni ürün olarak eklenmez
 *   ambiguous: [site kodu],                      // birden fazla aday ya da kod çelişkisi: eşlenmedi
 *   blockedTheirs: Set(kaynak ürünü),             // eşlenmemiş bir site ürünüyle aynı ürün olabilir: eklenmez (olası mükerrer)
 * }
 */
export function matchSuca(ours, theirs, manual = {}, { subsetParts = false } = {}) {
  const byExact = new Map(theirs.filter((t) => t.sku).map((t) => [t.sku.toUpperCase(), t]));
  const bySku = new Map();
  for (const t of theirs) {
    const k = sucaSkuKey(t.sku);
    if (k) bySku.set(k, bySku.has(k) ? null : t); // aynı anahtar iki üründe: kodla eşleme yapılmaz
  }
  const info = (title) => {
    const sig = variantSignature(title);
    return { title, codes: sucaCodes(title).join(','), sig, words: sig[0] === 'p' ? partWords(title) : '', all: wordKey(title) };
  };
  const meta = new Map(theirs.map((t) => [t, info(t.title)]));
  // Aynı ürün olabilir mi: aynı kodlar, aynı tür/uzatma/set/hediye/adet; akü sayısı aynı ya da bir tarafta belirtilmemiş.
  // Engelleme kararında model kodlarının sonundaki tek harf (revizyon: 8610A, 8602B) atılır; eşlemede atılmaz.
  const base = (codes) => codes.split(',').map((c) => c.replace(/(\d)[a-z]$/, '$1')).sort().join(',');
  const near = (a, b) => {
    if (a.codes ? base(a.codes) !== base(b.codes) : a.all !== b.all) return false;
    if (!sameWords(a.words, b.words)) return false;
    const [ka, ba, ...ra] = a.sig.split('|');
    const [kb, bb, ...rb] = b.sig.split('|');
    return ka === kb && ra.join('|') === rb.join('|') && (ba === bb || ba === 'b' || bb === 'b');
  };
  // Parçada bizim kodlarımız kaynağın kodlarının alt kümesi mi (subsetParts). Engellemede sondaki revizyon harfi atılır.
  const subset = (a, b, strip = (x) => x) => {
    const B = new Set(b.split(',').map(strip));
    return a.split(',').every((c) => B.has(strip(c)));
  };
  const rev = (c) => c.replace(/(\d)[a-z]$/, '$1');
  const subPart = (a, b) => a.codes && a.sig[0] === 'p' && b.sig === a.sig && subset(a.codes, b.codes) && sameWords(a.words, b.words) && !specsConflict(a.title, b.title);
  const nearSub = (a, b) => subsetParts && a.codes && a.sig[0] === 'p' && b.sig[0] === 'p' && subset(a.codes, b.codes, rev) && sameWords(a.words, b.words) && a.sig.split('|').slice(2).join('|') === b.sig.split('|').slice(2).join('|');
  // Başlık testi: model kod kümesi birebir aynı (sondaki harf dahil), imza aynı, parçalarda tanım sözcükleri aynı (renk hariç);
  // model kodu yoksa sözcük kümesi aynı; kapasite/voltaj/ölçü çelişmez.
  // İki başlıkta da yazan akü kapasitesi, voltaj ya da ölçü farklıysa aynı ürün sayılmaz (engellemede, near(), bakılmaz).
  const sameTitle = (a, b) => (a.codes ? b.codes === a.codes && b.sig === a.sig && sameWords(b.words, a.words) : b.all === a.all) && !specsConflict(a.title, b.title);
  // Bizim ürün kodundaki 4 haneli model numarası adayın kodlarıyla çelişmemeli.
  const skuOk = (sku, m) => skuModelNumbers(sku).every((n) => m.codes.split(',').some((c) => c.startsWith(n)));
  const sameProduct = (a, b, sku) => sameTitle(a, b) && skuOk(sku, b);
  const matches = new Map();
  const matchedTheirs = new Set();
  const ambiguous = [];
  const left = []; // eşlenemeyen site ürünlerinin bilgisi
  for (const o of ours) {
    const key = String(o.sku).toUpperCase();
    const k = sucaSkuKey(o.sku);
    const forced = manual[key] ? byExact.get(String(manual[key]).toUpperCase()) : undefined;
    const mine = info(o.name);
    let hit = forced || (k ? bySku.get(k) || null : null);
    // 6 karakterden kısa kodlar (ör. ATALAR8611 → 8611) model numarası olabilir: kodla eşlemede de başlık testinin aynısı aranır.
    if (hit && !forced && k.length < 6 && !sameProduct(mine, meta.get(hit), o.sku)) hit = null;
    let by = forced ? 'elle' : 'sku';
    if (!hit) {
      by = 'baslik';
      const cands = theirs.filter((t) => sameTitle(mine, meta.get(t)));
      if (cands.length === 1 && skuOk(o.sku, meta.get(cands[0]))) hit = cands[0];
      else if (cands.length) ambiguous.push(o.sku);
      else if (subsetParts) {
        const sub = theirs.filter((t) => subPart(mine, meta.get(t)));
        if (sub.length === 1 && skuOk(o.sku, meta.get(sub[0]))) {
          hit = sub[0];
          by = 'baslik-alt';
        } else if (sub.length) ambiguous.push(o.sku);
      }
    }
    if (!hit) {
      left.push(mine);
      continue;
    }
    matches.set(key, { item: hit, by });
    matchedTheirs.add(hit);
  }
  const blockedTheirs = new Set();
  for (const t of theirs) {
    if (!matchedTheirs.has(t) && left.some((m) => near(m, meta.get(t)) || nearSub(m, meta.get(t)))) blockedTheirs.add(t);
  }
  return { matches, matchedTheirs, ambiguous, blockedTheirs };
}

/** Kaynak kategorisinden (irhaltarim içerik yolu) başlangıç vitrin grubu (ardından başlık kuralları uygulanır; bkz. regroupByTitle). */
export function sucaGroup(categories, title) {
  const all = fold([...(categories || []), title].join(' > '));
  const cats = fold((categories || []).join(' > '));
  if (/yedek par/.test(cats)) return 'yedek-parca';
  if (/aksesuar/.test(cats)) return 'aksesuar';
  if (/budama|testere|makas|cit /.test(all)) return 'budama';
  if (/ilaclama|pulverizator/.test(all)) return 'ilaclama';
  if (/hasat|zeytin|silkele/.test(all)) return 'hasat';
  if (/tirpan|cim|capa|ufleme|yaprak/.test(all)) return 'ot-toprak';
  return 'bahce';
}

/**
 * Suca kaynağı (irhaltarim.com.tr) okunamadığında ya da bu turda çekilmediğinde son başarılı turda eşlenen ürünler
 * (saved: [BÜYÜK KOD]) korunur: mevcut fiyat, liste fiyatı ve stok
 * sabitlenir (sd / stock haritalarına yazılır), böylece aynı turda ürünün kendi kaynağı fiyatı ve stoğu geri yazamaz.
 * existing: Map(BÜYÜK KOD → { price, list_price, in_stock }). Korunan ürün sayısını döner.
 */
export function keepLastSuca(saved, existing, sd, stock) {
  let n = 0;
  for (const raw of Array.isArray(saved) ? saved : []) {
    const sku = String(raw).toUpperCase();
    const cur = existing.get(sku);
    if (!cur) continue;
    if (!sd.has(sku)) sd.set(sku, { price: Number(cur.price), listPrice: cur.list_price == null ? null : Number(cur.list_price) });
    stock.set(sku, !!cur.in_stock);
    n++;
  }
  return n;
}
