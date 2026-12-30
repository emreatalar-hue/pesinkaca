// Kaynak açıklaması çok kısa olan ürünler (çoğu tekne malzemesi, bilgisayar ve ağ ürünü) için özgün kısa metin: istem ve denetim.
// Emre'nin kararı, 2026-12-27: bütün ürünlerin açıklaması siteye uygun, özgün içerikle yazılır. Bilgi uydurulmasın diye model çıktısı
// yayından önce denetlenir: kaynakta olmayan sayı, yasak konu ya da eksik ölçü varsa metin kaydedilmez. Saf modül (testler kullanır).

/** Düz metni (HTML etiketleri atılmış) bundan kısa olan kaynak "kısa" sayılır (lib/sync/run.js holdNew ile aynı ölçü). */
export const SHORT_MAX = 200;
// Zenginleştirilmiş kısa metin (Emre'nin onayı, 2026-12-30): 2-3 kısa paragraf (~350-700 karakter) + teknik bilgiler listesi.
export const SHORT_WORDS = { min: 12, max: 170 };
/** Gövdedeki paragrafların (p) düz metin uzunluğu sınırları: altı "paragraf yok/çok kısa", üstü "uzun" sayılır. */
export const PROSE = { min: 120, max: 1100 };
/** Düzyazı açıklaması bundan kısa olan, daha önce yazılmış kısa metinler bir kez zenginleştirilir (lib/rewrite.js). */
export const ENRICH_PROSE_MAX = 250;

export const SHORT_SYSTEM = `Sen deneyimli bir Türkçe e-ticaret metin yazarısın. pesinkaca.com için, elinde az bilgi olan bir ürünün özgün açıklamasını yazacaksın. Metni ürün sayfasında müşteri okur.
Kurallar:
- Ürüne özgü bilgi olarak yalnız verilen bilgiyi kullan (ürün adı, marka, kategori, özellikler, kaynak metin). Bunların dışında ölçü, kapasite, güç, malzeme, renk, uyumlu model, dayanıklılık, sertifika, standart, kutu içeriği, garanti, menşe ya da üretim yeri uydurma; verilen bilgide olmayan hiçbir sayı ve birim yazma. "Kaliteli", "dayanıklı", "uzun ömürlü", "paslanmaz", "su geçirmez" gibi nitelikleri verilen bilgide yoksa yazma; malzemeden nitelik çıkarma.
- Ürünün ne olduğunu, bu tür ürünlerin genel olarak ne işe yaradığını, nerede ve nasıl kullanıldığını, seçerken ve kullanırken nelere dikkat edilmesi gerektiğini genel ifadelerle anlatabilirsin (ör. fırdöndü misinanın dolanmasını azaltır; seçerken takılacağı yerin ölçüsüne ve bağlantı biçimine bakılır). Bu genel bilgiyi ürünün kendi özelliği gibi sunma ve ona yeni bir değer ya da yetenek yükleme. Türün işlevinden emin değilsen o kısmı yazma; anlamadığın kısaltmayı yorumlama, aynen yaz. Ürün bir parça, yedek ya da aksesuarsa (ör. batarya paketi, montaj kiti) onu asıl cihaz gibi anlatma.
- Dikkat edilecekler kısmında yalnız genel ve doğru öneriler ver (ölçüyü ve bağlantıyı mevcut donanımla karşılaştırmak, montajı ve kullanımı talimatına uygun yapmak gibi). Belirli bir değer, standart, uyumluluk ya da sonuç vaat etme. Ürünün markası dışında marka ya da model adı yazma.
- Verilen bütün ölçü, kod, uyumlu model ve değerleri rakam ve birimiyle aynen koru; hiçbirini atlama, yenisini ekleme. Harf harf bitişik yazılmış özellikleri ("Port Sayısı2 Port") düzgün ayır. EAN/barkod numarasını yazma.
- Kaynak cümleyi kopyalama; doğal, yalın ve sade yaz. Reklam dili, ünlem, soru, abartı ve üstünlük sözleri ("en iyi", "mükemmel", "ideal", "kusursuz", "benzersiz") kullanma; "bu ürün ... için tasarlanmıştır" kalıbını tekrarlama. Her üründe aynı cümle düzenini kurma; doldurma cümle yazma.
- Uzunluk: 2-3 kısa paragraf, toplam 350-700 karakter açıklama; ardından özellik varsa teknik bilgiler listesi. Bilgi çok azsa iki kısa paragraf yeterlidir.
- Müşteriye elindeki veriden söz etme: "kaynakta", "ürün adında", "belirtilmiştir", "belirtilen", "olarak yer alır", "grubunda yer alır", "kategorisinde yer alır" gibi ifadeler yasaktır. Kategori adını yazma; yalnız ürünün ne olduğunu anlamak için kullan. Bilgiyi doğrudan söyle.
- Anlamı belirsiz değeri cümlede yorumlama, yalnız listeye kaynaktaki adıyla yaz. Ürün adıyla kaynak metin çelişirse (ör. kaynak aynı ürünün başka boylarını da sayıyorsa) ürün adındaki değeri yaz, çelişen değeri hiç yazma. Malzeme anlamındaki "sarı" (pirinç) renk değildir; "sarı kontak" gibi ifadeleri aynen koru. "Altın uçlu" gibi ifadeyi "altın kaplı"ya çevirme.
- Bilgi eksikliğinden asla söz etme ("ayrıntılar paylaşılmamıştır", "satıcıdan öğrenin", "bu sayfada yer almaz" yazma). Yalnız ürün adı ya da yalnız marka biliniyorsa listeyi atla.
- Koda bitişik ekleri koru ("DVR-104G-K1(S)"). "sevenler için", "öne çıkar" gibi övgü kalıpları kullanma.
- "Hayır", "Yok", "-" değerli önemsiz özellikleri ve "Renk: renkli" gibi bilgi vermeyen satırları yazma. Özet, paragraflar ve liste aynı bilgiyi üç kez tekrarlamasın: ölçüler çoğunlukla listede kalsın.
- Teknik bilgiler listesine yalnız gerçek değer koy; "Not", "Tür: ürünün adı" gibi boş satır ve ürün adındaki parantezli stok kodunu yazma.
- Fiyat, kargo, teslimat, stok, garanti, kampanya, ödeme, telefon, mağaza ya da site adı ve bağlantı yazma.
- Şu ifadeleri kullanma: "uyumludur", "her modele/tüm teknelere uyar", "danışın", "profesyonel", "... karşı korur". Uyum ve seçim için "ölçüleri mevcut donanımla karşılaştırın", "uyumlu olduğundan emin olun", "bağlantı biçimini kontrol edin" gibi öneri cümleleri kur.
Çıktı biçimi (başka hiçbir şey yazma):
KISA: ürünü tek cümlede anlatan, en fazla 160 karakterlik özet (gövdedeki ilk cümlenin aynısı olmasın)
---
2-3 paragraf (<p>ürün ve ne işe yaradığı</p><p>nerede, nasıl kullanıldığı</p><p>seçerken ve kullanırken dikkat edilecekler</p>), ardından özellik varsa <h2>Teknik bilgiler</h2><ul><li>Ad: değer</li></ul>. Yalnız p, h2, ul, li, strong etiketleri.

Örnek (bilgi: "Osculati Firar, plastik. Paslanmaz çelik flanşlı - Diş Ø 5/8"", "Hortum Çap: 16 mm"):
KISA: Paslanmaz çelik flanşlı, 5/8" dişli Osculati plastik firar.
---
<p>Osculati firar, teknedeki suyun gövdeden dışarı atıldığı çıkış noktasına takılan bir bağlantı parçasıdır. Gövdesi plastik, dıştan görünen flanşı paslanmaz çeliktir.</p>
<p>Firarlar genellikle sintine, güverte ya da lavabo tahliye hatlarının ucunda, hortumun tekne gövdesine bağlandığı yerde kullanılır. Hortum genellikle firarın hortum ağzına geçirilip kelepçeyle sabitlenir.</p>
<p>Seçerken diş ölçüsünün gövdedeki deliğe, hortum ağzının da kullanılan hortuma uyduğundan emin olun. Montajı sızdırmazlığa dikkat ederek yapmak ve bağlantıyı zaman zaman kontrol etmek yerinde olur.</p>
<h2>Teknik bilgiler</h2><ul><li>Diş: Ø 5/8"</li><li>Hortum çapı: 16 mm</li><li>Flanş: paslanmaz çelik</li></ul>`;

/**
 * dekamarine.com ürünleri (lib/sync/deka.js kendi gövde düzenini koyar: tek paragraf + "Teknik özet") zenginleştirilmez: istemden genel
 * kullanım/dikkat ve uzunluk kuralları çıkarılır, yerine önceki kısa yazım kuralları konur (atalarmarine metinlerinden farklı kalsın).
 */
export const SHORT_SYSTEM_BRIEF = SHORT_SYSTEM.split('\n')
  .flatMap((l) =>
    l.startsWith('- Ürünün ne olduğunu, bu tür ürünlerin')
      ? ['- Ürünün ne olduğunu ve türünün genel işlevini bir cümleyle anlatabilirsin (ör. fırdöndü misinanın dolanmasını azaltır). Emin değilsen işlev yazma; anlamadığın kısaltmayı yorumlama, aynen yaz. Ürün bir parça, yedek ya da aksesuarsa (ör. batarya paketi, montaj kiti) onu asıl cihaz gibi anlatma.']
      : l.startsWith('- Dikkat edilecekler kısmında')
        ? []
        : l.startsWith('- Uzunluk:')
          ? ['- Bilgi yoksa kısa kes: 25-80 kelime yeterlidir. Doldurma cümle yazma.']
          : [l]
  )
  .join('\n');

const low = (s) => String(s || '').toLocaleLowerCase('tr-TR');
// 8+ haneli sayılar (EAN) sayılmaz; "7,5" ile "7.5", "6,3 x 32" ile "6,3x32", "2.600" ile "2600" aynıdır.
const nums = (s) =>
  (low(s).replace(/(\d)[.](?=\d{3}(?!\d))/g, '$1').replace(/(\d),(\d)/g, '$1.$2').match(/\d+(?:\.\d+)?/g) || [])
    .filter((n) => n.replace('.', '').length < 8)
    .map((n) => String(Number(n)));
// Sayılar, virgülle yazılmışsa iki okumasıyla: "2,4" ondalık (2.4) da olabilir, liste (2 ve 4) de ("Boy (2,4)", "1/0,2/0,3/0").
// Denetim iki okumadan birini kabul eder; yoksa marintek'teki boy listeleri her denemede "eksik ölçü" diye reddediliyordu.
const numTokens = (s) =>
  [...low(s).replace(/(\d)[.](?=\d{3}(?!\d))/g, '$1').matchAll(/\d+(?:[.,]\d+)?/g)]
    .map((m) => {
      const v = String(Number(m[0].replace(',', '.')));
      return { v, parts: m[0].includes(',') ? m[0].split(',').map((x) => String(Number(x))) : [v] };
    })
    .filter((t) => t.v.replace('.', '').length < 8);
const numSet = (s) => new Set(numTokens(s).flatMap((t) => [t.v, ...t.parts]));
const covered = (t, set) => set.has(t.v) || t.parts.every((x) => set.has(x));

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
const BANNED = /https?:|www\.|\.com(?!\p{L})|₺|\d\s*tl(?![\p{L}-])|fiyat|kargo|teslimat|hızlı teslim|aynı gün|gönderim|kampanya|indirim|ücretsiz|(?<!\p{L})stok|hemen al|sipariş|garanti|değişim hakkı|(?<!\p{L})iade|taksit|havale|whatsapp|telefonla(?!\p{L})|mağaza|pesinkaca|peşinkaça/gu;
// Kaynakta geçmiyorsa yazılamayan nitelikler (kök olarak aranır).
const CLAIMS = ['kalite', 'dayanıklı', 'uzun ömür', 'paslanmaz', 'su geçirmez', 'suya dayan', 'orijinal', 'orjinal', 'sertifika', 'yerli üretim', 'ekonomik', 'profesyonel', 'alüminyum', 'bronz', 'pirinç', 'krom', 'titanyum', 'galvaniz', 'karbon', 'seramik', 'altın kapl', 'gümüş', 'dirençli', 'belgeli', 'onaylı', 'paslanmayan', 'su sızdırmaz', 'sessiz', 'güvenilir', 'yüksek performans', 'plastik', 'polietilen', 'naylon', 'silikon', 'korozyona dayan', 'türkiye',
  // Zenginleştirilmiş metinde (2026-12-30) genel anlatım genişledi: menşe, standart ve üstünlük sözleri de kaynakta yoksa yazılamaz.
  'ithal', 'menşe', 'made in', 'avrupa', 'italya', 'almanya', 'japonya', 'amerika', 'tayvan', 'mükemmel', 'kusursuz', 'benzersiz', 'eşsiz', 'muhteşem', 'en iyi', 'en kaliteli', 'birinci sınıf', 'vazgeçilmez', 'rakipsiz', 'en çok tercih', 'ömür boyu',
  // Uyumluluk ve koruma vaadi (bilgide yoksa): "tüm teknelere uyumlu", "evrensel", "korozyona karşı korur".
  'her model', 'tüm tekne', 'evrensel', 'universal', 'üniversal', 'karşı korur'];
// Yalnız ürün niteliği olarak yazıldığında reddedilen sözler; bakım/kullanım önerisinde geçmeleri serbesttir ("hafifçe durulayın",
// "düğümü sağlam atın", "darbelere karşı dikkatli taşıyın", "UV ışınlarından uzak tutun"). Sözcük yalnız başına bir kez yazılınca
// her denemede reddedilip API harcatmasın diye anlatım biçimi aranır. Anahtar, bilgide geçiyorsa serbesttir.
const PROPERTY = [
  // "uyumlu olduğundan emin olun", "uyumlu olup olmadığını", "uyumluluğunu kontrol edin" öneridir, vaat değildir.
  ['uyumlu', /(^|[^\p{L}])uyumlu(?!\s+olduğun|\s+olup\s+olmadığ|\s+olmasına|\s+olmalı|luğ|luk)/u],
  ['hafif', /(^|[^\p{L}])hafif(?:tir|tır|dir|dır|liği|liğ|\s+(?:yapı|gövde|ağırlı|malzeme|olma|olu|ve\s|bir\s+(?:yapı|gövde|tasarım|malzeme|ürün|parça)))/u],
  ['sağlam', /(^|[^\p{L}])sağlam(?:dır|lığı|lık|\s+(?:yapı|gövde|malzeme|bir\s+(?:yapı|gövde|malzeme|ürün|parça)))/u],
  ['darbe', /(^|[^\p{L}])darbe(?:\s+emici|\s+dayanım|ye\s+(?:karşı\s+)?(?:dayanım|direnç|korumalı)|lere\s+karşı\s+(?:dayanım|direnç|korumalı|korur))/u],
  ['uv', /(^|[^\p{L}])uv(?:'?(?:ye|ya)\s+(?:karşı\s+)?(?:dayanım|direnç|korumalı)|\s+(?:dayanım|korumalı|koruma|filtre|katkı|stabil|ışınlarına\s+karşı\s+(?:dayanım|direnç|korur|koruma)))/u],
];
// Tam sözcük olarak aranan nitelikler ("üstün", "ideal", "lider", "çin", "alman", "japon"); "üstüne", "çinko", "almak" sayılmaz.
const WORD_CLAIMS = ['üstün', 'ideal', 'idealdir', 'lider', 'harika', 'çin', 'çinli', 'alman', 'japon', 'italyan', 'amerikan', 'abd', 'ce', 'tse', 'iso'];

// "SILIKON" / "silikon" gibi noktasız I yazımları aynı sayılır.
const fold = (s) => low(s).replace(/ı/g, 'i').replace(/i\u0307/g, 'i');

const UNIT = { volt: 'v', v: 'v', watt: 'w', w: 'w', kw: 'kw', amper: 'a', amp: 'a', a: 'a', ma: 'ma', ah: 'ah', mm: 'mm', cm: 'cm', m: 'm', mt: 'm', metre: 'm', kg: 'kg', g: 'g', gr: 'g', gram: 'g', l: 'l', lt: 'l', litre: 'l', ml: 'ml', gb: 'gb', tb: 'tb', mb: 'mb', mhz: 'mhz', ghz: 'ghz', hp: 'hp', bar: 'bar', inç: 'inç', '"': 'inç', '“': 'inç', '”': 'inç', '¨': 'inç', '%': '%', '°': '°' };
const UNIT_RE = '(?:volt|watt|amper|amp|metre|litre|gram|mhz|ghz|inç|kw|ma|ah|mm|cm|mt|kg|gr|lt|ml|gb|tb|mb|hp|bar|v|w|a|m|g|l)(?!\\p{L})|["“”¨°]';
// Bilgide sayıdan ayrı yazılmış birimler ("D (mm): Ø 150", "HACİM (L): 43.5"): parantez içinde ya da (çok harfliyse) tek sözcük olarak.
const UNIT_WORDS = Object.fromEntries(
  Object.entries({ mm: ['mm'], cm: ['cm'], m: ['m', 'mt', 'metre'], kg: ['kg'], g: ['g', 'gr', 'gram'], l: ['l', 'lt', 'litre'], ml: ['ml'], v: ['v', 'volt'], w: ['w', 'watt'], a: ['a', 'amper'], ah: ['ah'], bar: ['bar'], inç: ['inç'], hp: ['hp'], kw: ['kw'] })
    .map(([u, ws]) => [u, new RegExp(`\\((?:${ws.join('|')})\\)|(^|[^\\p{L}])(?:${ws.filter((w) => w.length > 1).join('|') || '(?!)'})(?![\\p{L}])`, 'u')])
);
/** Sayı → yanında geçen birimler. "12x11 cm" ve "10-30 V" gibi dizilerde birim bütün sayılara yayılır; birimsiz geçen sayı '' alır. */
export function unitMap(text) {
  const out = new Map();
  const t = low(text).replace(/(\d)[.](?=\d{3}(?!\d))/g, '$1').replace(/(\d),(\d)/g, '$1.$2');
  // Satır sonu sayı ile birim arasında sayılmaz: "H (mm): Ø 320\nL (mm)" satırındaki 320 litre değildir.
  const re = new RegExp(`(\\d+(?:\\.\\d+)?(?:[ \\t\u00a0]{0,2}(?:x|×|\\*|-|–|~|/|\\.{2,3}|ila)[ \\t\u00a0]{0,2}\\d+(?:\\.\\d+)?){0,4})[ \\t\u00a0]{0,2}(${UNIT_RE})?`, 'gu');
  for (const m of t.matchAll(re)) for (const n of m[1].match(/\d+(?:\.\d+)?/g)) {
    const k = String(Number(n));
    if (!out.has(k)) out.set(k, new Set());
    out.get(k).add(m[2] ? UNIT[m[2]] || m[2] : '');
  }
  return out;
}

/** Modele verilen ürün bilgisi (denetimde "bilinen" sayılan metnin tamamı; istek notları buna eklenmez). */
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
 * Modele giden istek: ürün bilgisi + önceki denemenin red nedeni (varsa). Red nedeni modele söylenmezse aynı hata her denemede
 * tekrarlanıyordu (ör. "korozyona dayanıklı" → "kaynakta olmayan nitelik: dayanıklı" üç kez). Not, denetimdeki bilgiye (facts) girmez.
 */
export function shortRequest(facts, lastError = '') {
  const why = String(lastError || '').replace(/^Denetimden geçmedi:\s*/u, '').replace(/\s+/g, ' ').trim().slice(0, 200);
  return why ? `${facts}\n\nNot: Bu ürün için önceki metin yayına alınmadı (${why}). Aynı hatayı yapma; verilen bilgide olmayan sözcük, sayı ya da nitelik yazma.` : facts;
}

/** Gövdedeki paragrafların (p) düz metni; "Liman kaydı yapılmaz" notu ve yalnız görsel taşıyan paragraflar sayılmaz. */
export function proseText(html) {
  return [...String(html || '').matchAll(/<p>([\s\S]*?)<\/p>/gi)]
    .map((m) => m[1].replace(/<[^>]+>/g, ' '))
    .join(' ')
    .replace(/Liman kaydı yapılmaz\.?/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Nitelik verilen bilgide geçiyor mu? Sözcük kökü yazım hatasına da dayanır: addaki "yüksek performaslı" ile model "yüksek
// performanslı" yazınca metin her denemede reddediliyordu (Vetus MF150). 8+ harfli sözcüklerin son iki harfi aranmaz.
const stemRe = (w) => (w.length >= 8 ? w.slice(0, -2) : w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const knownClaim = (claim, known) =>
  known.includes(claim) || claim.split(/\s+/).filter(Boolean).every((w) => new RegExp(`(^|[^\\p{L}])${stemRe(w)}`, 'u').test(known));

// Sıradan sözcük olan marka adları (sitede "DENIZ", "STANDART", "MARINE" gibi markalar var): metinde sözcük olarak geçer, marka sayılmaz.
const COMMON_WORDS = new Set(
  ('deniz marine marin marina standart standard garden bahçe pro plus max mini super süper power güç star eco blue mavi gold altın silver ' +
   'gümüş red kırmızı black siyah white beyaz green yeşil sun güneş solar light ışık home ev life smart akıllı fish balık boat tekne sea ' +
   'ocean okyanus water su aqua tech teknik teknoloji master usta king queen royal premium classic klasik sport spor top best expert ' +
   'line hat flex fix stop safe güvenli plast plastik metal steel çelik inox best grup group pratik kolay ideal yıldız anchor çapa nautic ' +
   'nautica yacht yat sail yelken kamp camp outdoor energy enerji elektrik electric motor makine tarım bağ ağaç form turbo ultra mega ' +
   'jet air hava fire ateş ice buz rock taş wind rüzgar iron demir ' +
   'basic tool tools hırdavat yapı alfa beta delta omega nova prime one first').split(/\s+/).filter(Boolean).map(fold)
);
const SYSTEM_WORDS = new Set(fold(SHORT_SYSTEM).split(/[^\p{L}\d]+/u).filter(Boolean));

/**
 * Başka marka adı: metinde geçen, ürünün bilgisinde (facts) geçmeyen sitedeki marka. 3 harf ve altı, sıradan sözcük (COMMON_WORDS)
 * ya da istem metninde geçen sözcüklerden oluşan markalar aranmaz.
 */
function otherBrand(text, known, brands = []) {
  for (const b of brands) {
    const name = String(b || '').trim();
    if ([...fold(name).replace(/[^\p{L}\d]/gu, '')].length <= 3 || /^[\d\s.-]+$/.test(name)) continue;
    if (known.includes(fold(name))) continue;
    const words = fold(name).split(/[^\p{L}\d]+/u).filter(Boolean);
    if (words.every((w) => COMMON_WORDS.has(w) || SYSTEM_WORDS.has(w) || w.length <= 2)) continue;
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    // Tamamı büyük harfle kayıtlı marka ("OSCULATI", "LALIZAS") metinde "Osculati" diye de yazılır: büyük/küçük harf ayrılmaz.
    const caps = /\p{L}/u.test(name) && name === name.toLocaleUpperCase('tr-TR') && name.length > 3;
    if (new RegExp(`(^|[^\\p{L}\\d])${esc}(?![\\p{L}\\d])`, caps ? 'iu' : 'u').test(text)) return name;
  }
  return '';
}

/**
 * Model metnini denetler; sorun yoksa '' döner, varsa nedeni. facts: modele verilen bilginin tamamı (shortPrompt), source: kaynak metin +
 * özellikler (buradaki ölçüler metinde ya da ürün adında bulunmalı), text: özet + gövde düz metni. html (gövde) verilirse paragraf
 * uzunluğu denetlenir; brands (sitedeki markalar) verilirse ürünün bilgisinde geçmeyen marka adı reddedilir.
 */
export function shortProblem({ facts, source, name, text, html, brands = [] }) {
  const body = low(text);
  const known = fold(facts);
  // Üst sınır yalnız düzyazıya (html verilmişse paragraflar) uygulanır: teknik bilgiler listesi uzun olabilir.
  const words = body.split(/\s+/).filter(Boolean).length;
  const proseWords = html !== undefined ? proseText(html).split(/\s+/).filter(Boolean).length : words;
  if (words < SHORT_WORDS.min || proseWords > SHORT_WORDS.max + 40) return `uzunluk uygun değil (${html !== undefined ? proseWords : words} kelime)`;
  if (html !== undefined) {
    const prose = [...proseText(html)].length;
    if (prose < PROSE.min) return `açıklama paragrafı çok kısa (${prose} karakter)`;
    if (prose > PROSE.max) return `açıklama paragrafı çok uzun (${prose} karakter)`;
  }
  const have = numSet(facts);
  const extra = numTokens(text).find((t) => !covered(t, have));
  if (extra !== undefined) return `kaynakta olmayan sayı: ${extra.v}`;
  const seen = new Set([...numSet(text), ...numSet(name)]);
  const src = String(source).replace(/garanti[^\n\d]{0,25}\d+/giu, '');
  // Adla çelişen değer (adda 3.40 GHz, kaynakta 5.4 GHz) yazılmayabilir: aynı birimde değer adda varsa eksik sayılmaz.
  const titleUnits = new Set([...unitMap(name).values()].flatMap((u) => [...u]).filter(Boolean));
  // Zorunlu ölçüler: özellik satırlarındaki ("Boy: 43 cm", "- Model: MF150") bütün sayılar ve düzyazıda birimiyle geçen sayılar.
  // Düzyazıdaki birimsiz sayılar (aynı ailenin başka boyları, "12'li paket") atlanabilir; ürün adıyla çelişen değer yazılmaz.
  const lines = src.split('\n');
  const spec = lines.filter((l) => /^\s*(?:[-•]\s*)?[^:\n]{1,45}:\s*\S/.test(l)).join('\n');
  const prosePart = lines.filter((l) => !/^\s*(?:[-•]\s*)?[^:\n]{1,45}:\s*\S/.test(l)).join('\n');
  const srcUnits = unitMap(src);
  const missing = (t) => !covered(t, seen) && ![...(srcUnits.get(t.v) || [])].some((u) => u && titleUnits.has(u));
  const lostSpec = numTokens(spec).find(missing);
  if (lostSpec !== undefined) return `eksik ölçü: ${lostSpec.v}`;
  const measured = unitMap(prosePart);
  const lostProse = numTokens(prosePart).find((t) => [...(measured.get(t.v) || [])].some(Boolean) && missing(t));
  if (lostProse !== undefined) return `eksik ölçü: ${lostProse.v}`;
  // Birim değişmesin ("12V/10W" → "12 W"): kaynakta hep birimle geçen sayı başka birimle yazılamaz; bilgide birimsiz geçen sayıya
  // ancak bilgide bir yerde geçen birim yazılabilir ("HACİM (L): 43.5" → "43,5 litre" olur, "43,5 kg" olmaz).
  const from = unitMap(facts);
  const factUnits = new Set([...from.values()].flatMap((u) => [...u]).filter(Boolean));
  for (const [u, re] of Object.entries(UNIT_WORDS)) if (re.test(known)) factUnits.add(u);
  for (const [n, units] of unitMap(text)) {
    const allowed = from.get(n);
    if (!allowed) continue;
    const wrong = [...units].find((u) => u && (allowed.has('') ? !allowed.has(u) && !factUnits.has(u) : !allowed.has(u)));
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
  const claim = CLAIMS.find((c) => new RegExp(`(^|[^\\p{L}])${fold(c)}`, 'u').test(foldBody) && !knownClaim(fold(c), known));
  if (claim) return `kaynakta olmayan nitelik: ${claim}`;
  const prop = PROPERTY.find(([k, re]) => re.test(body) && !knownClaim(fold(k), known));
  if (prop) return `kaynakta olmayan nitelik: ${prop[0]}`;
  const word = WORD_CLAIMS.find((c) => new RegExp(`(^|[^\\p{L}])${fold(c)}(?![\\p{L}])`, 'u').test(foldBody) && !new RegExp(`(^|[^\\p{L}])${fold(c)}(?![\\p{L}])`, 'u').test(known));
  if (word) return `kaynakta olmayan nitelik: ${word}`;
  const other = otherBrand(text, known, brands);
  if (other) return `başka marka: ${other}`;
  return '';
}
