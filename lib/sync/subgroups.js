// Alt kategoriler: her vitrin grubunda ürün başlığına göre alt kategori. Sıra önemlidir; ilk tutan kural kazanır.
// Tutmayan ürünler "diger" (Diğer) alt kategorisinde kalır. Her eşitlemeden sonra tüm ürünlere yeniden uygulanır.

// Başlık sadeleştirme: Türkçe harfler ve aksanlar atılır, küçük harfe çevrilir; nokta, tire, artı ve bölü korunur (m.2, wi-fi, sfp+).
const foldTitle = (s) =>
  String(s || '')
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'i')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 .,+\-/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// showLast: eşleme sırası önce olsa da alt kategori düğmelerinde sonda gösterilir (ör. Kurutma'da önce kurutma makineleri).
const R = (slug, name, re, { showLast = false } = {}) => ({ slug, name, re, ...(showLast ? { showLast } : {}) });
// Kamera aksesuarı sayılan sözcükler (başlıkta geçiyorsa kamera kuralları uygulanmaz).
const CAM_ACC = '^(?!.*(adaptor|kablo(?!suz)|konnektor|aparat|montaj|braket|baglanti|\\bayak|\\bbuat|\\bkutu|\\bbnc\\b|\\bsmps\\b)).*';

// Bilgisayar kuralları için yapı taşları (sadeleştirilmiş başlık üzerinde).
// İşlemci adı: Intel Core i3–i9 / Core 3–9 / Ultra 5–9, AMD Ryzen, Celeron/Pentium/Athlon, Snapdragon, Apple M, Intel N serisi.
const CPU = String.raw`\bc?i[3579]-?\s?\d{4,5}[a-z]{0,2}\b|\bc?i[3579]\b|\bcore ?[3579]\b|\bcore ?c?i[3579]\b|\b(core )?ultra[- ]?[579]\b|\bu[579]-?\s?\d{3}[a-z]?\b|\bci[3579]\b|\bryzen|\bryz ?[3579]?\b|\br[3579]( pro)?-?\s?\d{4}[a-z]{0,2}\b|\br[3579] pro\b|\bceleron\b|\bcel-n?\d{4}\b|\bpentium\b|\bathlon\b|\bsnapdragon\b|\bapple m[1-5]\b|\bm[1-5] (pro|max|cip|chip)\b|\bn[1-3]\d{2}\b|\bn\d{4}\b|\bw[357]?-\d{4,5}[a-z]?\b|\brai-\d{3}\b|\bcore ?7-\d{3}h\b`;
// Mobil işlemci soneki (U/H/HX/HS/V/P): bu işlemciler dizüstülerde kullanılır.
const CPU_MOBILE = String.raw`\b(c?i[3579]|ultra[- ]?[579]|u[579]|core ?[3579]|r[3579]|ryzen ?[3579]( pro)?)[- ]?\s?\d{3,5}(u|h|hx|hs|v|p)\b`;
// Tam sistem: RAM (GB, "2X16GB" dahil) ve depolama (SSD/TB/256-512 GB) birlikte geçer.
const SYS_SPEC = String.raw`(\b|(?<=\dx))\d{1,2} ?(gb|g)\b.*(ssd|\d ?tb\b|\b(128|256|512|1000) ?(gb|g)?(\b|ssd))`;
// Dizüstü işaretleri: NB/notebook/laptop sözcükleri ve dizüstü model aileleri.
const NB_MARK = String.raw`\bnotebook\b|\bnb\b|\bnbw\b|dizustu|\blaptop\b|thinkpad|vivobook|zenbook|expertbook|ideapad|\bloq\b|\byoga\b|macbook|probook|elitebook|zbook|\bpb\d{3}g\d|\beb\d{3,4}g\d|latitude|vostro (?!\d{4}( mt|sff)|3[09]\d\d\b)|inspiron|\bthinkbook\b|\bvictus\b|\bomen\b(?! \d{2}k)|\btuf gaming [af]1[4-8]\b|\bkatana\b|\bcyborg\b|\bswift\b|\baspire\b|\bmobile precision\b|\bprecision m\d|\bprec?\.? m\d|\be1[56]0\d[a-z]{1,4}\b|\bpro max 1[468]\b|\bmws\b|\bp1[46][sv]?\b|\bxps \d{2} \d{4}\b|\btoughbook\b|\bm\d{4}\b.*\brtx`;
// Sistem olmayan başlıklar (aksesuar ve parça sözcükleri) dizüstü/masaüstü kurallarına girmez.
const SYS_NOT = String.raw`.*(canta|\bbag\b|backpack|kilif|sleeve|briefcase|\bstand(i|lari)?\b|sogutucu|cooler|adaptor|adapter|sarj aleti|charger|batarya|battery|kilit|\block\b|\bdock|anakart|motherboard|barkod|karekod|\baio\b|all[ -]in[ -]one|aio ?pro|proone|\bneo 50a\b|\b(2[0-9]|3[0-4])([.,]\d)? ?(inc|inch)?\b.*(aio|multi touch|fhd black)|23\.8|\btower\b|\btwr\b|\bmt\b|\bsff\b|\bmff\b|\bmini pc\b|thinkcentre|optiplex|thinkstation|\bpc vostro\b|vostro 3030|\d{4}mt\b|\b(19|2[0-9]|3[0-4])([.,]\d)? (freedos|fdos|dos|w11p?|win|ubuntu|inc|inch)\b|expertcenter|\bp500mv\b|pro ?mini|\bneo 50[at]\b|\bws\b(?! m\d{4}\b)|\b\d{3,4} ?w\b)`;
const DESK_NOT = String.raw`.*(\bnas\b|canta|\bbag\b|kilif|\bstand(i|lari)?\b|sogutucu|cooler|adaptor|adapter|sarj aleti|charger|battery|barkod|karekod|\bkasa(si)?\b|\bcase\b|\bfan\b|anakart|motherboard|\bups\b|\bkva\b|\bkit\b|\bvga (kablo(?!suz)|cable)\b|\bmid[- ]?tower\b|\bmidi tower\b|card reader|\botg\b|liquid|cooled|sogut|kamera|camera)`;
// Yazılım ve lisans (lisans sözcüğü, bilinen yazılım adları); "Office" adlı çantalar dışarıda tutulur.
const YAZILIM = String.raw`\blisans|\blicen[cs]e|\bltu\b|e-ltu|subscription|\bvmw\b|vmware|vsphere|vcntr|trend micro|worry-?free|kaspersky|\beset\b|bitdefender|antivirus|\boffice (20\d\d|365|ev|home|pro)|microsoft|\bms (office|windows|365)|\bwindows (1[01]|server)|\bwin ?svr\b|\bwinsvr\b|\brok\b|\bcal\b.*\buser\b|varyansoft|\bapex one\b|deep discovery|smart protection|\bddei\b|tipping point|email inspector|gateway security|totalsecure|secure upgrade|\bsonicwall\b.*\b(yr|user|support|upgrade|license|client)\b|support (for|&)|\bsupport\b.*\b\d ?yr\b|struxureware|\bvisio\b|\bproject standart\b`;
const BIL_ACC = String.raw`.*(canta|\bbag\b|backpack|sleeve|kilif)`;

import { MARINE } from './marintek-cats.js';
import { KARFO_GROUPS } from './karfo-groups.js';
import groups from './groups.js';

export const SUBGROUPS = {
  bilgisayar: [
    // Sıra: önce adı kesin olan yazılım/lisans, sunucu ve tablet; ardından tam sistemler (işlemci + RAM + depolama birlikte
    // geçen başlıklar: dizüstü, masaüstü); en son parça ve aksesuarlar. Böylece "NB" geçen RAM, "MacBook destekli" monitör
    // ya da "Laptop Bag" dizüstüne düşmez; işlemci, SSD ve ekran kartı adı geçen dizüstüler de parça kategorilerine düşmez.
    R('yazilim', 'Yazılım ve lisans', new RegExp(`^(?!${BIL_ACC})(?!.*(${CPU}).*${SYS_SPEC}).*(${YAZILIM})`)),
    // HP SPS- kodlu dizüstü parçaları (klavye, ekran paneli, kasa kapağı, menteşe) sunucu parçası değildir.
    R('nb-parca', 'Notebook ve bilgisayar yedek parçası', /^(?!.*\b(kablosuz|wireless(?!-ac)|bluetooth|mouse|combo|gaming|oyun|mekanik|rgb|sogut\w*|cooler|kraken)\b).*(\bsps- ?(kb|kbyd|kybd|keyboard|top cover\d*|backcover|back cover|dsply|display|raw (panel|pnl)|bezel|hinges?|hinge cover|base enclosure|touch ?pad|usb bd|usb kybd|service door|thermal module|mb|hd hardware kit|hdd upgrade bay|pen)\b|\bnb klavye\b|\bkeyboard (assembly|backlit|black|white|bl|tp|w\/)|\bbacklit keyboard with\b|\bkybd bl\b|\blcd[- ](back|front) cover\b|\blcd-display\b|\b(lower|upper) assy\b|\bhinge set\b|\bsub board\b|\bmainboard assy\b|\btpm module\b|\bwireless-ac \d{4}\b|\bw-lan module\b)/),
    R('tablet', 'Tablet', /^(?!.*(tutucu|\bstand|sarj|charger|adaptor|\bdock|kilif|\bkalem\b|\bpen\b|klavye|keyboard|ekran koruyucu)).*(\btablet\b|\bipad\b|\bgalaxy tab\b|\bmatepad\b|\btoughpad\b|\bpad x?\d|\btab ?\d|\b(10|11|12)(\.\d+)? ?(inc|inch)?\b.*\bandroid\b|\bandroid\b.*\b(10|11|12)(\.\d+)?\b)/),
    R('ups', 'Kesintisiz güç kaynağı (UPS)', /^(?!.*\bpdu\b).*(\bups\b|back-?ups|kesintisiz|\bkva\b|battery cartridge|voltaj regulator|\bregulator\b|\b\d{3,5} ?va\b)/),
    R('sunucu', 'Sunucu ve sunucu parçaları', /^(?!.*\b(precision|ws|workstation)\b).*(\bsunucu\b|\bserver\b|\bproliant\b|\bpoweredge\b|\bpow\b|\bthinksystem\b|\bhpe\b|\bsvr\b|\bsrv\b|\bsas\b|\braid\b|\bsmart array\b|\b(dl|ml|bl|sl)\d{2,3}[ep]?\b|\bgen ?(8|9|10|11)\b|\b[rt]\d{3,4}(xs|xd|s)?\b.*\b(silver|gold|bronze|xeon|epyc|amd \d{4}|\d+ ?g\b)|\bxeon\b.*\b\d+ ?(gb?|tb)\b.*\b\d+ ?(gb?|tb)\b|\bfc hba\b|\bhba\b|\blto-?\d\b|\bmsa\b|\bstoreonce\b|\bsps-(?!batt|sodimm|mem\b|\d+w\b|adapter|docking|p\/s|psu)|\bilo\b|\bcare ?pack\b|smart stor(age)? battery|\b(fc|san) switch\b|fibre channel|\bfc sfp|\bb-series\b|storefabric|\bblc 10gb\b|bladesystem|\bstoreeasy\b|common slot|hot plug (power|pwr|ps)\b|\bemea pe[rt]\d{3}|\b[rt]\d{3} e[- ]?\d{4}\b|\b(dell|hp|hpe|lenovo)\b.*\b(kizak|cage)\b)/),
    R('dizustu', 'Dizüstü bilgisayar', new RegExp(`^(?!${SYS_NOT}).*((${NB_MARK}).*(${CPU})|(${CPU}).*(${NB_MARK})|(${CPU_MOBILE}).*${SYS_SPEC}|(${CPU}).*\\b1[0-8](\\.\\d)?\\b(?! ?(gb|tb)).*${SYS_SPEC}|${SYS_SPEC}.*\\b1[0-8](\\.\\d)?( ?(inc|inch)|$| )(?!gb|tb)(?=.*(${CPU}))|(${NB_MARK}).*${SYS_SPEC}|\\b1[0-8]([.,]\\d)? ?(inc|inch)?\\b.*(${CPU}).*${SYS_SPEC}|(${CPU}).*${SYS_SPEC}.*\\b1[0-8]([.,]\\d)?( ?(inc|inch|fhd|wuxga|oled|freedos|fdos|dos|w11p?|win|ubuntu|linux|lnx)\\b|$)|(${CPU})\\/\\w+\\/\\d{1,2}\\/(128|256|512|1000)\\/1[0-8]([.,]\\d)?\\/)`)),
    R('masaustu', 'Masaüstü, all-in-one ve iş istasyonu', new RegExp(`^(?!${DESK_NOT}).*(\\bmasaustu (bilgisayar|pc)\\b|\\bws\\b|\\bdesktop pc\\b|\\ball[ -]in[ -]one\\b|\\baio\\b|\\btower\\b|\\btwr\\b|is istasyonu|workstation|thinkstation|\\bprecision \\d{4}\\b|\\bmini pc\\b|\\bbarebone\\b|\\boptiplex\\b|\\bthinkcentre\\b|\\bprodesk\\b|\\belitedesk\\b|\\bpromini\\b|\\bproone\\b|\\bince istemci\\b|thin client|\\bwyse\\b|(${CPU}).*${SYS_SPEC}|${SYS_SPEC}.*(${CPU})|\\b\\d{3,4} ?w\\b.*\\b(win|w11|ubuntu|dos)|\\bpc\\b.*${SYS_SPEC})`)),
    R('ekran-karti', 'Ekran kartı', /^(?!.*(\bkablo(?!suz)\b|adaptor|riser|enablement|\bkasa(si)?\b|\bcase\b)).*(\bgeforce\b|\brtx ?\d|\brtx ?pro ?\d|\bgtx\b|\bgt ?\d{3,4}\b|\bradeon\b|\brx ?\d{3,4}|ekran karti|\bquadro\b|\bvga amd\b|\bnvidia a\d{1,2}\b|\bpro w\d{4}\b|\b(r5|r7) 2[2-4]0\b|\b(64|128|192|256) ?bit\b|\bgddr\d|\bvga (pure|pulse|nitro)\b)/),
    R('anakart', 'Anakart', /anakart|motherboard|\b[abhxz]\d{3}[em]?\b.*(ddr|am[45]|lga|1700|1851|atx|soket)|\b(am4|am5|lga ?1[0-9]{3}|1700p|1851p?)\b.*\bddr[45]\b|\bddr[45]\b.*\b(am4|am5|1700p|1851p?|soket)\b/),
    R('islemci', 'İşlemci', /^(?!.*(\bfan\b|sogut|cooler|liquid|termal|anakart|motherboard|\bkit\b)).*(\bryzen\b|\bc?i[3579][- ]?\d{4,5}|\bcore c?i[3579]\b|\bcore ultra\b|\bxeon\b|\bislemci\b|\bcpu\b(?! (fan|cooler|sogut))|\bathlon\b|\bpentium\b|\bceleron\b)/),
    R('bellek', 'Bellek (RAM)', /^(?!.*(yuvali|\bsd[hx]c\b|memory ca|\busb\b|flash|hafiza karti|micro ?sd|\bsd\b|\bkart\b|ekran)).*(\bddr[2-5]l?\b|\bdimm\b|\b(so|r|u|lr)-?dimm\b|\bpc[2-5]l?-?\s?\d{4,5}|\bram\b|\bbellek\b|\bmemory\b(?! card))/),
    R('nas-depolama', 'NAS ve depolama ünitesi', /my cloud|\bqnap\b.*\b(yuvali|nas)\b|\bhdd yuvali\b|disk genisletme|depolama unitesi|^(?!.*(sabit disk|\bssd\b|\bhdd\b|\bdahili\b|ironwolf|bellek modul)).*(\bnas\b|\bstorage\b)|\bds\d{3,4}\+?\b|\brs(?!232|485|422)\d{3,4}(rp|xs)?(\+|plus)?\b/),
    R('ssd-disk', 'SSD ve sabit disk', /^(?!.*(micro ?sd|\bsd[hx]c\b|\bsd ?kart|hafiza karti|memory ca|my cloud|\bstorage\b|depolama unitesi|\bkizak\b|\bcage\b|\bcaddy\b|\bkutu\b|enclosure|\bbay\b)).*(\bssd\b|\bnvme\b|\bm\.?2\b|\bhdd\b|sabit disk|harddisk|hard ?dis[kc]|hard drive|\d+ ?rpm\b|tasinabilir disk|tasinabilir t\d\b|portable ssd|harici disk|dahili disk|guvenlik diski|\bmy passport\b|\bmy book\b|\belements\b|solid state|desk drive|game drive|\bdsk\b|\bmsata\b|\bexceria\b|\bevo plus\b|\b9[89]0 (pro|evo)\b|expansion drive|beedrive|removable disk|\bnlsas\b|\bnv[23]\b|(?<!(usb|flash|uhs|card|kart|\bsd\b).*)\b\d+ ?(gb|tb|t)\b(?!.*(usb|flash|\bsd\b|uhs|card|kart)).*\b\d{3,5} ?(\/ ?\d{3,5})? ?mb ?\/? ?s\b|\b\d+ ?tb\b.*\b(wd|seagate|toshiba|purple|red|gold|blue|black|exos|ironwolf|skyhawk|barracuda|ultrastar)\b|\b\d+ ?(tb|gb)\b.*\bsata ?3?\b|\bsata ?3?\b.*\b\d+ ?(gb|tb)\b|\b(wd|seagate|toshiba|ultrastar)\b.*\b\d+ ?tb\b)/),
    R('usb-hafiza', 'USB bellek ve hafıza kartı', /^(?!.*(hoparlor|speaker)).*(usb bellek|\buhs[- ]?i\b|\bsd\b.*\bcard\b|ecousb|\busb extreme pro\b|flash bellek|flash ?drive|\bcruzer\b|micro ?sd|\bmsd\b|\buhs-?i|\bsandisk\b.*\busb|\bult ?fit\b|ultrashift|\bflair\b|hafiza karti|\bsd ?cards?\b|\bsd kart|\bsdhc\b|\bsdxc\b|\bultra fit\b|datatraveler|dual ?drive|\bixpand\b|phone drive|\bcfexpress\b|\bcf\b.*\b\d+ ?gb\b|memory card|micro card|\bstore ?n ?go\b|\busb ?3\.\d\b.*\b\d+ ?gb\b|\b\d+ ?gb\b.*\busb ?3\.\d\b)/),
    R('projeksiyon', 'Projeksiyon ve perde', /projeksiyon|projektor|projector|\bans\b|\bansi\b|\blumen\b|\b\d{4} ?al\b|\bdlp\b|\bprj\b|projeksiyon perdesi|\bperde\b|throw lens/),
    R('optik-surucu', 'Optik sürücü (DVD)', /\bdvd(?!-d\b)|\bblu-?ray\b|optical drive|optik surucu/),
    R('notebook-aksesuar', 'Stand, batarya ve notebook aksesuarı', /^(?!.*\b(ips|va)\b.*\d{3,4} ?x ?\d{3,4}).*(\bstand(i|lari)?\b|\btutucu\b|monitor kolu|monitor standi|\bmontor standi\b|\bmonitor arm\b|\bdual arm\b|battery pack|\bbatarya(si)?\b|notebook bataryasi|handstrap|hand strap|holster|stylus|single arm|corner guard|\bcradle\b|ekran koruyucu|privacy filter|gizlilik filtresi|kensington|\bkilit\b|\bkilidi\b|\block\b|\bsps-batt\b|\bbattery\b(?!.*\b(ups|apc|cartridge|rbc|smart stor\w*)\b))/),
    R('canta', 'Notebook çantası ve kılıf', /canta|\bbag\b|backpack|sleeve|\bslv\b|kilif|briefcase|top load|\btote\b|bckpck|\bsirt cant|ustten beslemeli/),
    R('monitor', 'Monitör', /monitor|\bmonitr|\bmntr\b|\bmon (led|ips|va)\b|\bmon\b.*\b\d{2}(\.\d)?\b|\bultrasharp\b|\bthinkvision\b|\bviewfinity\b|\bodyssey g\d|\b\d{2}([.,]\d)? ?(inc|inch|')?\b.*\b\d{2,3} ?m?hz\b|^\d{2}([.,]\d)?\b.*\b(ips|va|tn|fhd|qhd|uhd|4k|2k|wqhd|hdmi)\b|\b(ips|va|fhd|qhd|uhd)\b.*\b\d{3,4} ?x ?\d{3,4}\b|\b(1[89]|2\d|3\d|4\d)([.,]\d)?\b.*\b(fhd|qhd|uhd|wqxga|wqhd|4k)\b|\b(fhd|qhd|uhd|wqhd|4k)\b.*\b(1[89]|2\d|3\d|4\d)([.,]\d)?\b|\b\d{4} ?x ?\d{3,4}\b.*\b\d{2,3} ?hz\b/),
    R('kasa-psu', 'Kasa ve güç kaynağı', /\bkasa(si)?\b|\bcase\b|power supply|\bpsu\b|guc kaynagi(?!.*kesintisiz)|\b80 ?(\+|plus)|\bmid[- ]?tower\b|\bmini tower\b|\bmidi tower\b|\bfull tower\b|tempered glass|\bmesh\b|\bairflow\b|\bbronze\b|\bgold\b.*\b\d{3,4} ?w\b|\b\d{3,4} ?w\b.*\bgold\b|\bsupl+y\b|pwr supply|\bsps-p\/s\b|\btitanium\b|power input module/),
    R('sogutma', 'Soğutma ve fan', /sogutma|\bsogutucu(su)?\b|\bfan(li|lar|i)?\b|termal macun|cooler|liquid|\bsivi\b|\bwaterforce\b|\bkraken\b|reserator/),
    R('klavye-mouse', 'Klavye, mouse ve oyun kolu', /klavye|\b\d{4,5} dpi\b|\b(multimedya|sessiz) set\b|\bset multimedya\b|paracord kablolu|\bmekanik\b|\bmouse\b|\bfare(si)?\b|\bkbd\b|\bcombo\b|pebble keys|unifying|gamepad|oyun kolu|mouse ?pad|\bkeyboard\b|presenter|sunum kumandasi|\b(kablosuz|wireless|combo|kablo(?!suz)lu) (klv |q klv )?set\b|\bklv\b|\blogitech m\d{3}\b|\bmk\d{3}\b/),
    R('ses-kamera', 'Kulaklık, hoparlör ve web kamerası', /kulakli[kg]|\bbrio\b|hoparlor|speaker|webcam|web kamera|web camera|kamera|camera|mikrofon|headset|headphone|freebuds|earbuds|soundbar|\bpoly\b.*\b(hs|bw|voy|ep)\b|\bses karti\b/),
    R('rack-kabinet', 'Rack kabinet ve PDU', /\brack\b|side panel|\b1u console|kabinet|netshelter|\bpdu\b|\bshelf\b|cable manager|rail kit|\bcma\b/),
    R('kablo-adaptor', 'Kablo, adaptör ve çevirici', /\bkablo(su|lari|lar)?\b|\bcable\b|power cord|jumper cord|jmpr cord|hdmi switch|capture card|\bdock\d\b|\bnb adapt|adaptor|adapter|adptr|cevirici|donusturucu|\bhub\b|\bdock\b|docking|cogaltici|splitter|extender|\bdongle\b|\bpriz\b|sarj aleti|charger|\bconverter\b|sarj ?istasyon|\bgan\b|powerbank|coklayici|\b\d ?port (usb|type-?c)\b|\bto (hdmi|vga|dp|usb|rj45)\b|splitte|card reader|\breader\b|yerlestirme istasyonu|goruntu aktarim/),
  ],
  'ag-urunleri': [
    R('kvm', 'KVM switch', /\bkvm\b/),
    // Başlığında "switch" geçmeyen switch'ler: port sayısı + 10/100/1000 ya da Gigabit, bilinen seri adları (JetStream, EX/QFX, ExtremeSwitching).
    R('switch', 'Switch', /^(?!.*(hdmi|display ?port|\bvga\b)).*(\bswitch|\bsw\b|\bswit|enjektor|injector|officeconnect|jetstream|\bswtch\b)|^(?!.*(patch|panel|priz|kutu|\bhub\b|usb|adapt|splitter|splice|\bkit\b|shelf|guard|cable|kablo|dagitim|\bwan\b|vpn|route|gateway|\bsim\b|access poin|wifi|wi-fi|hdmi|display ?port|cogaltici|coklayici|\bcpe\b)).*(\b\d+[- ]?port (gigabit|10\/100)|\bport (10\/100|gigabit)\b|\b\d+ ?x? ?(10\/100\/1000|ge|10ge|10 ?gig) ?(base-?t ?)?(sfp\+? )?ports?\b|\b\d+ (10\/100\/1000|10 100 1000) ?base-? ?t\b|\bsfp\+?\/sfp ports\b|\b\d+-port poe|\bex ?\d{4}\b|\bs\d{4}-[a-z0-9]|\bqfx\d{4}\b|\bx\d{3}-\d{2}[a-z]?-|\bisw\b.*port|10\/100\/1000 ?base-?t\b)/),
    R('router-modem', 'Router ve modem', /^(?!.*(\bnas\b|depolama|qnap|synology|point to point|(?<!router )\bap\b)).*(router|\bvpn route|modem|gateway|\bsim\b|\badsl\b|\bvdsl\b|\blte\b|\b4g\b|\b5g\b)/),
    R('access-point', 'Access point ve mesh', /access poin|\buap\d|\bap\d{2,3}\b|instant on(?!.*(adapter|midspan|sleeve|bracket))|\beap\d|\bap\b|\bmesh\b|tavan tipi|\bcpe\b|nanostation|airmax|tri radio|controller|\boc\d{3}\b|outdoor.*(wi-?fi|wireless|\bap\b)|\bomada\b.*\bbe\d|\bwifi ?[67]\b.*(tavan|ap)/),
    R('menzil', 'Menzil artırıcı ve powerline', /menzil|repeater|extender|powerline|\bav\d{3,4}\b/),
    R('ag-karti', 'Ağ kartı ve USB Wi-Fi', /ethernet karti|ag karti|\bpci ?e?x?(press)?\b.*(adaptor|kart)|usb.*(wi-?fi|wireless|kablosuz|ethernet|\blan\b|gigabit)|(wi-?fi|wireless|kablosuz|ethernet|gigabit).*usb|\bdual ?band\b.*adaptor|nano.*adaptor/),
    R('fiber', 'Fiber optik ve SFP', /\bsfp\b|\bsfp\+|transceiver|fiber|\bom[34]\b|\bsm\b|\bmmf\b|\bsmf\b|\blc-lc\b|\bsc-lc\b|\bsc-sc\b|\blc\b.*duplex|fuzyon|medya donusturucu|media converter|pigtail|splice|\bf\/o\b|\bos[12]\b|\bom2\b/),
    R('patch-kablo', 'Patch kablo', /patch ?cord|patch kablo(?!suz)/),
    R('kablo', 'Ağ kablosu (makara)', /\bcat ?(5e|6a?|7|8)\b.*(kablo(?!suz)|\d{3} ?m)|\butp\b.*\b\d{3} ?m|\bftp\b.*kablo(?!suz)/),
    R('patch-panel', 'Patch panel ve kabinet', /patch panel|kabinet|rack|\bkabin\b|keystone/),
    R('konnektor-alet', 'Konnektör ve alet', /konnektor|\brj ?45\b|\brj11\b|pense|test cihazi|tester|\bkon\b|priz/),
    R('nas', 'NAS ve depolama', /\bnas\b|depolama unitesi|\bqnap\b|\bsynology\b/),
    R('kablo-adaptor', 'Kablo, adaptör ve hub', /hdmi|\busb\b|type-?c|power kablo(?!suz)|display ?port|\bvga\b|\bdvi\b|adaptor|cevirici|\bhub\b|splitter|cogaltici|card reader/),
    R('anten', 'Anten', /\banten\b|\bdbi\b/),
    R('video-konferans', 'Video konferans', /konferans|conference/),
  ],
  'yazici-sarf': [
    // "38 sayfa/dk" yazıcı hızıdır, toner kapasitesi değil; yazıcı başlıkları sarf kurallarına düşmesin.
    R('toner', 'Toner', /toner|\bdrum\b|tambur|fotokondukt|cipli|^(?!.*(kartus|murekkep|yazici|printer|sayfa ?\/|\bdk\b|dakika|\bppm\b)).*\b\d[\d.]*k? sayfa\b/),
    R('kartus', 'Kartuş ve mürekkep', /^(?!.*(ink tubes|ink supply|puskurt|tankli|\byazici\b(?! (icin|uyumlu|murekkeb|kartus)))).*(kartus|murekkep|murekkeb|\bink\b|\bxl\b.*(black|siyah|renkli)|\bpg-\d|\bcl-\d|\bgi-\d)/),
    R('etiket-barkod', 'Barkod yazıcı ve okuyucu', /barkod|termal transfer|\b(203|300|600) ?dpi\b|\b(zt|gk|gx|gc|ze|zd|zq)\d{3}[a-z]?\b|\bqln\d{3}\b|\bdt printer\b|\btt printer\b|\bhc100\b|fis yazici|etiket|printhead|ribon|ribbon|\bzebra\b|\bargox\b|\btsc\b|okuyucu|termal|karekod|\btc\d\d\b|wristband|\brbn\b|platen|\bzc\b|\bql\d{3}/),
    R('yazici-parca', 'Yazıcı parçaları', /baski kafasi|\bkiti?\b|fuser|parca|\bpickup\b|\broller\b|merdane|\bfusing\b|\bfixing ass|maintenance|pick-?up|paper feed|cassette|assembly-adf|\badf (yedek|roller)|\bbelt\b|encoder|carriage|ink (tubes|supply)|scan axis|\bcutter\b|\bpinch|\bsensor\b|\bpca\b|formatter|frmter|control panel|spindle|service station|aerosol filter|laser scanner|\bscb kit\b|transfer roller|engine controller|pcb ass/),
    R('lazer', 'Lazer yazıcı', /lazer|laser|laserjet|i-sensys|\bmfp?\b.*\d{3}/),
    R('murekkep-yazici', 'Mürekkep püskürtmeli ve tanklı yazıcı', /tankli|ink ?tank|murekkep puskurt|inkjet|ecotank|deskjet|officejet|pixma|smart tank/),
    R('tarayici', 'Tarayıcı', /tarayici|scanjet|\bscanner\b|dokuman tara/),
    R('cizici', 'Çizici (plotter)', /cizici|plotter|designjet/),
    R('yazici-diger', 'Çok fonksiyonlu ve diğer yazıcılar', /yazici|\byaz\/|fax|ecosys|maxify|tasinabilir yazici/),
  ],
  'guvenlik-sistemleri': [
    R('kayit-cihazi', 'Kayıt cihazı (NVR/DVR)', /\bnvr\b|\bdvr\b|\bxvr\b|kayit cihazi|\bkanal\b|recorder|channel/),
    // Kamera kuralları kamera aksesuarlarını (adaptör, kablo, montaj aparatı...) dışarıda bırakır.
    R('ip-kamera', 'IP kamera', new RegExp(CAM_ACC + /(\bip\b.*kamera|network kamera|network camera|ipc\b|\bds-2cd|ip speed|\bptz\b)/.source)),
    R('analog-kamera', 'Analog / HD kamera', new RegExp(CAM_ACC + /(\bahd\b|\bhdcvi\b|\bhd-?tvi\b|\b4in1\b|\bthc\b|\bhac-|\bds-2ce)/.source)),
    R('akilli-kamera', 'Wi-Fi ve akıllı kamera', new RegExp(CAM_ACC + /(wi-?fi.*(camera|kamera)|(camera|kamera).*wi-?fi|\btapo\b.*cam|\bimou\b|\bezviz\b|bebek kamera|360.*(kamera|camera))/.source)),
    R('kamera', 'Güvenlik kamerası', new RegExp(CAM_ACC + /(kamera|camera|\bdome\b|\bbullet\b)/.source)),
    R('yangin', 'Yangın algılama', /yangin|duman|adreslenebilir|izleme modulu/),
    R('alarm', 'Alarm ve siren', /alarm|keypad|manyetik kontak|siren|dedektor|detektor|detector|glassbreak|sensor|panik|genisleme karti/),
    R('gecis-kontrol', 'Geçiş kontrol ve kilit', /gecis kontrol|kart okuyucu|proxim|sifre|parmak izi|kilit|kapi|\bassa\b|turnike|interkom|diafon|goruntulu/),
    R('kablo-aksesuar', 'Kablo, adaptör ve aksesuar', /kablo(?!suz)|\bbnc\b|adaptor|konnektor|power cord|\bsmps\b|amplifier|sd kart/),
    R('akilli-ev', 'Akıllı ev', /akilli|smart|\btapo\b|robot (vacuum|supurge)|priz|anahtar/),
  ],
  elektronik: [
    R('telefon', 'Telefon ve IP telefon', /^(?!.*(\bbuds|\bwatch\b|\bsaat\b|\btab\b|\bband\b|\bfit\d?\b|kulaklik|sarj|charger|kablo(?!suz)|cable|kilif|tutucu|powerbank|adaptor)).*(telefon|\bdect\b|\bsip\b|\bphone\b|iphone|\bhonor\b|\bgalaxy\b|\bredmi\b|\b5g\b.*\bgb\b)/),
    R('sarj-powerbank', 'Şarj aleti ve powerbank', /sarj|charger|powerbank|power bank|\bmah\b|\bgan\b/),
    R('kulaklik-ses', 'Kulaklık ve ses sistemi', /kulaklik|hoparlor|speaker|soundbar|ses sistemi|ev sinema|\bbose\b|\bjbl\b/),
    R('akilli-saat', 'Akıllı saat', /akilli saat|smart ?watch|\bsaat\b|\bwatch\b/),
    R('supurge', 'Süpürge ve temizlik', /^(?!.*(kulak)).*(supurge|vacuum|\bmop\b|temizleyici|\bkarcher\b)/),
    R('televizyon', 'Televizyon', /^(?!.*(aski aparat|\baparat|\bmontaj|\bkumanda)).*(televizyon|\btv\b|\bqled\b|\boled\b)/),
    R('kamera-gimbal', 'Kamera, drone ve gimbal', /gimbal|\bdji\b|drone|aksiyon kamera|\bgopro\b/),
    R('barkod', 'Barkod okuyucu', /barkod/),
    R('kablo', 'Kablo ve adaptör', /^(?!.*(mouse|klavye|barkod|okuyucu)).*(kablo(?!suz)|cable|adaptor|type-?c|\busb\b)/),
    R('ev-aleti', 'Küçük ev aletleri', /air ?fr[eiy]{0,2}er|airfryer|fritoz|basincli pisirici|dikis|nakis|\butu\b|kahve|blender|fritoz|ev teknoloji|netatmo|modul|klima|vantilator|kompresor|isitici/),
    R('bilgisayar', 'Bilgisayar ve iş istasyonu', /\btower\b|is istasyonu|workstation|\bws\b|\bnbw\b|\bcore\b|\bryzen\b|\bultra [579]\b|\bi[579]-\d/),
  ],
  'enerji-sistemleri': [
    // DJI Power gibi taşınabilir güç istasyonları ve ek bataryaları (karfoshop.com, lib/sync/karfo-cats.js).
    R('guc-istasyonu', 'Taşınabilir güç istasyonu', /power station|guc istasyonu|\bdji power\b/),
    R('paket', 'Solar paket sistem', /paket sistem|\bpaket\b.*\bkw\b|\bkw\b.*\bpaket\b/),
    R('gunes-paneli', 'Güneş paneli', /gunes paneli|\bpanel\b|topcon|half-?cut|monokristal|polikristal|bifacial/),
    R('hibrit-invertor', 'Hibrit ve on-grid invertör', /hibrit|hybrid|on-?grid|\bdeye\b/),
    R('pompa-surucu', 'Solar pompa sürücüsü', /pompa (inverter|surucu)|solar pompa|pompa inverteri/),
    R('akilli-invertor', 'Off-grid ve akıllı invertör', /invert[eo]r|tam sinus|\bmppt\b.*invert/),
    R('lityum', 'Lityum akü ve batarya', /^(?!.*(sarj (aleti|cihazi)|aku sarj|testere)).*(lityum|lifepo4|batarya|\bkwh\b)/),
    R('jel-aku', 'Jel ve AGM akü', /^(?!.*(sarj (aleti|cihazi)|aku sarj|li-?ion)).*(\bjel\b|\bagm\b|\baku\b)/),
    R('sarj-kontrol', 'Şarj kontrol cihazı', /sarj kontrol|\bmppt\b|\bpwm\b/),
    R('ups', 'UPS ve regülatör', /\bups\b|kesintisiz|regulator|\bkva\b|\b\d+ ?va\b|line interactive|online|powersurge|akim koruyucu/),
    R('aydinlatma', 'Solar ve LED aydınlatma', /aydinlatma|fener|lamba|projektor|\bled\b/),
    R('aksesuar', 'Kablo ve aksesuar', /aku sarj|sarj (aleti|cihazi)|logger|kablo(?!suz)|konnektor|\bmc4\b|sigorta|devre kesici|transfer switch|dongle|meter|sayac/),
  ],
  // Saçar model uçak ürünleri (lib/sync/sacar-cats.js).
  'model-ucaklar': [
    // Sıra: (1) kesin uçak işaretleri (PNP/ARF/VTOL, "kanat serisi", Ekstra) ya da elektronik/motor sözcüğü geçmeyen "uçak/gövde/kanat";
    // (2) motorlar (servo motor hariç); (3) servo, kumanda, FPV, LiPo. Böylece "DLE 60 Model Uçak Motoru" motorda, "Uçak Servosu 25kg" ve
    // "Model Uçak Lipo Batarya 6S" elektronikte, Heewing FPV serisi PNP/VTOL uçaklar uçaklarda kalır.
    R('ucak', 'Model uçaklar', /\bpnp\b|\barf\b|\bvtol\b|kanat serisi|\bekstra\b|\bextra\b|^(?!.*(\bservo|\bmotor|turbin|turbine|\bjet\b|\bengine\b|kumanda|\bradio\b|controller|monitor|\balici\b|receiver|\bfpv\b|\belrs\b|telemetri|\bgyro\b|\blipo\b|batarya|sarj|kamera)).*(ucak|\bgovde|\bkanat)/),
    R('motor', 'Model uçak motorları', /^(?!.*\bservo).*(\bmotor(u|lari)?\b|havacilik|turbin|turbine|\bjet\b|\bengine\b)/),
    R('servo-elektronik', 'Servo, kumanda ve FPV', /\bservo|kumanda|\bradio\b|controller|monitor|\balici\b|receiver|\bfpv\b|\belrs\b|telemetri|\bgyro\b|\blipo\b|batarya|sarj|kamera/),
  ],
  'guc-urunleri': [
    R('benzinli-jenerator', 'Benzinli jeneratör', /^(?!.*(jenerator tip)).*(benzinli.*jenerator|jenerator.*benzinli|\bbj[a-z]*\b.*kva|\d+(\.\d)? ?kva.*benzinli)/),
    R('dizel-jenerator', 'Dizel jeneratör', /dizel.*jenerator|jenerator.*dizel|\bdj(?!i)[a-z]*\b|kabinli/),
    R('alternator', 'Alternatör', /alternator/),
    R('jenerator', 'Jeneratör', /^(?!.*(ozon|jenerator tip)).*(jenerator|\bkva\b)/),
    R('su-motoru', 'Su motoru ve motopomp', /^(?!.*(flanc|baglanti)).*(su motoru|su pompasi|motopomp|kirli su|yuksek basincli|\bpompa\b)/),
    R('dizel-motor', 'Dizel motor', /dizel motor/),
    R('benzinli-motor', 'Benzinli motor', /benzinli.*\bmotor\b|benzinli motor|benzin motoru|\bmotor\b.*\bhp\b|\bhp\b.*motor|krank/),
    R('kompresor', 'Kompresör', /^(?!.*(kayis)).*(kompresor)/),
    R('kaynak', 'Kaynak makinesi', /kaynak/),
  ],
  'gida-isleme': [
    R('uzum-sap', 'Üzüm sap alma ve patlatma', /uzum|sap alma/),
    R('pres', 'Meyve sıkma ve pres', /\bpres|sikma|sikacak|meyve suyu/),
    R('salca', 'Salça makinesi', /salca/),
    R('dilimleme', 'Dilimleme ve doğrama', /dilim|dogra|\bslice\b|\bkup\b/),
    // Euromill değirmenlerinin motoru ve eleği, Novital değirmen kovası da değirmenlerin yanında.
    R('ogutme', 'Öğütme ve değirmen', /ogutme|degirmen|toz yap|hububat|\bun\b|\beuromill\b|\bnovital\b.*\bkova\b/),
    R('patates', 'Patates ve sebze işleme', /patates|sebze|soyma/),
    R('makarna-hamur', 'Makarna ve hamur', /makarna|hamur|eriste|spagetti/),
    R('kiyma-et', 'Kıyma ve et', /kiyma|et kemik|\bet\b/),
    R('mutfak', 'Mutfak aletleri', /fritoz|airfryer|blender|mikser|kahve/),
    R('nar-misir', 'Nar ve mısır taneleme', /taneleme|\bnar\b/),
  ],
  kurutma: [
    // Nem ölçüm cihazları önce: "Ceviz - Fındık - Bademe Özel Nem Ölçüm Cihazı" kabuklu kurutma makinesi değildir.
    R('nem-olcum', 'Nem ölçüm cihazı', /\bnem (olcum|olcer|olcme)|\bnemolcer/, { showLast: true }),
    R('freeze-dryer', 'Dondurarak kurutma (freeze dryer)', /freeze|dondurarak|liyofiliz/),
    R('endustriyel', 'Endüstriyel kurutma makinesi', /endustriyel|\b(4[0-9]|[5-9]\d|1\d\d) ?tepsi|dolap|cift katman|tekerlekli|hacimli/),
    R('ev-tipi', 'Ev tipi kurutma makinesi', /\btepsili\b|kurutucu$|ev tipi|mini|\b([1-9]|[1-3]\d) ?tepsi|katmanli|firini/),
    R('kabuklu', 'Ceviz, fındık, badem kurutma', /ceviz|findik|badem|kabuklu/),
    R('tepsi-aksesuar', 'Tepsi ve aksesuar', /tepsi|ortu|silikon/),
  ],
  budama: [
    R('akulu-makas', 'Akülü budama makası', /(akulu|sarjli|lityum|bataryali|led (ekranli|gostergeli)|sensorlu).*makas|makas.*(akulu|sarjli|bataryali)/),
    R('testere', 'Motorlu ve akülü testere', /^(?!.*(tetik karti|kontrol karti|\bmotoru\b)).*(testere)/),
    R('dal-ogutme', 'Dal öğütme makinesi', /dal ogutme|dal parcalama|ogutme/),
    R('cit-budama', 'Çit budama makinesi', /cit budama|citbudama|luks?trum/),
    R('yuksek-dal', 'Yüksek dal budama', /yuksek dal|teleskopik/),
    R('asi-baglama', 'Aşı ve bitki bağlama', /bagla(?!r\b)|asi(lama)? makas|asi macunu|zimba|klips/),
    R('el-makasi', 'El makası ve testere', /^(?!.*(dal supurme|dal toplama)).*(makas|\bas[ıi]\b|bagla)/),
  ],
  'ot-toprak': [
    R('cim-robotu', 'Çim biçme robotu', /robot|automower/),
    R('cim-traktoru', 'Çim biçme traktörü', /^(?!.*(traktor tirpan|traktorle|tirpani)).*(cim bicme traktor|\brider\b|cim - ot bicme|arazi temizleme trak)/),
    R('tirpan-aksesuar', 'Tırpan aksesuarı ve parçası', /^(?!.*(\btirpan ?\+|tirpan-testere|hediyel)).*(tirpan.*\b(aski|askisi|yelek|onlu|maske|siperlik|saft|fil+itre|filtre|tutma|kol|bisiklet|testere|bicak|aparat|silindir|depo|hortum|basl|orumcek)|\b(aski|onlugu|maskesi|siperlik)\b.*tirpan|\bseti?\b.*\btirpan (bicagi|basligi))/),
    R('tirpan', 'Motorlu tırpan ve traktör tırpanı', /tirpan/),
    R('kenar-kesme', 'Çim kenar kesme makinesi', /(cim|ot|misinali|akulu|elektrikli|benzinli|sarjli) kenar (kesme|duzelt)/),
    R('cim-bicme', 'Çim biçme makinesi', /cim bicme/),
    R('capa-ekipman', 'Çapa makinesi ataşman ve parçası', /kaz ayag|pullug|pulluk|romork|tasima araci|\bteker|\bjant\b|bicaklari|capa aleti|\bcapamatik\b/),
    R('capa', 'Çapa makinesi', /capa/),
    R('toprak-burgu', 'Toprak burgu', /burgu|helezon|sondaj/),
    R('ufleme', 'Yaprak üfleme ve toplama', /ufleme|yaprak|supurge/),
    R('kar', 'Kar küreme', /\bkar\b/),
  ],
  hasat: [
    R('yaygi', 'Hasat yaygısı ve file', /^(?!.*makinesi).*(yaygi|\bfile\b|branda|\bculu\b|ortusu)/),
    R('hasat-aksesuar', 'Hasat makinesi aküsü ve parçası', /akusu|lityum (sirt )?batarya|lithium aku|\baku \d+ ?volt|kanca lastigi|salincak aski|makina(si)? motoru|uzatma boru/),
    R('zeytin-hasat', 'Zeytin hasat makinesi', /^(?!.*(kirma)).*(zeytin)/),
    R('silkeleme', 'Silkeleme makinesi', /silk/),
  ],
  ilaclama: [
    R('sirt-tipi', 'Sırt tipi ilaçlama', /sirt|atomiz|pulveriz/),
    R('motorlu', 'Motorlu, elektrikli ve makaralı ilaçlama', /elektrikli|asilir tip|makarali|motorlu|seyyar|benzinli|\bhp\b/),
    R('akulu', 'Akülü ilaçlama', /^(?!.*(tetik|elcik)).*(akulu|sarjli)/),
    R('aparat', 'Ilaçlama aparatı ve hortum', /tetik|elcik|aparat|hortum|lance|tabanca|baslik/),
  ],
  'deniz-motoru': [
    // Aksesuar önce: "ePropulsion Spirit Batarya" motor değil. "bataryali"/"sarjli" motor başlıkları bu kurala takılmaz.
    R('batarya-aksesuar', 'Batarya ve aksesuar', /\b(yeke|gaz) kolu\b|^(?!.*(motoru ve batarya|motor ve batarya seti)).*(\bbatarya\b|\bbattery\b|\bsarj (aleti|cihazi|adaptoru|kablosu)|\bcharger\b|\bcanta|kumanda|aksesuar|\bpervane|propeller)/),
    R('elektrikli', 'Elektrikli tekne motoru', /^(?!.*(yuzme tahtasi)).*(elektrikli|epropulsion|torqeedo|spirit|navy|vaquita)/),
    R('benzinli', 'Benzinli ve dizel dıştan takma', /zamanli|benzinli|\d ?hp\b|\bstrok\b|distan takma|tekne motoru|bot motoru/),
  ],
  bahce: [
    R('pompa', 'Su pompası ve dalgıç pompa', /pompa|dalgic/),
    R('sulama', 'Sulama', /sulama|hortum|damla|fiskiye/),
    R('el-aletleri', 'El aletleri', /kurek|tirmik|\bbel\b|kazma|el aleti|nacak/),
    R('sera', 'Sera ve saksı', /\bsera\b|saksi/),
  ],
  tarim: [
    R('ilaclama', 'İlaçlama', /ilaclama/),
    R('toprak-burgu', 'Toprak burgu', /burgu|helezon/),
    R('dal-ogutme', 'Dal öğütme', /dal ogutme/),
    R('budama', 'Budama makası ve testere', /budama|testere/),
    R('tirpan', 'Tırpan', /tirpan/),
    R('hasat', 'Hasat', /hasat|zeytin/),
    R('su-motoru', 'Su motoru', /su motoru|pompa/),
  ],
  'yapi-market': [
    R('arac-sarj', 'Elektrikli araç şarj', /arac sarj|wallbox|elektrikli arac/),
    R('sarj-kontrol', 'Şarj kontrol ve akü şarj', /sarj (kontrol|cihazi|aleti|regulator)|aku sarj|\bcharger\b/),
    R('toprak-burgu', 'Toprak burgu ve sondaj', /burgu|sondaj/),
    R('el-aletleri', 'El aletleri', /nacak|balta|cekic|tornavida|anahtar|firca|matkap/),
    R('giyim', 'İş giyimi', /eldiven|bere|yelek|tulum/),
  ],
  // Otomotiv Yedek Parça (KBK Makine, lib/sync/kbk.js): adlar "KBK <Marka> <Model> ..." biçimindedir; alt kategori araca göre.
  // Birden çok araç yazan parça ilk yazılan araca göre (ör. "Ford Connect / Focus" → Connect). Kargo kuralı alt kategoriye değil
  // source='kbk'ye bakar (lib/shipping.js).
  'otomotiv-yedek-parca': [
    R('ford-transit', 'Ford Transit', /^kbk ford transit\b/),
    R('ford-connect', 'Ford Connect', /^kbk ford connect\b/),
    R('ford-ranger', 'Ford Ranger', /^kbk ford ranger\b/),
    R('ford-focus-fiesta', 'Ford Focus, Fiesta ve diğer binek', /^kbk ford (focus|fiesta|escort|c-max|mondeo|taunus|sierra|courier)\b/),
    R('renault-dacia', 'Renault ve Dacia', /^kbk (renault|dacia)\b/),
  ],
  'yedek-parca': [
    R('testere', 'Testere parçaları', /yag pompa(si)?|\bms ?\d{3}\b|testere/),
    R('tirpan', 'Tırpan parçaları', /tirpan/),
    R('budama', 'Budama makası parçaları', /budama|makas/),
    R('hasat', 'Hasat makinesi parçaları', /hasat|zeytin/),
    R('ilaclama', 'İlaçlama makinesi parçaları', /^(?!.*(su pompasi|yag pompa)).*(ilaclama|pompa)/),
    R('cim', 'Çim biçme parçaları', /\bcim\b/),
    // Genel "motor" en sonda: "budama makası motoru" budama parçasıdır.
    R('capa', 'Çapa makinesi parçaları', /\bcapa\b/),
    R('jenerator-motor', 'Motor ve jeneratör parçaları', /su pompasi|su motoru|jenerator|motor|karburator|\bavr\b/),
  ],
  aksesuar: [
    R('testere-zincir', 'Testere zinciri ve kılavuz', /zincir|kilavuz/),
    R('budama', 'Budama aksesuarı', /budama|makas/),
    R('ilaclama', 'İlaçlama aparatı ve hortumu', /ilaclama|pulverizator|\bherbi|nozul/),
    R('cim', 'Çim biçme aksesuarı', /automower|cim bicme|\bcim\b/),
    R('tirpan', 'Tırpan başlığı, bıçağı ve misina', /^(?!.*(dal ogutme|cit kesme|capa makinesi|laplander|ilaclama|pulverizator|automower)).*(tirpan|misina|\bbasl(ik|igi)\b|orumcek)/),
    R('sarj-aku', 'Akü ve şarj cihazı', /^(?!.*(\bmakine)).*(\baku\b|sarj (aleti|cihazi)|\bbatarya\b|\bcharger\b)/),
    R('kurutma', 'Kurutma tepsisi ve aksesuarı', /kurutma|tepsi/),
    R('aparat', 'Aparatlar', /aparat/),
  ],
};

// "Tekne ve Yat Malzemeleri" grupları: alt kategoriler marintek'in ikinci seviyesidir; başlık kuralı yoktur (re: null), ürünün alt
// kategorisini eşitleme marintek'teki yerinden yazar (lib/sync/marintek-cats.js placeMarintek).
for (const g of MARINE.groups) SUBGROUPS[g.slug] = g.subs.map((s) => ({ slug: s.slug, name: s.name, re: null }));
// "Kamera ve Drone" grupları: başlık kuralı yoktur (re: null); alt kategoriyi eşitleme karfoshop'taki yerinden yazar
// (lib/sync/karfo-cats.js placeKarfo).
for (const g of KARFO_GROUPS) SUBGROUPS[g.slug] = g.subs.map((s) => ({ slug: s.slug, name: s.name, re: null }));

/** Ürünün alt kategorisi (slug). Grubun tanımı yoksa ya da hiçbir kural tutmazsa 'diger'. */
export function subgroupFor(group, name) {
  const list = SUBGROUPS[group];
  if (!list) return 'diger';
  // Çok uzun başlıklar kısaltılır (düzenli ifadelerin aşırı uzun metinde yavaşlamasına karşı).
  const t = foldTitle(String(name || '').slice(0, 300));
  for (const s of list) if (s.re && s.re.test(t)) return s.slug;
  return 'diger';
}

/** Alt kategoriler gösterim sırasıyla (showLast olanlar sonda; eşleme sırası SUBGROUPS'taki gibi kalır). */
export function subgroupsForDisplay(group) {
  const list = SUBGROUPS[group] || [];
  return [...list.filter((s) => !s.showLast), ...list.filter((s) => s.showLast)];
}

/** Alt kategori adı (slug → görünen ad). */
export function subgroupName(group, slug) {
  if (slug === 'diger') return 'Diğer';
  return SUBGROUPS[group]?.find((s) => s.slug === slug)?.name || null;
}

/** Aynı ad (büyük/küçük harf ayrımsız) başka bir gruptaki alt kategoride ya da bir kategoride de var mı? (sayfa başlığı; lib/seo.js subCategoryTitle) */
export function hasTwinName(group, slug) {
  const low = (s) => String(s || '').toLocaleLowerCase('tr-TR');
  const name = low(subgroupName(group, slug));
  if (slug === 'diger') return true;
  return groups.some((g) => low(g.name) === name) || Object.entries(SUBGROUPS).some(([g, list]) => list.some((s) => (g !== group || s.slug !== slug) && low(s.name) === name));
}
