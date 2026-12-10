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

const R = (slug, name, re) => ({ slug, name, re });
// Kamera aksesuarı sayılan sözcükler (başlıkta geçiyorsa kamera kuralları uygulanmaz).
const CAM_ACC = '^(?!.*(adaptor|kablo|konnektor|aparat|montaj|braket|baglanti|\\bayak|\\bbuat|\\bkutu|\\bbnc\\b|\\bsmps\\b)).*';

export const SUBGROUPS = {
  bilgisayar: [
    // Dizüstü/masaüstü kuralları aksesuarları (çanta, soğutucu, adaptör, kasa...) dışarıda bırakır; onlar aşağıdaki kurallara düşer.
    R('dizustu', 'Dizüstü bilgisayar', /^(?!.*(canta|kilif|sleeve|briefcase|\bstand|sogutucu|cooler|adaptor|adapter|sarj|charger|batarya|battery|kilit|\block\b|\bdock|anakart|motherboard|so-?dimm|notebook (ram|bellek)|\bram\b.*\bnotebook\b)).*(\bnotebook\b|\bnb\b|dizustu|laptop|thinkpad|vivobook|zenbook|ideapad|macbook|probook|elitebook|latitude|vostro|inspiron|\bthinkbook\b|\bvictus\b|\bomen\b|\btuf gaming [af]1[4-8]\b|\bnbw\b|\b1[3-8]\.\d\b.*\b(ssd|gb)\b)/),
    R('tablet', 'Tablet', /\btablet\b|\bipad\b|\bgalaxy tab\b|\bmatepad\b/),
    R('ups', 'Kesintisiz güç kaynağı (UPS)', /\bups\b|kesintisiz|\bkva\b/),
    R('sunucu', 'Sunucu ve sunucu parçaları', /\bsunucu\b|\bserver\b|\bproliant\b|\bpoweredge\b|\bthinksystem\b|\bhpe\b|\bsrv\b|\bsas\b|\braid\b/),
    R('masaustu', 'Masaüstü ve iş istasyonu', /^(?!.*(\bkasa|\bcase\b|sogut|cooler|liquid|\bsivi\b|\bfan\b|anakart|motherboard)).*(\bmasaustu\b|\bws\b|\bdesktop pc\b|\ball in one\b|\baio\b|\btower\b|is istasyonu|workstation|\bmini pc\b|\boptiplex\b|\bthinkcentre\b|\bprodesk\b|\belitedesk\b|freedos)/),
    R('ekran-karti', 'Ekran kartı', /\bgeforce\b|\brtx ?\d|\bgtx\b|\bradeon\b|\brx ?\d{4}|ekran karti|\bquadro\b|\bgddr\d/),
    R('islemci', 'İşlemci', /^(?!.*(\bfan\b|sogut|cooler|liquid|termal|anakart|motherboard)).*(\bryzen\b|\bc?i[3579]-?\d{4,5}|\bcore c?i[3579]\b|\bcore ultra\b|\bxeon\b|\bislemci\b|\bcpu\b|\bathlon\b|\bpentium\b|\bceleron\b)/),
    R('anakart', 'Anakart', /anakart|\b[abhxz]\d{3}m?\b.*(ddr|am[45]|lga|1700|1851)|motherboard/),
    R('bellek', 'Bellek (RAM)', /\bddr[345]\b|\bdimm\b|\bsodimm\b|\bram\b|^(?!.*(usb|flash|hafiza|micro ?sd|\bsd\b|kart)).*bellek/),
    R('ssd-disk', 'SSD ve sabit disk', /\bssd\b|\bnvme\b|\bm\.?2\b(?!.*(anakart|ddr))|\bhdd\b|sabit disk|harddisk|hard drive|\bsata ?3?\b.*\b(tb|gb)\b|\b(tb|gb)\b.*\bsata ?3\b|\b\d+ ?tb\b.*(wd|seagate|toshiba|purple|red|exos|ironwolf|barracuda)/),
    R('usb-hafiza', 'USB bellek ve hafıza kartı', /usb bellek|flash bellek|\bcruzer\b|\bmicro ?sd\b|hafiza karti|\bsd card\b|\bsdxc\b|\bultra fit\b|datatraveler|\busb ?3\.\d.*\bgb\b/),
    R('monitor', 'Monitör', /monitor|\b\d{2}(\.\d)? ?(inc|inch|")?.*\b(ips|va|tn)\b.*\b\d{2,3} ?hz\b|\bips\b.*\bhz\b/),
    R('projeksiyon', 'Projeksiyon', /projeksiyon|projektor|\bans\b|\bansi\b|\blumen\b|\bdlp\b|projeksiyon perdesi|\bperde\b/),
    R('kasa-psu', 'Kasa ve güç kaynağı', /\bkasa\b|\bcase\b|power supply|\bpsu\b|guc kaynagi(?!.*kesintisiz)|\b\d{3,4}w\b.*\b80\b/),
    R('sogutma', 'Soğutma ve fan', /sogutma|\bsogutucu\b|\bfan\b|termal macun|cooler|liquid|\bsivi\b/),
    R('klavye-mouse', 'Klavye ve mouse', /klavye|\bmouse\b|\bfare\b|mouse ?pad|\bkeyboard\b|presenter/),
    R('ses-kamera', 'Kulaklık, hoparlör ve web kamerası', /kulaklik|hoparlor|speaker|webcam|web kamera|mikrofon|headset|freebuds|earbuds|stereo/),
    R('yazilim', 'Yazılım ve lisans', /yazilim|lisans|\boffice\b|\bwindows\b|kaspersky|eset|bitdefender|antivirus|\besd\b|\boem\b.*\bwin/),
    R('kablo-adaptor', 'Kablo, adaptör ve çevirici', /kablo|adaptor|adapter|cevirici|donusturucu|\bhub\b|\bdock\b|cogaltici|extender/),
    R('canta', 'Çanta ve kılıf', /canta|kilif|briefcase|sirt cantasi|\bsleeve\b/),
  ],
  'ag-urunleri': [
    R('kvm', 'KVM switch', /\bkvm\b/),
    R('switch', 'Switch', /^(?!.*(hdmi|display ?port|\bvga\b)).*(\bswitch|\bsw\b|\bswit|enjektor|injector)/),
    R('router-modem', 'Router ve modem', /router|modem|\badsl\b|\bvdsl\b|\blte\b|\b4g\b|\b5g\b/),
    R('access-point', 'Access point ve mesh', /access point|\beap\d|\bap\b|\bmesh\b|tavan tipi|\bcpe\b|nanostation|airmax|tri radio|controller|\boc\d{3}\b|outdoor.*(wi-?fi|wireless|\bap\b)|\bomada\b.*\bbe\d|\bwifi ?[67]\b.*(tavan|ap)/),
    R('menzil', 'Menzil artırıcı ve powerline', /menzil|repeater|extender|powerline|\bav\d{3,4}\b/),
    R('ag-karti', 'Ağ kartı ve USB Wi-Fi', /ethernet karti|ag karti|\bpci ?e?x?(press)?\b.*(adaptor|kart)|usb.*(wi-?fi|wireless|ethernet|\blan\b|gigabit)|(wi-?fi|wireless|ethernet|gigabit).*usb|nano.*adaptor/),
    R('fiber', 'Fiber optik ve SFP', /\bsfp\b|\bsfp\+|transceiver|fiber|\bom[34]\b|\bsm\b|\bmmf\b|\bsmf\b|\blc-lc\b|\bsc-lc\b|\bsc-sc\b|\blc\b.*duplex|fuzyon|medya donusturucu|media converter|pigtail|splice|\bf\/o\b|\bos[12]\b|\bom2\b/),
    R('patch-kablo', 'Patch kablo', /patch ?cord|patch kablo/),
    R('kablo', 'Ağ kablosu (makara)', /\bcat ?(5e|6a?|7|8)\b.*(kablo|\d{3} ?m)|\butp\b.*\b\d{3} ?m|\bftp\b.*kablo/),
    R('patch-panel', 'Patch panel ve kabinet', /patch panel|kabinet|rack|\bkabin\b|keystone/),
    R('konnektor-alet', 'Konnektör ve alet', /konnektor|\brj ?45\b|\brj11\b|pense|test cihazi|tester|\bkon\b|priz/),
    R('nas', 'NAS ve depolama', /\bnas\b|depolama unitesi|\bqnap\b|\bsynology\b/),
    R('kablo-adaptor', 'Kablo, adaptör ve hub', /hdmi|\busb\b|type-?c|power kablo|display ?port|\bvga\b|\bdvi\b|adaptor|cevirici|\bhub\b|splitter|cogaltici|card reader/),
    R('anten', 'Anten', /\banten\b|\bdbi\b/),
    R('video-konferans', 'Video konferans', /konferans|conference/),
  ],
  'yazici-sarf': [
    // "38 sayfa/dk" yazıcı hızıdır, toner kapasitesi değil; yazıcı başlıkları sarf kurallarına düşmesin.
    R('toner', 'Toner', /toner|\bdrum\b|tambur|fotokondukt|cipli|^(?!.*(kartus|murekkep|yazici|printer|sayfa ?\/|\bdk\b|dakika|\bppm\b)).*\b\d[\d.]*k? sayfa\b/),
    R('kartus', 'Kartuş ve mürekkep', /^(?!.*(puskurt|tankli|\byazici\b(?! (icin|uyumlu|murekkeb|kartus)))).*(kartus|murekkep|murekkeb|\bink\b|\bxl\b.*(black|siyah|renkli)|\bpg-\d|\bcl-\d|\bgi-\d)/),
    R('etiket-barkod', 'Barkod yazıcı ve okuyucu', /barkod|termal transfer|\b203 ?dpi\b|etiket|printhead|ribon|ribbon|\bzebra\b|\bargox\b|\btsc\b|okuyucu|termal|karekod|\btc\d\d\b|wristband|\brbn\b|platen|\bzc\b|\bql\d{3}/),
    R('yazici-parca', 'Yazıcı parçaları', /\bkiti?\b|fuser|parca|\bpickup\b|\broller\b|merdane/),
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
    R('alarm', 'Alarm ve siren', /alarm|siren|dedektor|detektor|detector|glassbreak|sensor|panik|genisleme karti/),
    R('gecis-kontrol', 'Geçiş kontrol ve kilit', /gecis kontrol|kart okuyucu|proxim|sifre|parmak izi|kilit|kapi|\bassa\b|turnike|interkom|diafon|goruntulu/),
    R('kablo-aksesuar', 'Kablo, adaptör ve aksesuar', /kablo|\bbnc\b|adaptor|konnektor|power cord|\bsmps\b|amplifier|sd kart/),
    R('akilli-ev', 'Akıllı ev', /akilli|smart|\btapo\b|robot (vacuum|supurge)|priz|anahtar/),
  ],
  elektronik: [
    R('telefon', 'Telefon ve IP telefon', /^(?!.*(\bbuds|\bwatch\b|\bsaat\b|\btab\b|\bband\b|\bfit\d?\b|kulaklik|sarj|charger|kablo|cable|kilif|tutucu|powerbank|adaptor)).*(telefon|\bdect\b|\bsip\b|\bphone\b|iphone|\bhonor\b|\bgalaxy\b|\bredmi\b|\b5g\b.*\bgb\b)/),
    R('sarj-powerbank', 'Şarj aleti ve powerbank', /sarj|charger|powerbank|power bank|\bmah\b|\bgan\b/),
    R('kulaklik-ses', 'Kulaklık ve ses sistemi', /kulaklik|hoparlor|speaker|soundbar|ses sistemi|ev sinema|\bbose\b|\bjbl\b/),
    R('akilli-saat', 'Akıllı saat', /akilli saat|smart ?watch|\bsaat\b|\bwatch\b/),
    R('supurge', 'Süpürge ve temizlik', /supurge|vacuum|\bmop\b|temizleyici|\bkarcher\b/),
    R('televizyon', 'Televizyon', /televizyon|\btv\b|\bqled\b|\boled\b/),
    R('kamera-gimbal', 'Kamera, drone ve gimbal', /gimbal|\bdji\b|drone|aksiyon kamera|\bgopro\b/),
    R('barkod', 'Barkod okuyucu', /barkod/),
    R('kablo', 'Kablo ve adaptör', /kablo|cable|adaptor|type-?c|\busb\b/),
    R('ev-aleti', 'Küçük ev aletleri', /dikis|nakis|\butu\b|kahve|blender|fritoz|ev teknoloji|netatmo|modul|klima|vantilator|kompresor|isitici/),
    R('bilgisayar', 'Bilgisayar ve iş istasyonu', /\btower\b|is istasyonu|workstation|\bws\b|\bnbw\b|\bcore\b|\bryzen\b|\bultra [579]\b|\bi[579]-\d/),
  ],
  'enerji-sistemleri': [
    R('paket', 'Solar paket sistem', /paket sistem|\bpaket\b.*\bkw\b|\bkw\b.*\bpaket\b/),
    R('gunes-paneli', 'Güneş paneli', /gunes paneli|\bpanel\b|topcon|half-?cut|monokristal|polikristal|bifacial/),
    R('hibrit-invertor', 'Hibrit ve on-grid invertör', /hibrit|hybrid|on-?grid|\bdeye\b/),
    R('pompa-surucu', 'Solar pompa sürücüsü', /pompa (inverter|surucu)|solar pompa|pompa inverteri/),
    R('akilli-invertor', 'Off-grid ve akıllı invertör', /invert[eo]r|tam sinus|\bmppt\b.*invert/),
    R('lityum', 'Lityum akü ve batarya', /lityum|lifepo4|batarya|\bkwh\b/),
    R('jel-aku', 'Jel ve AGM akü', /\bjel\b|\bagm\b|\baku\b/),
    R('sarj-kontrol', 'Şarj kontrol cihazı', /sarj kontrol|\bmppt\b|\bpwm\b/),
    R('ups', 'UPS ve regülatör', /\bups\b|kesintisiz|regulator|\bkva\b|\b\d+ ?va\b|line interactive|online|powersurge|akim koruyucu/),
    R('aydinlatma', 'Solar aydınlatma', /aydinlatma|fener|lamba|projektor|\bled\b/),
    R('aksesuar', 'Kablo ve aksesuar', /kablo|konnektor|\bmc4\b|sigorta|devre kesici|transfer switch|dongle|meter|sayac/),
  ],
  'guc-urunleri': [
    R('benzinli-jenerator', 'Benzinli jeneratör', /benzinli.*jenerator|jenerator.*benzinli|\bbj[a-z]*\b.*kva|\d+(\.\d)? ?kva.*benzinli/),
    R('dizel-jenerator', 'Dizel jeneratör', /dizel.*jenerator|jenerator.*dizel|\bdj[a-z]*\b|kabinli/),
    R('alternator', 'Alternatör', /alternator/),
    R('jenerator', 'Jeneratör', /jenerator|\bkva\b/),
    R('su-motoru', 'Su motoru ve motopomp', /su motoru|su pompasi|motopomp|kirli su|yuksek basincli|\bpompa\b/),
    R('dizel-motor', 'Dizel motor', /dizel motor/),
    R('benzinli-motor', 'Benzinli motor', /benzinli motor|benzin motoru|\bmotor\b.*\bhp\b|\bhp\b.*motor|krank/),
    R('kompresor', 'Kompresör', /kompresor/),
    R('kaynak', 'Kaynak makinesi', /kaynak/),
  ],
  'gida-isleme': [
    R('uzum-sap', 'Üzüm sap alma ve patlatma', /uzum|sap alma/),
    R('pres', 'Meyve sıkma ve pres', /\bpres|sikma|sikacak|meyve suyu/),
    R('salca', 'Salça makinesi', /salca/),
    R('dilimleme', 'Dilimleme ve doğrama', /dilim|dogra|\bslice\b|\bkup\b/),
    R('ogutme', 'Öğütme ve değirmen', /ogutme|degirmen|toz yap|hububat|\bun\b/),
    R('patates', 'Patates ve sebze işleme', /patates|sebze|soyma/),
    R('makarna-hamur', 'Makarna ve hamur', /makarna|hamur|eriste|spagetti/),
    R('kiyma-et', 'Kıyma ve et', /kiyma|et kemik|\bet\b/),
    R('mutfak', 'Mutfak aletleri', /fritoz|airfryer|blender|mikser|kahve/),
    R('nar-misir', 'Nar ve mısır taneleme', /taneleme|\bnar\b/),
  ],
  kurutma: [
    R('freeze-dryer', 'Dondurarak kurutma (freeze dryer)', /freeze|dondurarak|liyofiliz/),
    R('endustriyel', 'Endüstriyel kurutma makinesi', /endustriyel|\b(4[0-9]|[5-9]\d|1\d\d) ?tepsi|dolap|cift katman|tekerlekli|hacimli/),
    R('ev-tipi', 'Ev tipi kurutma makinesi', /ev tipi|mini|\b([1-9]|[1-3]\d) ?tepsi|katmanli|firini/),
    R('kabuklu', 'Ceviz, fındık, badem kurutma', /ceviz|findik|badem|kabuklu/),
    R('tepsi-aksesuar', 'Tepsi ve aksesuar', /tepsi|ortu|silikon/),
  ],
  budama: [
    R('akulu-makas', 'Akülü budama makası', /(akulu|sarjli|lityum).*makas|makas.*(akulu|sarjli)/),
    R('testere', 'Motorlu ve akülü testere', /testere/),
    R('dal-ogutme', 'Dal öğütme makinesi', /dal ogutme|dal parcalama|ogutme/),
    R('cit-budama', 'Çit budama makinesi', /cit budama|citbudama|luks?trum/),
    R('yuksek-dal', 'Yüksek dal budama', /yuksek dal|teleskopik/),
    R('el-makasi', 'El makası ve testere', /makas|\bas[ıi]\b|bagla/),
  ],
  'ot-toprak': [
    R('cim-robotu', 'Çim biçme robotu', /robot|automower/),
    R('cim-traktoru', 'Çim biçme traktörü', /traktor/),
    R('tirpan', 'Motorlu tırpan', /tirpan/),
    R('cim-bicme', 'Çim biçme makinesi', /cim bicme/),
    R('capa', 'Çapa makinesi', /capa/),
    R('toprak-burgu', 'Toprak burgu', /burgu|helezon|sondaj/),
    R('ufleme', 'Yaprak üfleme ve toplama', /ufleme|yaprak|supurge/),
    R('kar', 'Kar küreme', /\bkar\b/),
  ],
  hasat: [
    R('zeytin-hasat', 'Zeytin hasat makinesi', /zeytin/),
    R('silkeleme', 'Silkeleme makinesi', /silk/),
    R('yaygi', 'Hasat yaygısı ve file', /yaygi|file|branda/),
  ],
  ilaclama: [
    R('sirt-tipi', 'Sırt tipi ilaçlama', /sirt|atomiz|pulveriz/),
    R('motorlu', 'Motorlu ve makaralı ilaçlama', /makarali|motorlu|seyyar|benzinli|\bhp\b/),
    R('akulu', 'Akülü ilaçlama', /akulu|sarjli/),
    R('aparat', 'Ilaçlama aparatı ve hortum', /aparat|hortum|lance|tabanca|baslik/),
  ],
  'deniz-motoru': [
    // Aksesuar önce: "ePropulsion Spirit Batarya" motor değil. "bataryali"/"sarjli" motor başlıkları bu kurala takılmaz.
    R('batarya-aksesuar', 'Batarya ve aksesuar', /\bbatarya\b|\bbattery\b|\bsarj (aleti|cihazi|adaptoru|kablosu)|\bcharger\b|\bcanta|kumanda|aksesuar|\bpervane|propeller/),
    R('elektrikli', 'Elektrikli tekne motoru', /elektrikli|epropulsion|torqeedo|spirit|navy|vaquita/),
    R('benzinli', 'Benzinli dıştan takma', /zamanli|benzinli|\bhp\b/),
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
  'yedek-parca': [
    R('testere', 'Testere parçaları', /testere/),
    R('tirpan', 'Tırpan parçaları', /tirpan/),
    R('budama', 'Budama makası parçaları', /budama|makas/),
    R('hasat', 'Hasat makinesi parçaları', /hasat|zeytin/),
    R('ilaclama', 'İlaçlama makinesi parçaları', /ilaclama|pompa/),
    R('cim', 'Çim biçme parçaları', /\bcim\b/),
    // Genel "motor" en sonda: "budama makası motoru" budama parçasıdır.
    R('jenerator-motor', 'Jeneratör ve motor parçaları', /jenerator|motor|karburator|\bavr\b/),
  ],
  aksesuar: [
    R('testere-zincir', 'Testere zinciri ve kılavuz', /zincir|kilavuz/),
    R('budama', 'Budama aksesuarı', /budama|makas/),
    R('tirpan', 'Tırpan başlığı, bıçağı ve misina', /basl|bicak|misina|tirpan/),
    R('sarj-aku', 'Akü ve şarj cihazı', /\baku\b|sarj (aleti|cihazi)|\bbatarya\b|\bcharger\b/),
    R('kurutma', 'Kurutma tepsisi ve aksesuarı', /kurutma|tepsi/),
    R('aparat', 'Aparatlar', /aparat/),
  ],
};

/** Ürünün alt kategorisi (slug). Grubun tanımı yoksa ya da hiçbir kural tutmazsa 'diger'. */
export function subgroupFor(group, name) {
  const list = SUBGROUPS[group];
  if (!list) return 'diger';
  const t = foldTitle(name);
  for (const s of list) if (s.re.test(t)) return s.slug;
  return 'diger';
}

/** Alt kategori adı (slug → görünen ad). */
export function subgroupName(group, slug) {
  if (slug === 'diger') return 'Diğer';
  return SUBGROUPS[group]?.find((s) => s.slug === slug)?.name || null;
}
