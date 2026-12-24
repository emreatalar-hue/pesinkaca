// Kategori kuralları: başlığa göre ana grup (title-groups) ve alt kategori (subgroups) için örnek ürün adlarıyla testler.
// Örnekler canlı sitedeki gerçek ürün adlarından alınmıştır. Çalıştırma: node --test test/categories.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { subgroupFor, subgroupName, SUBGROUPS } from '../lib/sync/subgroups.js';
import { groupFromTitle } from '../lib/sync/title-groups.js';
import groups from '../lib/sync/groups.js';
import subTexts from '../data/subgroup-texts.json' with { type: 'json' };

const expectSub = (group, cases) => {
  for (const [name, slug] of cases) assert.equal(subgroupFor(group, name), slug, `${group}: ${name}`);
};

test('dizüstü: yalnız dizüstü bilgisayarlar (RAM, monitör, mouse, çanta dışarıda)', () => {
  expectSub('bilgisayar', [
    ['LENOVO NB V15 82YU0124TX RYZEN5-7520U 8GB 512SSD O/B 15.6 DOS', 'dizustu'],
    ['HP PROBOOK 4 G1I AI D21SSET INTEL ULTRA 7-255U 8GB 512SSD 16 DOS', 'dizustu'],
    ['LENOVO THINKPAD NBW 21KX001MTX P16V V2 ULTRA-7 165H 2X16GB 1TB SSD NVIDIA RTX2000ADA 8GB 16" W11P', 'dizustu'],
    ['HP EB860G10 i7-1355U 16 32GB/1T PC', 'dizustu'],
    ['ASUS B1503CVA Core 7 Processor 150U 8GB 512GB 15.6\'\' FreeDos', 'dizustu'],
    ['XPS 13 9320 Ci7-1260P 16GB 1TB SSD 13.4" Win 11 pro', 'dizustu'],
    // Dizüstü olmayanlar
    ['8 GB DDR4 3200MHZ TWINMOS NB MDD48GB3200N', 'bellek'],
    ['16 GB 1RX8 DDR5 5600MHZ HMCG78AAGBSA092N NB (KUTUSUZ)', 'bellek'],
    ['OMEN 27k UHD 144Hz Gaming MONITOR', 'monitor'],
    ['32" 4K UHD IPS 2XHDMI USB C HDR 600 MacBook Pro Ve MacBook Air Destekli', 'monitor'],
    ['27 HP OMEN G2 AV4K1E9 1MS 180HZ HDMI DP IPS', 'monitor'],
    ['LENOVO THINKPAD ESENTIAL KABLOSUZ MOUSE 4X30M56887', 'klavye-mouse'],
    ['Rnw Business 14.1" Laptop Bag', 'canta'],
    ['Rnw Exec 14.1 Laptop Slv', 'canta'],
    ['FRISBY FNC-5180ST SİYAH KATLANABILIR ALUMINYUM NOTEBOOK STANDI', 'notebook-aksesuar'],
    ['LENOVO 65W TYPE-C AC SEYAHAT ADAPTÖR (40AW0065EU)', 'kablo-adaptor'],
    ['FRISBY FNC-5265ST RGB GAMİNG NOTEBOOK SOĞUTUCU', 'sogutma'],
    ['Panasonic Li-ion Battery Pack (FZ-M1, FZ-B2) 2 cell - Standart Kapasite', 'notebook-aksesuar'],
    ['MACK MCC-009 15.6" OFFICE NOTEBOOK ÇANTASI SİYAH', 'canta'],
  ]);
});

test('masaüstü, AIO ve iş istasyonu dizüstüne düşmez', () => {
  expectSub('bilgisayar', [
    ['LENOVO NEO 50A 12SC001XTR i7-13620H 32GB 1TB SSD 23.8" FDOS', 'masaustu'],
    ['ASUS V470VAK-I58512B0D i5-13420H 8GB 512GB 27\'\' FreeDos', 'masaustu'],
    ['DELL PC VOSTRO 3030 N6001VDT3030MT_U I3-12100 8GB 512SSD UHD 730 UBUNTU', 'masaustu'],
    ['DELL WS PRO MAX T2 FCT2250_11 ULTRA 9 285K 64GB(2X32GB) 1TB SSD 16GB NVIDIA RTX 2000 ADA 1500W W11P', 'masaustu'],
    ['Ultra 7 265 32GB 1TBSSD 260W WIN 11 PRO 5 Yıl Yerinde D34M-D34M001', 'masaustu'],
    ['HP PROMINI 400 G9 C94H3AT i5-14500T 16GB 512GB SSD FDOS', 'masaustu'],
    ['CC560 Mid-Tower 550W Atx', 'kasa-psu'],
  ]);
});

test('bileşenler: işlemci, anakart, SSD, ekran kartı, USB bellek doğru yerde', () => {
  expectSub('bilgisayar', [
    ['INTEL CORE i5-13400F 2.50GHz 20MB 1700p 13.Nesi TRAY', 'islemci'],
    ['i9 12900F 5.1GHz 16 Çekirdek 30MB LGA1700 10nm', 'islemci'],
    ['ASUS PRIME B760M-A WIFI DDR5 7200MHZ 2XHDMI 1XDP 2XM.2 USB 3.2 MATX 1700P (12. / 13. VE 14. NESİL İŞLEMCİ)', 'anakart'],
    ['1TB HI-LEVEL HLV-SSD30ELT/1T 2,5" 560-540 MB/s', 'ssd-disk'],
    ['8TB Sata 6.0 7200RPM 256MB 3.5\'\' Dahili Disk', 'ssd-disk'],
    ['AXLE GT610 2GB DDR3 64Bit (AX-GT610/2GD3P4CDIL)', 'ekran-karti'],
    ['SanDisk Ultra USB 3.0 16GB', 'usb-hafiza'],
    ['SanDisk Ultra Luxe USB 3.2 150 MB/s 128G', 'usb-hafiza'],
    ['WD MY CLOUD EX2 ULTRA 8TB', 'nas-depolama'],
    ['NAS 4TB IRONWOLF PRO USB 3.2 Dahili Sabit Disk', 'ssd-disk'],
    ['ASUS 24X DRW-24D5MT SİYAH BULK SATA DVD-RW', 'optik-surucu'],
    ['27" 1920X1080 4MS 75HZ VGA HDMI DVD-D SİYAH LED MONİTÖR', 'monitor'],
    ['VMw vSphere EntPlus 1P 5yr E-LTU', 'yazilim'],
    ['Easy UPS SRV 3000VA 230V', 'ups'],
    ['VIEWSONIC LS741HD LAZER FHD 1920X1080 5000AL 2XHDMI RS232 RJ45 1XUSB-A 3000000:1 HOPARLÖR PROJEKSİYON', 'projeksiyon'],
    ['Easy Rack 600mm/42U/1000mm, with Roof, Side panel,castors,feet and 4', 'rack-kabinet'],
    ['Alienware Pro Kablosuz Oyun Kulaklığı Lunar Light', 'ses-kamera'],
  ]);
});

test('"kablosuz" sözcüğü kablo kategorisine sokmaz', () => {
  expectSub('ag-urunleri', [['TP-LINK ARCHER T3U 1300MBPS KABLOSUZ DUAL BAND USB ADAPTOR', 'ag-karti']]);
  expectSub('guvenlik-sistemleri', [['HIKVISION DS-PDMC-EG2-WE KABLOSUZ MANYETİK KONTAK', 'alarm']]);
  assert.notEqual(subgroupFor('elektronik', 'LENOVO THINKPAD KABLOSUZ USB-C MOUSE 4Y51D20848'), 'kablo');
});

test('elektronik grupları arasında yalnız açık ürün türüyle taşıma', () => {
  assert.equal(groupFromTitle('PERKON TIGER CS620 2D KAREKOD KABLOSUZ USB BARKOD OKUYUCU', 'bilgisayar'), 'yazici-sarf');
  assert.equal(groupFromTitle('ZT410, TT,4\'\',203 dpi, Serial,USB,Ethernet,Blth.', 'bilgisayar'), 'yazici-sarf');
  assert.equal(groupFromTitle('Managed 24x1000Mbps 4SFP Half PoE Switch', 'bilgisayar'), 'ag-urunleri');
  assert.equal(groupFromTitle('Einhell GC-RS 60 CB Elektrikli Dal Öğütme Makinesi', 'bilgisayar'), 'budama');
  // Taşınmaması gerekenler
  assert.equal(groupFromTitle('LOGİTECH MX MASTER 3S PERFORMANS 8.000 DPI OPTİK SENSÖRLÜ SESSİZ KABLOSUZ MOUSE', 'bilgisayar'), null);
  assert.equal(groupFromTitle('MSI FORCE GC300 W WHITE GAMEPAD', 'bilgisayar'), null);
  assert.equal(groupFromTitle('USB-C External Slimline CD/DVD Yazıcı', 'bilgisayar'), null);
  assert.equal(groupFromTitle('QPORT Q-SH3 HDMI SWITCH 3 PORT', 'bilgisayar'), null);
  assert.equal(groupFromTitle('LENOVO NB V15 82YU0124TX RYZEN5-7520U 8GB 512SSD O/B 15.6 DOS', 'bilgisayar'), null);
});

test('makine grupları: belirgin yanlış ana grup düzeltilir', () => {
  assert.equal(groupFromTitle('GoldMoto GM2000I Benzinli 2,5 Kva İnvertör Monofaze Jeneratör', 'enerji-sistemleri'), 'guc-urunleri');
  assert.equal(groupFromTitle('Honda EU 22İ K1 GG3 Çanta Tipi 2,2 kVa Jeneratör', 'aksesuar'), 'guc-urunleri');
  assert.equal(groupFromTitle('Husqvarna QC250 Hızlı Akü Şarj', 'enerji-sistemleri'), 'aksesuar');
  assert.equal(groupFromTitle('Stiga COMBI 753EV Akülü Çim Biçme Makinesi (51 cm) (2 Batarya ve Şarj Cihazı Dahil)', 'aksesuar'), 'ot-toprak');
  assert.equal(groupFromTitle('Garden Pro Lityum Akülü Şarjlı Testere 4000 mAh 2 Akü-Uzun Ömürlü Dayanıklı', 'enerji-sistemleri'), 'budama');
  // Güneş enerjisi aküsü yerinde kalır; tırpanın daire testeresi budamaya taşınmaz.
  assert.equal(groupFromTitle('Lexron 100AH-12,8V Lityum Akü', 'enerji-sistemleri'), 'enerji-sistemleri');
  assert.notEqual(groupFromTitle('Motorlu Tırpan Daire Testere 80 Dişli', 'ot-toprak'), 'budama');
  // Kaynağın yedek parça dediği ürün makine grubuna taşınmaz.
  assert.equal(groupFromTitle('Stihl MS 251 Testere Yağ Pompası', 'yedek-parca'), null);
});

test('makine alt kategorileri: aksesuar ve parçalar makine kategorisine girmez', () => {
  expectSub('ot-toprak', [
    ['Husqvarna 545RX Motorlu Çalı Tırpanı', 'tirpan'],
    ['Motorlu Tırpan Taşıma Askısı Yan Tip', 'tirpan-aksesuar'],
    ['Kadmec ON1 Motorlu Tırpan Önlüğü', 'tirpan-aksesuar'],
    ['Garden Pro 520D Benzin Motorlu Tırpan + Çapa Aparatı', 'tirpan'],
    ['Antrac 510 3 İleri - 1 Geri Dizel Antor Motorlu 12 HP Çapa Makinesi', 'capa'],
    ['Döner Kulaklı Çapa Makinası Pulluğu - Kurt Ağız', 'capa-ekipman'],
    ['Stiga Estate 7102 W ST600 586cc Çim Biçme Traktörü 102cm', 'cim-traktoru'],
  ]);
  expectSub('guc-urunleri', [
    ['GoldMoto GM13.BJI  DJI T20 T30 T40 Drone İçin Hızlı Şarj Jeneratör', 'jenerator'],
    ['GoldMoto 15 Hp Marşlı Jeneratör Tip Benzinli Motor GM440JE', 'benzinli-motor'],
    ['Ozon Jeneratörü Hava Temizleyici Dezenfeksiyon Makinesi 180 watt', 'diger'],
  ]);
  expectSub('aksesuar', [
    ['Gardenpro MC40 Dal Öğütme Makinesi Bıçak Takımı', 'diger'],
    ['Kadmec UFO 4 Kolay Takmalı Motorlu Tırpan Misina Başlığı - 4 Çıkışlı - Universal', 'tirpan'],
    ['Husqvarna Automower 0.6 mm 9\'lu Bıçak Seti', 'cim'],
  ]);
  expectSub('hasat', [
    ['Forza FRZ2400 Zeytin Hasat Makina Aküsü Lityum Sırt Batarya 18 Ah', 'hasat-aksesuar'],
    ['Atrax V4 Pro Zeytin Hasat Makinesi (Teleskopik Sırık 240-300 cm)', 'zeytin-hasat'],
  ]);
  expectSub('deniz-motoru', [
    ['ePropulsion Spirit 1 Kısa Şaft Elektrikli Dıştan Takma Deniz Motoru ve Batarya Seti', 'elektrikli'],
    ['Epropulsion Navy Batarya Şarj Aleti', 'batarya-aksesuar'],
  ]);
  expectSub('enerji-sistemleri', [['Lexron 12 AH-12V AGM Kuru Tip Akü', 'jel-aku']]);
  expectSub('kurutma', [['Dalle SS-06 6 Paslanmaz Çelik Tepsili Meyve Sebze Kurutucu', 'ev-tipi']]);
});

test('her alt kategorinin adı, açıklama metni var ve slug tekil', async () => {
  const known = new Set(groups.map((g) => g.slug));
  // "Tekne ve Yat Malzemeleri" (marintek) alt kategorilerinin metni isteğe bağlıdır (uydurma teknik bilgi yazılmaz; Emre'nin kararı,
  // 2026-12-21); yazılmışsa en az 40 karakter.
  const { isMarineGroup } = await import('../lib/sync/marintek-cats.js');
  for (const [group, list] of Object.entries(SUBGROUPS)) {
    assert.ok(known.has(group), `bilinmeyen grup ${group}`);
    const seen = new Set();
    for (const s of list) {
      assert.match(s.slug, /^[a-z0-9-]+$/, `${group}/${s.slug}`);
      assert.ok(!seen.has(s.slug), `tekrarlanan slug ${group}/${s.slug}`);
      seen.add(s.slug);
      assert.equal(subgroupName(group, s.slug), s.name);
      if (isMarineGroup(group)) assert.ok(!subTexts[group]?.[s.slug] || subTexts[group][s.slug].length >= 40, `kısa metin: ${group}/${s.slug}`);
      else assert.ok(subTexts[group]?.[s.slug]?.length > 80, `açıklama metni yok: ${group}/${s.slug}`);
    }
  }
});

test('kurallar kararlı: ikinci uygulama ürünü yeniden taşımaz', () => {
  const names = [
    ['PERKON TIGER CS620 2D KAREKOD KABLOSUZ USB BARKOD OKUYUCU', 'bilgisayar'],
    ['GoldMoto GM2000I Benzinli 2,5 Kva İnvertör Monofaze Jeneratör', 'enerji-sistemleri'],
    ['Einhell GC-RS 60 CB Elektrikli Dal Öğütme Makinesi', 'bilgisayar'],
    ['Dalle XL 5.5 lt Yağsız Fritöz/Airfryer 1700 Watt', 'aksesuar'],
  ];
  for (const [name, g0] of names) {
    const g1 = groupFromTitle(name, g0) || g0;
    const g2 = groupFromTitle(name, g1) || g1;
    assert.equal(g2, g1, name);
  }
});

// Kontrol turu 2 (fix-categories r2) bulgularına karşı regresyon testleri.
test('r2: Vostro 3910 masaüstüdür; Vostro 34xx/35xx/5401 dizüstü kalır', () => {
  expectSub('bilgisayar', [
    ['Vostro 3910 CI7-12700 2.10Ghz 8GB 512GB SSD Intel UHD 730 Win 11 Pro', 'masaustu'],
    ['Vostro 3910 Ci3-12100 3.30 Ghz 8GB 256G SSD 1TB HDD Intel UHD 730 Ubuntu', 'masaustu'],
    ['Vostro 3030 MT CI5-12400 8GB 512GB SSD Intel UHD 730 Ubuntu', 'masaustu'],
    ['Vostro 3400 Ci5-1135G7 8GB 256GB SSD MX330 2GB 14.0" FHD Ubuntu', 'dizustu'],
    ['Vostro 3430 Ci5-1335U 8GB 256GB SSD 14.0" Win 11 Pro', 'dizustu'],
    ['Vostro 3520 Ci3-1215U 8GB 256GB SSD 15.6" Ubuntu', 'dizustu'],
    ['Vostro 3530 Ci7-1355U 8GB 512GB SSD 15.6" Win 11 Pro', 'dizustu'],
    ['Vostro 5401 Ci5-1035G1 8GB 256GB SSD MX 330-2G 14.0" Win 10 Pro', 'dizustu'],
  ]);
});

test('r2: dizüstü işaretleri (Pro Max 16/18, XPS, Toughbook, MWS P14s, Precision M, ASUS E1600, WS M7780)', () => {
  expectSub('bilgisayar', [
    ['Pro Max 16 Core Ultra 7 265H 5.30GHz 32G 1TB SSD RTX PRO 1000 8GB 16"WP', 'dizustu'],
    ['Pro Max 18 Plus Core Ultra 9 285HX 32GB 1TB SSD RTX PRO 5000-24G 18"WP', 'dizustu'],
    ['Xps 16 9640 Ultra7-155H 32 1TBSSD RTX4060 8G 16.3" W11Pro', 'dizustu'],
    ['Panasonic Toughbook CF-20 mk1 Core m5, 8gb Ram, 256gb SSD, LTE (4G), Win10 Pro, TR keyboard', 'dizustu'],
    ['LENOVO 21MFS2MQ00// MWS P14s G5 AMD R7 PRO 16GB 5600MHz SODIMM 512GB SSD DOS 5 YIL YERİNDE GARANTİ', 'dizustu'],
    ['Prec. M7750 W-10885M 16G 512 RTX4000 UHD', 'dizustu'],
    ['AS E1600WKAT-VTR074W CEL. N4500 8G 128G', 'dizustu'],
    ['DELL WS M7780 XCTOP7780EMEA_VP-2 I9-13950HX 2X16GB 512SSD 16GB RTX 5000A W11PRO', 'dizustu'],
    ['POR CEL-4020/ALFA720C/4/128/15.6/W11H', 'dizustu'],
    // Masaüstü ve iş istasyonları dizüstüne düşmez
    ['Pro Max Tower T2 Core Ultra 9 285K 5.7GHz 64G 1TB SSD RTX 4000ADA 20G WP', 'masaustu'],
    ['Pro Max Micro Intel Core Ultra 7 265 16GB 512GB SSD RTX A1000 8GB WP', 'masaustu'],
    ['HP WS A2KR0ES Z2 G1I U7-265K 2X16GB 1TB SSD RTX A1000 8GB WIN11P 3 YIL YERİNDE GARANTİ', 'masaustu'],
    ['LENOVO THINKSTATION P3 30GS003XTX I7 13700 2X16GB 1X512GB SSD 4X3.5 1X750W 12GB RTXA2000 W11 3YIL YERİNDE GARA', 'masaustu'],
    ['LENOVO 30EQ0235TX WS P348 i7-11700 8C 16GB 512GB SSD T400 4GB 500W PSU W11PRO', 'masaustu'],
    ['QNAP TS-632X-4GB RAM 6 HDD YUVALI TOWER NAS (RESMİ DİSTRİBÜTÖR GARANTİLİ)', 'nas-depolama'],
  ]);
});

test('r2: elektronik grubundaki iş istasyonu/dizüstü/NAS bilgisayara, telefon yerinde', () => {
  for (const n of [
    'Pro Max 16 Core Ultra 9 285H 5.40 GHz 32G 1TB SSD RTX PRO 1000-8G 16"WP',
    'HP NBW ZBOOK POWER 16 G11A 8T0K6EA RYZEN 9 PRO 8945HS 32GB RAM 1TB SSD RTX2000 ADA W11PRO',
    'LENOVO NBW 21RQ0007TX P16 G3 ULTRA 7 255HX 64G(2X32GB) 1X1TB NVIDIA RTXPRO3000 B.WELL 12GB W11P',
    'DELL WS M7780 XCTOP7780EMEA_VP-2 I9-13950HX 2X16GB 512SSD 16GB RTX 5000A W11PRO',
    'QNAP TS-873AEU-4GB RAM 8 HDD YUVALI RACK NAS (RESMİ DİSTRİBÜTÖR GARANTİLİ)',
    'LENOVO THINKPAD KABLOSUZ USB-C MOUSE 4Y51D20848',
  ]) assert.equal(groupFromTitle(n, 'elektronik'), 'bilgisayar', n);
  assert.equal(groupFromTitle('HP SN6000B 16Gb 48/48 FC Switch', 'elektronik'), 'ag-urunleri');
  assert.equal(groupFromTitle('Apple iPhone 17 Pro Max 512 GB Abis', 'elektronik'), null);
  assert.equal(groupFromTitle('Mi Upany Air Freyer 6.5 L XXL Siyah', 'enerji-sistemleri'), 'elektronik');
  assert.equal(subgroupFor('elektronik', 'Mi Upany Air Freyer 6.5 L XXL Siyah'), 'ev-aleti');
  // HPE sunucu ürünleri ağ grubundan bilgisayara; HPE switch ve access point ağda kalır
  assert.equal(groupFromTitle('HPE 3Y TC Bas DL380 Gen10 SVC', 'ag-urunleri'), 'bilgisayar');
  assert.equal(groupFromTitle('HPE 1420 5G PoE+ (32W) Switch', 'ag-urunleri'), null);
  assert.equal(groupFromTitle('HPE MSA 1Gb RJ-45 iSCSI SFP+ 4-pack Transceiver', 'ag-urunleri'), null);
  assert.equal(groupFromTitle('HPE ARUBA R6K61A INSTANT ON AP11 ACCESS POINT', 'ag-urunleri'), null);
  // "+" elektronik ürün adının parçasıdır
  assert.equal(groupFromTitle('PERKON PS5700+ 2D KAREKOD KABLOLU USB MASAÜSTÜ BARKOD OKUYUCU', 'bilgisayar'), 'yazici-sarf');
  assert.equal(groupFromTitle('LOWER ASSY (NON MODEM)', 'bilgisayar'), null);
});

test('r2: SPS-BATT notebook bataryası, SPS- dizüstü parçaları nb-parca, sunucu parçaları sunucu', () => {
  assert.equal(groupFromTitle('SPS-BATT 6C 60WHr 2,7AH LI BA06060XL-PL', 'yedek-parca'), 'bilgisayar');
  expectSub('bilgisayar', [
    ['SPS-BATT 6C 60WHr 2,7AH LI BA06060XL-PL', 'notebook-aksesuar'],
    ['HP NB Batarya 6C 62WHr 2.8Ah LI SX06062-', 'notebook-aksesuar'],
    ['SPS-KYBD BACKLIT W/PT STICK TURKUS', 'nb-parca'],
    ['SPS-DSPLY RAW PNL 15,6LED FHD AG SVA', 'nb-parca'],
    ['SPS-TOP COVER15', 'nb-parca'],
    ['SPS-TOUCH PAD 2 BUTTON W/BRCKET', 'nb-parca'],
    ['HP NB Klavye TUR', 'nb-parca'],
    ['SPS-MEM 4GB PC3 12800 1600Mhz SHARED', 'bellek'],
    ['SPS-65W ADPTR nPFC S-3P 4,5MM', 'kablo-adaptor'],
    ['SPS-DRV HD 300GB 12G 15K 2.5 SAS ENT', 'sunucu'],
    ['SPS-FAN DL360 GEN8 CAN', 'sunucu'],
    ['HP DL/ML/SL 96W 145mm Smart Stor Battery', 'sunucu'],
    // Harici klavye ve soğutucu nb-parca değildir
    ['LOGITECH MX KEYS MINI MINIMALIST KABLOSUZ BLUETOOTH AYDINLATMALI Q TR KLAVYE SİYAH 920-010504', 'klavye-mouse'],
    ['Kraken 360 Siyah AIO LCD Display 360mm Sıvı Soğutucu', 'sogutma'],
  ]);
});

test('r2: yedek parça grubundaki bilgisayar ve yazıcı parçaları kendi gruplarına', () => {
  for (const [n, g] of [
    ['HP NB AdaptÃ¶r AC Smart power (65 watt)', 'bilgisayar'],
    ['SPS-DIMM 8GB PC3L 10600E 512Mx8 IPL', 'bilgisayar'],
    ['KEYBOARD BLACK TURKEY', 'bilgisayar'],
    ['HP Fuser Kit-220V', 'yazici-sarf'],
    ['HP YZC  BELT 60 inch  SVC', 'yazici-sarf'],
    ['T1200/T770 Service Station SV', 'yazici-sarf'],
    ['Stihl MS 251 Testere Yağ Pompası', null],
    ['Honda GX35 Starter Kapak Komple', null],
  ]) assert.equal(groupFromTitle(n, 'yedek-parca'), g, n);
  expectSub('yazici-sarf', [
    ['HP Fuser Kit-220V', 'yazici-parca'],
    ['Ink tubes assembly - Includes 4 ink tube', 'yazici-parca'],
    ['ENGINE CONTROLLER PCB ASSY', 'yazici-parca'],
  ]);
});

test('r2: budama makası parçaları yedek parçaya; tam makineler yerinde', () => {
  for (const n of [
    'Suca 8611 Akülü Budama Makası Tetik Kartı',
    'Suca 8604 Akülü Budama Makası Elektronik Ana Kart',
    'Suca 8612 Akülü Budama Makası Gövde Komple',
    'Suca 8605 Akülü Budama Makası Dişli Yatağı',
    'Suca 8608 Akülü Budama Makası Pinyon Dişlisi',
    'Suca 8605 Akülü Budama Makası Büyük Şanzıman Dişlisi',
    'Suca 8602 Akülü Budama Makası Hareket Aktarma Dişlisi Küçük',
    'Suca 8601-8603-8604-8610 Akülü Budama Makası Motoru 16V 23000 rpm',
    'Suca 8612 Akülü Budama Makası Şarj Adaptörü',
    'Suca 5803 Akülü Budama Testere Ana Kontrol Kartı',
    'Tomking Dıştan Takma Tekne Motoru Şanzımanı Kısa Şaft',
  ]) assert.equal(groupFromTitle(n, n.includes('Tekne') ? 'deniz-motoru' : 'budama'), 'yedek-parca', n);
  assert.equal(subgroupFor('yedek-parca', 'Suca 8611 Akülü Budama Makası Tetik Kartı'), 'budama');
  for (const n of [
    'Suca SC 8611 Led Göstergeli Uzatma Aparatlı Akülü Budama Makası 2.1 mt',
    'Suca SC 8605 Akülü Şarjlı Budama Makası 40 mm 2 Akülü',
    'Suca SC 3601 Akülü Elektronik Budama Makası',
    'Antrac Smart Otomatik Şanzımanlı Benzinli Antrac Motorlu 6.5 HP Çapa Makinesi',
    'Garden Pro BG/CG 520 Benzinli Tırpan Motoru 2.2 Hp',
  ]) assert.notEqual(groupFromTitle(n, n.includes('Budama') ? 'budama' : 'ot-toprak'), 'yedek-parca', n);
  expectSub('budama', [
    ['Suca SC 8640A LED Göstergeli Sensörlü Budama Makası 40 mm', 'akulu-makas'],
    ['Kadıoğlu KDT100S - Meyve Bahçeleri ve Bağlar İçin Dal Süpürme Makinesi (Traktör Arkası Fırça)', 'diger'],
    ['Kadıoğlu DT230 Meyve Bahçeleri ve Bağlar İçin Dal Toplama Ekipmanı', 'diger'],
    ['Gardenpro Bitki Bağlama Tabancası- Bağlama Bandı Ve Zımba Hediyeli', 'asi-baglama'],
  ]);
});

test('r2: hediyeli tırpan makine; dıştan takma motorlar benzinli', () => {
  const n = 'Kawasaki TJ53ET Profesyonel Motorlu Tırpan (Tırpan Önlüğü ve Samurai Başlık Hediyeli)';
  assert.equal(groupFromTitle(n, 'aksesuar'), 'ot-toprak');
  assert.equal(subgroupFor('ot-toprak', n), 'tirpan');
  expectSub('deniz-motoru', [
    ['Tomking TK139FD-R Dıştan Takma Vitesli Bot Tekne Motoru 7Hp', 'benzinli'],
    ['Tomking TK 550B Dıştan Takmalı Tekne Motoru - 2,6Hp', 'benzinli'],
    ['Tomking TK140FB Dıştan Takma Motor 4 Strok', 'benzinli'],
    ['Tomking TK144FX-U3 Tekne ve Bot Motoru', 'benzinli'],
    ['Tomking TKE 1205B2L Elektrikli Bot Motoru 500w', 'elektrikli'],
    ['Epropulsion Navy Gaz Kolu', 'batarya-aksesuar'],
  ]);
});

test('r2: ağ ürünleri — "switch" yazmayan switch, router ve AP doğru yerde', () => {
  expectSub('ag-urunleri', [
    ['H3C LS-5120V3-28P-PWR-LI-GL L2 24 PORT GIGABIT+4X1GB SFP UPLINK 1XCONSOLE PORT YÖNETİLEBİLİR 185W POE RACKMOUN', 'switch'],
    ['ExtremeSwitching 5320 24 10/100/1000BASET FDX/HDX PoE+ 8 10G unpopulated', 'switch'],
    ['JetStream 24-Port Gigabit and 4-Port', 'switch'],
    ['EX2300 24-port PoE+', 'switch'],
    ['HPE OfficeConnect 1950 48G 2SFP+ 2XGT Po', 'switch'],
    ['TP-LINK OMADA ER7212PC 2XGIGABIT SFP WAN/LAN PORT 1XGIGABIT RJ45 WAN 1XGIGABIT SFP WAN/LAN 8XGIGABIT VPN ROUTE', 'router-modem'],
    ['HPE ARUBA S1T09A INSTANT ON AP21 OUTDOOR', 'access-point'],
    ['O1-5G 500m Outdoor Point to Point AP', 'access-point'],
    // Switch sayılmaması gerekenler
    ['24 Port Cat6 UTP Patch Panel Dolu', 'patch-panel'],
    ['UGREEN USB 3.0 4-PORT HUB 0.25MT SİYAH 10915', 'kablo-adaptor'],
    ['TP-LINK OMADA TL-POE170S 48VOLT 60WATT GIGABIT PORT POE ADAPTÖR', 'kablo-adaptor'],
    ['HP SN6000B 16Gb 48/24 FC Switch', 'switch'],
    ['SC-SC Duplex OM3 Patch Cord 1m', 'fiber'],
  ]);
});

test('r2: hafıza kartı SSD değil; bilgisayar/diger kurtarmaları', () => {
  expectSub('bilgisayar', [
    ['2TB EXCERIA PLUS G2 MICRO SDXC 4K 100MB/s KIOXIA LMPL2M002TG2', 'usb-hafiza'],
    ['SanDisk Extreme PRO 128GB SDXC Memory Ca', 'usb-hafiza'],
    ['SanDisk Extreme Pro SD UHS I 128GB Card', 'usb-hafiza'],
    ['1TB WD 2.5" USB3.2 MY PASSPORT WDBYVG0010BBK-WESN', 'ssd-disk'],
    ['A4 TECH FG10S GRI SESSİZ KABLOSUZ OPTIK 2000 DPI', 'klavye-mouse'],
    ['A4 TECH KM72620D Q USB SİYAH SET MULTIMEDYA', 'klavye-mouse'],
    ['A4 TECH PK-910H WEBCAM FULL HD (1080p)16MP', 'ses-kamera'],
    ['FRISBY FS-2422U 2+1 MSD BLUETOOTH USB HOPARLOR', 'ses-kamera'],
    ['Power-Saving BackUPS Pro 900 230V Schuko', 'ups'],
    ['LOGITECH BRİO 100 FULL HD 1080P GRAFİT 960-001585', 'ses-kamera'],
    ['ASUS ROG STRIX X870-F GAMING WIFI AMD X870 SOKET', 'anakart'],
    ['Nano Anahtarlı Kablo Kilidi', 'notebook-aksesuar'],
    ['HP SN3000B 24/24 FC Switch', 'sunucu'],
    ['EMEA_PER250SPL1', 'sunucu'],
    ['T150 E 2314 16GB 2TB', 'sunucu'],
    ['DELL WS PRECISION T5860_W-2445-RTXA2000 32GB 512G RTXA2000 WIN11PRO', 'masaustu'],
  ]);
});

test('r2: çok uzun başlık hızlı sınıflandırılır (300 karakter sınırı)', () => {
  const long = 'i7-1355u 16gb 512 '.repeat(2000) + ' !';
  const t0 = performance.now();
  for (const g of Object.keys(SUBGROUPS)) subgroupFor(g, long);
  for (const g of ['bilgisayar', 'elektronik', 'ag-urunleri', 'yedek-parca', 'budama']) groupFromTitle(long, g);
  assert.ok(performance.now() - t0 < 500, 'uzun başlık çok yavaş');
});

test('r3: işletim sistemi yazan dizüstü yazılıma, GT model adlı kasa ekran kartına, "Router AP" access point\'e düşmez', () => {
  assert.equal(subgroupFor('bilgisayar', 'Dell Pro 16 PC16250 Ultra 5 235U 16GB 512GB SSD 16 FHD+ Windows 11 Pro BTO105-PC16250'), 'dizustu');
  assert.notEqual(subgroupFor('bilgisayar', 'ASUS TUF GAMING GT502 USB 3.0 MID TOWER SİYAH KASA'), 'ekran-karti');
  assert.notEqual(subgroupFor('bilgisayar', 'ASUS GT502 PLUS TUF GAMING CASE TG BLACK'), 'ekran-karti');
  assert.equal(subgroupFor('bilgisayar', 'Windows 11 Pro 64 Bit Türkçe OEM Lisans'), 'yazilim');
  assert.equal(subgroupFor('ag-urunleri', 'Cudy Challenger AX3000 Wi-Fi 6 Mesh VPN Router AP'), 'router-modem');
  assert.equal(subgroupFor('ag-urunleri', 'Cudy Voyager Pro AX1800 Wi-Fi 6 VPN Router AP'), 'router-modem');
});

test('Otomotiv Yedek Parça: başlık kuralları bu gruba ürün almaz, bu gruptan ürün taşımaz', () => {
  assert.ok(groups.some((g) => g.slug === 'otomotiv-yedek-parca'));
  // Gruptaki ürün ("Yağ Pompası", "Conta", "Turbo", "Piston" geçse de) yerinde kalır.
  for (const n of ['KBK Ford Transit T15 Yağ Pompa Kapağı Rekorlu', 'KBK Ford Focus Alüminyum Külbütör Kapak Contası ZTEC Motor', 'Ford Transit Piston Segman Takımı', 'Kurutma Makinesi'])
    assert.equal(groupFromTitle(n, 'otomotiv-yedek-parca'), null, n);
  // Otomotiv sözcükleri geçen başka ürünler bu gruba girmez (kaynak grubunda ya da kendi kurallarına göre kalır).
  for (const [n, g] of [
    ['Ford Transit Yedek Conta Takımı', 'tarim'],
    ['Oto Yedek Parça Seti Renault Uyumlu', 'aksesuar'],
    ['KBK Ford Transit Şanzıman Aks Keçesi', 'yedek-parca'],
    ['Araç Akü Şarj Cihazı 12V', 'elektronik'],
  ]) assert.notEqual(groupFromTitle(n, g), 'otomotiv-yedek-parca', n);
  assert.equal(SUBGROUPS['yedek-parca'].some((s) => s.slug === 'otomotiv'), false, 'eski alt kategori kalktı');
  assert.deepEqual(SUBGROUPS['otomotiv-yedek-parca'].map((s) => s.slug), ['ford-transit', 'ford-connect', 'ford-ranger', 'ford-focus-fiesta', 'renault-dacia']);
  assert.equal(subgroupName('otomotiv-yedek-parca', 'ford-focus-fiesta'), 'Ford Focus, Fiesta ve diğer binek');
  assert.ok(subTexts['otomotiv-yedek-parca'].diger.length > 80);
});

// Tarım Makineleri › Diğer dağıtımı (Emre'nin isteği, 2026-12-24): ürünler en uygun kategoriye; eşitleme her turda yeniden uygular.
const place = (name, source = 'tarim') => {
  const g = groupFromTitle(name, source) || source;
  return `${g}/${subgroupFor(g, name)}`;
};

test('tarim/diger: nem ölçüm cihazları Kurutma › Nem ölçüm cihazı', () => {
  for (const n of [
    'Pfeuffer HE 50-7 Kırmalı Ceviz - Fındık - Bademe Özel Nem Ölçüm Cihazı',
    'Kett PM450 MULTİ Fındık, Antep Fıstığı, Tahıl ve Bakliyatlar İçin Nem Ölçüm Cihazı',
    'Wile 55 Sıkmalı Tahıl Nem Ölçüm Cihazı',
  ]) assert.equal(place(n), 'kurutma/nem-olcum', n);
  assert.equal(subgroupName('kurutma', 'nem-olcum'), 'Nem ölçüm cihazı');
  // Ürün adı (tahıl, kabuklu meyve) geçmeyen ölçerler ve kurutma makineleri taşınmaz / nem ölçere düşmez.
  assert.equal(groupFromTitle('Dijital Toprak Nem Ölçer', 'bahce'), null);
  assert.equal(subgroupFor('kurutma', 'Kadıoğlu Ceviz Kurutma Makinesi 1000 Litre'), 'kabuklu');
  assert.equal(subgroupFor('kurutma', 'Dalle SS-48J Paslanmaz Manuel Kontrol Gıda Kurutma Makinesi'), 'diger');
});

test('tarim/diger: üzüm makinesi tamamlayıcıları, fermantasyon ve şişeleme Meyve, Zeytin ve Pres', () => {
  for (const n of [
    'Grifo Rialzo50 Hazne Büyütme Kasası',
    'Grifo Rialzo30 Hazne Büyütme Kasası',
    'Grifo Rialzi20 Hazne Büyütme Kasası',
    'Kadmec KE1002 Üzüm Çöpü Ayırma İçin Plastik Kasa',
    'Grifo CAV Bunkerli Üzüm Tahliye Sehpası',
    'Grifo CAVI Paslanmaz Bunkerli Üzüm Tahliye Sehpası',
    'Kadmec KSP1 Paslanmaz Bunkerli Üzüm Tahliye Sehpası',
    'Kadmec MSK110 Şişe Mantarı Takma (Tıpalama) Aleti',
    'Speidel 21010 Hava Kilidi Seti',
  ]) assert.equal(place(n), 'meyve-pres/diger', n);
  // Fermentegg fermantasyon yumurtası (şarap tankı) hayvancılık ürünü değildir; kuluçka ve yumurta ürünleri hayvancılıkta kalır.
  assert.equal(groupFromTitle('Fermentegg 250 Litre Fermantasyon Yumurtası', 'hayvancilik'), 'meyve-pres');
  assert.equal(groupFromTitle('Novital Cova 54\'lü Dijital Tam Otomatik Kuluçka Makinesi', 'tarim'), 'hayvancilik');
  assert.equal(groupFromTitle('Yumurta Viyolü 30\'lu', 'tarim'), 'hayvancilik');
  // "hava kilidi" / "fermantasyon" geçmeyen tekne ve bahçe ürünleri taşınmaz.
  assert.equal(groupFromTitle('Osculati Katlanır direk basamağı', 'tarim'), null);
});

test('tarim/diger: Euromill motoru ve eleği, Novital değirmen kovası Gıda İşleme › Öğütme ve değirmen', () => {
  for (const n of [
    'Kadmec Euromill-50 İçin Elektrik Motoru',
    'Kadmec Euromill-25 İçin Elektrik Motoru',
    'Euromill Serisi Öğütme Makineleri İçin İnce Elek (0,9 mm)',
    'Novital 4V Modellerine Uygun Kilitli Kova',
  ]) assert.equal(place(n), 'gida-isleme/ogutme', n);
  // Yem kırma olarak satılan Euromill hayvancılıkta, Kadmec değirmenleri öğütmede kalır.
  assert.equal(groupFromTitle('Atalar Euromill 50 Mısır Unu, Yem Kırma, Şeker, Tuz, Kahve Hububat Öğütme Makinesi', 'tarim'), 'hayvancilik');
  assert.equal(place('Kadmec Euromill 50 Hububat ve Bakliyat Değirmeni'), 'gida-isleme/ogutme');
  // Novital kuluçka makinesi ("Cova") kova değildir.
  assert.notEqual(groupFromTitle('Novital Cova 162\'li Dijital Tam Otomatik Kuluçka Makinesi', 'tarim'), 'gida-isleme');
});

test('tarim/diger: üfleme, kenar kesme ve "+" ile yazılmış setler Ot ve Toprak İşleme / Budama', () => {
  assert.equal(place('Husqvarna 120iB + BLi20 Akü + QC80 Şarj Üfleme Toplama Makinesi'), 'ot-toprak/ufleme');
  assert.equal(place('Husqvarna 115iL + BL10 Akü + CQ80 Şarj Akülü Çalı Tırpanı Seti'), 'ot-toprak/tirpan');
  assert.equal(place('Suca SC 8611 + 5808 Akülü Budama Makası ve Testere 40 mm'), 'budama/akulu-makas');
  assert.equal(place('Kadıoğlu B130 2+1 Ceviz Boylama Makinesi', 'kirma'), 'boylama-ayiklama/diger');
  // Yeni alt kategori: çim kenar kesme makineleri ve düzelticiler.
  assert.equal(place('Garden Pro ZF-5223 Elektrikli Kenar Kesme Makinası'), 'ot-toprak/kenar-kesme');
  for (const n of ['Husqvarna 110iL Akülü Çim Kenar Düzeltici', 'Suca SC 6202 Akülü Kenar Kesme Makinası'])
    assert.equal(subgroupFor('ot-toprak', n), 'kenar-kesme', n);
  assert.equal(subgroupName('ot-toprak', 'kenar-kesme'), 'Çim kenar kesme makinesi');
  assert.equal(subgroupFor('ot-toprak', 'Husqvarna 525iB Üfleme Makinesi'), 'ufleme');
  // "+" sonrası akü, şarj cihazı ya da parça ürünü taşımaz; ilk kısım bir kurala uyuyorsa o kazanır.
  assert.equal(groupFromTitle('Husqvarna 120iB + BLi20 Akü + QC80 Şarj', 'tarim'), null);
  assert.equal(groupFromTitle('Suca SC 8605 Akülü Budama Makası + Yedek Akü', 'tarim'), 'budama');
  assert.equal(groupFromTitle('Echo Benzinli Tırpan + Yedek Misina Seti', 'tarim'), 'ot-toprak');
  // Kenar aydınlatmalı ışık barı ya da kenar fitili kenar kesme değildir.
  assert.equal(groupFromTitle('Osculati Kenar fitili - Uygun Panel Kalınlığı (mm) 1.5 - 4.0', 'tarim'), null);
});

test('tarim/diger: aşı makası, bitki bağlama makası, bandı ve zımba teli Budama › Aşı ve bitki bağlama', () => {
  for (const n of [
    'Suca Sc-8101 Bitki Bağlama Makası',
    'Suca Sc-8901 Bitki Bağlama Zımba Teli-10.000 Adet',
    'Suca SC-8801-1 Bitki Bağlama Bandı 10 Adet',
    'Suca SC-8801-2 Bitki Bağlama Bandı 10 Adet',
    'Suca SC-8801-3 Bitki Bağlama Bandı 10 Adet',
    'Suca SC-8202 Çantalı Aşı Makası',
  ]) assert.equal(place(n), 'budama/asi-baglama', n);
  // Ağ, tekne ve diğer "bağlama" ürünleri budamaya alınmaz.
  assert.equal(groupFromTitle('Osculati Tele bayrak bağlama kelepçesi', 'tarim'), null);
  assert.equal(groupFromTitle('Connelly CWB ayak bağlaması - Beden S (34-35)', 'tarim'), null);
});

test('tarim/diger: bayi puan kalemi satılmaz (data/removed.json); boş kategori ve alt kategori sayfaları', async () => {
  const { readFileSync } = await import('node:fs');
  const removed = JSON.parse(readFileSync(new URL('../data/removed.json', import.meta.url), 'utf8'));
  assert.ok(removed.PRS10000, 'Bayi Kart Çekim Gold Puan gizli');
  assert.ok(subTexts.kurutma['nem-olcum'].length > 80);
  assert.ok(subTexts['ot-toprak']['kenar-kesme'].length > 80);
  // Ürünü kalmamış alt kategori (ör. /kategori/tarim/diger) kategorinin kendisine geçici yönlenir; boş kategori dizine alınmaz ve
  // aynı menü başlığındaki dolu kategorileri önerir.
  const alt = readFileSync(new URL('../app/kategori/[slug]/[alt]/page.js', import.meta.url), 'utf8');
  assert.match(alt, /data\.total === 0 && !isFiltered\(data\.filters\)\) redirect\(`\/kategori\/\$\{slug\}`\)/);
  const cat = readFileSync(new URL('../app/kategori/[slug]/page.js', import.meta.url), 'utf8');
  assert.match(cat, /robots: \{ index: false, follow: true \}/);
  assert.match(cat, /data\.related = await relatedCategories\(slug\)/);
  const view = readFileSync(new URL('../components/CategoryView.js', import.meta.url), 'utf8');
  assert.match(view, /Bu kategoride şu anda ürün bulunmuyor\./);
});

test('tarim/diger kontrol düzeltmeleri: kategori yazıları, boş sayfa önerileri, Kurutma düğme sırası, dar kurallar', async () => {
  const { readFileSync } = await import('node:fs');
  // Kategori yazısı yalnız boşken yazıldığından yeni cümleler db/schema.sql'deki tekrar çalıştırılabilir UPDATE'lerle eklenir.
  const schema = readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8');
  const g = Object.fromEntries(groups.map((x) => [x.slug, x.text.join(' ')]));
  for (const [slug, marker] of [['kurutma', 'nem ölçüm cihazları da bu kategoridedir'], ['meyve-pres', 'şişe tıpalama aletleri de burada yer alır']]) {
    assert.ok(g[slug].includes(marker), `groups.js ${slug}`);
    assert.match(schema, new RegExp(`WHERE slug = '${slug}' AND description_html NOT LIKE '%${marker}%'`), `schema.sql ${slug}`);
  }
  assert.ok(g.kurutma.includes('katlı ve kazan tipi kurutma makineleri farklı litre kapasiteleriyle listelenir.'));
  assert.ok(g['meyve-pres'].includes('zeytin kırma ve çizme aletleri bu kategoride bir aradadır.'));
  // Boş kategoride kategori yazısı gösterilmez; Tarım Makineleri ürünlerinin taşındığı başka başlıktaki kategoriler de önerilir.
  const view = readFileSync(new URL('../components/CategoryView.js', import.meta.url), 'utf8');
  assert.match(view, /!sub && page === 1 && !data\.related && category\.description_html/);
  const cat = readFileSync(new URL('../lib/catalog.js', import.meta.url), 'utf8');
  assert.match(cat, /const MOVED_TO = \{ tarim: \['kurutma', 'meyve-pres', 'gida-isleme'\] \}/);
  assert.match(readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8'), /\.pk-empty \.pk-related-cats a\{min-height:44px\}/);
  // Kurutma'da düğmelerde önce kurutma makineleri, nem ölçüm cihazı sonda; eşleme yine nem ölçerle başlar.
  const { subgroupsForDisplay } = await import('../lib/sync/subgroups.js');
  const order = subgroupsForDisplay('kurutma').map((s) => s.slug);
  assert.equal(order.at(-1), 'nem-olcum');
  assert.equal(SUBGROUPS.kurutma[0].slug, 'nem-olcum');
  assert.deepEqual(subgroupsForDisplay('ot-toprak'), SUBGROUPS['ot-toprak']);
  // Dar kurallar: kahve nem ölçer kurutmaya; bitki dışı bağlama bandı ve çim dışı kenar kesme taşınmaz.
  assert.equal(groupFromTitle('Dijital Nem Ölçüm Cihazı Kahve Çekirdeği İçin', 'tarim'), 'kurutma');
  assert.equal(groupFromTitle('Kablo Bağlama Bandı 100 Adet', 'tarim'), null);
  assert.equal(groupFromTitle('Fayans Kenar Kesme Makinesi', 'tarim'), null);
  assert.equal(subgroupFor('ot-toprak', 'Fayans Kenar Kesme Makinesi'), 'diger');
});
