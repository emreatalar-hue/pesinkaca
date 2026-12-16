// Merchant feed başlıkları için Türkçe başlık harf düzeni (yalnız feed'de; sitedeki h1/title'a dokunulmaz).
// Yalnız TAMAMEN BÜYÜK HARFLİ başlıklara uygulanır (hiç küçük harf yoksa). Kurallar:
// - Her kelimenin ilk harfi büyük, kalanı küçük; kesme işaretinden sonraki ek küçük kalır ("TÜRKİYE'DE" → "Türkiye'de").
// - Rakam içeren kelimeler (model kodları, 750W, Q-PR1.5, 1.5M, 4X120MM) ve bilinen kısaltmalar (USB, SSD, HDMI, TP-LINK ...)
//   olduğu gibi kalır; birim kısaltmaları doğru yazılır (KW → kW, MAH → mAh, AH → Ah, GHZ → GHz).
// - Sesli harf içermeyen 2-4 harfli kelimeler (PC, TV, DVR, NVR, RGB) kısaltma sayılır, büyük kalır.
// - Türkçe I/İ: "İ" her zaman "i" olur. "I" için: (1) ASCII yazılmış bilinen Türkçe kelimeler sözlükten ("YAZICI" → "Yazıcı",
//   "SIYAH" → "Siyah"); (2) Türkçe harf (Ç Ğ İ Ö Ş Ü) içeren kelimelerde ünlü uyumuyla (önceki ünlü kalın → ı, ince → i;
//   "AĞIRLIKLI" → "Ağırlıklı", "İŞLEMCI" → "İşlemci"); (3) diğerleri yabancı kelime sayılır, "I" → "i" ("BIFACIAL" → "Bifacial").
// Küçük/büyük harf dönüşümleri tr-TR yerel ayarıyla yapılır.

const lowerTr = (s) => s.toLocaleLowerCase('tr-TR');
const upperTr = (s) => s.toLocaleUpperCase('tr-TR');

/** Olduğu gibi (büyük) kalan kısaltmalar. */
export const ACRONYMS = new Set(
  (
    'USB SSD HDD LED LCD OLED QLED UPS IP IPS POE CAT5 CAT5E CAT6 CAT6A CAT7 HP HPE DELL TP-LINK D-LINK HDMI DVI VGA RJ45 RJ11 UTP FTP STP SFP SFP+ QSFP ' +
    'AC DC MP GB TB MB KB GBIC NAS SAN DVR NVR XVR CCTV AHD TVI CVI PTZ WIFI WI-FI LTE GSM GPS NFC RFID RAM DDR DDR3 DDR4 DDR5 SATA NVME M.2 PCI PCIE ' +
    'CPU GPU APU AMD MSI ASUS LG AOC APC IBM WD UPS AVR IEC USB-C TYPE-C OTG FHD UHD QHD WQHD HD 4K 8K IR PIR ABS PVC LSZH LSOH PE PP OEM ODM KVM ' +
    'POS RGB ARGB ATX ITX MATX EATX TDP PSU AIO VR TV PC NB SMB SOHO VPN VLAN WAN LAN WLAN AP MIMO MU-MIMO DSL ADSL VDSL ONT ONU GPON EPON XPON ' +
    'SIM SD SDHC SDXC TF UHS DP MDP UV EU UK US ISO CE TSE IPX4 IPX5 IPX7 IP65 IP66 IP67 IP68 2D 3D PDF A4 A3 TFT IOT AI AV HDR DTS BT KVA VA PD QC ' +
    'GAN BLDC MPPT PWM LIFEPO4 AGM GEL SMD COB DMX DALI ESD EMI RFI NTP SNMP POE+ POE++ SSH CLI GUI API SDK OS LTS ESET MS NFR ESU WIN OPS'
  ).split(/\s+/)
);

/** Birimler ve doğru yazımları. */
const UNITS = { KW: 'kW', KWH: 'kWh', MW: 'mW', MAH: 'mAh', AH: 'Ah', WH: 'Wh', GHZ: 'GHz', MHZ: 'MHz', KHZ: 'kHz', HZ: 'Hz', MBPS: 'Mbps', GBPS: 'Gbps', KBPS: 'kbps', MM: 'mm', CM: 'cm', KG: 'kg', ML: 'ml', LT: 'lt', DB: 'dB', DBI: 'dBi', V: 'V', W: 'W', A: 'A', NM: 'nm' };

/** Küçük yazılan bağlaçlar (başlığın ilk kelimesi değilse). */
const SMALL = new Set(['ve', 'ile', 'veya', 'ya', 'da', 'de']);

/**
 * ASCII yazılmış Türkçe kelimeler (I'nın ı mı i mi olduğu bilinir). Anahtar: ASCII büyük harf (I hem ı hem i). Değer: doğru küçük yazım.
 * Türkçe harfleri geri getirmez (yalnız I/ı ayrımı): "KULAKLIK" → "kulaklık", "GUVENLIK" → "guvenlik".
 */
const TR_WORDS = (
  'acılı akıllı akım aksesuarsız aktarıcı alanı alıcı alıcısı altın aparatı arttırıcı askı ayagı ayaklı ayarı ayarlı aydınlatma aydınlatmalı aylık ' +
  'bakır baskı bırakma buharlı camlı cantası coklayıcı dayanıklı dısı fanı fanlı fansız fransız gazlı hafıza hasarlı hazır hızlı ısı ıslak kagıt ' +
  'kartı kasası kamerası katlanır kayıt kılıf kılıflı kırmızı kısa kızak korumalı kulaklık kullanıcı kullanıcılı kullanım kullanımı kumandalı ' +
  'kumandası lambası makaralı mıknatıslı montajlı noktalı performanslı programı rahatlıkla sarı sarjlı satılır sıfır sıkma sınırsız sırt sıva sıvı ' +
  'sıyırıcı standı standlı takımı tanıma tanklı tarafı taraflı tarayıcı tasarım tasarımı tasarlanmıs tasınabilir temassız torbasız yansıma yayıncı ' +
  'yazıcı yıl yıllık yuvalı zırhlı ekranı ekranlı beyazı lisanslı kaplamalı ayarlanabilir katlanabilir edilebilir siyah siyahı mavi gri yeni resmi ' +
  'garanti garantili renkli destekli elektrikli elektronik dijital disk dikey mini serisi seri seti sistemi tipi yerinde yerine icin ici gibi kit ' +
  'kalite aktif lisans mikrofon mikrofonlu mikrofonu monitor optik plastik silikon sesli sessiz temizleme temizleyici tip veri yonetilemez yukseklik ' +
  'mobil makinesi merkezi muadil nesil opsiyonel orjinal panoramik projeksiyon teleskopik versiyon kapasiteli genis genisletici genisletme gonderilir ' +
  'guvenlik islemci ince ingilizce ikili iki bilgisayar bilek birim bireysel cekirdek cevirici cihazı delikli dokunmatik endustriyel engelleyici ' +
  'filtreli fonksiyonlu gecirmez giris hediyeli ilave iletken kaseti klima lacivert mekanik pilli posetli priz sinema ' +
  'supurgesi temperli temberli unitesi pensesi bakımı tutucu tutucusu aparatlı kılıfı kutusu kablosu kablolu kablosuz ' +
  'kalınlık kalın dısarı'
)
  .split(/\s+/)
  .filter((w) => w.length > 1);
const TR_DICT = new Map();
for (const w of TR_WORDS) TR_DICT.set(upperTr(w).replace(/İ/g, 'I'), w);

/** İçinde I geçen ama Türkçe harfle de yazılabilen yabancı kelimeler (ünlü uyumu uygulanmaz). */
const FOREIGN = new Set(['GIGABIT', 'INTERACTIVE', 'DIGITAL', 'WIFI', 'MINI', 'PRINTER', 'INTEL', 'LINK', 'SWITCH', 'GAMING']);

const BACK = new Set(['a', 'ı', 'o', 'u']);
const FRONT = new Set(['e', 'i', 'ö', 'ü']);
const VOWEL_UP = /[AEIİOÖUÜ]/;

/** Türkçe harfli kelimede her I için ünlü uyumuyla ı/i seçer (önceki ünlü; yoksa sonraki; ikisi de I ise ı). */
function harmonyLower(word) {
  const chars = Array.from(word);
  const out = chars.map((c) => (c === 'I' ? null : c === 'İ' ? 'i' : lowerTr(c)));
  const vowelAt = (i) => (out[i] && (BACK.has(out[i]) || FRONT.has(out[i])) ? out[i] : null);
  for (let i = 0; i < chars.length; i++) {
    if (chars[i] !== 'I') continue;
    let v = null;
    for (let j = i - 1; j >= 0 && !v; j--) v = vowelAt(j);
    if (!v) for (let j = i + 1; j < chars.length && !v; j++) if (chars[j] !== 'I') v = vowelAt(j);
    out[i] = v && FRONT.has(v) ? 'i' : 'ı';
  }
  let s = out.join('');
  // -bilir / -ebilir eki ünlü uyumuna uymaz ("TAŞINABILIR" → "taşınabilir").
  s = s.replace(/([ae])bılır(\p{L}*)$/u, '$1bilir$2');
  return s;
}

/** Tek bir (harf) kelimeyi düzenler; first: başlığın ilk kelimesi mi. */
function caseWord(w, first) {
  if (!w) return w;
  const up = w;
  if (ACRONYMS.has(up)) return up;
  if (Object.prototype.hasOwnProperty.call(UNITS, up)) return UNITS[up];
  if (/\d/.test(up)) return up; // model kodu / ölçü
  const letters = Array.from(up);
  if (letters.length >= 2 && letters.length <= 4 && !VOWEL_UP.test(up)) return up; // sesli harfsiz kısa kelime: kısaltma
  let lower;
  const ascii = /^[A-Z]+$/.test(up);
  if (ascii && TR_DICT.has(up)) lower = TR_DICT.get(up);
  else if (FOREIGN.has(up.replace(/İ/g, 'I'))) lower = up.replace(/İ/g, 'I').toLowerCase();
  else if (/[ÇĞİÖŞÜ]/.test(up)) lower = harmonyLower(up);
  else lower = up.replace(/I/g, 'i').toLocaleLowerCase('tr-TR');
  if (!first && SMALL.has(lower)) return lower;
  const head = Array.from(lower)[0];
  // İlk harf: Türkçe kelimede tr-TR büyük harfi ("ışık" → "Işık", "işlemci" → "İşlemci"); yabancı kelimede kaynaktaki harf ("I").
  const headUp = ascii && !TR_DICT.has(up) ? letters[0] : upperTr(head);
  return headUp + lower.slice(head.length);
}

/** Başlık tamamen büyük harf mi (küçük harf yok, en az 3 harf)? */
export function isAllCaps(s) {
  const letters = String(s || '').match(/\p{L}/gu) || [];
  return letters.length >= 3 && !letters.some((c) => c !== c.toLocaleUpperCase('tr-TR') || /\p{Ll}/u.test(c));
}

/** Kelime ve ayırıcılar: harf/rakam dizileri ile tire, nokta, artı gibi kelime içi işaretler bir arada tutulur. */
const TOKEN = /[\p{L}\p{N}][\p{L}\p{N}.+_-]*/gu;

/** Tamamen büyük harfli başlığa Türkçe başlık harf düzeni uygular; diğer başlıklar olduğu gibi döner. */
export function feedTitleCase(title) {
  const s = String(title ?? '');
  if (!isAllCaps(s)) return s;
  let index = 0;
  return s.replace(TOKEN, (tok, offset) => {
    const first = index++ === 0;
    // Kesme işaretinden sonraki ek küçük yazılır.
    const prev = s[offset - 1];
    if ((prev === "'" || prev === '’') && /^\p{L}+$/u.test(tok)) return Array.from(tok).map((c) => (c === 'I' ? 'ı' : lowerTr(c))).join('');
    if (ACRONYMS.has(tok) || /\d/.test(tok)) return tok;
    // Tire / eğik çizgi ile birleşik kelimeler parça parça ("SİYAH-BEYAZ" → "Siyah-Beyaz").
    return tok
      .split(/([.+_-])/)
      .map((part, i) => (/^[.+_-]$/.test(part) || !part ? part : caseWord(part, first && i === 0)))
      .join('');
  });
}
