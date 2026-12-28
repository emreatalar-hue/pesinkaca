// karfoshop.com ürünlerinin sitedeki yeri (Emre'nin kararı, 2026-12-28: "kategorisi yoksa yeni aç"). Saf modül.
// - Sitede gerçekten uyan grup varsa ona girer: SanDisk (hafıza kartı, USB bellek, SSD) ve XGIMI (projeksiyon) → "Bilgisayar ve
//   Bileşenler" (bilgisayar; alt kategori başlık kurallarıyla: usb-hafiza / ssd-disk / projeksiyon), EZVIZ → "Güvenlik ve Kamera
//   Sistemleri" (guvenlik-sistemleri), DJI Romo robot süpürge → "Elektronik ve Aksesuar" › Süpürge ve temizlik, DJI Power güç
//   istasyonları → "Enerji Sistemleri" › Taşınabilir güç istasyonu.
// - Uyan grup olmayanlar yeni "Kamera ve Drone" bölümünün gruplarına girer (KARFO_GROUPS; lib/departments.js, lib/sync/groups.js,
//   lib/sync/subgroups.js). Alt kategori karfoshop kategori yolundan (Ticimax breadcrumb adresleri) ve başlıktan; başlık kuralları
//   (lib/sync/title-groups.js) karfo ürünlerinin yerini değiştirmez (lib/sync/run.js regroupByTitle).
// - Hiçbir kurala uymayan ürün markasının varsayılan grubuna "diger" alt kategorisiyle girer ve günlükte "eşlenmeyen kategori" sayılır.
import { subgroupFor } from './subgroups.js';

import { KARFO_GROUP_SLUGS } from './karfo-groups.js';

export { KARFO_DEPT, KARFO_GROUPS, KARFO_GROUP_SLUGS } from './karfo-groups.js';
const isKarfoGroup = (g) => KARFO_GROUP_SLUGS.includes(g);

const fold = (s) =>
  String(s || '')
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'i')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

// Drone aksesuarı sözcükleri (başlıkta geçiyorsa ürün drone değil, parça/aksesuardır).
const DRONE_ACC = /\b(battery|batarya|bataryasi|charging|charger|sarj|hub|propeller|pervane|guard|koruyucu|cover|kapak|bag|canta|case|kilif|filter|filtre|nd\d|cable|kablo|part|parca|landing|strap|adapter|adaptor|mount|holder|lens|controller|kumanda|rc ?n\d|rc ?pro|rc ?plus|rc ?2|goggles|gozluk|motion|remote|station|istasyon|module|modul|kit|car|antenna|anten|speaker|spotlight|light|cage|gimbal protector|sticker|tablet|monitor|receiver|transmitter|propellers|arm|kol|hood|screen|cleaner|bracket|braket|plate|payload|tripod|pole|harness|hoparlor|beacon|drop|delivery|connector|konnektor|extender|headband|dual gimbal|extension|uzatma)\b/;
// Combo paketler (Fly More, Combo) dronedir; "Combo" geçen aksesuar kiti ise değil.
const IS_COMBO = /\b(fly more combo|combo)\b/;
const PROFESSIONAL = /\b(matrice|m30|m350|m300|m400|mavic 3 ?(e|t|m|enterprise|thermal|multispectral)|mavic 3e|mavic 3t|mavic 3m|enterprise|agras|inspire|flycart|matrice 4)\b/;
const FPV = /\b(avata|fpv)\b/;
const DRONE_FAMILY = /\b(mavic|mini|air ?\d|air ?s|avata|fpv|neo|flip|lito|matrice|inspire|phantom|spark|tello|agras|flycart|m30|m350|m300|m400)\b/;

/** DJI drone ailesi ürününün yeri (drone ya da parça/aksesuar). */
function droneSide(t, crumbs) {
  if (/\b(zenmuse|payload|psdk|speaker|spotlight|hoparlor|beacon)\b/.test(t)) return { group: 'drone-aksesuarlari', subgroup: 'faydali-yuk' };
  if (/\b(flighthub|terra|modify|software|yazilim|license|lisans|plan|care)\b/.test(t) || [...crumbs].some((c) => /yazilim/.test(c))) return { group: 'drone-aksesuarlari', subgroup: 'yazilim' };
  if (/\b(dock|d rtk|rtk ?\d? ?(module|station|istasyon)|gnss|base station|multifunctional station|survey pole)\b/.test(t) || [...crumbs].some((c) => /dock|rtk-sabit|d-rtk/.test(c))) return { group: 'drone-aksesuarlari', subgroup: 'rtk-istasyon' };
  // Combo / Fly More Combo paketleri dronedir (batarya sayısı adda yazsa da); "Fly More Kit" gibi kitler aksesuardır.
  const acc = DRONE_ACC.test(t) && !IS_COMBO.test(t);
  if (acc) {
    if (/\b(battery|batarya|bataryasi|charging|charger|sarj|hub|power)\b/.test(t)) return { group: 'drone-aksesuarlari', subgroup: 'batarya-sarj' };
    if (/\b(controller|kumanda|rc|remote|goggles|gozluk|motion|headband)\b/.test(t)) return { group: 'drone-aksesuarlari', subgroup: 'kumanda' };
    if (/\b(filter|filtre|nd\d+|lens)\b/.test(t)) return { group: 'drone-aksesuarlari', subgroup: 'filtre' };
    if (/\b(bag|canta|case|kilif|cover|kapak|guard|koruyucu|protector|storage|sticker|hood)\b/.test(t)) return { group: 'drone-aksesuarlari', subgroup: 'canta-koruma' };
    if (/\b(propeller|propellers|pervane|part|parca|arm|kol|landing|module|modul|cable|kablo|connector|konnektor|extender|dual gimbal)\b/.test(t)) return { group: 'drone-aksesuarlari', subgroup: 'pervane-parca' };
    if (crumbs.has('faydali-yukler-ve-aksesuarlar')) return { group: 'drone-aksesuarlari', subgroup: 'faydali-yuk' };
    return { group: 'drone-aksesuarlari', subgroup: 'diger' };
  }
  if (/\b(goggles|gozluk|rc ?plus|rc ?pro|rc ?n\d|rc ?2|motion controller|remote controller)\b/.test(t) && !IS_COMBO.test(t)) return { group: 'drone-aksesuarlari', subgroup: 'kumanda' };
  if (PROFESSIONAL.test(t) || crumbs.has('enterprise')) return { group: 'drone', subgroup: 'profesyonel' };
  if (FPV.test(t)) return { group: 'drone', subgroup: 'fpv' };
  return { group: 'drone', subgroup: 'kamerali' };
}

const ACC_WORDS = /\b(battery|batarya|charging|charger|sarj|hub|cable|kablo|adapter|adaptor|mount|holder|clamp|tutucu|case|kilif|cover|kapak|bag|canta|strap|aski|extension|rod|cubuk|tripod|handle|grip|kit|protector|koruyucu|lens|filter|filtre|light|isik|frame|cerceve|housing|module|modul|part|parca|screen|ekran|remote|kumanda|stand|plate|bracket|neck|wrist|bike|helmet|kask|chest|suction|selfie stick|float|magnetic|manyetik|receiver|alici|clip|klips|windscreen|cage|tracking)\b/;

/**
 * Ürünün yeri. crumbs: karfoshop kategori adresleri (breadcrumb urlKod, küçük harf, baştaki "/" olmadan), category: liste kaydındaki
 * kategori adı, title: karfoshop başlığı, brand: sitedeki marka. Dönüş: { group, subgroup, by } (by: 'kategori' | 'başlık' | 'varsayılan').
 */
export function placeKarfo({ crumbs = [], category = '', title = '', brand = '' }) {
  const c = new Set((crumbs || []).map((x) => String(x || '').toLowerCase().replace(/^\/+/, '')));
  const has = (re) => [...c].some((x) => re.test(x));
  const t = fold(title);
  const cat = fold(category);
  const b = fold(brand);
  const r = (group, subgroup, by = 'kategori') => ({ group, subgroup: subgroup || 'diger', by });

  // Mevcut gruplara uyanlar.
  if (b === 'sandisk') {
    if (has(/ssd/) || /\bssd\b/.test(t)) return r('bilgisayar', 'ssd-disk');
    if (has(/hafiza|flash|sandisk-aksesuar/)) return r('bilgisayar', 'usb-hafiza');
    const sg = subgroupFor('bilgisayar', title);
    return r('bilgisayar', sg === 'diger' ? 'usb-hafiza' : sg, 'başlık');
  }
  if (b === 'xgimi') return r('bilgisayar', 'projeksiyon');
  if (b === 'ezviz') return r('guvenlik-sistemleri', /solar|panel/.test(t) ? 'kablo-aksesuar' : subgroupFor('guvenlik-sistemleri', title));
  if (b === 'dji' && /\bromo\b/.test(t)) return r('elektronik', 'supurge', 'başlık');
  if (b === 'dji' && (has(/power-station|dji-power/) || /\bdji power\b|\bpower (station|\d{3,4})\b/.test(t))) return r('enerji-sistemleri', 'guc-istasyonu');

  if (b === 'nikon') {
    // Önce karfoshop kategorisi, sonra başlık ("Z5 Kit W/NIKKOR 24-50mm" bir fotoğraf makinesidir; objektif değil).
    if (has(/durbun/)) return r('durbunler', 'diger');
    if (has(/kompakt/)) return r('fotograf-makineleri', 'kompakt');
    if (has(/dslr-fotograf/)) return r('fotograf-makineleri', 'dslr');
    if (has(/aynasiz-fotograf|fotograf-makine/)) return r('fotograf-makineleri', 'aynasiz');
    if (has(/dslr-objektif/)) return r('objektifler', 'dslr-objektif');
    if (has(/objektif/)) return r('objektifler', 'aynasiz-objektif');
    const acc = /\b(battery|charger|batarya|sarj|adapter|adaptor|strap|grip|remote|ftz|cable|kablo|case|kilif|bag|canta)\b/.test(t);
    if (has(/aksesuar/) || acc) return r('fotograf-aksesuarlari', /\b(battery|charger|batarya|sarj|en el|mh)\b/.test(t) ? 'batarya-sarj' : 'diger');
    if (/\b(aculon|prostaff|monarch|action|travelite|sportstar|binocular|durbun)\b/.test(t)) return r('durbunler', 'diger', 'başlık');
    if (/\b(camera|kamera|body|kit|vlogger)\b/.test(t)) return r('fotograf-makineleri', /\bcoolpix\b/.test(t) ? 'kompakt' : /\bd\d{3,4}\b/.test(t) ? 'dslr' : 'aynasiz', 'başlık');
    if (/\bnikkor\b|\b\d+(-\d+)? ?mm\b/.test(t)) return r('objektifler', /\baf ?[sp]\b|\bdx\b/.test(t) && !/\bz\b/.test(t) ? 'dslr-objektif' : 'aynasiz-objektif', 'başlık');
    return r('fotograf-aksesuarlari', 'diger', 'varsayılan');
  }

  if (b === 'polaroid') {
    // Önce karfoshop kategorisi: kamera kategorisindeki "kamera + film" paketleri kameradır.
    if (has(/polaroid-kamera|polaroid-(now|go|flip)/)) return r('anlik-fotograf', 'kamera');
    if (has(/polaroid-film|film/)) return r('anlik-fotograf', 'film');
    if (has(/yazici|hi-?print/)) return r('anlik-fotograf', /\b(cartridge|kartus|paper)\b/.test(t) ? 'film' : 'yazici');
    if (has(/aksesuar/)) return r('anlik-fotograf', 'aksesuar');
    if (/\b(cartridge|kartus|paper)\b/.test(t) || (/\bfilm\b/.test(t) && !/\b(camera|kamera|bundle|kit)\b/.test(t))) return r('anlik-fotograf', 'film', 'başlık');
    if (/\b(printer|hiprint|hi print|yazici)\b/.test(t)) return r('anlik-fotograf', 'yazici', 'başlık');
    if (/\b(strap|aski|case|kilif|bag|canta|album|frame|filter|lens|tripod)\b/.test(t) && !/\b(camera|kamera)\b/.test(t)) return r('anlik-fotograf', 'aksesuar', 'başlık');
    return r('anlik-fotograf', 'kamera', 'başlık');
  }

  if (b === 'acton') {
    if (/\b(paper|kagit|cartridge|kartus|rolls?)\b/.test(t) || has(/kartus|kagit/)) return r('anlik-fotograf', 'film');
    if (/\bprinter\b|yazici/.test(t)) return r('anlik-fotograf', 'yazici');
    if (/\binstant print camera\b|\binstant camera\b/.test(t)) return r('anlik-fotograf', 'kamera', 'başlık');
    if (/\bcar camera\b|arac/.test(t) || has(/arac-kamera/)) return r('aksiyon-kamera', 'arac-kamerasi');
    if (/\baction camera\b|aksiyon/.test(t)) return r('aksiyon-kamera', 'aksiyon');
    if (has(/cocuk/) || /\b(kids|cocuk|selfie|selfix|picco|flex|retro|photo camera|digital photo)\b/.test(t)) return r('aksiyon-kamera', 'cocuk-kamerasi');
    if (has(/vlog/) || /\bvlog\b/.test(t)) return r('aksiyon-kamera', 'aksiyon');
    return r('aksiyon-kamera', 'aksesuar', 'varsayılan');
  }

  if (b === 'dji') {
    // Mikrofonlar.
    if (/\bmic\b|mikrofon/.test(t) || has(/dji-mic|^mic/) || /mikrofon/.test(cat)) {
      const set = /\b(\d ?tx|tx|rx|transmitter|receiver|verici|alici)\b/.test(t) || /^dji mic( mini| \d+s?| mini \d+s?)?$/.test(t);
      return r('kablosuz-mikrofon', set ? 'mikrofon-seti' : 'aksesuar');
    }
    // Gimballar (kamera: Ronin / RS; telefon: Osmo Mobile / OM).
    if (/\b(ronin|rs ?\d|rs ?\d ?(pro|mini)|rsc ?\d)\b/.test(t) || has(/ronin|dji-rs|rs-\d|djirs/)) return r('gimbal', ACC_WORDS.test(t) && !/\bcombo\b/.test(t) ? 'aksesuar' : 'kamera-gimbal');
    if (/\b(osmo mobile|om ?\d|om se)\b/.test(t) || has(/omserisi|osmo-mobile|osmomobile|om-/) || /gimbal/.test(cat)) return r('gimbal', ACC_WORDS.test(t) && !/\bcombo\b/.test(t) ? 'aksesuar' : 'telefon-gimbal');
    // Aksiyon / cep / 360 kameralar.
    if (/\b(osmo action|action ?\d|osmo 360|osmo pocket|pocket ?\d|osmo nano|osmo extreme|osmo)\b/.test(t) || has(/osmo|pocket|action|360|nano/)) {
      const accessory = ACC_WORDS.test(t) && !/\bcombo\b/.test(t);
      if (accessory) return r('aksiyon-kamera', 'aksesuar');
      if (/\b360\b/.test(t)) return r('aksiyon-kamera', 'kamera-360');
      if (/\bpocket\b/.test(t)) return r('aksiyon-kamera', 'cep-kamera');
      return r('aksiyon-kamera', 'aksiyon');
    }
    // Dronlar ve parçaları.
    if (DRONE_FAMILY.test(t) || has(/dron|mavic|mini|avata|neo|flip|lito|matrice|enterprise|dock|rtk|yazilim|faydali|phantom|inspire|air/) || /\b(tb\d+|wb\d+|bs\d+|zenmuse|d rtk|dock|flighthub|intelligent flight battery|goggles|rc ?n\d|rc ?plus|rc ?pro|motion controller)\b/.test(t)) {
      return { ...droneSide(t, c), by: 'kategori' };
    }
    if (/\b(battery|charging|charger|propeller)\b/.test(t)) return r('drone-aksesuarlari', /\bpropeller\b/.test(t) ? 'pervane-parca' : 'batarya-sarj', 'başlık');
    return r('drone-aksesuarlari', 'diger', 'varsayılan');
  }

  // PGYTECH (bugün karfoshop'ta ürünü yok; gelirse): drone, aksiyon kamera, gimbal ve fotoğraf makinesi aksesuarları başlıktan.
  if (b === 'pgytech') {
    if (/\b(mavic|mini|air ?\d|avata|neo|flip|drone|dji (fpv|rc)|goggles)\b/.test(t)) {
      if (/\b(filter|filtre|nd\d+|cpl|lens)\b/.test(t)) return r('drone-aksesuarlari', 'filtre', 'başlık');
      if (/\b(bag|canta|case|kilif|backpack|cover|guard|protector|hood)\b/.test(t)) return r('drone-aksesuarlari', 'canta-koruma', 'başlık');
      return r('drone-aksesuarlari', 'diger', 'başlık');
    }
    if (/\b(osmo action|action ?\d|osmo 360|osmo pocket|pocket ?\d|gopro|insta360)\b/.test(t)) return r('aksiyon-kamera', 'aksesuar', 'başlık');
    if (/\b(gimbal|ronin|rs ?\d|osmo mobile)\b/.test(t)) return r('gimbal', 'aksesuar', 'başlık');
    return r('fotograf-aksesuarlari', 'diger', 'başlık');
  }

  // Bilinmeyen marka: ana sayfa/menüye uygun genel yer.
  return r('fotograf-aksesuarlari', 'diger', 'varsayılan');
}

/** Yerleşim sonucu sitede tanımlı mı (grup bilinen, alt kategori grubun alt kategorilerinden ya da 'diger'). */
export const knownPlace = (p, subsOf) => Boolean(p?.group) && (p.subgroup === 'diger' || (subsOf(p.group) || []).some((s) => s.slug === p.subgroup));
export { isKarfoGroup };
