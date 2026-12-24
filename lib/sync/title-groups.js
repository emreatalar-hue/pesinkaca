// Başlığa göre kategori: ürün adında açık bir ürün türü geçiyorsa vitrin grubu buna göre düzeltilir
// (ör. "Dalle SS-80H ... Gıda Kurutma Makinesi" → Kurutma). Tutmayan ürünler kaynağın verdiği grupta kalır.
// Elektronik grupları (bilgisayar, ağ, güvenlik, yazıcı, elektronik) bu kurallarla taşınmaz; aralarında yalnız ELEC_RULES geçerlidir.
// Sıra önemlidir: ilk tutan kural kazanır.

export const MAX_TITLE = 300;
export const AUTO_GROUP = 'otomotiv-yedek-parca';
const KEEP = new Set(['bilgisayar', 'ag-urunleri', 'guvenlik-sistemleri', 'yazici-sarf', 'elektronik']);
// "+" ile yazılmış setlerde tam başlığa uygulanmayan kurallar (bkz. groupFromTitle).
const SET_SKIP = new Set(['yedek-parca', 'aksesuar', 'elektronik', 'bilgisayar', 'enerji-sistemleri']);

export const TITLE_RULES = [
  // Tırpan makinesi (traktör tırpanı, hediyeli set) misina/başlık sözcüğü geçse de aksesuar değildir.
  ['ot-toprak', /traktor tirpani(?! misinasi)|\btirpan\b.*\bhediyel/],
  // Makine parçaları (tetik kartı, ana kart, gövde, dişli, şanzıman; "... Budama Makası Motoru/Bataryası") makine sayılmaz.
  // Parça ve aparatlar makine kurallarından önce gelir ("... Kurutma Makinası Paslanmaz Tepsi" makine değildir).
  // "+" sonrası (setle gelen ek parça, şarj cihazı) sınıflandırmaya katılmaz; "Aparatlı", "20 Tepsili" gibi sıfatlar parça sayılmaz.
  ['yedek-parca', /\byedek\b|\buyumlu\b|\btamir (seti|takimi)\b|\bconta\b|\bkarbu?rator\b|\bpiston\b|\bbobin\b|\bsegman\b|\bvida takimi\b|\bvoltaj regulator|\bavr\b|\bbalata\b|\btetik( karti)?\b|\btetigi\b|\b(elektronik )?ana kart\b|\belektronik kart\b|\b(ana )?kontrol karti\b|\bgosterge karti\b|\b(sol |sag )?govde( komple)?\b(?! kapag)|\bdisli (yatagi|govdesi)\b|\bpinyon\b|\bsanziman(i)?\b|\bhareket aktarma\b|\balt cene\b|\bmakasi (motoru|kablosu|bataryasi|batarya|sarj adaptoru)\b/],
  ['aksesuar', /\baparati\b|\baparat\b|\baparatlari\b|\baksesuar(i|lari)?\b|\buzatma (borusu|boru|takimi|kolu|cubugu)|\bbaslik\b|\bbasligi\b|\bbicak\b|\bbicagi\b|\bmisina(si)?\b|\bzincir(i)?\b|\bkilavuz(u)?\b|\bcanta(si)?\b(?! tipi)|\bkilif(i)?\b|\bsarj cihazi\b(?!.*dahil)|\baku sarj\b|\bli ?ion aku\b|\blityum aku \d+ ?(v|mah)\b|\bkumanda\b|(?<!\d )\btepsi(si|leri)?\b|\braf(i|lari)?\b|\bhortum(u)?\b/],
  // Ev aletleri ve bilgisayar parçaları makine gruplarında kalmaz.
  ['elektronik', /\bair ?fr[eiy]{0,2}er\b|\bairfryer\b|\bfritoz\b/],
  ['bilgisayar', /\bsas hard drive\b|\bmemory dimm\b|\bpc4-\d{4}/],
  // Tahıl ve kabuklu meyve nem ölçüm cihazları kurutmanın ve depolamanın ne zaman bittiğini gösterir: Kurutma'da (alt kategori Nem ölçüm
  // cihazı). Adında tahıl ya da kabuklu meyve geçmeyen ölçerler (ör. toprak nem ölçer) taşınmaz.
  ['kurutma', /kurutma (makines|makinas|firin|dolab|unite|odas)|kurutucu|freeze dryer|liyofiliz|dondurarak kurutma|\b(tahil|hububat|bakliyat|ceviz|findik|badem|fistik|misir|bugday|arpa|kahve).*\bnem (olcum|olcer|olcme)|\bnem (olcum|olcer|olcme).*\b(tahil|hububat|bakliyat|ceviz|findik|badem|fistik|misir|bugday|arpa|kahve)/],
  ['ceviz-soyma', /(ceviz|badem|fistik|findik)[^,]*\bsoyma\b/],
  ['kirma', /(ceviz|findik|badem|kayisi|cekirdek)[^,]*\bkirma\b/],
  // "Fermantasyon Yumurtası" (Fermentegg şarap fermantasyon tankı) hayvancılık ürünü değildir.
  ['hayvancilik', /\byem\b|kulucka|kumes|civciv|tuy yolma|sagim|(?<!fermantasyon )yumurta|\bhayvan|\bkopek\b|\bkedi\b/],
  ['boylama-ayiklama', /\bboylama\b|\bayiklama\b|\bayirma makines|\beleme makines|\bkalibr/],
  // Üzüm işleme makinelerinin tamamlayıcıları (tahliye sehpası, hazne büyütme kasası, üzüm çöpü kasası) ile şarap/sirke yapımının
  // fermantasyon ve şişeleme ekipmanı (hava kilidi, fermantasyon tankı, şişe mantarı tıpalama) de bu gruptadır.
  ['meyve-pres', /(?<!(balya|saman|hurda|atolye|kagit|hidrolik atolye) )\bpres(i|leri)?\b|uzum (ezme|sap|tane|patlatma|tahliye|copu)|salkim ayirma|\bhazne buyutme|\bsira (makines|presi)|braumeister|zeytinyagi|meyve (ogutme|suyu)|salca|\bfermantasyon|\bhava kilidi|\bsise mantari|\btipalama/],
  // Aşı makası ve bitki (asma, domates) bağlama makası, bandı ve zımba teli: Budama › Aşı ve bitki bağlama.
  ['budama', /budama|\bbitki (baglama|sabitleme)|\b(asma|domates|fide) baglama|\basi(lama)? makas|\b(bitki|asma|domates|fidan|fide|bag) baglama (makasi|bandi|zimba)|\bdal (kesme|ogutme|parcalama)|motorlu testere|zincirli testere|akulu testere|(?<!tirpan.*)\btestere(si)?\b(?!.*tirpan)|\bagac kesme|odun (kesme|yarma)|kutuk/],
  // Euromill değirmenlerinin motoru, eleği ve Novital değirmen kovası değirmenlerin yanında (Gıda İşleme › Öğütme ve değirmen).
  ['gida-isleme', /\beuromill\b|\bnovital\b.*\bkova\b|(patates|sogan)(?![^,]*\b(hasat|sokum|sokme|sokucu|dikim|ekim|ekme)\w*)|sebze|kiyma|et kemik|degirmen|ogutme makines|hububat|dilimleme|dograma|vakum (makines|paketleme)|hamur|soyma makines|misir (tane|kirma)|nar (tane|ayikla)/],
  ['firin-ocak', /\bfirin(i|lari)?\b|\bsoba(si|lari)?\b|mangal|barbeku|\bocak\b|\bpizza\b/],
  ['ilaclama', /ilaclama|pulverizator|atomizo?er|\bsisleme/],
  ['hasat', /hasat|silkeleme|silkme|silkici|zeytin toplama|(ceviz|findik|badem|meyve|zeytin) toplama|\byaygi/],
  ['ot-toprak', /tirpan|cim bicme|ot bicme|cim (robotu|kenar)|(cim|ot|misinali|akulu|elektrikli|benzinli|sarjli) kenar (kesme|duzelt)|capa makines|\bcapa\b|toprak (frezesi|isleme|burgu)|\bburgu\b|\bfreze\b|kar kureme|kar (atma|ufleme)|yaprak (ufleme|toplama)|\bufleme\b|\bmalclama|\bsupurge makines|tirmik|\bcim\b/],
  ['su-alti-scooter', /su ?alti (sea )?scooter|sea scooter|deniz scooter/],
  ['sisme-bot', /sisme (bot|kano|sup|kayak)|\bsup board\b|\bkano\b/],
  ['deniz-motoru', /deniz motoru|tekne motoru|bot motoru|distan takma|tatli ve tuzlu|tuzlu su|(kisa|uzun) saft|dirak(li)? motor|elektrikli (tekne|deniz|bot)|\bepropulsion\b|\btorqeedo\b/],
  ['kontrol-panolari', /kontrol panosu|\bpanosu\b|\bpanolari\b|motor koruma/],
  ['enerji-sistemleri', /gunes paneli|solar (panel|inverter|invertor|pompa|sarj|aku|paket|sulama)|\binvert(e|o)r\b(?!.*(klima|jenerator))|lityum (aku|batarya)\b|jel aku\b|\bmppt\b|sarj kontrol|\bups\b|kesintisiz guc|\baku\b/],
  ['guc-urunleri', /jenerator|alternator|benzinli motor|dizel motor|\bmotopomp|\bsu motoru\b|kompresor|\bkaynak makines|\bmotorlu pompa|\bdalgic pompa|\bpompa(si)?\b/],
];

const ascii = (s) => String(s || '').replace(/ı/g, 'i').replace(/İ/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ,]+/g, ' ').replace(/\s+/g, ' ').trim();

// Elektronik grupları arasında yalnız ürün türü başlıkta açıkça yazıyorsa taşıma (kaynak grubu → [hedef, kural]).
// Ör. bilgisayar grubuna gelmiş barkod okuyucu → yazıcı/barkod; "Managed 24 Port PoE Switch" → ağ ürünleri;
// "Elektrikli Dal Öğütme Makinası" → budama. Kurallar sadeleştirilmiş başlığa (ascii) uygulanır; ilk tutan kazanır.
const PRINTER = /^(?!.*(mouse|gamepad|\bdvd|\bcd\b|klavye|keyboard)).*(\b(barkod|karekod)\b|\byazici\b(?!.*(kablo|\bdvd|\bcd\b))|\bprinter\b|\bprntr\b|\bttprintr\b|\b[236]0[03] ?dpi\b|\btoner\b|\bkartus\b|\b(gk|gx|gc|zt|ze|zd|zq)\d{3}[a-z]?\b|\bqln\d{3}\b)/;
const NETWORK = /^(?!.*\b(assy|kvm|hdmi|san|fc|fibre|b-series|console|klavye|keyboard|mekanik|red switch|blue switch|brown switch|sws1\d)\b).*(\b(managed|poe|gigabit|ethernet)\b.*\bswitch\b|\bswitch\b.*\b(poe|sfp|gigabit|\d+ ?port)\b|\brouter\b|\bmodem\b|access point)/;
// Yedek parça grubuna gelmiş yazıcı ve bilgisayar parçaları (sadeleştirilmiş başlıkta "-" ve "/" boşluk olur).
const PRINTER_PART = /\bfuser\b|\bfusing\b|\bfixing ass|maintenance ki|\broller\b|pick ?up|paper (feed|pick|cassette)|\bcassette\b|\badf\b|\byzc\b|laserjet|designjet|\bencoder\b|\bcarriage\b|ink (tubes|supply)|scan axis|\bcutter\b|\bpinch|media sensor|line sensor|sheet sensor|transport belt|\bbelt\b.*\b(inch|serv|svc|sv)\b|engine controller|frmter|formatter|sheet (cassette|paper feeder)|\btray \d|printhead|\bmfp\b|\bscb kit\b|control panel|\bspindle\b|service station|aerosol filter|laser scanner|\bpca sv\b/;
const PC_PART = /\bsps\b|\bhp nb\b|\bnb (adaptor|adapt|batarya|klavye|docking)|\bkeyboard\b|\bkybd\b|\bdimm\b|\bsodimm\b|\bpc3l?\b|\bddr\d?l?\b|\badptr\b|\bac ?adapter\b|\b\d+w adaptor\b|\blcd\b|\bmainboard\b|\bsas (hard|msa)\b|\bhard (disk )?drive\b|wireless ac\b|\bbattery\b|docking station|\bhinge|\b(lower|upper) assy\b|\bsub board\b|touch ?pad|\bhp pc ram\b|\bpower cord\b|\bpca dl\d+|\btpm module\b|\bw lan module\b/;
const COMPUTER = /^(?!.*\b(iphone|galaxy|telefon|phone)\b).*(\bnbw\b|\bzbook\b|\bthinkpad\b|\bthinkstation\b|\bthinkcentre\b|\bpro max\b|\bws\b|\bworkstation\b|\bqnap\b|\bhpe\b|\btoughbook\b|\bxps \d{2} \d{4}\b)/;
const ELEC_RULES = {
  bilgisayar: [
    ['budama', /\bdal ogut|\bdal parcala/],
    ['yazici-sarf', PRINTER],
    ['ag-urunleri', NETWORK],
    ['guvenlik-sistemleri', /network video recorder|\bnvr\b|\bbullet cam/],
  ],
  elektronik: [
    ['yazici-sarf', PRINTER],
    // İş istasyonu, dizüstü (NBW, ZBook, ThinkPad, Dell Pro Max), NAS ve HPE sunucu ürünleri bilgisayar grubuna alınır;
    // "iPhone 17 Pro Max" gibi telefonlar dışarıda kalır.
    ['bilgisayar', COMPUTER],
    ['ag-urunleri', /\b(fc|san) switch\b/],
  ],
  'ag-urunleri': [
    ['yazici-sarf', /\b(barkod|karekod)\b/],
    // HPE sunucu, depolama, servis paketi ve güç kaynağı (switch, access point ve SFP ağ ürünlerinde kalır).
    // Başlık "+" işaretinden kesildiği için ("PoE+ Switch") PoE/port/gigabit sözcükleri de ağ ürünü sayılır.
    ['bilgisayar', /^(?!.*(\b(switch|access point|ap\d*|transceiver|aruba|officeconnect|procurve|poe|gigabit|\d+ ?port)\b|sfp)).*\bhpe\b/],
  ],
  'guvenlik-sistemleri': [
    ['yazici-sarf', /\b(barkod|karekod)\b/],
  ],
};

/** Başlıktan grup; tutan kural yoksa null (mevcut grup korunur). Elektronik grupları yalnız ELEC_RULES ile taşınır. */
export function groupFromTitle(name, currentGroup) {
  // Otomotiv Yedek Parça (KBK, lib/sync/kbk.js) başlıkla hiçbir yere taşınmaz ("Yağ Pompası", "Conta", "Turbo" gibi sözcükler
  // makine ya da yedek parça kurallarına uysa da). Hiçbir kural da bu gruba ürün almaz (TITLE_RULES / ELEC_RULES'ta yoktur).
  if (currentGroup === AUTO_GROUP) return null;
  // Çok uzun başlıklar kısaltılır (düzenli ifadelerin aşırı uzun metinde yavaşlamasına karşı).
  const raw = String(name || '').slice(0, MAX_TITLE);
  // Elektronik gruplarında "+" bir set değil, ürün adının parçasıdır ("PoE+ Switch", "PS5700+ 2D Barkod Okuyucu"): başlığın tamamı kullanılır.
  if (KEEP.has(currentGroup)) {
    const full = ascii(raw);
    for (const [group, re] of ELEC_RULES[currentGroup] || []) if (re.test(full)) return group;
    return null;
  }
  const t = ascii(raw.split(/\s*\+\s*/)[0]);
  // Kaynağın yedek parça dediği ürün (ör. "... Yağ Pompası") başlıktaki makine adıyla makine grubuna taşınmaz.
  // Yalnız bilgisayar (HP SPS- kodlu parçalar, NB batarya/adaptör/klavye, bellek) ve yazıcı parçaları (fuser, merdane,
  // DesignJet servis parçaları) kendi gruplarına alınır.
  if (currentGroup === 'yedek-parca') return PRINTER_PART.test(t) ? 'yazici-sarf' : PC_PART.test(t) ? 'bilgisayar' : null;
  for (const [group, re] of TITLE_RULES) if (re.test(t)) return group;
  // "+" öncesi yalnız marka ve model olan setlerde ("Husqvarna 120iB + BLi20 Akü + QC80 Şarj Üfleme Toplama Makinesi") ürün türü son
  // kısımdadır: hiçbir kural tutmadıysa tam başlığa yalnız makine kuralları uygulanır. Setle gelen akü, şarj cihazı ve ek parça
  // (yedek parça, aksesuar, akü/enerji, elektronik kuralları) ürünü taşımaz.
  if (raw.includes('+')) {
    const full = ascii(raw);
    for (const [group, re] of TITLE_RULES) if (!SET_SKIP.has(group) && re.test(full)) return group;
  }
  return null;
}
