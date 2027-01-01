// Hesaplama araçları: hangi ürün hangi araca uyar ve ürün adı / açıklamasından teknik değerlerin okunması (saf modül).
// Kural: bir değer açıkça ve tek anlamlı okunamıyorsa null döner; araç o ürün için sayı göstermez (yanlış sayı göstermektense
// hiç göstermemek). Testler: test/araclar.test.mjs.

/** Küçük harf, Türkçe harfler ve aksanlar sadeleşir; m³ → m3; boşluklar teke iner. Rakam, nokta, virgül, tire, bölü korunur. */
export function sade(s) {
  return String(s || '')
    .replace(/<\/?(?:li|p|br|tr|td|th|div|h\d|ul|ol|dt|dd|table|section)\b[^>]*>/gi, ' ; ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/³/g, '3')
    .replace(/[″“”¨]/g, '"')
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'i')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Metindeki sayı: "2,8" "12.5" → ondalık; "1.500" (üçlü grup) → binlik. */
export function metinSayi(t) {
  const s = String(t);
  if (/^\d{1,3}(\.\d{3})+$/.test(s)) return Number(s.replace(/\./g, ''));
  return Number(s.replace(',', '.'));
}
const N = String.raw`(\d+(?:[.,]\d+)?)`;

/** Değerlerin hepsi birbirine %tol yakınsa ilki; ayrı ayrı değerler varsa (belirsiz) ya da hiç yoksa null. */
export function tekDeger(vals, tol = 0.03) {
  const v = vals.filter((x) => Number.isFinite(x) && x > 0);
  if (!v.length) return null;
  return v.every((x) => Math.abs(x - v[0]) <= tol * v[0]) ? v[0] : null;
}
const all = (re, t, fn) => [...t.matchAll(re)].map(fn);
const inRange = (lo, hi) => (x) => (x >= lo && x <= hi ? x : NaN);

// ---------------------------------------------------------------------------------------------------------------------------
// Ürün → araç eşlemesi
// ---------------------------------------------------------------------------------------------------------------------------

/** Aracın baktığı kategoriler: [grup, alt kategori ('' = tüm alt kategoriler)]. toolFor bu kapsamın dışına çıkmaz. */
export const TOOL_SCOPES = Object.freeze({
  su: [['guc-urunleri', 'su-motoru'], ['tarim', 'su-motoru'], ['bahce', 'pompa'], ['tekne-tatli-su', 'hidrofor'], ['tekne-tatli-su', 'pompa'], ['tekne-tatli-su', 'plastik-su-tanklari']],
  jen: [['guc-urunleri', 'benzinli-jenerator'], ['guc-urunleri', 'dizel-jenerator'], ['guc-urunleri', 'jenerator'], ['tekne-jenerator', '']],
  fidan: [['ot-toprak', 'toprak-burgu'], ['tarim', 'toprak-burgu'], ['yapi-market', 'toprak-burgu']],
  ilac: [['ilaclama', ''], ['tarim', 'ilaclama']],
  hasat: [['hasat', 'zeytin-hasat'], ['hasat', 'silkeleme'], ['tarim', 'hasat']],
});
const inScope = (key, g, sub) => TOOL_SCOPES[key].some(([a, b]) => a === g && (!b || b === sub));
// Yedek parça ve aksesuar sözcükleri: bu ürünlerde araç gösterilmez.
const PART = /\b(yedek|parca(si|lari)?|contas?i?|karburator(u|leri)?|carki?|kapa(k|gi)|flans?|flanc|baglanti|rakor|kaplin|tamir|seti? parca|avr|bobin|piston|segman|filtre(si)?|ipi|marsi?\b|kablo(su)?|tekerlek|etiket|tanki|yakit deposu)\b/;

/**
 * Pompa türü (addan): 'hidrofor' (basınçlı su / tatlı su pompası), 'dalgic' (dalgıç pompa), 'yuzey' (su motoru, motopomp) ya da null.
 */
export function pumpKind(name) {
  const n = sade(name);
  if (/hidrofor|basincli su (?:sistemi|pompasi|seti)|tatli su pompasi/.test(n)) return 'hidrofor';
  // Karavan/tekne tankına konan 12–24 V küçük dalgıç pompalar derin kuyu pompası değildir: musluğa su veren hidrofor gibi hesaplanır.
  if (/dalgic/.test(n) && /karavan|tank ici|tanka|\b(?:12|24) ?(?:v|volt)\b|\d+ ?gph\b/.test(n)) return 'hidrofor';
  if (/dalgic/.test(n)) return 'dalgic';
  if (/su motoru|su pompasi|motopomp|kirli su|camur su|pis su/.test(n)) return 'yuzey';
  return null;
}
// Pompa aksesuarı ve parçası: basınç anahtarı/otomatiği, genleşme/akümülatör tankı tek başına, dalgıç başlığı, anahtarlık ...
const PUMP_ACC = /switch|otomatig|basinc anahtar|genlesme tank|akumulator tank|^(?!.*hidrofor).*membran|membrani\b|\bbaslig|anahtarlik|\bkit\b|montaj/;
// Jeneratör aksesuarı ve parçası (tekne jeneratörlerinde çok: montaj tabanı, kumanda paneli, PTO kiti, yakıt kiti, aksesuar).
const GEN_ACC = /jenerator tip|^(?!.*jenerator).*alternator|\balternator(u|leri)\b|\bats\b|transfer|pano|montaj|kumanda paneli|aksesuar|\bpto\b|\bkiti?\b|tabani/;
// Adlardaki kesme işareti atılır: "AVR'li Jeneratör" parça sayılmaz ("avrli"), "AVR" tek başına sayılır.
const partOf = (n) => PART.test(n.replace(/['’]/g, ''));

/** Ürünün aracı: 'su' | 'jen' | 'fidan' | 'ilac' | 'hasat' | null. p: { group_slug|group, subgroup, name }. */
export function toolFor(p) {
  if (!p) return null;
  const g = p.group_slug || p.group || '';
  const sub = p.subgroup || '';
  const n = sade(p.name);
  if (!n) return null;
  if (inScope('su', g, sub)) {
    // Sintine pompaları (yalnız açık debi verilir) ve DC/solar pompalar (güç güneşe göre değişir) araca alınmaz; tekne tatlı su
    // grubunda yalnız hidrofor ve dalgıç pompalar.
    const kind = pumpKind(n);
    if (kind && !(g === 'tekne-tatli-su' && kind === 'yuzey') && !/sintine|\bdc\b|solar|pompa surucu/.test(n) && !PUMP_ACC.test(n) && !partOf(n)) return 'su';
  }
  if (inScope('jen', g, sub) && /jenerator|\bkva\b/.test(n) && !GEN_ACC.test(n) && !partOf(n)) return 'jen';
  if (inScope('fidan', g, sub) && /burgu|helezon/.test(n) && !/sondaj/.test(n)) return 'fidan';
  if (inScope('ilac', g, sub) && /ilaclama|pulverizator|atomizor|elektrojet|micronizer|herbi|ulv/.test(n) && !/tuzak|sensor|tasima arabasi|hava filtresi/.test(n)) return 'ilac';
  if (inScope('hasat', g, sub)) {
    if (/hasat makin|silk|tarakli|hasat seti/.test(n) && !/yaygi|\bfile\b|kirpi|yedek|parca|kanca lastigi|uzatma borusu/.test(n)) return 'hasat';
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Değer okuyucular. p: { name, description_html (ya da d), attrs }.
// ---------------------------------------------------------------------------------------------------------------------------

const attrText = (attrs) => (attrs && typeof attrs === 'object' ? Object.entries(attrs).map(([k, v]) => `${k}: ${[].concat(v).join(', ')}`).join('. ') : '');
const textOf = (p) => sade(`${attrText(p.attrs)}. ${p.description_html ?? p.d ?? ''}`);

/** Su motoru: { q: en yüksek debi m³/saat, h: en yüksek basma m, e: emiş derinliği m | null, inc: ağız çapı inç | null } ya da null. */
export function pumpSpecs(p) {
  const name = sade(p.name);
  const t = `${name} . ${textOf(p)}`;
  const rq = inRange(0.5, 200);
  const flow = [
    ...all(new RegExp(String.raw`(?:debi(?:si)?|kapasite(?:si)?)\s*(?:\(m3\/(?:saat|h)\))?\s*:?\s*(?:saatte\s*)?(?:en (?:fazla|cok|yuksek)\s*|maksimum\s*|max\.?\s*|yaklasik\s*)?${N}\s*(?:m3|ton)\b`, 'g'), t, (m) => rq(metinSayi(m[1]))),
    ...all(new RegExp(String.raw`saatte\s*(?:en (?:fazla|cok)\s*|yaklasik\s*)?${N}\s*(?:m3|ton)\b`, 'g'), t, (m) => rq(metinSayi(m[1]))),
    ...all(new RegExp(String.raw`${N}\s*(?:m3|ton)\s*\/\s*(?:saat|sa|h|s)\b`, 'g'), t, (m) => rq(metinSayi(m[1]))),
  ];
  let q = tekDeger(flow);
  if (q === null && !flow.some(Number.isFinite)) {
    // Yalnız dakikada litre yazıyorsa: L/dk × 0,06 = m³/saat.
    const lpm = [
      // GPH (ABD galonu/saat, küçük tekne ve karavan pompaları): × 3,785 L/saat ÷ 60.
      ...all(new RegExp(String.raw`${N}\s*gph\b`, 'g'), t, (m) => (metinSayi(m[1]) * 3.785) / 60),
      ...all(new RegExp(String.raw`dakikada\s*(?:yaklasik\s*)?${N}\s*(?:litre|lt|l)\b`, 'g'), t, (m) => metinSayi(m[1])),
      ...all(new RegExp(String.raw`${N}\s*(?:litre|lt|l)\s*\/\s*(?:dk|dakika|min)\b`, 'g'), t, (m) => metinSayi(m[1])),
    ].map((x) => rq(x * 0.06));
    q = tekDeger(lpm);
  }
  const rh = inRange(3, 250);
  const heads = [
    ...all(new RegExp(String.raw`basma (?:yuksekligi|yuku)\s*(?:\(m\))?\s*:?\s*(?:en (?:fazla|cok|yuksek)\s*|maksimum\s*|max\.?\s*)?${N}\s*(?:m|metre|mt)\b`, 'g'), t, (m) => rh(metinSayi(m[1]))),
    ...all(new RegExp(String.raw`basma (?:yuksekligi|yuku)\s*\(m\)\s*:?\s*${N}(?![\d.,]|\s*(?:mm|cm|bar|m3|ton|lt|litre|kg))`, 'g'), t, (m) => rh(metinSayi(m[1]))),
    // "110 metre basma yüksekliği"; önündeki etiketin değeri sayılmaz ("emme derinliği: 7 metre basma yüksekliği: 32 metre").
    ...all(new RegExp(String.raw`(?<![\d.,])(?<!(?:derinligi|yuksekligi|mesafesi|yuku)\s*:?\s*(?:en (?:fazla|cok)\s*|maksimum\s*)?)${N}\s*(?:m|metre|mt)\s*(?:\(yaklasik [^)]*\)\s*)?(?:maksimum\s*|en yuksek\s*)?basma (?:yuksekligi|yuku)`, 'g'), t, (m) => rh(metinSayi(m[1]))),
    // Adda basma yüksekliği: "... Su Motoru 165 mt", "60 mt-90 Ton/saat".
    ...all(new RegExp(String.raw`(?:^|\s)${N}\s*(?:mt|m)\b(?!\s*(?:\/|x))`, 'g'), name, (m) => rh(metinSayi(m[1]))),
  ];
  const h = tekDeger(heads);
  const re = inRange(1, 9);
  const suc = [
    ...all(new RegExp(String.raw`(?:emme|emis) (?:derinligi|yuksekligi|mesafesi)\s*(?:\(m\))?\s*:?\s*(?:en (?:fazla|cok)\s*|maksimum\s*|max\.?\s*)?${N}\s*(?:m|metre|mt)?\b`, 'g'), t, (m) => re(metinSayi(m[1]))),
    ...all(new RegExp(String.raw`(?:en (?:fazla|cok)\s*)?${N}\s*(?:m|metre)\s*(?:derinlikten|emis derinligi|emme derinligi)`, 'g'), t, (m) => re(metinSayi(m[1]))),
  ];
  const e = tekDeger(suc, 0.001);
  // Giriş/çıkış ağzı (inç): adda "2''", "3 inç", "2 parmak", "1.5 parmak", "3x3".
  const inc = tekDeger(all(/(?:^|\s)(1[.,]5|[1-4])\s*(?:''|"|'|inc|parmak)(?![a-z])|(?:^|\s)([1-4])x\2\b/g, name, (m) => metinSayi(m[1] || m[2])), 0.001);
  if (!q || !h) return null;
  return { q, h, e, inc };
}

/**
 * Hidrofor: { tip: 'hidrofor', lpm: en yüksek akış L/dk, bar: kapanma / en yüksek basınç bar | null, prime: kendinden emiş m | null }
 * ya da null (akış okunamazsa). psi ÷ 14,5 = bar; GPH × 3,785 ÷ 60 = L/dk.
 */
export function hydSpecs(p) {
  const name = sade(p.name);
  const t = `${name} . ${textOf(p)}`;
  const rl = inRange(1, 200);
  const lpm = [
    ...all(new RegExp(String.raw`${N}\s*(?:l|lt|litre)\s*\/\s*(?:dk|dak|dakika|min)\b\.?`, 'g'), t, (m) => rl(metinSayi(m[1]))),
    ...all(new RegExp(String.raw`dakikada\s*(?:yaklasik\s*)?(?:\d+(?:[.,]\d+)?\s*(?:litreye|litre)?\s*(?:ile|-)\s*)?${N}\s*(?:litre|lt|l)`, 'g'), t, (m) => rl(metinSayi(m[1]))),
    ...all(new RegExp(String.raw`(?:kapasite|debi|akis(?: hizi)?)\s*(?:\((?:l|lt)\s*\/\s*(?:dk|dakika)\))\s*:?\s*${N}`, 'g'), t, (m) => rl(metinSayi(m[1]))),
    ...all(new RegExp(String.raw`${N}\s*gph\b`, 'g'), t, (m) => rl((metinSayi(m[1]) * 3.785) / 60)),
    // GPM / "GL/Dakika" (ABD galonu/dakika) × 3,785
    ...all(new RegExp(String.raw`${N}\s*(?:gpm|gl\s*\/\s*(?:dk|dakika)|galon\s*\/\s*(?:dk|dakika))\b`, 'g'), t, (m) => rl(metinSayi(m[1]) * 3.785)),
  ];
  // Aralık ya da farklı model değerleri varsa en yüksek akış değil, tek değer aranır.
  const q = tekDeger(lpm, 0.04);
  const bar = (v, u) => (u === 'psi' ? v / 14.5 : v);
  const rb = inRange(0.3, 12);
  // Aralıkta ("15-25 psi", "1,4-2,8 bar") üst değer alınır: kapanma basıncıdır.
  const P = String.raw`(?:\d+(?:[.,]\d+)?\s*[-–]\s*)?${N}\s*(bar|psi)\b`;
  // Kapanma (devreden çıkma) basıncı önce; yoksa en yüksek basınç.
  const off = [
    ...all(new RegExp(String.raw`${P}'?\w*\s*(?:\(\s*${N}\s*(?:bar|psi)\s*\)\s*)?(?:[a-z']+\s+){0,2}devreden cik`, 'g'), t, (m) => rb(bar(metinSayi(m[1]), m[2]))),
    ...all(new RegExp(String.raw`(?:kapanma|kapatma|devreden cikma|kesme|cut-?off)\s*(?:basinci)?\s*:?\s*${P}`, 'g'), t, (m) => rb(bar(metinSayi(m[1]), m[2]))),
    // "Basınç anahtarı 15-25 psi": aralığın üstü kapanma basıncıdır.
    ...all(new RegExp(String.raw`basinc (?:anahtari|salteri|switch\w*)\s*:?\s*(?:\d+(?:[.,]\d+)?\s*[-–]\s*)${N}\s*(bar|psi)\b`, 'g'), t, (m) => rb(bar(metinSayi(m[1]), m[2]))),
  ];
  const max = [
    ...all(new RegExp(String.raw`(?:maksimum|max\.?|en yuksek|azami)\s*(?:calisma\s*)?(?:basinc(?:i)?)?\s*:?\s*${P}`, 'g'), t, (m) => rb(bar(metinSayi(m[1]), m[2]))),
    ...all(new RegExp(String.raw`basinc(?:i)?\s*:?\s*${P}`, 'g'), t, (m) => rb(bar(metinSayi(m[1]), m[2]))),
    // "45 psi max", "Bar: 0,5-1,1" (aralığın üstü)
    ...all(new RegExp(String.raw`${P}\s*(?:max|maks)\b`, 'g'), t, (m) => rb(bar(metinSayi(m[1]), m[2]))),
    ...all(new RegExp(String.raw`(?:^|[\s;.(])(bar|psi)\s*:\s*(?:\d+(?:[.,]\d+)?\s*[-–]\s*)?${N}`, 'g'), t, (m) => rb(bar(metinSayi(m[2]), m[1]))),
    // "Basınç (bar): 2.1", "Maks. basınç (psi): 45"
    ...all(new RegExp(String.raw`basinc\w*\s*\((bar|psi)\)\s*:?\s*(?:\d+(?:[.,]\d+)?\s*[-–]\s*)?${N}`, 'g'), t, (m) => rb(bar(metinSayi(m[2]), m[1]))),
  ];
  const b = off.some(Number.isFinite) ? tekDeger(off, 0.06) : tekDeger(max, 0.06);
  const rp = inRange(0.3, 9);
  const prime = tekDeger([
    // Aralıkta ("2-3 m'ye kadar") küçük değer alınır.
    ...all(new RegExp(String.raw`(?:kendinden emis\w*|emis yapabilir)[^.;]{0,40}?(?<![\d.,])(?:${N}\s*-\s*)?${N}\s*(m|metre|cm)(?:'?y?e)?\b`, 'g'), t, (m) => rp(metinSayi(m[1] || m[2]) / (m[3] === 'cm' ? 100 : 1))),
    ...all(new RegExp(String.raw`(?<![\d.,])(?:${N}\s*-\s*)?${N}\s*(m|metre|cm)\s*(?:'?y?e kadar|yuksekli\w* kadar)\s*(?:kendinden\s*)?emis`, 'g'), t, (m) => rp(metinSayi(m[1] || m[2]) / (m[3] === 'cm' ? 100 : 1))),
    ...all(new RegExp(String.raw`${N}\s*(m|metre|cm)\s*asagidan`, 'g'), t, (m) => rp(metinSayi(m[1]) / (m[2] === 'cm' ? 100 : 1))),
  ], 0.001);
  if (!q) return null;
  // Diyaframlı (hacimsel) pompa: 12/24 V, tekne/karavan tatlı su grubu ya da "diyafram" yazan; diğerleri (220/380 V) santrifüj.
  const dc = /\b(?:12|24) ?(?:v|volt|vdc)\b|diyafram|karavan/.test(t) || p.group_slug === 'tekne-tatli-su' || p.group === 'tekne-tatli-su';
  return { tip: 'hidrofor', lpm: q, bar: b, prime, dc };
}

/** Jeneratör: { s: sürekli güç kVA | null, max: en yüksek güç kVA | null, t: 1 | 3 | null, y: 'Benzinli' | 'Dizel' | null, dual? (hem trifaze hem monofaze çıkış) }. */
export function genSpecs(p) {
  const name = sade(p.name);
  const t = textOf(p);
  const rs = inRange(0.3, 2000);
  const cont = (unit) => all(new RegExp(String.raw`(?:surekli|nominal|\banma\b)(?:[^0-9;:.]|\.(?!\d)){0,40}?[:\s]\s*${N}\s*${unit}\b`, 'g'), t, (m) => rs(metinSayi(m[1])));
  // kVA (0,8 güç katsayısı) önce; yalnız kW yazıyorsa güvenli tarafta kalmak için kW değeri kVA sayılır.
  // Özellik tablosunda "Güç" / "Çıkış gücü" (en yüksek / pik değil) satırları da sürekli güç sayılır (tekne jeneratörleri).
  const attrPow = (unit) => Object.entries(p.attrs && typeof p.attrs === 'object' ? p.attrs : {})
    .filter(([k]) => /guc|power|cikis/.test(sade(k)) && !/maks|max|pik|tepe|en yuksek/.test(sade(k)))
    .flatMap(([, v]) => [].concat(v).map((x) => sade(x).match(new RegExp(String.raw`^${N}\s*${unit}\b`))).filter(Boolean).map((m) => rs(metinSayi(m[1]))));
  const kvaList = [...cont('kva'), ...attrPow('kva')];
  const s = kvaList.some(Number.isFinite) ? tekDeger(kvaList) : tekDeger([...cont('kw'), ...attrPow('kw')]);
  const maxList = [
    ...all(new RegExp(String.raw`(?:^|\s)${N}\s*kva\b`, 'g'), name, (m) => rs(metinSayi(m[1]))),
    ...all(new RegExp(String.raw`(?:maksimum|en yuksek|max\.?)(?:[^0-9;:.]|\.(?!\d)){0,40}?[:\s]\s*${N}\s*kva\b`, 'g'), t, (m) => rs(metinSayi(m[1]))),
  ];
  const max = tekDeger(maxList);
  const faz = (x) => (/trifaze|3 faz|uc faz/.test(x) ? 3 : /monofaze|tek faz/.test(x) ? 1 : null);
  let ph = faz(name);
  if (!ph) {
    const tri = /trifaze|3 fazli|uc fazli/.test(t);
    const mono = /monofaze|tek fazli/.test(t);
    ph = tri && !mono ? 3 : mono && !tri ? 1 : null;
  }
  const dual = /trifaze ve monofaze|monofaze ve trifaze|mono ?\/ ?tri|tri ?\/ ?mono/.test(name);
  if (dual) ph = 3;
  const fuel = (x) => (/dizel/.test(x) ? 'Dizel' : /benzin/.test(x) ? 'Benzinli' : null);
  const y = fuel(name) || (/dizel/.test(t) !== /benzin/.test(t) ? fuel(t) : null);
  return { s, max, t: ph, y, ...(dual ? { dual } : {}) };
}

/** Toprak burgu: { c: burgu çapları mm, g: HP | null, cift, makine } (makine: motorlu burgu makinesi mi; uç, el aleti değil). */
export function augerSpecs(p) {
  const name = sade(p.name);
  let n = name
    .replace(new RegExp(String.raw`\+\s*${N}\s*(?:cm|mm)\s*uzatma`, 'g'), ' ')
    .replace(new RegExp(String.raw`x\s*${N}\s*(?:cm|mm)\b`, 'g'), ' ')
    .replace(new RegExp(String.raw`boy\s*${N}\s*(?:mt|m|cm)\b`, 'g'), ' ');
  const rc = inRange(50, 600);
  const c = new Set();
  for (const m of n.matchAll(/(\d+(?:\s*(?:-|,|ve)\s*\d+)*)\s*mm\b/g)) m[1].split(/\s*(?:-|,|ve)\s*/).map(Number).map(rc).filter(Number.isFinite).forEach((x) => c.add(x));
  for (const m of n.matchAll(/(\d+(?:\s*(?:-|,|ve)\s*\d+)*)\s*cm\b/g)) m[1].split(/\s*(?:-|,|ve)\s*/).map((x) => Number(x) * 10).map(rc).filter(Number.isFinite).forEach((x) => c.add(x));
  const hp = tekDeger(all(new RegExp(String.raw`${N}\s*hp\b`, 'g'), name, (m) => metinSayi(m[1])));
  const makine = /makin/.test(name) && !/\bucu\b|makin(?:esi|asi) motoru|burgusu|aleti/.test(name);
  return { c: [...c].sort((a, b) => a - b), g: hp, cift: /cift (?:helezon|sarmal)/.test(name), makine };
}

/**
 * İlaçlama makinesi: { cls, depo } — cls: 'ak' akülü, 'mo' motorlu/elektrikli, 'el' mekanik (kollu), 'ta' traktöre takılan ağaç
 * ilaçlama (jet başlık, asılır tip), 'to' traktöre bağlanan ot/tarla ilaçlama, 'ot' elde taşınan ot ilaçlama, null diğer
 * (tabanca, motor, pompa ...). depo: adda yazan depo hacmi (litre) | null.
 */
export function sprayerSpecs(p) {
  const n = sade(p.name);
  const vols = all(new RegExp(String.raw`${N}\s*(?:litre|lt|l)\b`, 'g'), n, (m) => inRange(1, 3000)(metinSayi(m[1])));
  const depo = tekDeger(vols, 0.001);
  let cls = null;
  // Tabanca, hortum, yalnız motor/pompa (depo yok: GP-D22, GP-768, 768E) ve toz/kükürt makineleri öneriye girmez.
  if (/tabanca|hortumu?$|\bmotoru\b(?!.*makin)|diyafram/.test(n) && !/makin|\bset/.test(n)) cls = null;
  else if (/\btoz\b|kukurt/.test(n)) cls = null;
  // Deposuz pompa (akülü 12 V taşınabilir pompalar dahil): öneriye girmez; sırt ve mekanik pompaların deposu vardır.
  else if (/pompasi\b/.test(n) && !depo && !/sirt|mekanik|kollu|askili/.test(n)) cls = null;
  // ULV/sisleme yalnız "ot ilaçlama" yazıyorsa ot makinesidir; dezenfektan/sisleme makinesi önerilmez.
  else if (/\bulv\b|sisleme|dezenfekt/.test(n) && !/ot ilaclama|herbi/.test(n)) cls = null;
  else if (/\bspd|\bnano|tarla modeli|ot ilaclama aparati|herbisit ilaclama aparati/.test(n)) cls = 'to';
  else if (/elektrojet|asilir tip|\bjet\b/.test(n)) cls = 'ta';
  else if (/micronizer|herbi\b|\bcda\b|ot ilaclama/.test(n)) cls = 'ot';
  else if (/akulu|sarjli|lityum|\d+ ?v\b/.test(n)) cls = 'ak';
  else if (/mekanik|kollu|askili tip/.test(n)) cls = 'el';
  else if (/benzinli|motorlu|elektrikli|makarali|seyyar|atomizor|zamanli|pulverizator/.test(n) && /makin|\bset|pompa/.test(n)) cls = 'mo';
  return { cls, depo };
}

/**
 * Hasat makinesi: { ks: saatlik kapasite kg | null, kg: 8 saatlik günlük kapasite kg | null, a: akülü mü }. Aralık verilmişse
 * (saatte 130–200 kg) ortası alınır; farklı değerler yazıyorsa null.
 */
export function harvestSpecs(p) {
  const name = sade(p.name);
  const t = `${name} . ${textOf(p)}`;
  const mid = (a, b) => (b ? (metinSayi(a) + metinSayi(b)) / 2 : metinSayi(a));
  const R = String.raw`${N}(?:\s*(?:-|–|ile|ila)\s*${N})?`;
  const hourly = [
    ...all(new RegExp(String.raw`saatte\s*(?:ortalama\s*|yaklasik\s*|en (?:fazla|cok)\s*)?${R}\s*kg`, 'g'), t, (m) => inRange(10, 2000)(mid(m[1], m[2]))),
    ...all(new RegExp(String.raw`${R}\s*kg\s*\/\s*(?:saat|sa|h)\b`, 'g'), t, (m) => inRange(10, 2000)(mid(m[1], m[2]))),
  ];
  const daily = all(new RegExp(String.raw`gunde\s*(?:ortalama\s*|yaklasik\s*)?${R}\s*(ton|kg)\b`, 'g'), t, (m) => inRange(100, 20000)(mid(m[1], m[2]) * (m[3] === 'ton' ? 1000 : 1)));
  const ks = tekDeger(hourly, 0.001);
  const kg = ks ? null : tekDeger(daily, 0.001);
  return { ks, kg, a: /aku|batarya|sarjli|lityum|\d+ ?(?:v|volt)\b/.test(name) };
}

/** Ürünün aracına göre değerleri (yoksa null). */
export function specsFor(tool, p) {
  if (tool === 'su') {
    const tip = pumpKind(p.name) || 'yuzey';
    if (tip === 'hidrofor') return hydSpecs(p);
    const s = pumpSpecs(p);
    return s ? { ...s, tip } : null;
  }
  if (tool === 'jen') return genSpecs(p);
  if (tool === 'fidan') return augerSpecs(p);
  if (tool === 'ilac') return sprayerSpecs(p);
  if (tool === 'hasat') return harvestSpecs(p);
  return null;
}

/** Öneri listesine girebilir mi (gerekli değerler okunmuş mu). */
export function suggestable(tool, s) {
  if (!s) return false;
  if (tool === 'su') return s.tip === 'hidrofor' ? s.lpm > 0 && s.bar > 0 : s.q > 0 && s.h > 0;
  if (tool === 'jen') return s.s > 0 && (s.t === 1 || s.t === 3);
  if (tool === 'fidan') return s.makine && s.c.length > 0;
  if (tool === 'ilac') return Boolean(s.cls);
  if (tool === 'hasat') return Boolean(s.ks || s.kg);
  return false;
}
