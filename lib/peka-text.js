// PEKA metin yardımcıları (saf modül; hem sunucuda hem tarayıcıda kullanılır):
// - Hafif Markdown çözümleyici: yalnız paragraf, madde/numaralı liste, **kalın** ve [bağlantı](adres). Çıktı düz bir ağaçtır; tarayıcı
//   React öğeleriyle çizer (dangerouslySetInnerHTML yok), bu yüzden metindeki HTML hiçbir zaman HTML olarak işlenmez.
// - Bağlantı denetimi: site içi göreli adresler (/urun/…, /kategori/… — "//" ile başlayanlar değil) ve https adresleri; diğer her şey düz metin.
// - Modele giden metinden kişisel veri ayıklama (telefon, e-posta, T.C. kimlik no, IBAN, kart numarası).
// - "Gerçek biriyle görüşmek istiyorum" algısı, WhatsApp mesajı, görüşme no.

// Site içi bağlantılar yalnız ürün, kategori ve bilgi/sözleşme sayfalarına (app/ altındaki gerçek yollar).
const INTERNAL = /^\/(?:(?:urun|kategori)\/[a-z0-9-]+(?:\/[a-z0-9-]+)?|kvkk|iade-ve-cayma|mesafeli-satis-sozlesmesi|on-bilgilendirme|cerez-politikasi|iletisim|hakkimizda|siparis-takip|sepet|teklif|ara\?q=[^\s#]{1,120})(?:#[a-z0-9-]{1,40})?$/;

/** Alan adı izin listesinde mi (aynı ya da alt alan adı). */
const hostAllowed = (host, hosts) => {
  const h = String(host).toLowerCase();
  for (const a of hosts || []) {
    const x = String(a).toLowerCase();
    if (h === x || h.endsWith(`.${x}`) || x.endsWith(`.${h}`)) return true;
  }
  return false;
};

/**
 * Bağlantı adresi güvenli mi? Dönüş: { href, external } ya da null. Dış (https) bağlantı yalnız hosts (o yanıtta web aramasında /
 * okumasında geçen alan adları) içindeyse; hosts verilmezse dış bağlantı yok.
 */
export function safeHref(raw, hosts = null) {
  const s = String(raw || '').trim();
  if (!s || s.length > 500 || /[\s"'<>\\`]/.test(s)) return null;
  if (s.startsWith('/')) return INTERNAL.test(s) ? { href: s, external: false } : null;
  if (/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?(?:[/?#][^\s]*)?$/i.test(s)) {
    try {
      const u = new URL(s);
      if (u.protocol !== 'https:' || u.username || u.password) return null;
      if (!hostAllowed(u.hostname, hosts)) return null;
      return { href: u.href, external: true };
    } catch {
      return null;
    }
  }
  return null;
}

/** Satır içi öğeler: [{ t: 'text', v }, { t: 'b', c: [...] }, { t: 'a', href, external, c: [...] }] */
export function parseInline(text, depth = 0, hosts = null) {
  const out = [];
  const s = String(text ?? '');
  const push = (v) => {
    if (!v) return;
    const last = out[out.length - 1];
    if (last && last.t === 'text') last.v += v;
    else out.push({ t: 'text', v });
  };
  let i = 0;
  while (i < s.length) {
    // **kalın**
    if (depth < 2 && s.startsWith('**', i)) {
      const end = s.indexOf('**', i + 2);
      if (end > i + 2) {
        out.push({ t: 'b', c: parseInline(s.slice(i + 2, end), depth + 1, hosts) });
        i = end + 2;
        continue;
      }
    }
    // [metin](adres)
    if (s[i] === '[' && depth < 2) {
      const close = s.indexOf('](', i + 1);
      const end = close > i ? s.indexOf(')', close + 2) : -1;
      if (close > i + 1 && end > close + 2 && !s.slice(i + 1, close).includes('[')) {
        const label = s.slice(i + 1, close);
        const link = safeHref(s.slice(close + 2, end), hosts);
        if (link) out.push({ t: 'a', href: link.href, external: link.external, c: parseInline(label, depth + 1, hosts) });
        else push(label);
        i = end + 1;
        continue;
      }
    }
    // Çıplak site içi ürün adresi (/urun/…) bağlantıya dönüşür.
    if (s.startsWith('/urun/', i) && (i === 0 || /[\s(]/.test(s[i - 1]))) {
      const m = /^\/urun\/[a-z0-9-]{1,200}/.exec(s.slice(i));
      if (m) {
        out.push({ t: 'a', href: m[0], external: false, c: [{ t: 'text', v: m[0] }] });
        i += m[0].length;
        continue;
      }
    }
    const next = s.slice(i + 1).search(/\*\*|\[|\/urun\//);
    const stop = next < 0 ? s.length : i + 1 + next;
    push(s.slice(i, stop));
    i = stop;
  }
  return out;
}

/**
 * Blok öğeler: [{ t: 'p', c }, { t: 'ul', items: [c, …] }, { t: 'ol', items }]. Başlık işaretleri (#) düz metne indirgenir,
 * kod bloğu işaretleri atılır. hosts: dış bağlantıya izin verilen alan adları (yoksa dış bağlantı düz metin olur). Boş satır paragrafı böler; tek satır sonu paragraf içinde { t: 'br' } olur.
 */
export function parseMarkdownLight(text, hosts = null) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').replace(/```[a-z]*\n?/gi, '').split('\n');
  const blocks = [];
  let para = [];
  let list = null;
  const flushPara = () => {
    if (para.length) {
      const c = [];
      para.forEach((l, n) => {
        if (n) c.push({ t: 'br' });
        c.push(...parseInline(l, 0, hosts));
      });
      blocks.push({ t: 'p', c });
    }
    para = [];
  };
  const flushList = () => {
    if (list) blocks.push(list);
    list = null;
  };
  for (const raw of lines) {
    const line = raw.replace(/^\s{0,3}#{1,6}\s+/, '').trimEnd();
    const ul = /^\s*[-*•]\s+(.*)$/.exec(line);
    const ol = /^\s*\d{1,2}[.)]\s+(.*)$/.exec(line);
    if (ul || ol) {
      flushPara();
      const kind = ul ? 'ul' : 'ol';
      if (!list || list.t !== kind) {
        flushList();
        list = { t: kind, items: [] };
      }
      list.items.push(parseInline((ul || ol)[1], 0, hosts));
      continue;
    }
    if (!line.trim()) {
      flushPara();
      flushList();
      continue;
    }
    flushList();
    para.push(line.trim());
  }
  flushPara();
  flushList();
  return blocks;
}

/** Ağaçtaki düz metin (testler ve özetler için). */
export const blocksText = (blocks) =>
  blocks
    .map((b) => {
      const inl = (c) => c.map((x) => (x.t === 'text' ? x.v : x.t === 'br' ? '\n' : inl(x.c))).join('');
      return b.t === 'p' ? inl(b.c) : b.items.map(inl).join('\n');
    })
    .join('\n\n');

// ---------------------------------------------------------------- Kişisel veri ayıklama (modele gönderilen kopya)

/** Kart numarası denetimi (Luhn); 13–19 hane. Model kodu gibi rastgele sayılar gizlenmez. */
function luhn(raw) {
  const d = String(raw).replace(/\D/g, '');
  if (d.length < 13 || d.length > 19) return false;
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}
/** T.C. kimlik no denetimi (11 hane, resmî algoritma); rastgele 11 haneli ürün kodları gizlenmez. */
function tckn(d) {
  if (!/^[1-9]\d{10}$/.test(d)) return false;
  const n = [...d].map(Number);
  const odd = n[0] + n[2] + n[4] + n[6] + n[8];
  const even = n[1] + n[3] + n[5] + n[7];
  if ((((odd * 7 - even) % 10) + 10) % 10 !== n[9]) return false;
  return n.slice(0, 10).reduce((a, b) => a + b, 0) % 10 === n[10];
}

// Türkçe harfler (büyük/küçük) — JS \b Türkçe harfleri sözcük saymaz; sınırlar bununla kurulur.
const UP = 'A-ZÇĞİÖŞÜ';
const LO = 'a-zçğıiöşü';
const L = `${UP}${LO}âîû`;
const NB = `(?<![${L}0-9])`; // önünde harf/rakam yok
const NA = `(?![${L}0-9])`; // ardında harf/rakam yok
const CAP = `[${UP}][${LO}âîû]{1,40}`;
const WORD = `[${L}]{1,40}`;
// Ad: büyük harfle 1–3 sözcük ya da küçük harfle 1–2 sözcük.
const NAME = `(?:${CAP}(?:\\s{1,3}${CAP}){0,2}|[${LO}]{1,40}(?:\\s{1,3}[${LO}]{1,40})?)`;
// Plaka harfleri birim kısaltması olmamalı (16 GB 512, 12 V 60 Ah gibi teknik metin gizlenmesin).
const UNITS = new Set(['GB', 'MB', 'TB', 'KB', 'HP', 'KW', 'KVA', 'V', 'W', 'A', 'AH', 'MAH', 'MM', 'CM', 'KG', 'LT', 'L', 'BAR', 'PSI', 'RPM', 'DB', 'HZ', 'CC', 'M', 'G', 'X', 'IP', 'TL', 'USD', 'EUR', 'PK', 'S', 'F', 'D', 'T', 'MAX', 'MIN', 'AY', 'YIL', 'DK', 'SN', 'SA', 'KM', 'ML', 'GR', 'TON', 'MT', 'LUX', 'LM', 'NM', 'KN', 'AC', 'DC', 'AT', 'PH', 'LB', 'LBS', 'KGF', 'FT', 'GPH', 'LPH', 'LPM', 'GPM', 'WH', 'KWH', 'OHM', 'BIN', 'INC', 'VDC', 'VAC', 'OZ']);
// Sayının ardından gelince onu ölçü yapan birimler (VE, AT, NO gibi sıradan sözcükler yok).
const MEASURE = new Set(['GB', 'MB', 'TB', 'HP', 'BG', 'KW', 'KVA', 'V', 'W', 'A', 'AH', 'MAH', 'WH', 'KWH', 'VDC', 'VAC', 'VOLT', 'WATT', 'AMPER', 'MM', 'CM', 'M', 'KM', 'METRE', 'KG', 'GR', 'G', 'TON', 'LB', 'LBS', 'KGF', 'LT', 'L', 'ML', 'LITRE', 'LİTRE', 'BAR', 'PSI', 'RPM', 'DB', 'HZ', 'CC', 'TL', 'USD', 'EUR', 'LUX', 'LM', 'NM', 'KN', 'KNOT', 'FT', 'INC', 'İNÇ', 'GPH', 'LPH', 'LPM', 'GPM', 'OHM', 'OZ', 'ADET', 'YIL', 'AY', 'VA', 'LÜMEN', 'LUMEN', 'LIRA', 'DEVIR', 'PARMAK', 'CM3', 'KVAR', 'BIT', 'DEREC']);
/** Araç kalıpları için küçük harfli, Türkçe işaretsiz karşılık; uzunluk değişmez ("TIRIMIZ", "Şoförümüz" → "tirimiz", "soforumuz"). */
const FOLD = { İ: 'i', I: 'i', ı: 'i', Ş: 's', ş: 's', Ç: 'c', ç: 'c', Ğ: 'g', ğ: 'g', Ö: 'o', ö: 'o', Ü: 'u', ü: 'u' };
const plain = (t) => t.replace(/[İIıŞşÇçĞğÖöÜü]/g, (c) => FOLD[c]).replace(/[A-Z]/g, (c) => c.toLowerCase());
const POSS = '(?:m|miz|[iu]|s[iu]|[iu]n|[iu]m(?:[iu]z)?)?(?:y?l[ae])?';
const CARS = '(?:arac|arab|araba|tir|kamyon(?:et)?|sofor|pikap|panelvan|minibus|otobus|otomobil|cekici|taksi|vasita|jeep|romork|motosiklet)';
/** Araçtan ya da gelişten söz eden sözcükler (plaka kuralı; plain ile sadeleşmiş metinde). */
const VEHICLE = new RegExp(`(?<![a-z])(?:arac|araba|tir${POSS}(?![a-z])|cekici|pikap|panelvan|taksi|romork|otomobil|kamyon|minibus|motorum|motosiklet|gelece[gk]|geliyor|gelir|geldi|gelsin|sofor|nakliye|kurye|servis|otobus|vasita|jeep|teslim\\s{1,2}al|kapida)`);
const VEHICLE_BEFORE = new RegExp(`(?<![a-z])${CARS}${POSS}\\s{0,2}:?\\s{0,2}$`);
// Ardındaki sözcük: ekli hâl ("… aracımla", "… kamyonumuz"), yalın hâl + geliş / zaman sözcüğü ("… araç yarın"), "… ile geleceğim". "64 GB 128 araç kamerası" ürün sorusudur.
const POSS_AFTER = '(?:m|miz|s[iu]|[iu]n|[iu]m(?:[iu]z)?)?(?:y?l[ae])';
const VEHICLE_AFTER = new RegExp(`^\\s{0,2}\\(?(?:${CARS}(?:${POSS_AFTER}|m|miz|s[iu]|[iu]|[iu]m(?:[iu]z)?)(?![a-z])(?!\\s{1,3}icin)|${CARS}(?:\\)|[.,;!]|\\s{0,3}$|\\s{1,3}(?:kapi|gel|yol|vari|bekl|ile\\s|bugun|yarin|simdi|aksam|sabah|ogle|saat\\s|al(?:acak|sin)))|ile\\s{1,3}(?:gelece[gk]i|geliyoru|geldi[mk]|gelirim))`);
const PLATE_LINK = new Set(['VE', 'ILE', 'ILA', 'YA', 'DA', 'DE']);

// Telefon sayılmayan numaralar: "Fatura no: 2024000123", "sipariş/seri/parça/ürün/model/stok/takip/kargo/kod/ref no …".
const PHONE_NOT_CODE = '(?<!(?:(?:fatura|sipari[şs]|seri|par[çc]a|[üu]r[üu]n|model|stok|takip|kargo)\\s{0,3}(?:no|numaras[ıi]|numara|kodu)|kod|kodu|ref|referans)\\s{0,3}[:#.]?\\s{0,3})';
// Sokak/cadde sözcüğünden sonra gelince ürün adı olan sözcükler.
const STREET_PRODUCT = '(?:[Ll]amba|[Aa]rmatür|[Aa]ydınlatma|[Aa]ydinlatma|[Dd]ireğ|[Dd]ireg|[Dd]irek|[Tt]ipi|[Bb]ank|[Ss]üpürge|[Ss]upurge|[Pp]rojektör|[Pp]rojektor|[Iı]şığı|[Ii]sigi|[Ll]ed|LED|[Kk]öpe|[Kk]ope)';
// Sokak sözcükleri (büyük/küçük ilk harf; noktasız sk/cd yalnız sayıdan sonra, ayrı kuralda).
const STREET_WORD = '(?:[Ss]okağı|[Ss]okak|[Ss]okagi|[Cc]addesi|[Cc]adde|[Bb]ulvarı|[Bb]ulvari|[Bb]ulvar|[Ss]k\\.|[Ss]ok\\.|[Cc]d\\.|[Cc]ad\\.|[Bb]lv\\.|[Bb]ulv\\.)';
// Kapı numarası: isteğe bağlı no/numara + 1–4 hane, isteğe bağlı harf, isteğe bağlı /N, ardından birim yok (W, V, watt, lm, cm, mm, m, adet, TL…);
// "450 numara" biçimi de.
const UNIT_AFTER = '(?:[wWvV]|[wW]att|[lL]m|[lL][üu]men|[cC][mM]|[mM][mM]|[mM]|[mM]etre|[aA]det|TL|tl|[kK]g|[aA]h|[kK][wW]|HP|hp|[lL]t|[lL]|[kK]ap[ıi]|[tT]ane|[mM]t|[xX]|[şŞs]erit|[yY][ıi]l|[aA]y|[\'’]\\s?[lL][üuıi])';
const STREET_TAIL = `(?:\\s{0,3},?\\s{0,3}(?:(?:[Nn]o|[Nn]umara)\\s{0,3}[:.]?\\s{0,3})?\\d{1,4}(?!\\d)(?!\\s{0,3}(?:${UNIT_AFTER}(?![${'A-ZÇĞİÖŞÜa-zçğıiöşüâîû'}])|[şŞs]erit|[tT]ane|[aA]det))[a-zA-Z]?(?![${'A-ZÇĞİÖŞÜa-zçğıiöşüâîû'}0-9])(?:\\s{0,3}\\/\\s{0,3}\\d{1,4})?(?:\\s{1,3}[Nn]umara(?![${'A-ZÇĞİÖŞÜa-zçğıiöşüâîû'}]))?)`;
/** Sokak eşleşmesi: sokak sözcüğünden önceki sözcük marka/ürün sözcüğüyse ("Solar Sokak 100W") gizlenmez. */
const streetMatch = (m) => {
  const before = m.split(/\s+(?=(?:sokağı|sokak|sokagi|caddesi|cadde|bulvarı|bulvari|bulvar|sk\.|sok\.|cd\.|cad\.|blv\.|bulv\.)(?![a-zçğıöşü]))/i)[0];
  const w = before.trim().split(/\s+/).pop() || '';
  return /\p{L}/u.test(w) && isBrandWord(w) ? m : '[adres]';
};
// Kod/numara bağlamı: "Sipariş No", "parça no", "Seri No", "ürün/model no", "stok kodu", "takip no" … adres sayılmaz.
const NOT_CODE = '(?<!(?:sipari[şs]|par[çc]a|seri|[üu]r[üu]n|model|katalog|stok|referans|ref|fatura|takip|kargo|part|kod|kodu)\\s{0,3})';
// Adres işareti (önceki 40 karakterde): mahalle, sokak, cadde, bulvar, apt., site, [adres] yer tutucusu, "adresim".
const ADDRESS_CUE = /(?:mah\.|mahalle|mh\.|sk\.|sok\.|cd\.|cad\.|blv\.|(?:sokak|soka[ğg][ıi]|cadde(?:si)?|bulvar[ıi]?)(?!\s{0,3}(?:lamba|armat[üu]r|ayd[ıi]nlatma|dire[kğg]|tipi|bank|s[üu]p[üu]rge|projekt[öo]r|[ıi][şs][ıi][ğg][ıi]|led|k[öo]pe))|\d{1,5}\s{0,3}(?:sk|sok|cd|cad)(?![a-zçğıöşü])|apt\.?|apartman|sitesi|\[adres\]|adres(?:im|imiz)(?![a-zçğıöşü])|adres(?:i)?\s{0,3}[:\-])/i;
/** Eşleşme yalnız önündeki 40 karakterde adres işareti varsa gizlenir. */
const nearCue = (...args) => {
  const m = args[0];
  const str = args[args.length - 1];
  const at = args[args.length - 2];
  return typeof str === 'string' && ADDRESS_CUE.test(str.slice(Math.max(0, at - 40), at)) ? '[adres]' : m;
};
// "Ben X," kalıbında ad sayılmayan sıradan sözcükler.
const BEN_WORDS = new Set(['de', 'da', 'bir', 'bu', 'şu', 'su', 'o', 'size', 'sizi', 'sizden', 'sana', 'hep', 'yine', 'çok', 'cok', 'şimdi', 'simdi', 'artık', 'artik', 'zaten', 'sadece', 'aslında', 'aslinda', 'ise', 'ki', 'mi', 'mı', 'evet', 'hayır', 'hayir', 'tamam', 'yani', 'galiba', 'herhalde', 'bence', 'bile', 'dün', 'dun', 'bugün', 'bugun', 'yarın', 'yarin', 'geçen', 'gecen', 'daha', 'hiç', 'hic', 'onu', 'bunu', 'şunu', 'sunu', 'müşteriyim', 'musteriyim']);

// Ad sayılmayan özel adlar (Emre'nin kontrolü, 2026-12-24): asistanın adı, site adı, 81 il ve marka adları ("Merhaba Peka,", "Merhaba Stihl,",
// "Ben İzmir,", "Bosch Bey"). Katalogdaki markalar sunucuda açılışta eklenir (lib/peka-service.js → setNeverNames); bu liste yedektir.
const nameKey = (s) => String(s || '').toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
// Ad ya da soyadı olarak da çok kullanılan iller (Aydın, Karaman, Sakarya) listede yok: "Ben Aydın," gizlenir.
const CITIES = 'Adana Adıyaman Afyonkarahisar Afyon Ağrı Amasya Ankara Antalya Artvin Balıkesir Bilecik Bingöl Bitlis Bolu Burdur Bursa Çanakkale Çankırı Çorum Denizli Diyarbakır Edirne Elazığ Erzincan Erzurum Eskişehir Gaziantep Giresun Gümüşhane Hakkari Hatay Isparta Mersin İstanbul İzmir Kars Kastamonu Kayseri Kırklareli Kırşehir Kocaeli Konya Kütahya Malatya Manisa Kahramanmaraş Maraş Mardin Muğla Muş Nevşehir Niğde Ordu Rize Samsun Siirt Sinop Sivas Tekirdağ Tokat Trabzon Tunceli Şanlıurfa Urfa Uşak Van Yozgat Zonguldak Aksaray Bayburt Kırıkkale Batman Şırnak Bartın Ardahan Iğdır Yalova Karabük Kilis Osmaniye Düzce Türkiye';
const BRANDS = ['Peka', 'Peşinkaça', 'Pesinkaca', 'Peşin', 'Zentra', 'Honda', 'Yamaha', 'Suzuki', 'Tohatsu', 'Parsun', 'Mercury', 'Evinrude', 'Stihl', 'Bosch', 'Makita', 'Husqvarna', 'Kadmec', 'Nutmec', 'Sublue', 'Suca', 'GoldMoto', 'Gold Moto', 'GM Power', 'Dalle', 'Torqeedo', 'ePropulsion', 'DJI', 'Apple', 'Samsung', 'Lenovo', 'Asus', 'Hikvision', 'Dahua', 'Minn Kota', 'Vetus', 'X-Cape', 'Tomking', 'Asiwo', 'Highfield', 'Fenglin', 'GardenPro', 'Garden Pro', 'Kärcher', 'Karcher', 'Einhell', 'Dewalt', 'Ryobi', 'Echo', 'Oleo-Mac', 'Efco', 'Shindaiwa', 'Kawasaki', 'Briggs', 'Loncin', 'Lifan', 'Kipor', 'Hyundai', 'Garmin', 'Lowrance', 'Humminbird', 'Raymarine', 'Simrad', 'Xiaomi', 'Huawei', 'Dell', 'Acer', 'Canon', 'Epson', 'Brother', 'Zebra', 'Philips', 'Schneider', 'Siemens', 'Grundfos', 'Pedrollo', 'Sumak', 'Saçar', 'Marintek', 'Solar', 'LED', 'Led', 'Navbow', 'Seabob', 'Yamaha Marine', 'Honda Marine', 'Victron', 'Mastervolt', 'Lewmar', 'Quick', 'Jabsco', 'Johnson', 'Rule', 'Attwood'];
const BRAND_SET = new Set(BRANDS.map(nameKey));
// Hitap ve unvan sözcükleri ("Merhaba Usta,", "Sayın Yetkili", "Ben Müşteri,").
const TITLES = ['Usta', 'Hocam', 'Hoca', 'Abi', 'Abla', 'Yetkili', 'Yetkililer', 'Efendim', 'Beyler', 'Hanımlar', 'Arkadaşlar', 'Ekip', 'Müşteri', 'Kaptan', 'Türk', 'Dostlar', 'Değerli', 'Kardeşim', 'Hocalar'];
const NEVER = new Set([...CITIES.split(' ').map(nameKey), ...BRAND_SET, ...TITLES.map(nameKey)]);
/** Marka / ürün sözcüğü mü (il değil)? Sokak kuralında "Solar Sokak" ile "Ankara Caddesi"ni ayırmak için. */
export const isBrandWord = (w) => BRAND_SET.has(nameKey(w));
/** Katalogdaki markaları ekler (sunucu açılışında; büyük/küçük harf ve Türkçe harfler sadeleştirilir). */
export function setNeverNames(list) {
  for (const b of list || []) {
    const k = nameKey(b);
    // Yalnız markanın tamamı eklenir ("Ali (Usta)" markası "Ali"yi korumasın); soyadı biçimli markalar (-oğlu) eklenmez.
    if (k.length < 2 || /oglu$/.test(k)) continue;
    NEVER.add(k);
    BRAND_SET.add(k);
  }
  clearRedactCache();
}
/**
 * Bu sözcük(ler) ad sayılmaz mı (marka, il, asistan/site adı)? Tek sözcükse listede olmalı; çok sözcükse tamamı ya da HER sözcüğü
 * listede olmalı ("Ben Aydın Yılmaz,", "Ben Kadmec Ahmet," gizlenir).
 */
export const neverName = (s) => {
  const k = nameKey(s);
  if (!k) return false;
  const words = k.split(' ');
  return NEVER.has(k) || (words.length > 1 && words.every((w) => NEVER.has(w)));
};

// "adresim …" / "adres: …" sonrası soru ya da yüklem ise adres değildir ("adresim değişti", "adresim köyde, kargo gelir mi?",
// "fatura adresim şirket", "Adres: kısmını boş bıraktım", "Mağaza adresi: var mı?").
const ADDRESS_PREDICATE = /^(?:değiş|degis|yanlış|yanlis|farklı|farkli|belli|köy|koy|yurt\s?dışı|yurt\s?disi|yurtdış|eksik|hatalı|hatali|girildi|yazıldı|doğru|dogru|aynı|ayni|şirket|sirket|iş\s?yeri|is\s?yeri|ev\b|kısm|kism|boş|bos|alan|satır|satir|ne\b|nasıl|nasil|nere|var\b|yok\b|uzak|başka|baska|değil|degil|kayıtlı|kayitli|güncel|guncel|eski|yeni\b)/i;
const QUESTION = /(?:^|\s)(?:m[ıiuü]|m[ıiuü]s[ıiuü]n[ıiuü]z|m[ıiuü]y[ıiuü]m|m[ıiuü]y[ıiuü]z|m[ıiuü]d[ıiuü]r)(?![a-zçğıöşü])/i;
const addressLabel = (m, label, tail) => {
  const t = tail.trim();
  if (!t || ADDRESS_PREDICATE.test(t) || QUESTION.test(t)) return m;
  const firstCap = new RegExp(`^${CAP}`, 'u').test(t) && !neverName(t.split(/\s/)[0]) ? true : /^[İ][a-zçğıöşü]/u.test(t);
  if (/\d/.test(t) || ADDRESS_CUE.test(t) || firstCap) return `${label}[adres]${tail.endsWith(' ') ? ' ' : ''}`;
  return m;
};
// "Ben mühendisim," / "teknisyenim," / "çiftçiyim," / "şahsım,": -(y)Im/-Um ekli sözcük ad değildir (bu ekle biten bilinen adlar hariç).
const IM_NAMES = new Set(['kerim', 'selim', 'rahim', 'halim', 'hakim', 'kazim', 'kazım', 'nazim', 'nazım', 'hazim', 'hazım', 'hatem', 'ibrahim', 'ibrahım', 'kâzım', 'naim', 'salim', 'alim', 'kasım', 'kasim', 'hisam', 'nesim', 'tesnim']);
const selfDescription = (w) => /(?:y)?[ıiuü]m$/.test(w) && w.length >= 5 && !IM_NAMES.has(w);

// Büyük ya da karışık harfli yazım ("ATATÜRK CADDESİ NO 12", "Gül SOKAK 5", "Bağdat CADDESİ 450", "ADRESİM GÜL SOKAK NO 5"): yukarıdaki
// kurallar yalnız ilk harfi büyük biçimleri arar. ci(): sözcüğü her harf biçiminde eşler (i/ı/İ/I dahil).
const ci = (w) => [...w].map((c) => (/[iıİI]/.test(c) ? '[iıİI]' : /\p{L}/u.test(c) ? `[${c.toLocaleLowerCase('tr-TR')}${c.toLocaleUpperCase('tr-TR')}]` : c === '.' ? '\\.?' : c)).join('');
const anyCase = (list) => `(?:${list.split(' ').map(ci).join('|')})`;
const UPW = `[${UP}][${L}]{1,39}`;
const STREET_ANY = `(?:${anyCase('sokağı sokagi sokak caddesi cadde bulvarı bulvar')}|${anyCase('sk sok cd cad blv bulv')}(?:\\.|(?![0-9.])))`;
const STREET_PRODUCT_ANY = anyCase('lamba armatür armatur aydınlatma direğ direg direk tipi bank süpürge supurge projektör projektor ışığı isigi led köpe kope');
const SITE_WORDS = /(?:^|\s)(?:yat|web|internet|bu|mağaza|magaza|alışveriş|alisveris|satış|satis|e-ticaret|marine|marina)\s+sitesi/i;
const addressLabelUpper = (m, label, tail) => {
  const t = tail.trim().toLocaleLowerCase('tr-TR');
  if (!t || ADDRESS_PREDICATE.test(t) || QUESTION.test(t)) return m;
  return /\d/.test(t) || ADDRESS_CUE.test(t) ? `${label}[adres]` : m;
};

/** "MI500 3836460": 1–3 büyük harfe bitişik, "3 hane + boşluk + 7 hane" yazımı ürün kodudur; bitişik numara ve "TEL532 …" gibi etiketli yazım her zaman gizlenir. */
const notCode = (rep) => (...args) => {
  const before = args[args.length - 1].slice(Math.max(0, args[args.length - 2] - 4), args[args.length - 2]);
  return /^[1-9]\d{2} \d{7}(?!\d)/.test(args[0]) && /(?:^|[^\p{L}])\p{Lu}{1,3}$/u.test(before) && !/(?:TEL|TLF|GSM|CEP|NO|WP|WA)$/.test(before) ? args[0] : rep;
};

/** Kural listesi: [ad, düzenli ifade, değiştirme]. Sıra önemlidir (önce açık biçimler). */
const RULES = [
  ['eposta', /(?<![a-z0-9._%+-])[a-z0-9._%+-]{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,24}/gi, '[e-posta]'],
  ['eposta', /(?<![a-z0-9._%+-])[a-z0-9._%+-]{1,64}\s?(?:@|\[\s?at\s?\]|\(\s?at\s?\))\s?[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63}){0,3}\.[a-z]{2,24}(?![a-z0-9])/gi, '[e-posta]'],
  ['iban', /\bTR\s?\d{2}(?:\s?\d{4}){5}\s?\d{2}\b/gi, '[IBAN]'],
  ['kart', /(?<!\d|\d[.,])(?:\d[ .-]?){12,18}\d(?!\d|[.,]\d)/g, (...args) => (luhn(args[0]) ? notCode('[kart no]')(...args) : args[0])],
  ['kimlik', /(?<!\d|\d[.,-])[1-9](?:[ .-]?\d){10}(?!\d|[.,-]\d)/g, (m) => (tckn(m.replace(/\D/g, '')) ? '[kimlik no]' : m)],
  ['kimlik', /(?<!\d|\d[.,-])\d{11}(?!\d|[.,-]\d)/g, (m) => (tckn(m) ? '[kimlik no]' : m)],
  ['dogum', new RegExp(`${NB}(do[ğg]um\\s{0,3}(?:tarih(?:i|im)?|g[üu]n[üu]m?|y[ıi]l[ıi]m?)?\\s{0,3}[:]?\\s{0,3})(\\d{1,2}[./-]\\d{1,2}[./-](?:19|20)\\d{2}|(?:19|20)\\d{2})`, 'giu'), (m, a) => `${a}[tarih]`],
  ['dogum', /(?<![\d.])(?:0?[1-9]|[12]\d|3[01])[./](?:0?[1-9]|1[0-2])[./](?:19[2-9]\d|200\d|201[0-2])(?![\d.])/g, '[tarih]'],
  ['telefon', new RegExp(`${PHONE_NOT_CODE}(?<![\\d+])(?:\\+?90[\\s.-]?)?\\(?(?:0[\\s.-]?)?5\\d{2}\\)?[\\s.-]?\\d{3}[\\s.-]?\\d{2}[\\s.-]?\\d{2}(?!\\d)`, 'giu'), notCode('[telefon]')],
  ['telefon', new RegExp(`${PHONE_NOT_CODE}(?<![\\d+])(?:\\+?90[\\s.-]?)?\\(?(?:0[\\s.-]?)?[2-4]\\d{2}\\)?[\\s.-]?\\d{3}[\\s.-]?\\d{2}[\\s.-]?\\d{2}(?!\\d)`, 'giu'), notCode('[telefon]')],
  // Adres: "adresim/adresimiz/adres:" sonrası satır sonuna kadar (en çok 200 karakter).
  // "adresim …", "adresimiz …" ya da iki noktalı "adres: …" / "teslimat adresi: …"; "Adres değişikliği mümkün mü?", "adresime kargo kaç gün",
  // "fatura adresi farklı olabilir mi?" gibi sorular gizlenmez.
  ['adres', new RegExp(`${NB}((?:[Aa]dres(?:im|imiz)(?![${L}])\\s{0,3}(?:şu(?:dur)?|şöyle)?\\s{0,3}[:\\-]?|[Aa]dres(?:i)?\\s{0,3}(?:şu(?:dur)?|şöyle)?\\s{0,3}[:\\-])\\s{0,3})([^\\n,;?!]{3,200})`, 'gu'), addressLabel],
  // Tamamı büyük harfli adres.
  ['adres', new RegExp(`${NB}(ADRES(?:İMİZ|IMIZ|İM|IM|İ|I)?(?![${L}])\\s{0,3}[:\\-]?\\s{0,3})([^\\n,;?!]{3,200})`, 'gu'), addressLabelUpper],
  ['adres', new RegExp(`${NB}(?:(?:${UPW}|\\d{1,5}(?:\\/\\d{1,4})?\\.?)\\s{1,3}){0,2}${UPW}\\s{1,3}${anyCase('mahallesi mahalle')}${NA}`, 'gu'), '[adres]'],
  ['adres', new RegExp(`${NB}(?:(?:${UPW}|\\d{1,5}(?:\\/\\d{1,4})?\\.?)\\s{1,3}){0,2}${UPW}\\s{1,3}(?:[Mm][Aa][Hh]\\.|[Mm][Hh]\\.|MAH(?=\\s))${NA}`, 'gu'), '[adres]'],
  ['adres', new RegExp(`(?<![${L}0-9/])(?:(?:${UPW}|\\d{1,5}(?:\\/\\d{1,4})?\\.?)\\s{1,3}){1,3}${STREET_ANY}(?![${L}])(?!\\s{0,3}${STREET_PRODUCT_ANY})${STREET_TAIL}?`, 'gu'), (m) => (/(?<![\p{L}.])(?:sk|sok|cd|cad|blv|bulv)(?![\p{L}.])/iu.test(m) && !/\d/.test(m) ? m : streetMatch(m))],
  ['adres', new RegExp(`${NB}(?:${UPW}\\s{1,3}){1,2}${anyCase('apartmanı apt. sitesi')}(?:\\s{1,3}[${UP}]\\s{1,3}${ci('blok')})?${NA}`, 'gu'), (m) => (SITE_WORDS.test(m.toLocaleLowerCase('tr-TR')) ? m : '[adres]')],
  ['adres', new RegExp(`${NB}DAİRE\\s{0,3}[:.]?\\s{0,3}\\d{1,4}(?![-/]?[A-Za-z0-9])`, 'gu'), nearCue],
  // Adres parçaları: "X Mah.", "Y Sokak", "Z Cad.", "W Bulvarı", "No: 12/3", "Daire 4", "K Apt.", "L Sitesi", posta kodu.
  ['adres', new RegExp(`${NB}(?:[${L}]{1,40}\\s{1,3}){0,2}[${L}]{1,40}\\s{1,3}(?:mahallesi|mahalle|mah\\.?|mh\\.)${NA}`, 'giu'), '[adres]'],
  // Sokak/cadde/bulvar (Emre'nin kontrolü, 2026-12-24): yazım biçimleri "Atatürk Caddesi 12", "1203. Sokak No 5", "Gül Sk. 3",
  // "1203 sk no 5", "6110 sokak 5/2", "bağdat caddesi 123", "cemal gürsel caddesi 450 numara". Ürün adları korunur: ardından ürün sözcüğü
  // ("Solar sokak lambası", "LED cadde armatürü", "sokak tipi bank"), önünde marka/ürün sözcüğü ("Solar Sokak 100W") ya da birimli sayı
  // ("sokak lambası 3 adet").
  ['adres', new RegExp(`(?<![0-9/])(?:\\d{1,5}(?:\\/\\d{1,4})?\\.?\\s{0,3})?(?:${CAP}\\s{1,3}){0,2}(?:${CAP}|\\d{1,5}(?:\\/\\d{1,4})?\\.?)\\s{1,3}${STREET_WORD}(?![${L}])(?!\\s{0,3}${STREET_PRODUCT})${STREET_TAIL}?`, 'gu'), streetMatch],
  ['adres', new RegExp(`${NB}(?<![0-9/-])\\d{1,5}(?:\\/\\d{1,4})?\\.?\\s{0,3}(?:sk|sok|cd|cad|blv)(?:\\.|(?![0-9]{4}))(?![${L}])${STREET_TAIL}?`, 'giu'), '[adres]'],
  // Küçük harfli sözcük + noktasız sk/cd + kapı numarası: "lale sk 5", "gül sk no 3 buca".
  ['adres', new RegExp(`${NB}[${L}]{2,30}\\s{1,3}(?:sk|sok|cd|cad)(?:\\.|(?![0-9]{3}))(?![${L}])(?=\\s{0,3},?\\s{0,3}(?:no|numara|\\d))${STREET_TAIL}`, 'giu'), streetMatch],
  ['adres', new RegExp(`${NB}(?<![0-9/])(?:\\d{1,5}(?:\\/\\d{1,4})?\\.?|[${LO}]{1,30}(?:\\s{1,3}[${LO}]{1,30})?)\\s{1,3}${STREET_ANY}(?![${L}])(?!\\s{0,3}${STREET_PRODUCT_ANY})(?=\\s{0,3},?\\s{0,3}(?:no|numara|\\d))${STREET_TAIL}`, 'gu'), streetMatch],
  // "No: N", "Daire/D: N", "Kat N", "A Blok": yalnız yakında (40 karakter) adres işareti varsa ve önünde sipariş/parça/seri/ürün/model… yoksa
  // ("Sipariş No: 12345", "parça no: 15400-PLM-A02", "Kat 2 bina için hidrofor", "A blok kompresör" gizlenmez).
  ['adres', new RegExp(`${NB}${NOT_CODE}(?:no|numara)\\s{0,3}[:.]?\\s{0,3}\\d{1,5}[a-z]?(?:\\s{0,3}\\/\\s{0,3}\\d{1,4})?(?![-/]?[A-Za-z0-9])`, 'giu'), nearCue],
  ['adres', new RegExp(`${NB}${NOT_CODE}(?:daire|d\\s{0,3}[.:]|d(?=\\s{1,3}\\d)|kat|k\\s{0,3}[.:])\\s{0,3}[:.]?\\s{0,3}\\d{1,4}(?![-/]?[A-Za-z0-9])`, 'giu'), nearCue],
  ['adres', new RegExp(`(?:${CAP}\\s{1,3}){1,2}(?:[Aa]partmanı|[Aa]partmani|[Aa]pt\\.?|[Ss]itesi)(?:\\s{1,3}[${UP}]\\s{1,3}[Bb]lok)?${NA}`, 'gu'), '[adres]'],
  ['adres', new RegExp(`${NB}[${UP}]\\s{0,3}[Bb]lok${NA}`, 'gu'), nearCue],
  // Etiketsiz posta kodu: büyük harfli iki sözcük (ilçe ve il) arasındaki 5 hane (01000–81999): "Bornova 35040 İzmir".
  ['adres', new RegExp(`(${CAP}\\s{1,3})(?:0[1-9]|[1-7]\\d|8[01])\\d{3}(?=\\s{1,3}(${CAP})${NA})`, 'gu'), (...args) => {
    // "Protackle 23196 Yem Çantası" ürün kodudur: önündeki sözcük marka ya da fiyat sözcüğüyse posta kodu sayılmaz.
    const [m, a] = args;
    return /000(?!\d)/.test(m) || /^\s{1,3}(?:say(?:fa)?(?!\p{L})|ext\s)/iu.test(args[args.length - 1].slice(args[args.length - 2] + m.length)) || isBrandWord(a) || /^(?:fiyat|tutar|b[üu]t[çc]e|kod|model)/i.test(a) ? m : `${a}[adres]`;
  }],
  ['adres', new RegExp(`${NB}(posta\\s{0,3}kodu\\s{0,3}[:]?\\s{0,3})\\d{5}${NA}`, 'giu'), (m, a) => `${a}[adres]`],
  // Ad: "adım / ismim / adım soyadım X", "Sayın / Bay / Bayan / Sn. X", "ben X," (ardından noktalama ya da satır sonu).
  // (i bayrağı yok: büyük harfli ad ile küçük harfli sözcük ayrılsın; tetikleyicinin ilk harfi iki biçimde yazılır.)
  // "adım" aynı zamanda "basamak" demektir ("adım adım", "ilk adım nedir"): küçük harfli ad yalnız cümle başında / "merhaba"dan sonra,
  // başka yerde yalnız büyük harfle başlayan ad gizlenir.
  // Kendini tanıtma ("adım soyadım / ismim / soyadım X"): küçük harfli ad da gizlenir. Tetikleyiciden sonra harf gelmez ("ismimi", "isimlik").
  ['ad', new RegExp(`${NB}((?:[Aa]d[ıi]m\\s{1,3}[Ss]oyad[ıi]m|[Aa]d\\s{1,3}[Ss]oyad[ıi]m|[İIiı]smim|[İIiı]simim|[Ss]oyad[ıi]m|İSMİM)(?![${L}])\\s{0,3}[:]?\\s{0,3})(${NAME})`, 'gu'), (m, a) => `${a}[ad]`],
  // Etiket ("ad soyad: / isim: / soyad:"): iki nokta varsa küçük harfli ad da gizlenir; yoksa yalnız büyük harfle başlayan ad
  // ("Faturada ad soyad olacak mı?", "Kolyeye isim yazdırma var mı?" değişmez).
  ['ad', new RegExp(`${NB}((?:[Aa]d\\s{1,3}[Ss]oyad|[İIiı]sim|[Ss]oyad)(?![${L}])\\s{0,3}:\\s{0,3})(${NAME})`, 'gu'), (m, a, n) => (QUESTION.test(` ${n}`) ? m : `${a}[ad]`)],
  ['ad', new RegExp(`${NB}((?:[Aa]d\\s{1,3}[Ss]oyad|[İIiı]sim|[Ss]oyad)(?![${L}])\\s{1,3})(${CAP}(?:\\s{1,3}${CAP}){0,2})`, 'gu'), (m, a, n) => (neverName(n) ? m : `${a}[ad]`)],
  ['ad', new RegExp(`((?:^|[,.;!?]\\s{0,3}|[Mm]erhaba\\s{0,3},?\\s{0,3}|[Ss]elam\\s{0,3},?\\s{0,3})(?:[Aa]d[ıi]m|ADIM)(?![${L}])\\s{0,3}[:]?\\s{0,3})(?![Aa]d[ıi]m${NA})(${NAME})`, 'gmu'), (m, a) => `${a}[ad]`],
  // "ADIM SERKAN" (tamamı büyük harf).
  ['ad', new RegExp(`${NB}((?:ADIM|İSMİM|ISMIM)(?![${L}${UP}])\\s{0,3}[:]?\\s{0,3})(?!ADIM${NA})([${UP}]{2,40}(?:\\s{1,3}[${UP}]{2,40}){0,2})${NA}`, 'gu'), (m, a, n) => (neverName(n) ? m : `${a}[ad]`)],
  ['ad', new RegExp(`${NB}([Aa]d[ıi]m(?![${L}])\\s{0,3}[:]?\\s{0,3})(${CAP}(?:\\s{1,3}${CAP}){0,2})`, 'gu'), (m, a) => `${a}[ad]`],
  ['ad', new RegExp(`${NB}((?:Sayın|Sayin|SAYIN|Bay|Bayan|Sn\\.?)\\s{1,3})(${CAP}(?:\\s{1,3}${CAP}){0,2})`, 'gu'), (m, a, n) => (neverName(n) ? m : `${a}[ad]`)],
  ['ad', new RegExp(`${NB}((?:[Bb]en|BEN)\\s{1,3})(${CAP}(?:\\s{1,3}${CAP}){0,2}(?:\\s{0,3}\\(${CAP}\\))?)(?=\\s{0,3}(?:[,.;:!?]|$|\\n|ve\\s|olarak\\s))`, 'gmu'), (m, a, n) => (neverName(n) ? m : `${a}[ad]`)],
  // "Ben ali, …": küçük harfli ad yalnız ardından virgül geliyorsa ve sıradan bir sözcük değilse ("Ben de", "Ben bir motor…").
  ['ad', new RegExp(`${NB}((?:[Bb]en)\\s{1,3})([${LO}]{2,40})(?=\\s{0,3},)`, 'gu'), (m, a, w) => (BEN_WORDS.has(w) || neverName(w) || selfDescription(w) ? m : `${a}[ad]`)],
  // "Ayşe Hanım", "Mehmet Bey".
  ['ad', new RegExp(`${NB}((?:Merhaba|Selam|Sevgili|Sayın|Sayin)\\s{1,3})?(${CAP}(?:\\s{1,3}${CAP})?)(\\s{1,3}(?:Hanım|Hanim|Hanımefendi|Bey|Beyefendi)${NA})`, 'gu'), (m, g, n, a) => (neverName(n) ? m : `${g || ''}[ad]${a}`)],
  // "Merhaba Ayşe," / "Merhaba Ayşe Kaya!" (kayıtlı asistan yanıtlarında da).
  ['ad', new RegExp(`((?:^|[.!?]\\s{1,3})(?:Merhaba|Selam|Selamlar|Sevgili)\\s{1,3})(${CAP}(?:\\s{1,3}${CAP})?)(?=\\s{0,3}[,!.])`, 'gmu'), (m, a, n) => (neverName(n) ? m : `${a}[ad]`)],
  // Plaka: 35 ABC 123, 34AB1234, 34 A 1234, 35 ab 123. Tek harfli birimler (12 V 60) yalnız ardından 1–2 hane geliyorsa, çok harfli birimler
  // (16 GB 512) her zaman korunur.
  // "35 AB 123 kodlu bıçak": ardından kodlu/model gelirse ürün kodudur ("numaralı" plaka olabilir, gizlenir).
  ['plaka', /(?<![\w×-])(?<!\d[.,])(0[1-9]|[1-7]\d|8[01])\s?([A-PR-VYZa-pr-vyzİı]{1,3})\s?(\d{2,5})(?![\w-])(?!\s{0,3}(?:kodlu|model))/g, (...args) => {
    const [m, , harf, num] = args;
    const str = args[args.length - 1];
    const at = args[args.length - 2];
    const near = str.slice(Math.max(0, at - 40), at + m.length + 25);
    // Yakında "plaka" yazıyorsa her biçim gizlenir.
    const h = harf.replace(/[ıi]/g, 'I').replace(/İ/g, 'I').toUpperCase();
    // Gerçek biçim: 1 harf + 4-5 hane, 2 harf + 3-4 hane, 3 harf + 2-3 hane. "12 V 100 Ah", "DF 60 ATL 2024", "MFS 20 EL 20" uymaz.
    const ok = h.length === 1 ? num.length >= 4 : h.length === 2 ? num.length === 3 || num.length === 4 : num.length <= 3;
    if (/plaka\p{L}{0,5}\s{0,2}:?\s{0,2}$/iu.test(str.slice(Math.max(0, at - 14), at))) return '[plaka]';
    if (/plaka/i.test(near) && (ok || !(UNITS.has(h) || MEASURE.has(h)))) return '[plaka]'; // "20 cm 10 Plaka Filtre" ölçüdür
    if (!ok) return m;
    // Araçtan / gelişten söz ediliyorsa ve harf grubu birim değilse plakadır ("Aracım 34 DE 123", "35 AB 123 ay sonunda").
    const unit = h.length === 1 ? /[VWMGL]/.test(h) : UNITS.has(h);
    // Çok harfli birimlerde (HP, GB, CC, KG) yalnız hemen önündeki araç sözcüğü sayılır; model yılı her zaman korunur ("Honda 20 HP 2019 servis kiti").
    const car = unit && h.length > 1
      ? (VEHICLE_BEFORE.test(plain(str.slice(Math.max(0, at - 24), at))) || VEHICLE_AFTER.test(plain(str.slice(at + m.length, at + m.length + 40)))) && !/^(?:19|20)\d{2}$/.test(num)
      : VEHICLE.test(plain(near));
    const link = PLATE_LINK.has(h);
    if (car && !unit && (!link || harf === harf.toUpperCase())) return '[plaka]';
    // Sayının ardından ölçü birimi geliyorsa değerdir ("24 V 4000 GPH", "DF 20 ATL 20 Hp").
    const rest = str.slice(at + m.length);
    const word = (/^\s{0,2}(?!\p{Lu}(?:\.\s?\p{Lu}|\s[Bb]lok)|a\s\p{Ll})(\p{L}{1,5})(?!\p{L})|^\s{0,2}([Dd][Ee][Rr][Ee][Cc])[Ee]/u.exec(rest) || []).slice(1).find(Boolean) || '';
    // "34 ABC 129 A TESLİM EDİN", "35 AB 123 ay sonunda": harf grubu birim değilse "a" ve "ay" ölçü sayılmaz.
    const toPlate = /^\s{0,2}a\s{1,2}(?:teslim|yukle|ver|birak|gonder)/.test(plain(rest.slice(0, 24)));
    const suffix = /^ay?$/i.test(word) && ((!unit && !link) || toPlate || (car && /^ay$/i.test(word)));
    if (!suffix && (MEASURE.has(word.toUpperCase().replace(/İ/g, 'I')) || MEASURE.has(word.toUpperCase()) || (/^\s{0,2}["]/.test(rest) && str[at - 1] !== '"') || /^\s{0,2}[%°×]|^[.,]\d|^\/\d{2}\s?bit/i.test(rest))) return m;
    if (link) return harf === harf.toUpperCase() && !/^\s{0,3}(?:arası|adet|derece)/i.test(rest) ? '[plaka]' : m; // "16 ile 43 kg", "10 ve 20 arası"
    // Harf grubu birimse ("12 V 1000") yalnız araçtan söz ediliyorsa plakadır; "34 A 1234", "35T1234" her zaman.
    if (unit) return car || toPlate ? '[plaka]' : m;
    return '[plaka]';
  }],
];

/**
 * Modele gidecek metinden kişisel verileri ayıklar. Sipariş numarası (PK-YYMMDD-NNNNN) gizlenmez: müşteri yazabilir (Emre'nin kararı,
 * 2026-12-24); asistan sipariş bilgisine erişemez, numara yalnız başvuru metni olarak gider. Dönüş: { text, changed, kinds } — kinds: bulunan veri türleri.
 * Ürün kodları, barkodlar (EAN), model numaraları ve teknik değerler korunur (testler: GM200F20, F20GMHS, DF 2.5 S, 8690123456789,
 * "3 kVA", "220V", "2 parmak"). Asıl metin değiştirilmeden şifreli saklanır (lib/peka-store.js).
 */
const redactCache = new Map();
export function redactInfo(text) {
  const key = String(text ?? '');
  const hit = redactCache.get(key);
  if (hit) return hit;
  const out = redactUncached(key);
  // Aynı metin (konuşma geçmişi her turda yeniden gönderilir) bir kez gizlenir; en çok 1000 kayıt (en eski atılır).
  if (key.length <= 4096) {
    if (redactCache.size >= 1000) redactCache.delete(redactCache.keys().next().value);
    redactCache.set(key, out);
  }
  return out;
}
/** Marka listesi değişince önbellek temizlenir (lib/peka-text.js setNeverNames). */
const clearRedactCache = () => redactCache.clear();
function redactUncached(text) {
  let s = normalizeSpace(text);
  const kinds = new Set();
  for (const [kind, re, rep] of RULES) {
    s = s.replace(re, (...args) => {
      const m = args[0];
      const out = typeof rep === 'function' ? rep(...args) : rep;
      if (out !== m) kinds.add(kind);
      return out;
    });
  }
  // Art arda gelen adres parçaları tek yer tutucu olur.
  s = s.replace(/\[adres\](?:[\s,/-]{0,6}\[adres\])+/g, '[adres]');
  return Object.freeze({ text: s, changed: kinds.size > 0, kinds: Object.freeze([...kinds]) });
}

/** Unicode boşlukları (NBSP, \u2000–\u200B, \u3000, sekme …) tek boşluğa çevrilir, art arda boşluklar teke iner (satır sonları kalır). */
export const normalizeSpace = (text) => String(text ?? '').replace(/[\t\f\v\u00A0\u1680\u2000-\u200B\u2028\u2029\u202F\u205F\u3000\uFEFF]/g, ' ').replace(/ {2,}/g, ' ');

/** Kişisel verileri yer tutucuyla değiştirir (yalnız metin). */
export const redactPii = (text) => redactInfo(text).text;

/** Panelde müşterinin mesajının altında gösterilen not (gizleme yapıldıysa). */
export const REDACTED_NOTICE = 'Kişisel bilgi içeren kısımlar yapay zekâya gönderilmeden gizlendi.';

/** Müşteriye gösterilen gizlilik kuralı (karşılama, giriş kutusunun üstü, KVKK metni). */
export const PRIVACY_RULE = 'Lütfen kişisel bilgilerinizi (ad soyad, telefon, e-posta, adres, T.C. kimlik no vb.) yazmayın; yalnızca ürününüzü ve sorunuzu yazın. Size dönüş yapmamızı isterseniz bilgilerinizi destek formuyla iletebilirsiniz; form bilgileri yapay zekâya gönderilmez.';
export const PRIVACY_HINT = 'Kişisel bilgi (ad, telefon, e-posta, adres vb.) yazmayın; yalnızca ürün ve sorunuzu yazın.';

// ---------------------------------------------------------------- Temsilciye aktarma

const fold = (s) => String(s || '').toLocaleLowerCase('tr-TR').replace(/[ıi̇]/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '');
const HUMAN = [
  /gercek (bir )?(biri|kisi|insan)/,
  /\b(musteri )?temsilci/,
  /\binsan(la|a)? (ile )?(gorus|konus)/,
  /\b(yetkili|satis danismani|operator)(le|yle|ya|a)? (gorus|konus|bagla)/,
  /canli dest(ek|eg)/,
  /\boperator\w*\s+bagla/,
  /musteri hizmet/,
  /\bbot(la)? (degil|konusmak istemiyorum)/,
  /\b(real|human) (person|agent|human)/,
  /\btalk to (a )?(human|person|agent)/,
];
/** Müşteri gerçek bir kişiyle görüşmek istiyor mu (anahtar sözcükler; model ayrıca kendi karar verir). */
export const wantsHuman = (text) => HUMAN.some((re) => re.test(fold(text)));

/** Görüşme no: "P-" + 6 karakter (karışan harfler yok: 0/O, 1/I/L). */
const REF_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export function makeRef(randomBytes) {
  const b = randomBytes(6);
  let s = 'P-';
  for (let i = 0; i < 6; i++) s += REF_ALPHABET[b[i] % REF_ALPHABET.length];
  return s;
}
export const validRef = (s) => typeof s === 'string' && /^P-[2-9A-HJKMNP-Z]{6}$/.test(s);

/** WhatsApp'a hazır mesaj: yalnız görüşme no (kişisel veri yok). */
export const handoffText = (ref) => `Merhaba, pesinkaca.com'daki PEKA yapay zekâ asistanıyla görüştüm; bir müşteri temsilcisiyle görüşmek istiyorum.${validRef(ref) ? ` Görüşme no: ${ref}` : ''}`;
