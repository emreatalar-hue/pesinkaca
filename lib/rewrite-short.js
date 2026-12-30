// Kaynak açıklaması çok kısa olan ürünler (çoğu tekne malzemesi, bilgisayar ve ağ ürünü) için özgün kısa metin: istem ve denetim.
// Emre'nin kararı, 2026-12-27: bütün ürünlerin açıklaması siteye uygun, özgün içerikle yazılır. Bilgi uydurulmasın diye model çıktısı
// yayından önce denetlenir: kaynakta olmayan sayı, yasak konu ya da eksik ölçü varsa metin kaydedilmez. Saf modül (testler kullanır).

/** Düz metni bundan kısa olan kaynak "kısa" sayılır. */
export const SHORT_MAX = 200;
export const SHORT_WORDS = { min: 12, max: 130 };

export const SHORT_SYSTEM = `Sen deneyimli bir Türkçe e-ticaret metin yazarısın. pesinkaca.com için, elinde çok az bilgi olan bir ürünün kısa ve özgün açıklamasını yazacaksın. Metni ürün sayfasında müşteri okur.
Kurallar:
- Yalnız verilen bilgiyi kullan (ürün adı, marka, kategori, özellikler, kaynak metin). Bunların dışında özellik, malzeme, ölçü, güç, uyumluluk, dayanıklılık, sertifika, kutu içeriği, menşe ya da kullanım yeri uydurma. "Kaliteli", "dayanıklı", "uzun ömürlü", "paslanmaz", "su geçirmez" gibi nitelikleri kaynakta yoksa yazma.
- Ürünün ne olduğunu ve türünün genel işlevini bir cümleyle anlatabilirsin (ör. fırdöndü misinanın dolanmasını azaltır, tutya metali korozyona karşı korur). Emin değilsen işlev yazma; anlamadığın kısaltmayı yorumlama, aynen yaz. Ürün bir parça, yedek ya da aksesuarsa (ör. batarya paketi, montaj kiti) onu asıl cihaz gibi anlatma.
- Verilen bütün ölçü, kod, uyumlu model ve değerleri rakam ve birimiyle aynen koru; hiçbirini atlama, yenisini ekleme. Harf harf bitişik yazılmış özellikleri ("Port Sayısı2 Port") düzgün ayır. EAN/barkod numarasını yazma.
- Kaynak cümleyi kopyalama; doğal ve yalın yaz. Reklam dili, ünlem, soru, boş övgü ve "bu ürün ... için tasarlanmıştır" kalıbını tekrar tekrar kullanma. Her üründe aynı cümle düzenini kurma.
- Bilgi yoksa kısa kes: 25-80 kelime yeterlidir. Doldurma cümle yazma.
- Müşteriye elindeki veriden söz etme: "kaynakta", "ürün adında", "belirtilmiştir", "belirtilen", "olarak yer alır", "grubunda yer alır", "kategorisinde yer alır" gibi ifadeler yasaktır. Kategori adını yazma; yalnız ürünün ne olduğunu anlamak için kullan. Bilgiyi doğrudan söyle.
- Anlamı belirsiz değeri cümlede yorumlama, yalnız listeye kaynaktaki adıyla yaz. Ürün adıyla kaynak metin çelişirse ürün adındaki değeri yaz, çelişen değeri hiç yazma. Malzeme anlamındaki "sarı" (pirinç) renk değildir; "sarı kontak" gibi ifadeleri aynen koru. "Altın uçlu" gibi ifadeyi "altın kaplı"ya çevirme.
- Bilgi eksikliğinden asla söz etme ("ayrıntılar paylaşılmamıştır", "satıcıdan öğrenin", "bu sayfada yer almaz" yazma). Yalnız ürün adı varsa adı ve türünün genel işlevini anlatan 1-2 cümle yaz, listeyi atla; yalnız marka biliniyorsa da liste yazma.
- Koda bitişik ekleri koru ("DVR-104G-K1(S)"). "sevenler için", "öne çıkar" gibi övgü kalıpları kullanma.
- "Hayır", "Yok", "-" değerli önemsiz özellikleri ve "Renk: renkli" gibi bilgi vermeyen satırları yazma. Özet, cümleler ve liste aynı bilgiyi üç kez tekrarlamasın: ölçüler çoğunlukla listede kalsın.
- Teknik bilgiler listesine yalnız gerçek değer koy; "Not", "Tür: ürünün adı" gibi boş satır ve ürün adındaki parantezli stok kodunu yazma.
- Fiyat, kargo, teslimat, stok, garanti süresi, kampanya, telefon, mağaza ya da site adı ve bağlantı yazma.
Çıktı biçimi (başka hiçbir şey yazma):
KISA: ürünü tek cümlede anlatan, en fazla 160 karakterlik özet (gövdedeki ilk cümlenin aynısı olmasın)
---
<p>1-3 cümlelik açıklama</p>, ardından özellik varsa <h2>Teknik bilgiler</h2><ul><li>Ad: değer</li></ul>. Yalnız p, h2, ul, li, strong etiketleri.

Örnek (bilgi: "Osculati Firar, plastik. Paslanmaz çelik flanşlı - Diş Ø 5/8"", "Hortum Çap: 16 mm"):
KISA: Paslanmaz çelik flanşlı, 5/8" dişli Osculati plastik firar.
---
<p>Osculati firar, teknedeki suyun gövdeden dışarı atıldığı çıkış noktasına takılır. Gövdesi plastik, dıştan görünen flanşı paslanmaz çeliktir; 16 mm hortumla kullanılır.</p>
<h2>Teknik bilgiler</h2><ul><li>Diş: Ø 5/8"</li><li>Hortum çapı: 16 mm</li><li>Flanş: paslanmaz çelik</li></ul>`;

const low = (s) => String(s || '').toLocaleLowerCase('tr-TR');
// 8+ haneli sayılar (EAN) sayılmaz; "7,5" ile "7.5", "6,3 x 32" ile "6,3x32", "2.600" ile "2600" aynıdır.
const nums = (s) =>
  (low(s).replace(/(\d)[.](?=\d{3}(?!\d))/g, '$1').replace(/(\d),(\d)/g, '$1.$2').match(/\d+(?:\.\d+)?/g) || [])
    .filter((n) => n.replace('.', '').length < 8)
    .map((n) => String(Number(n)));

// "Bilgi yok" diyen ya da boş övgü kalıbı olan ifadeler. Hem denetimde (JavaScript) hem yeniden sıraya almada (PostgreSQL) kullanılır:
// yalnız iki tarafta da aynı çalışan yalın desenler yazılır.
const NO_INFO = '(belirtil|bilin|paylaşıl|sunul|açıklan|eklen)(m[ae]z|m[iıuü]yor|m[ae]m|m[ae]d)|(bilgi|bilgisi|bilgiler|bilgileri) (verilm|bulunm|yok|eksik|sınırlı)|verilm(emi|emekte|iyor|ez)|(verisi|ayrıntılar|ayrıntıları|detaylar|detayları) (bulunm|yok)|belli değil|detaylı bilgi|bizi arayın|yer alm[ıa]|bulunmadığı|mevcut değil|satıcı|üretici(ye|den|nin site)|iletişime geç|bizimle iletişim|bize ulaş|danışın|bu (sayfa|açıklama)da|bu metinde|ayrıntılı bilgi|henüz|öne çıkar|öne çıkan|sevenler için';
// Tek satırı marka olan "Teknik bilgiler" / "Teknik özet" (dekamarine düzeni) listesi bilgi vermez: yazımda atılır (tidyShort).
const BRAND_ONLY = '<h2>Teknik (bilgiler|özet)</h2>\\s*<ul>\\s*<li>(<strong>)?Marka(</strong>)?:(</strong>)?[^<]{0,60}(</strong>)?</li>\\s*</ul>';
/** Daha önce yazılmış, bugünkü kurallara uymayan kısa metinler (PostgreSQL deseni): kaynak metne döner ve yeniden yazılır. */
export const REDO_PATTERN = `${NO_INFO}|${BRAND_ONLY}`;
/** Model çıktısından yalnız marka yazan özellik listesini atar. */
export const tidyShort = (html) => String(html).replace(new RegExp(BRAND_ONLY, 'gi'), '').trim();

// Müşteriye yazılmayan, modelin elindeki veriden söz eden ifadeler.
const META = new RegExp(`${NO_INFO}|kaynakta|kaynağa göre|ürün adında|belirtilmiş|belirtilen|(grubunda|kategorisinde|olarak) yer al`);
// Satış koşulu anlatan sözler. Ürün adında geçen sözcük ("Kargo filesi", "TL-SG108") yasak sayılmaz.
const BANNED = /https?:|www\.|\.com(?!\p{L})|₺|\d\s*tl(?![\p{L}-])|fiyat|kargo|teslimat|gönderim|kampanya|indirim|ücretsiz|(?<!\p{L})stok|hemen al|sipariş|garanti|değişim hakkı|(?<!\p{L})iade|whatsapp|telefonla|mağaza/gu;
// Kaynakta geçmiyorsa yazılamayan nitelikler (kök olarak aranır).
const CLAIMS = ['kalite', 'dayanıklı', 'uzun ömür', 'paslanmaz', 'su geçirmez', 'suya dayan', 'orijinal', 'orjinal', 'sertifika', 'yerli üretim', 'hafif', 'ekonomik', 'profesyonel', 'alüminyum', 'bronz', 'pirinç', 'krom', 'titanyum', 'galvaniz', 'karbon', 'seramik', 'altın kapl', 'gümüş', 'sağlam', 'darbe', 'dirençli', 'belgeli', 'onaylı', 'paslanmayan', 'su sızdırmaz', 'sessiz', 'güvenilir', 'yüksek performans', 'plastik', 'polietilen', 'naylon', 'silikon', 'uv', 'korozyona dayan', 'türkiye'];

// "SILIKON" / "silikon" gibi noktasız I yazımları aynı sayılır.
const fold = (s) => low(s).replace(/ı/g, 'i').replace(/i\u0307/g, 'i');

const UNIT = { volt: 'v', v: 'v', watt: 'w', w: 'w', kw: 'kw', amper: 'a', amp: 'a', a: 'a', ma: 'ma', ah: 'ah', mm: 'mm', cm: 'cm', m: 'm', mt: 'm', metre: 'm', kg: 'kg', g: 'g', gr: 'g', gram: 'g', l: 'l', lt: 'l', litre: 'l', ml: 'ml', gb: 'gb', tb: 'tb', mb: 'mb', mhz: 'mhz', ghz: 'ghz', hp: 'hp', bar: 'bar', inç: 'inç', '"': 'inç', '“': 'inç', '”': 'inç', '¨': 'inç', '%': '%', '°': '°' };
const UNIT_RE = '(?:volt|watt|amper|amp|metre|litre|gram|mhz|ghz|inç|kw|ma|ah|mm|cm|mt|kg|gr|lt|ml|gb|tb|mb|hp|bar|v|w|a|m|g|l)(?!\\p{L})|["“”¨°]';
/** Sayı → yanında geçen birimler. "12x11 cm" ve "10-30 V" gibi dizilerde birim bütün sayılara yayılır; birimsiz geçen sayı '' alır. */
export function unitMap(text) {
  const out = new Map();
  const t = low(text).replace(/(\d)[.](?=\d{3}(?!\d))/g, '$1').replace(/(\d),(\d)/g, '$1.$2');
  const re = new RegExp(`(\\d+(?:\\.\\d+)?(?:\\s{0,2}(?:x|×|\\*|-|–|~|/|\\.{2,3}|ila)\\s{0,2}\\d+(?:\\.\\d+)?){0,4})\\s{0,2}(${UNIT_RE})?`, 'gu');
  for (const m of t.matchAll(re)) for (const n of m[1].match(/\d+(?:\.\d+)?/g)) {
    const k = String(Number(n));
    if (!out.has(k)) out.set(k, new Set());
    out.get(k).add(m[2] ? UNIT[m[2]] || m[2] : '');
  }
  return out;
}

/** Modele verilen ürün bilgisi. */
export function shortPrompt({ name, brand, category, subcategory, specs = '', source = '' }) {
  return [
    `Ürün adı: ${name}`,
    brand ? `Marka: ${brand}` : '',
    category ? `Kategori: ${category}${subcategory ? ` > ${subcategory}` : ''}` : '',
    specs ? `Özellikler:\n${specs}` : '',
    `Kaynak metin: ${source || '(yok)'}`,
  ].filter(Boolean).join('\n');
}

/**
 * Model metnini denetler; sorun yoksa '' döner, varsa nedeni. facts: modele verilen bilginin tamamı (shortPrompt), source: kaynak metin +
 * özellikler (buradaki ölçülerin hepsi metinde ya da ürün adında bulunmalı), text: özet + gövde düz metni.
 */
export function shortProblem({ facts, source, name, text }) {
  const body = low(text);
  const known = fold(facts);
  const words = body.split(/\s+/).filter(Boolean).length;
  if (words < SHORT_WORDS.min || words > SHORT_WORDS.max + 40) return `uzunluk uygun değil (${words} kelime)`;
  const have = new Set(nums(facts));
  const extra = nums(text).find((n) => !have.has(n));
  if (extra !== undefined) return `kaynakta olmayan sayı: ${extra}`;
  const seen = new Set([...nums(text), ...nums(name)]);
  const src = String(source).replace(/garanti[^\n\d]{0,25}\d+/giu, '');
  // Adla çelişen değer (adda 3.40 GHz, kaynakta 5.4 GHz) yazılmayabilir: aynı birimde değer adda varsa eksik sayılmaz.
  const titleUnits = new Set([...unitMap(name).values()].flatMap((u) => [...u]).filter(Boolean));
  const srcUnits = unitMap(src);
  const lost = nums(src).find((n) => !seen.has(n) && ![...(srcUnits.get(n) || [])].some((u) => u && titleUnits.has(u)));
  if (lost !== undefined) return `eksik ölçü: ${lost}`;
  // Birim değişmesin ("12V/10W" → "12 W"): kaynakta hep birimle geçen sayı başka birimle yazılamaz.
  const from = unitMap(facts);
  for (const [n, units] of unitMap(text)) {
    const allowed = from.get(n);
    if (!allowed || allowed.has('')) continue;
    const wrong = [...units].find((u) => u && !allowed.has(u));
    if (wrong) return `birim uyuşmuyor: ${n} ${wrong}`;
  }
  // Addaki "5000/4200 MB/s" gibi hız çifti kaynaktaki süzgeç aralığıyla değiştirilmesin.
  const pair = nums((low(name).match(/\d+\s*\/\s*\d+(?=\s*(?:mb|mhz|gb))/) || [''])[0]).find((n) => !nums(text).includes(n));
  if (pair) return `addaki hız eksik: ${pair}`;
  const title = low(name);
  const ban = (body.match(BANNED) || []).find((w) => !title.includes(w));
  if (ban) return `yasak ifade: ${ban}`;
  const meta = body.match(META);
  if (meta) return `yapay ifade: ${meta[0]}`;
  const foldBody = fold(text);
  const claim = CLAIMS.find((c) => new RegExp(`(^|[^\\p{L}])${fold(c)}`, 'u').test(foldBody) && !known.includes(fold(c)));
  if (claim) return `kaynakta olmayan nitelik: ${claim}`;
  return '';
}
