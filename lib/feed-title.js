// Merchant feed başlıkları için Türkçe başlık harf düzeni (yalnız feed'de; sitedeki h1/title'a dokunulmaz).
// Yalnız TAMAMEN BÜYÜK HARFLİ başlıklara uygulanır (hiç küçük harf yoksa). Kurallar:
// - Her kelimenin ilk harfi büyük, kalanı küçük; kesme işaretinden sonraki ek küçük kalır ("TÜRKİYE'DE" → "Türkiye'de").
// - Rakam içeren kelimeler (model kodları, 750W, Q-PR1.5, 1.5M), Romen rakamları (II, III, IV) ve kısaltmalar (USB, SSD, HDMI,
//   TP-LINK, DPI, HDCVI ...) olduğu gibi kalır; birimler doğru yazılır (KW → kW, MAH → mAh, AH → Ah, GHZ → GHz).
// - Sesli harf içermeyen 2-4 harfli kelimeler (PC, TV, DVR, NVR, RGB) ve ünlü oranı düşük kısa I'lı kelimeler kısaltma sayılır.
// - Türkçe I/İ: "İ" her zaman "i". "I" için sırayla: (1) sözlük (data/feed-title-words.json: sitedeki karışık harfli metinlerden
//   ~9.800 kelime; "FINDIK" → "fındık", "ÇIFT" → "çift", "YAZICI" → "yazıcı", "BIFACIAL" → "bifacial") ve sözlükteki kök + ek
//   ("FINDIKLI" → "fındıklı"); (2) yabancı kelime işaretleri (Q/W/X, TH, CH, -ING, -TION ...) → i; (3) başlıkta "İ" varsa yazım
//   Türkçe büyük harf kuralıyla yapılmıştır → I = ı; (4) Türkçe harfli kelimede ünlü uyumu. Emin olunamayan kelime olduğu gibi
//   (büyük) bırakılır: yanlış dönüştürmektense dönüştürmemek tercih edilir.
// Küçük/büyük harf dönüşümleri tr-TR yerel ayarıyla yapılır.

import WORDS from '../data/feed-title-words.json' with { type: 'json' };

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
    'OC TUF SAS LFF SFF GAN BLDC MPPT PWM LIFEPO4 AGM GEL SMD COB DMX DALI ESD EMI RFI NTP SNMP POE+ POE++ SSH CLI GUI API SDK OS LTS ESET MS NFR ESU WIN OPS ' +
    // Denizcilik / malzeme kısaltmaları (marintek.store kataloğu, 2026-12-21).
    'AISI INOX VHF UHF AIS NMEA NMEA2000 N2K EPDM PTFE RIB SS EVA PU HDPE LDPE TPE TPU NBR FKM EPIRB PLB SOLAS ISAF PFD DSC MMSI ' +
    'DIN ANSI AWG NPT BSP BSPP UNC UNF SAE RAL LPG CO2 CANBUS SMA BNC PL259 GRP FRP CNC CHIRP SI DI HDSI RPM GPH LPH'
  ).split(/\s+/)
);

/** Birimler ve doğru yazımları. */
const UNITS = { KW: 'kW', KWH: 'kWh', MW: 'mW', MAH: 'mAh', AH: 'Ah', WH: 'Wh', GHZ: 'GHz', MHZ: 'MHz', KHZ: 'kHz', HZ: 'Hz', MBPS: 'Mbps', GBPS: 'Gbps', KBPS: 'kbps', MM: 'mm', CM: 'cm', KG: 'kg', ML: 'ml', LT: 'lt', DB: 'dB', DBI: 'dBi', V: 'V', W: 'W', A: 'A', NM: 'nm' };

/** Küçük yazılan bağlaçlar (başlığın ilk kelimesi değilse). */
const SMALL = new Set(['ve', 'ile', 'veya']);

/** Romen rakamları (II, III, IV ...) olduğu gibi kalır. */
const ROMAN = /^(?=.)X{0,3}(?:IX|IV|V?I{0,3})$/;

/**
 * I içeren kelimelerin doğru küçük yazımı. Ana kaynak: data/feed-title-words.json (sitedeki karışık harfli başlık ve
 * açıklamalardan çıkarılmış ~9.800 kelime; scripts/feed-title-words.py ile yeniden üretilir). TR_FIX elle düzeltmelerdir.
 * Anahtar: büyük harf, İ de I yazılır ("ÇIFT" → "çift", "FINDIK" → "fındık", "ISITICI" → "ısıtıcı").
 */
const TR_FIX = ('yazıcı siyah kırmızı fındık kırma ısıtıcı çift ışık ışıklı dış iç için taşınabilir kızak dist bifacial sözleşmeli sözlesmeli tunçmatik ' +
  // Denizcilik (marintek.store kataloğu): yabancı ve Türkçe kelimeler.
  'orbit ion onix chart autochart isim ırgat iplik baba çap mapa dişi erkek zımpara zımparası kılavuz şişirme şişme ışığı ışıkları').split(' ');
const keyOf = (lw) => upperTr(lw).replace(/İ/g, 'I');
const DICT = new Map();
for (const w of String(WORDS.words || '').split(' ')) if (w) DICT.set(keyOf(w), w);
for (const w of TR_FIX) DICT.set(keyOf(w), w);
// ASCII yazılmış Türkçe ("YUKSEKLIK", "AYAGI", "GONDERILIR"): Türkçe harfler ASCII'ye indirilmiş anahtar → yalnız I/ı kararı alınır,
// harfler ASCII kalır (Türkçe harf eklenmez). Aynı ASCII anahtara farklı I/ı düşen kelimeler belirsiz sayılıp alınmaz.
const ASCII_TR = { Ç: 'C', Ğ: 'G', Ö: 'O', Ş: 'S', Ü: 'U' };
const LOW_ASCII = { ç: 'c', ğ: 'g', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };
const asciiKey = (up) => up.replace(/İ/g, 'I').replace(/[ÇĞÖŞÜ]/g, (c) => ASCII_TR[c]);
const ASCII_DICT = new Map();
for (const w of DICT.values()) {
  const k = asciiKey(keyOf(w));
  if (!/^[A-Z]+$/.test(k)) continue;
  const v = w.replace(/[çğöşüâîû]/g, (c) => LOW_ASCII[c]);
  const old = ASCII_DICT.get(k);
  ASCII_DICT.set(k, old === undefined || old === v ? v : null);
}
// Türkçe harf içermeyen ama Türkçe olan, "i" ile başlayan kelimeler: baş harf "İ" ("İplik", "İsim"; "Intel" gibi yabancılar I kalır).
const TR_HEAD_I = new Set(['iplik', 'isim', 'ip', 'iskele', 'istif', 'ithal']);
/** Sözlükte bilinen kelime mi (büyük harfli yazımıyla)? Model kodu sezgisinde Türkçe kelimeleri ayırmak için (lib/sync/marintek.js). */
export const isKnownWord = (up) => {
  const k = String(up || '').replace(/İ/g, 'I');
  return DICT.has(k) || (/^[A-Z]+$/.test(k) && Boolean(ASCII_DICT.get(asciiKey(k))));
};
/** Düz eşleşen kelimeler. */
const FIXED = { MY: 'My', BY: 'by' };
/** Sözlükte (baştaki I yüzünden) bulunamayan sık yabancı kelimeler: I → i. */
const FOREIGN_WORDS = new Set('INTEL GIGABIT GAMING PRIME SERIES SERVER WHITE INSTANT CHARGING RAPID DESIGN UNIFI GIMBAL IMAGER TRIBAND HAVIT SAMSONITE CANVIO INTENSO EZVIZ FROSTBITE INVERTER INKJET INTERNET INDOOR INFINITY INSPIRE INTERACTIVE'.split(' '));

/** I içeren, büyük kalacak kısaltmalar (ünlü oranı düşük kısa kelimeler ayrıca sezgiyle). */
const I_ACRONYMS = new Set('AI AIO DPI DVI HDCVI CVI TVI IPC IPS IPX ITX PCI PCIE DIMM SODIMM UDIMM RDIMM SCSI IEC IEEE MIMO GBIC MIDI VIP PIR UI GUI CLI API IOS IOT SIM DIN VDI DJI ANSI WIFI XHDMI'.split(' '));

// Yabancı (İngilizce) kelime işaretleri: Türkçede olmayan harfler / harf öbekleri ve ekler.
const FOREIGN_RE = /[QWX]|TH|CH|PH|CK|GH|SH|OO|EE|EA|OU|[^AEIOUİÖÜ]Y[^AEIOUİÖÜ]|[^AEIOUİÖÜ]Y$|(?:ING|TION|SION|IVE|ITY|ICS|NESS|MENT|ABLE|IBLE)$/;

const BACK = new Set(['a', 'ı', 'o', 'u']);
const FRONT = new Set(['e', 'i', 'ö', 'ü']);
const VOWEL_UP = /[AEIİOÖUÜ]/;
const vowelCount = (w) => (w.match(/[AEIİOÖUÜ]/g) || []).length;

/**
 * Türkçe harfli kelimede her I için ünlü uyumuyla ı/i seçer (önce önceki ünlüye, yoksa sonrakine bakılır). prevVowel: kelimeden
 * önceki bilinen ünlü (sözlükten bulunan kök). Bağlamı olmayan I kalırsa null (kelime olduğu gibi bırakılır).
 */
function harmonyLower(word, prevVowel = null) {
  const chars = Array.from(word);
  const out = chars.map((c) => (c === 'I' ? null : c === 'İ' ? 'i' : lowerTr(c)));
  const vowelAt = (i) => (out[i] && (BACK.has(out[i]) || FRONT.has(out[i])) ? out[i] : null);
  for (let i = 0; i < chars.length; i++) {
    if (chars[i] !== 'I') continue;
    let v = null;
    for (let j = i - 1; j >= 0 && !v; j--) v = vowelAt(j);
    if (!v && prevVowel) v = prevVowel;
    if (!v) for (let j = i + 1; j < chars.length && !v; j++) if (chars[j] !== 'I') v = vowelAt(j);
    if (!v) return null;
    out[i] = FRONT.has(v) ? 'i' : 'ı';
  }
  // -bilir / -ebilir eki ünlü uyumuna uymaz ("TAŞINABILIR" → "taşınabilir").
  return out.join('').replace(/([ae])bılır(\p{L}*)$/u, '$1bilir$2');
}
const lastVowel = (s) => {
  const m = String(s).match(/[aeıioöuü](?=[^aeıioöuü]*$)/);
  return m ? m[0] : null;
};

/** I içeren kelimenin küçük hâli; emin olunamazsa null. trUpper: başlıkta "İ" var (I'lar ı demektir). */
function lowerWithI(up, trUpper) {
  if (I_ACRONYMS.has(up)) return undefined; // kısaltma: büyük kalır
  if (FOREIGN_WORDS.has(up)) return up.toLowerCase();
  const hit = DICT.get(up.replace(/İ/g, 'I')) || (/^[A-Z]+$/.test(up) ? ASCII_DICT.get(up) : null);
  if (hit) return hit;
  // Sözlükteki kök + ek ("GARANTILI" = garanti + li, "FINDIKLI" = fındık + lı).
  for (let n = up.length - 1; n >= 4; n--) {
    const stem = DICT.get(up.slice(0, n).replace(/İ/g, 'I'));
    if (stem) {
      const rest = harmonyLower(up.slice(n), lastVowel(stem));
      if (rest) return stem + rest;
      break;
    }
  }
  if (up.length <= 5 && vowelCount(up) * 3 <= up.length) return undefined; // ünlü oranı düşük kısa kelime: kısaltma
  const hasTr = /[ÇĞİÖŞÜ]/.test(up);
  if (!hasTr && FOREIGN_RE.test(up)) return up.replace(/I/g, 'i').toLocaleLowerCase('tr-TR');
  // Başlıkta "İ" varsa yazım Türkçe büyük harf kuralıyla yapılmıştır: ASCII "I" = ı. Sonuç ünlü uyumuna uymuyorsa ("RUIJIE")
  // kelime yabancıdır: olduğu gibi bırakılır.
  if (trUpper) {
    const t = Array.from(up).map((c) => (c === 'I' ? 'ı' : c === 'İ' ? 'i' : lowerTr(c))).join('');
    const vs = t.match(/[aeıioöuü]/g) || [];
    if (vs.every((v) => BACK.has(v)) || vs.every((v) => FRONT.has(v))) return t;
    return hasTr ? harmonyLower(up) : null;
  }
  if (hasTr) return harmonyLower(up);
  return null; // yabancı mı Türkçe mi belirsiz: olduğu gibi bırakılır
}

/** Tek bir (harf) kelimeyi düzenler; first: başlığın ilk kelimesi mi. */
function caseWord(up, first, trUpper) {
  if (!up) return up;
  if (ACRONYMS.has(up) || ROMAN.test(up)) return up;
  if (Object.prototype.hasOwnProperty.call(UNITS, up)) return UNITS[up];
  if (/\d/.test(up)) return up; // model kodu / ölçü
  if (Object.prototype.hasOwnProperty.call(FIXED, up)) return first ? upperTr(FIXED[up][0]) + FIXED[up].slice(1) : FIXED[up];
  const len = Array.from(up).length;
  if (len >= 2 && len <= 4 && !VOWEL_UP.test(up)) return up; // sesli harfsiz kısa kelime: kısaltma
  let lower;
  if (up.includes('I')) {
    lower = lowerWithI(up, trUpper);
    if (lower === undefined || lower === null) return up; // kısaltma ya da belirsiz: olduğu gibi
  } else {
    const hit = DICT.get(up.replace(/İ/g, 'I'));
    lower = hit || Array.from(up).map((c) => (c === 'İ' ? 'i' : lowerTr(c))).join('');
  }
  if (!first && SMALL.has(lower)) return lower;
  const head = Array.from(lower)[0];
  const orig = Array.from(up)[0];
  // İlk harf: kaynak "İ" ise İ; kaynak "I" ise ı → I, i → (Türkçe harfli kelimede) İ, yoksa I ("Inverter", "Intel").
  let headUp;
  if (orig === 'İ') headUp = 'İ';
  else if (orig === 'I') headUp = head === 'i' && (/[çğöşü]/.test(lower) || TR_HEAD_I.has(lower)) ? 'İ' : 'I';
  else headUp = upperTr(head);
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
  const trUpper = s.includes('İ');
  let index = 0;
  let prevOut = '';
  return s.replace(TOKEN, (tok, offset) => {
    const first = index++ === 0;
    let out;
    const prev = s[offset - 1];
    if ((prev === "'" || prev === '’') && /^\p{L}+$/u.test(tok)) {
      // Kesme işaretinden sonraki ek küçük yazılır; I ünlü uyumuyla (önceki kelimenin son ünlüsü).
      out = harmonyLower(tok, lastVowel(lowerTr(prevOut))) ?? tok;
    } else if (ACRONYMS.has(tok) || /\d/.test(tok)) {
      out = tok;
    } else {
      // Tire ile birleşik kelimeler parça parça ("SİYAH-BEYAZ" → "Siyah-Beyaz").
      out = tok
        .split(/([.+_-])/)
        .map((part, i) => (/^[.+_-]$/.test(part) || !part ? part : caseWord(part, first && i === 0, trUpper)))
        .join('');
    }
    prevOut = out;
    return out;
  });
}
