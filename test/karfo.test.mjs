// karfoshop.com (Karfo Karacasulu, Ticimax): liste (fiyat = gösterilen satış fiyatı birebir, stok), ürün sayfası (barkod, kategori yolu,
// fotoğraflar, açıklama görselleri), robots.txt yasakları ve istek kapısı, marka/ad yazımı, kategori yerleşimi, fiyat korumaları, toplu
// kapatma, mükerrer denetimi, data/removed.json, açıklamanın birebir yayınlanmaması.
// Çalıştırma: node --test test/karfo.test.mjs
// Örnekler: test/fixtures/karfo/ (2026-12-28, gerçek liste yanıtı ve ürün sayfalarından kısaltıldı).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const fx = (f) => readFileSync(new URL(`./fixtures/karfo/${f}`, import.meta.url), 'utf8');
const K = await import('../lib/sync/karfo.js');
const C = await import('../lib/sync/karfo-cats.js');
const A = await import('../lib/sync/karfo-apply.js');
const { planDetails } = await import('../lib/sync/karfo-store.js');
const LIST = JSON.parse(fx('liste.json'));
const NIKKOR = fx('urun-nikkor-z-35mm.html');
const EZVIZ = fx('urun-ezviz-bm1.html');

// --- Liste: fiyat ve stok -------------------------------------------------------------------------------------------------------
test('karfo liste: fiyat = gösterilen (indirimli) satış fiyatı, TL; stok yalnız satın alınabilir ve stok > 0 iken', () => {
  const { total, items } = K.parseListPage(LIST);
  assert.equal(total, LIST.products.length);
  const by = new Map(items.map((i) => [i.code, i]));
  // Nikon Z 35mm: 47.996,00 ₺ (KDV dahil), stokta.
  assert.equal(by.get('NJMA102DA').price, 47996);
  assert.equal(by.get('NJMA102DA').inStock, true);
  // EZVIZ BM1: üstü çizili 6.499 değil, sepet (indirimli) fiyatı 4.999.
  assert.equal(by.get('CS-BM1 (PINK)').price, 4999);
  // Fiyatı 0 olan (DJI Matrice 30 Combo) ürün: fiyat yok, stok dışı.
  const m30 = items.find((i) => /Matrice 30 Combo/i.test(i.title));
  assert.equal(m30.price, null);
  assert.equal(m30.inStock, false);
  // Stokta olmayan ürün.
  assert.equal(by.get('NBAA807SA').inStock, false);
  assert.ok(by.get('NBAA807SA').price > 0);
  // Adres ve fotoğraf: karfoshop ürün adresi, Ticimax büyük resmi (küçük harfli yol, cdn-cgi yok).
  assert.match(by.get('NJMA102DA').url, /^https:\/\/www\.karfoshop\.com\/nikkor-z-35mm-f1\.8-s$/);
  assert.match(by.get('NJMA102DA').image, /^https:\/\/static\.ticimax\.cloud\/1545\/uploads\/urunresimleri\/buyuk\//);
});

test('karfo liste: "+ KDV" gösterilen ürün (kdvIncluded false) KDV dahil tutarla yazılır', () => {
  const it = K.parseListPage(LIST).items.find((i) => i.id === 1235); // DJI Mavic 3 Thermal Plus Combo: 331.033,20 ₺ + KDV
  assert.equal(it.price, 397239.84);
  const raw = LIST.products.find((p) => p.productId === 1235);
  assert.equal(raw.kdvIncluded, false);
  // Gösterilen tutar net fiyatla tutmuyorsa ya da KDV yoksa yazılmaz.
  assert.equal(K.toListItem({ ...raw, productCartPriceStr: '300.000,00 ₺' }).price, null);
  assert.equal(K.toListItem({ ...raw, productCartPriceKDV: 0 }).price, null);
  // KDV dahil gösterilen üründe gösterilen tutar (net + KDV ile ±1 TL) yazılır.
  assert.equal(K.parseListPage(LIST).items.find((i) => i.id === 855).price, 47996);
});

test('karfo liste: TRY dışı para birimi, fiyat gösterilmeyen ya da sayısal alanla tutmayan fiyat yazılmaz', () => {
  const base = { ...LIST.products[0] };
  assert.equal(K.toListItem({ ...base, currencyISOCode: 'USD' }).price, null);
  assert.equal(K.toListItem({ ...base, showPrice: false }).price, null);
  assert.equal(K.toListItem({ ...base, productCartPriceStr: '4.799,00 ₺' }).price, null);
  assert.equal(K.toListItem({ ...base, productCartPriceStr: '47996' }).price, null); // para birimi yok
  assert.equal(K.toListItem({ ...base, currencyISOCode: 'USD' }).inStock, false);
  assert.equal(K.parseTL('1.234,50 ₺'), 1234.5);
  assert.equal(K.parseTL('0,00 ₺'), null);
});

test('karfo liste: yarım ya da bozuk tarama geçersiz (hiçbir şey yazılmaz)', async () => {
  const items = K.parseListPage(LIST).items;
  assert.throws(() => K.validateListing({ items: items.slice(0, 5), total: items.length }), /eksik/);
  assert.throws(() => K.validateListing({ items, total: items.length, prevTotal: 500 }), /önceki tarama/);
  assert.throws(() => K.validateListing({ items: items.map((i) => ({ ...i, price: null })), total: items.length }), /fiyatı okundu/);
  assert.equal(K.validateListing({ items, total: items.length, prevTotal: 10 }), true);
  // Tarama sırasında toplam değişirse ya da yanıt tanınmazsa hata.
  const pages = [
    { ...LIST, totalProductCount: 150, products: LIST.products.slice(0, 5) },
    { ...LIST, totalProductCount: 151, products: LIST.products.slice(5) },
  ];
  let n = 0;
  await assert.rejects(K.crawlListing({ session: { getJson: async () => pages[n++] } }), /toplam değişti/);
  await assert.rejects(K.crawlListing({ session: { getJson: async () => ({ isError: true, errorMessage: 'x' }) } }), /tanınmadı/);
  // Tam liste iki sayfada.
  const ok = [
    { ...LIST, totalProductCount: 10, products: LIST.products.slice(0, 5) },
    { ...LIST, totalProductCount: 10, products: LIST.products.slice(5) },
  ];
  let k = 0;
  const urls = [];
  const r = await K.crawlListing({ session: { getJson: async (u) => (urls.push(u), ok[k++]) }, size: 5 });
  assert.equal(r.items.length, 10);
  assert.equal(urls.length, 2);
  assert.match(urls[1], /PageNumber%22%3A2/);
});

// --- İstek oturumu: robots.txt, kapı, tarayıcı kimliği ------------------------------------------------------------------------
test('karfo oturum: robots.txt yasakları ve başka alan adı istenmez; her istek kapıdan geçer; tarayıcı kimliği dürüst', async () => {
  const calls = [];
  let gates = 0;
  const fetchImpl = async (u, o) => {
    calls.push({ u, ua: o.headers['user-agent'] });
    if (u.endsWith('/yonlen')) return new Response('', { status: 302, headers: { location: 'https://evil.example/x' } });
    if (u.endsWith('/yonlen2')) return new Response('', { status: 302, headers: { location: '/Handlers/x.ashx' } });
    return new Response('{"ok":1}', { status: 200 });
  };
  const s = K.makeSession({ fetchImpl, gate: async () => void gates++ });
  for (const p of ['/Print/1', '/Handlers/a', '/Uploads/languages/tr.js', '/Templates/x', '/cdn-cgi/l/x', '/handlers/a']) {
    await assert.rejects(s.getHtml(`https://www.karfoshop.com${p}`), /robots/);
  }
  await assert.rejects(s.getHtml('https://karfoshop.com/x'), /başka adrese/);
  await assert.rejects(s.getHtml('https://www.karfoshop.com/yonlen'), /başka adrese/);
  await assert.rejects(s.getHtml('https://www.karfoshop.com/yonlen2'), /robots/);
  assert.deepEqual(await s.getJson(K.listUrl(1)), { ok: 1 });
  assert.ok(calls.every((c) => c.ua === K.KARFO_UA && /^pesinkaca-sync\/1\.0/.test(c.ua)));
  assert.equal(gates, calls.length);
  assert.ok(K.karfoDelay({}) >= 3000);
  assert.equal(K.karfoDelay({ KARFO_DELAY_MS: '500' }), 3000);
  assert.equal(K.karfoDelay({ KARFO_DELAY_MS: '5000' }), 5000);
});

test('karfo oturum: 429 Retry-After ile beklenip yeniden denenir', async () => {
  let n = 0;
  const waits = [];
  const s = K.makeSession({ fetchImpl: async () => (n++ === 0 ? new Response('', { status: 429, headers: { 'retry-after': '90' } }) : new Response('{}', { status: 200 })), sleep: async (ms) => void waits.push(ms) });
  assert.deepEqual(await s.getJson(K.listUrl(1)), {});
  assert.deepEqual(waits, [90_000]);
});

// --- Ürün sayfası ---------------------------------------------------------------------------------------------------------------
test('karfo ürün sayfası: kod, barkod (GTIN), kategori yolu, fotoğraflar ve açıklama görselleri', () => {
  const d = K.parseDetail(NIKKOR);
  assert.equal(d.id, 855);
  assert.equal(d.code, 'NJMA102DA');
  assert.equal(d.gtin, '018208200818');
  assert.deepEqual(d.breadcrumb.map((b) => b.url), ['nikon', 'nikon-objektif', 'aynasiz-objektifler']);
  assert.equal(d.images.length, 2);
  assert.ok(d.images.every((u) => u.startsWith('https://static.ticimax.cloud/1545/uploads/urunresimleri/buyuk/')));
  assert.equal(d.active, true);
  const imgs = K.descImages(d.descHtml);
  assert.ok(imgs.length >= 3 && imgs.length <= K.MAX_DESC_IMAGES);
  assert.ok(imgs.every((u) => u.startsWith('https://cdn.nikoneurope.com/imported/images/')));
  const e = K.parseDetail(EZVIZ);
  assert.equal(e.code, 'CS-BM1 (PINK)');
  assert.equal(K.descImages(e.descHtml).length, 13); // açıklamadaki 13 görselin hepsi (en çok 30)
  assert.equal(K.MAX_DESC_IMAGES, 30);
  assert.equal(K.parseDetail('<html>ürün değil</html>'), null);
});

test('karfo açıklama görselleri: izinsiz alan adı, robots yasağı ve resim olmayan adres alınmaz', () => {
  const html = '<p><img src="https://evil.example/a.jpg"><img src="/Uploads/languages/x.jpg"><img src="https://www.krcsl.com/richcontents/Polaroid I-2/I-2-01.jpg"><img src="https://www.krcsl.com/richcontents/x.php"><img src="https://static.ticimax.cloud/1545/uploads/editoruploads/adsiz4.png"></p>';
  assert.deepEqual(K.descImages(html), ['https://www.krcsl.com/richcontents/Polaroid%20I-2/I-2-01.jpg', 'https://static.ticimax.cloud/1545/uploads/editoruploads/adsiz4.png']);
  // Başka kaynakların yerel saklanan adresleri (ör. kadmec.com) karfo açıklamasından alınmaz.
  assert.deepEqual(K.descImages('<img src="https://kadmec.com/wp-content/uploads/a.jpg">'), []);
});

// --- Açıklamalar: karfoshop metni yayınlanmaz -----------------------------------------------------------------------------------
test('karfo açıklama: yeniden yazılana kadar karfoshop metninden cümle yok, görseller sunucumuzdan', () => {
  for (const page of [NIKKOR, EZVIZ]) {
    const d = K.parseDetail(page);
    const it = K.parseListPage(LIST).items.find((i) => i.id === d.id);
    const p = A.karfoProduct(it, d);
    assert.equal(K.copiesSource(p.desc, d.descHtml), false, 'gösterilen açıklama kaynak cümlesi taşımamalı');
    assert.ok(K.plainText(p.sourceDesc).length > 200, 'kaynak metin yeniden yazım için saklanır');
    assert.equal(K.copiesSource(p.sourceDesc, d.descHtml), true);
    assert.doesNotMatch(p.desc, /https?:\/\//, 'hotlink yok');
    assert.match(p.desc, /<img src="\/img\/[a-f0-9]{24}\.(jpg|png|webp|gif)"/);
    assert.doesNotMatch(p.sourceDesc, /https?:\/\//);
    assert.ok(p.images.every((u) => /^\/img\/[a-f0-9]{24}\./.test(u)));
    assert.ok(p.imageSources.length >= p.images.length);
    assert.match(p.desc, /Ürün kodu/);
  }
  // Birebir denetimi: 8 kelimelik ortak dizi.
  assert.equal(K.copiesSource('<p>Bu objektif ile ustaca eserler ortaya çıkarın ve keyfini sürün bugün</p>', '<p>Bu objektif ile ustaca eserler ortaya çıkarın ve keyfini sürün</p>'), true);
  assert.equal(K.copiesSource('<p>Tamamen farklı ve özgün bir metin yazıldı burada.</p>', NIKKOR), false);
});

test('karfo yeniden yazım: karfo ürünleri kaynak metne döndürülmez, birebir cümle taşıyan yazım kaydedilmez', () => {
  const src = readFileSync(new URL('../lib/rewrite.js', import.meta.url), 'utf8');
  assert.match(src, /source NOT IN \('kbk', 'replaced', 'teklif', 'karfo'\)/);
  assert.match(src, /p\.source === 'karfo' && copiesSource/);
});

// --- Marka ve ad ----------------------------------------------------------------------------------------------------------------
test('karfo marka ve ad: resmi marka yazımı, model kodları korunur', () => {
  assert.equal(K.brandName('SANDISK'), 'SanDisk');
  assert.equal(K.brandName('XGIMI'), 'XGIMI');
  assert.equal(K.brandName('NIKON'), 'Nikon');
  assert.equal(K.brandName('POLAROID'), 'Polaroid');
  assert.equal(K.brandName('EZVIZ'), 'EZVIZ');
  assert.equal(K.brandName('DJI'), 'DJI');
  assert.equal(K.brandName('ACTON'), 'Acton');
  assert.equal(K.brandName('SLR', 'NIKON DIGITAL CAMERA Z30 LENS KIT W/16-50 DX'), 'Nikon');
  assert.equal(K.brandName('DURBUN', 'NIKON ACULON T02 8X21 RED'), 'Nikon');
  assert.equal(K.brandName('', 'TB65 Intelligent Flight Battery'), 'DJI');
  const cases = {
    'NIKON ACULON A30 8X25 BLACK|Nikon': 'Nikon Aculon A30 8x25 Black',
    'SANDISK 256GB ULTRA SDXC 150MB/S CLASS 10|SanDisk': 'SanDisk 256GB Ultra SDXC 150MB/s Class 10',
    'XGIMI HORIZON S MAX 3000 ISO LUMENS / 4K UHD|XGIMI': 'XGIMI Horizon S Max 3000 ISO Lumens / 4K UHD',
    'DJI MINI 4 PRO FLY MORE COMBO (RC 2) (GL)|DJI': 'DJI Mini 4 Pro Fly More Combo (RC 2) (GL)',
    'TB65 Intelligent Flight Battery|DJI': 'DJI TB65 Intelligent Flight Battery',
    'NIKON Z 35MM F/1.4|Nikon': 'Nikon Z 35mm F/1.4',
    'NIKON BATTERY CHARGER MH-33|Nikon': 'Nikon Battery Charger MH-33',
    'Dji Dock 4|DJI': 'DJI Dock 4',
    'POLAROID GO GENERATION 2 BLACK|Polaroid': 'Polaroid Go Generation 2 Black',
    'NIKON RECHARGEABLE LI\u0307-I\u0307ON BATTERY EN-EL24|Nikon': 'Nikon Rechargeable Li-ion Battery EN-EL24',
    'DJI OSMO EXTREME BATTERY PLUS (1950MAH)|DJI': 'DJI Osmo Extreme Battery Plus (1950mAh)',
  };
  for (const [k, want] of Object.entries(cases)) {
    const [t, b] = k.split('|');
    assert.equal(K.karfoName(t, b), want, t);
  }
});

test('karfo ürün kodu: karfoshop stok kodu; katalogda tekrarlanan kodda KARFO-<kimlik>', () => {
  const items = K.parseListPage(LIST).items;
  const dup = K.duplicateCodes(items);
  assert.ok(dup.has('DJI MATRICE 350 RTK'));
  const rtk = items.filter((i) => i.code === 'DJI MATRICE 350 RTK').map((i) => K.skuFor(i, dup));
  assert.deepEqual(rtk.sort(), ['KARFO-1467', 'KARFO-1468']);
  assert.equal(K.skuFor(items.find((i) => i.id === 855), dup), 'NJMA102DA');
  assert.equal(K.skuFor({ id: 7, code: '' }), 'KARFO-7');
});

// --- Kategori -------------------------------------------------------------------------------------------------------------------
test('karfo kategori: mevcut uyan gruplar ve yeni "Kamera ve Drone" bölümü', () => {
  const P = (title, brand, crumbs = [], category = '') => {
    const r = C.placeKarfo({ title, brand, crumbs, category });
    return `${r.group}/${r.subgroup}`;
  };
  assert.equal(P('NIKON Z 35mm f1.8 S', 'Nikon', ['nikon', 'nikon-objektif', 'aynasiz-objektifler']), 'objektifler/aynasiz-objektif');
  assert.equal(P('NIKON DIGITALCAMERA Z5 KIT W/NIKKOR Z24-50MM', 'Nikon', ['nikon', 'nikon-fotograf-makineleri', 'aynasiz-fotograf-makineleri']), 'fotograf-makineleri/aynasiz');
  assert.equal(P('NIKON ACULON A30 8X25 BLACK', 'Nikon', ['nikon', 'durbunler']), 'durbunler/diger');
  assert.equal(P('NIKON RECHARGEABLE LI-ION BATTERY EN-EL24', 'Nikon', ['nikon', 'aksesuarlar']), 'fotograf-aksesuarlari/batarya-sarj');
  assert.equal(P('DJI MINI 4 PRO FLY MORE COMBO (RC 2) (GL)', 'DJI', ['dji-dronelar', 'mini', 'dji-mini-4-pro']), 'drone/kamerali');
  assert.equal(P('DJI Avata 2 Fly More Combo (Single Battery)', 'DJI', ['dji-dronelar', 'dji-avata-serisi']), 'drone/fpv');
  assert.equal(P('DJI Matrice 30T Combo', 'DJI', ['enterprise', 'matrice-30-series']), 'drone/profesyonel');
  assert.equal(P('DJI MAVIC 3 BATTERY CHARGING HUB', 'DJI', ['dji-dronelar', 'mavic', 'mavic-3']), 'drone-aksesuarlari/batarya-sarj');
  assert.equal(P('DJI MAVIC 3 PROPELLER GUARD KORUYUCU', 'DJI', ['dji-dronelar', 'mavic', 'mavic-3']), 'drone-aksesuarlari/canta-koruma');
  assert.equal(P('DJI Zenmuse L2', 'DJI', ['enterprise', 'matrice-350-rtk']), 'drone-aksesuarlari/faydali-yuk');
  assert.equal(P('D-RTK 3 Multifunctional Station', 'DJI', ['enterprise', 'd-rtk-sabit-istasyonlar']), 'drone-aksesuarlari/rtk-istasyon');
  assert.equal(P('DJI OSMO ACTION 4 STANDARD COMBO', 'DJI', ['osmoaction4']), 'aksiyon-kamera/aksiyon');
  assert.equal(P('DJI ACTION 2 MAGNETIC PROTECTIVE CASE', 'DJI', ['osmo-action-2']), 'aksiyon-kamera/aksesuar');
  assert.equal(P('DJI Osmo 360 Adventure Combo', 'DJI', ['osmo-action1', 'osmo-360']), 'aksiyon-kamera/kamera-360');
  assert.equal(P('DJI OSMO POCKET 3', 'DJI', ['dji', 'portatif-tasinabilir', 'osmo-pocket1', 'pocket-3']), 'aksiyon-kamera/cep-kamera');
  assert.equal(P('DJI RS 4', 'DJI', ['ronin', 'dji-rs-4']), 'gimbal/kamera-gimbal');
  assert.equal(P('DJI OSMO MOBILE 7', 'DJI', ['omserisi', 'osmo-mobile-7']), 'gimbal/telefon-gimbal');
  assert.equal(P('DJI MIC MINI (2TX +1 RX +CHARGING CASE)', 'DJI', ['dji-mic', 'mic-mini']), 'kablosuz-mikrofon/mikrofon-seti');
  assert.equal(P('DJI Mic 2 Kamera Adaptörü', 'DJI', ['dji-mic', 'mic-2']), 'kablosuz-mikrofon/aksesuar');
  assert.equal(P('DJI ROMO P (WATER TANK VERSION)', 'DJI', ['dji-romo']), 'elektronik/supurge');
  assert.equal(P('DJI Power 1000', 'DJI', ['power-station']), 'enerji-sistemleri/guc-istasyonu');
  assert.equal(P('POLAROID NOW - BLACK', 'Polaroid', ['polaroid', 'polaroid-kamera']), 'anlik-fotograf/kamera');
  assert.equal(P('Polaroid Now Gen 3 Black+ Color Film Bundle', 'Polaroid', ['polaroid', 'polaroid-kamera', 'polaroid-now1']), 'anlik-fotograf/kamera');
  assert.equal(P('POLAROID COLOR FILM FOR I-TYPE', 'Polaroid', ['polaroid', 'polaroid-film']), 'anlik-fotograf/film');
  assert.equal(P('ACTON ON ROAD CAR CAMERA', 'Acton', [], 'Araç Kameraları'), 'aksiyon-kamera/arac-kamerasi');
  assert.equal(P('ACTON INSTANT PRINT PAPER-COLOR 5 ROLLS', 'Acton', []), 'anlik-fotograf/film');
  assert.equal(P('SANDISK Extreme Pro microSD UHS I Card 64GB', 'SanDisk', ['sundisk-', 'sandisk-hafiza-kartlari', 'microsd-hafiza-kartlari']), 'bilgisayar/usb-hafiza');
  assert.equal(P('SANDISK Extreme Pro 1 TB Portable SSD', 'SanDisk', ['sundisk-', 'sandisk-ssd']), 'bilgisayar/ssd-disk');
  assert.equal(P('XGIMI HORIZON S PRO', 'XGIMI', ['xgimi']), 'bilgisayar/projeksiyon');
  assert.equal(P('EZVIZ C6N 4MP', 'EZVIZ', ['ezviz1', 'kameralar']), 'guvenlik-sistemleri/akilli-kamera');
  assert.equal(C.placeKarfo({ title: 'Bilinmeyen ürün', brand: 'Foo' }).by, 'varsayılan');
  assert.equal(K.brandName('PGYTECH'), 'PGYTECH');
  assert.equal(P('PGYTECH DJI MINI 4 PRO ND FILTER SET', 'PGYTECH'), 'drone-aksesuarlari/filtre');
  assert.equal(P('PGYTECH OSMO ACTION 4 HANDLEBAR MOUNT', 'PGYTECH'), 'aksiyon-kamera/aksesuar');
  assert.equal(P('PGYTECH OneMo Backpack 25L', 'PGYTECH'), 'fotograf-aksesuarlari/diger');
});

test('karfo kategori: yeni gruplar tanımlı (site grupları, alt kategoriler, menü bölümü), adresler tekil', async () => {
  const groups = (await import('../lib/sync/groups.js')).default;
  const { SUBGROUPS } = await import('../lib/sync/subgroups.js');
  const { DEPARTMENTS } = await import('../lib/departments.js');
  const slugs = groups.map((g) => g.slug);
  assert.equal(new Set(slugs).size, slugs.length, 'grup adresleri tekil');
  const dept = DEPARTMENTS.find((d) => d.key === 'foto');
  assert.equal(dept.name, 'Kamera ve Drone');
  for (const g of C.KARFO_GROUPS) {
    assert.ok(slugs.includes(g.slug), g.slug);
    assert.ok(dept.groups.includes(g.slug));
    assert.match(g.slug, /^[a-z0-9-]+$/);
    assert.ok(g.text.length >= 2 && g.text.every((p) => p.length > 40 && /\.$/.test(p)));
    assert.deepEqual(SUBGROUPS[g.slug].map((s) => s.slug), g.subs.map((s) => s.slug));
    assert.equal(new Set(g.subs.map((s) => s.slug)).size, g.subs.length);
  }
  // Yerleşim her zaman tanımlı bir grup/alt kategori verir.
  const known = new Set(slugs);
  const titles = ['DJI MAVIC 3 STORAGE COVER', 'DJI FlightHub 2 İşletme Sürümü (12 Aylık Plan)', 'DJI Goggles 2 Headband', 'POLAROID HIPRINT GEN 2 2X3 POCKET PHOTO PRINTER', 'NIKON Z 28mm f/2.8', 'DJI OM 7 SERIES TRACKING KIT'];
  for (const t of titles) {
    const r = C.placeKarfo({ title: t, brand: K.brandName('', t) || 'DJI' });
    assert.ok(known.has(r.group), `${t} → ${r.group}`);
    assert.ok(r.subgroup === 'diger' || SUBGROUPS[r.group].some((s) => s.slug === r.subgroup), `${t} → ${r.group}/${r.subgroup}`);
  }
  assert.equal(SUBGROUPS['enerji-sistemleri'][0].slug, 'guc-istasyonu');
});

// --- Fiyat korumaları, stok, toplu kapatma --------------------------------------------------------------------------------------
test('karfo fiyat/stok planı: %50/%200 koruması, 0 fiyat yazılmaz, listeden kalkan stok dışı, toplu kapatma koruması', () => {
  const items = [
    { id: 1, code: 'A', price: 1000, inStock: true },
    { id: 2, code: 'B', price: 5000, inStock: true }, // 1000 → 5000: şüpheli
    { id: 3, code: 'C', price: null, inStock: false }, // fiyat okunamadı
    { id: 4, code: 'D', price: 900, inStock: false }, // karfoshop'ta stok yok
    { id: 6, code: 'F', price: 100, inStock: false }, // şüpheli (1000 → 100) ve stok yok
  ];
  const ours = [
    { id: 'a', sku: 'A', karfo_id: 1, price: 1100, in_stock: true },
    { id: 'b', sku: 'B', karfo_id: 2, price: 1000, in_stock: true },
    { id: 'c', sku: 'C', karfo_id: 3, price: 700, in_stock: true },
    { id: 'd', sku: 'D', karfo_id: 4, price: 900, in_stock: true },
    { id: 'e', sku: 'E', karfo_id: 5, price: 300, in_stock: true }, // karfoshop'ta artık yok
    { id: 'f', sku: 'F', karfo_id: 6, price: 1000, in_stock: true },
  ];
  const p = A.planPrices({ items, ours });
  const u = Object.fromEntries(p.updates.map((x) => [x.sku, x]));
  assert.deepEqual([u.A.price, u.A.inStock], [1000, true]);
  assert.equal(u.B, undefined); // fiyat yazılmadı, stok korundu → değişiklik yok
  assert.deepEqual([u.C.price, u.C.inStock], [700, false]); // 0 yazılmaz, satıştan kalkar
  assert.deepEqual([u.D.price, u.D.inStock], [900, false]);
  assert.deepEqual([u.E.price, u.E.inStock], [300, false]);
  assert.deepEqual([u.F.price, u.F.inStock], [1000, false]);
  assert.deepEqual(p.missing, ['E']);
  // Kaldırılan ürüne (data/removed.json) dokunulmaz.
  assert.ok(!A.planPrices({ items, ours, removed: new Set(['E']) }).updates.some((x) => x.sku === 'E'));
  assert.equal(p.guarded.length, 2);
  assert.equal(p.held, false);
  // Kod biçimi değişse de karfoshop kimliğiyle eşlenir.
  const q = A.planPrices({ items: [{ id: 1, code: 'YENI-KOD', price: 1000, inStock: true }], ours: [{ id: 'a', sku: 'A', karfo_id: 1, price: 1000, in_stock: false }] });
  assert.equal(q.updates[0].inStock, true);
  // Toplu kapatma: stoktaki 60 üründen 30'u bir turda kapanacaksa hiçbiri kapanmaz.
  const many = Array.from({ length: 60 }, (_, i) => ({ id: `x${i}`, sku: `S${i}`, karfo_id: i + 100, price: 100, in_stock: true }));
  const half = many.slice(0, 30).map((r) => ({ id: r.karfo_id, code: r.sku, price: 100, inStock: true }));
  const m = A.planPrices({ items: half, ours: many });
  assert.equal(m.held, true);
  assert.ok(m.updates.every((x) => x.inStock));
  assert.equal(A.massClose(100, 20), false);
  assert.equal(A.massClose(100, 31), true);
});

// --- Yeni ürün: mükerrer, kaldırılan, sayfası okunmamış ----------------------------------------------------------------------
test('karfo yeni ürün: başka kaynakta karşılığı olan, kaldırılan, fiyatsız ve sayfası okunmamış ürün eklenmez', () => {
  const items = K.parseListPage(LIST).items;
  const details = new Map([[855, K.parseDetail(NIKKOR)], [1328, K.parseDetail(EZVIZ)]]);
  const d1672 = { ...K.parseDetail(NIKKOR), id: 1672, title: 'SANDISK Extreme Pro microSD UHS I Card 64GB', brand: 'SANDISK', gtin: null, barcode: '', breadcrumb: [{ url: 'sandisk-hafiza-kartlari' }] };
  details.set(1672, d1672);
  const d1190 = { ...K.parseDetail(NIKKOR), id: 1190, title: 'POLAROID NOW - BLACK', brand: 'POLAROID', gtin: null, barcode: '', breadcrumb: [{ url: 'polaroid-kamera' }] };
  details.set(1190, d1190);
  details.set(1098, { ...K.parseDetail(NIKKOR), id: 1098 }); // fiyatsız (0 TL) ürün
  const site = A.makeSiteIndex([
    { sku: 'BATI-123', mpn: null, gtin: '6941545611693', name: 'EZVIZ Bebek Kamerası', brand: 'EZVIZ', source: 'bati' }, // aynı barkod
    { sku: 'SDSQXCU-064G-GN6MA', mpn: null, gtin: null, name: 'Sandisk Extreme Pro 64GB', brand: 'SanDisk', source: 'bati' }, // aynı kod + marka
  ]);
  const r = A.planNew({ items, ours: [], details, removed: new Set(['NPOL9028']), findDuplicate: site });
  assert.deepEqual(r.add.map((p) => p.sku), ['NJMA102DA']);
  assert.deepEqual(r.duplicates.map((x) => [x.code, x.other, x.by]).sort(), [['CS-BM1 (PINK)', 'BATI-123', 'barkod'], ['SDSQXCU-064G-GN6MA', 'SDSQXCU-064G-GN6MA', 'kod + marka']]);
  assert.equal(r.removedN, 1);
  assert.equal(r.noPrice, 1); // DJI Matrice 30 Combo (0 TL; sayfası okunmuş olsa da) eklenmez
  assert.ok(r.noDetail >= 1);
  const nikkor = r.add[0];
  assert.equal(nikkor.brand, 'Nikon');
  assert.equal(nikkor.name, 'Nikon Z 35mm f1.8 S');
  assert.equal(nikkor.gtin, '018208200818');
  assert.equal(nikkor.mpn, 'NJMA102DA');
  // Boşluklu / parantezli stok kodu mpn sayılmaz.
  assert.equal(A.karfoProduct(items.find((i) => i.id === 1328), K.parseDetail(EZVIZ)).mpn, null);
  assert.equal(nikkor.price, 47996);
  assert.equal(nikkor.group, 'objektifler');
  // Zaten sitede olan karfo ürünü (kimlik ya da kodla) yeniden eklenmez.
  const again = A.planNew({ items, ours: [{ sku: 'X', karfo_id: 855 }], details, findDuplicate: () => null });
  assert.ok(!again.add.some((p) => p.karfoId === 855));
  // Kod farklı markada geçiyorsa da eklenmez (olası; sahibin incelemesine).
  const other = A.makeSiteIndex([{ sku: 'NJMA102DA', name: 'Başka ürün', brand: 'Canon', source: 'bati' }]);
  assert.match(other({ code: 'NJMA102DA', name: 'Nikon Z', brand: 'Nikon' }).by, /olası/);
  // Aynı ad + aynı marka.
  const byName = A.makeSiteIndex([{ sku: 'Q1', name: 'Nikon Z 35mm f1.8 S', brand: 'Nikon', source: 'at' }]);
  assert.equal(byName({ code: 'ZZZZZZ', name: 'Nikon Z 35mm f1.8 S', brand: 'Nikon' }).by, 'ad + marka');
  assert.equal(A.codeKey('AB-1'), ''); // kısa kodlar eşleşmede kullanılmaz
});

test('karfo ürün sayfası kuyruğu: yeni ürünler (stoktakiler önce), okunamayanlar 5 kez, eski sayfalar 7 günde bir', () => {
  const now = Date.parse('2026-12-28T12:00:00Z');
  const ago = (d) => new Date(now - d * 86400_000).toISOString();
  const rows = [
    { id: 1, url: 'u1', in_stock: false, status: null },
    { id: 2, url: 'u2', in_stock: true, status: null },
    { id: 3, url: 'u3', status: 'failed', fail: 5, tried_at: ago(1) },
    { id: 4, url: 'u4', status: 'failed', fail: 2, tried_at: ago(1) },
    { id: 5, url: 'u5', status: 'ok', tried_at: ago(8) },
    { id: 6, url: 'u6', status: 'ok', tried_at: ago(2) },
    { id: 7, url: 'u7', status: 'gone', tried_at: ago(3) },
  ];
  const r = planDetails(rows, { now, days: 7 });
  assert.deepEqual(r.fresh.map((x) => x.id), [2, 1, 4]);
  assert.deepEqual(r.stale.map((x) => x.id), [5]);
});

test('karfo fotoğrafları: karfoshop görsel kaynakları yerel saklanır ve gösterildikçe iner', async () => {
  const ic = await import('../lib/image-cache.js');
  for (const u of ['https://static.ticimax.cloud/1545/uploads/urunresimleri/buyuk/a.jpg', 'https://www.krcsl.com/richcontents/OA4/OA4-01.jpg', 'https://cdn.nikoneurope.com/imported/images/web/x.jpg', 'https://www-cdn.djiits.com/dps/c2ac532bc2be84474b0b8c5ac974b99d@origin.jpg']) {
    assert.equal(ic.isLocalSource(u), true, u);
    assert.equal(ic.isLazySource(u), true, u);
    assert.match(ic.LAZY_SQL, new RegExp(new URL(u).hostname.replace(/\./g, '\\.')));
  }
  for (const u of ['https://static.ticimax.cloud/9999/uploads/urunresimleri/buyuk/a.jpg', 'https://static.ticimax.cloud/cdn-cgi/image/width=100/1545/uploads/urunresimleri/buyuk/a.jpg', 'https://www.krcsl.com/richcontents/a.php', 'https://cdn.shopify.com/s/files/1/a.png']) {
    assert.equal(ic.isLocalSource(u), false, u);
  }
});

// --- Gerçek veritabanıyla tarama + eşitleme ------------------------------------------------------------------------------------
const dbUrl = process.env.TEST_DATABASE_URL;
test('karfo: liste taraması + ürün sayfaları + eşitleme (gerçek PostgreSQL)', { skip: !dbUrl && 'TEST_DATABASE_URL yok' }, async () => {
  const env = { DATABASE_URL: dbUrl, SOLARDEPO: '0', DALLE: '0', SUCA: '0', KBK: '0', MARINTEK: '0', SACAR: '0', TEKLIF: '0', BATI_FEED: '', SU_FEED: '', NUTMEC_API: 'https://nutmec.test/api', AT_FEED: 'https://at.test/feed', KADMEC_FEED: 'https://kadmec.test/feed', KARFO_INTERVAL_HOURS: '2' };
  const saved = Object.fromEntries([...Object.keys(env), 'KARFO'].map((k) => [k, process.env[k]]));
  Object.assign(process.env, env);
  delete process.env.KARFO;
  let list = structuredClone(LIST);
  const requested = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const u = String(url);
    requested.push(u);
    const res = (body) => ({ ok: true, status: 200, url: u, headers: { get: () => null }, text: async () => body, json: async () => JSON.parse(body) });
    if (u.startsWith('https://www.karfoshop.com/api/product/GetProductList')) return new Response(JSON.stringify(list), { status: 200 });
    if (u === 'https://www.karfoshop.com/nikkor-z-35mm-f1.8-s') return new Response(NIKKOR, { status: 200 });
    if (u === 'https://www.karfoshop.com/ezviz-bm-1-pembe') return new Response(EZVIZ, { status: 200 });
    if (u.startsWith('https://www.karfoshop.com/')) return new Response('', { status: 404 });
    if (u.startsWith(env.NUTMEC_API)) return res('[]');
    if (u === env.AT_FEED) return res('<?xml version="1.0"?><urunler></urunler>');
    if (u === env.KADMEC_FEED) return res('<rss></rss>');
    throw new Error(`ağ kapalı: ${u}`);
  };
  const { syncAll, seedCategories, regroupByTitle } = await import('../lib/sync/run.js');
  const { runKarfoDetails } = await import('../lib/sync/karfo-store.js');
  const { query, one, pool } = await import('../lib/db.js');
  const { migrate } = await import('../scripts/migrate.mjs');
  const row = (sku) => one("SELECT price::float AS price, in_stock, brand, name, group_slug, subgroup, pending, description_html, source_desc_html, gtin, mpn, meta, images FROM products WHERE sku = $1 AND source = 'karfo'", [sku]);
  const sync = async () => {
    const lines = [];
    await syncAll((m) => lines.push(m));
    return lines;
  };
  const rescan = () => query("UPDATE karfo_scans SET started_at = started_at - interval '3 hours'");
  try {
    await migrate();
    await seedCategories();
    await query("DELETE FROM products WHERE source = 'karfo' OR sku = 'BATI-EZVIZ-1'");
    for (const t of ['karfo_items', 'karfo_details', 'karfo_scans', 'source_gates']) await query(`DELETE FROM ${t}`);
    await query("INSERT INTO products (sku, slug, source, name, brand, group_slug, price, in_stock, gtin) VALUES ('BATI-EZVIZ-1', 't-bati-ezviz-1', 'bati', 'EZVIZ BM1 Bebek Kamerası', 'EZVIZ', 'guvenlik-sistemleri', 5000, true, '6941545611693')");
    // 1. tur: liste taranır; ürün sayfası henüz yok → ürün eklenmez.
    const l1 = await sync();
    assert.ok(l1.some((l) => /karfo tarama #\d+: 10 ürün/.test(l)), l1.join('\n'));
    assert.ok(l1.some((l) => /ürün sayfası bekleyen/.test(l)), l1.join('\n'));
    assert.equal((await one("SELECT count(*)::int AS n FROM products WHERE source = 'karfo'")).n, 0);
    const apiCalls = requested.filter((u) => u.includes('/api/product/GetProductList')).length;
    assert.equal(apiCalls, 1);
    // Ürün sayfaları: iki sayfa okunur, diğerleri 404 (kaldırılmış).
    const d = await runKarfoDetails({ gate: async () => {}, sleep: async () => {} });
    assert.equal(d.ok, 2);
    assert.ok(requested.every((u) => !/\/(Print|Handlers|Templates|cdn-cgi)\//i.test(u)));
    // 2. tur: tarama zamanı gelmedi (yeni istek yok); Nikkor eklenir, EZVIZ (aynı barkod batiteknoloji'de) eklenmez.
    const l2 = await sync();
    assert.equal(requested.filter((u) => u.includes('/api/product/GetProductList')).length, apiCalls, 'KARFO_INTERVAL_HOURS dolmadan liste yeniden istenmez');
    const n = await row('NJMA102DA');
    assert.ok(n, l2.join('\n'));
    assert.deepEqual([n.price, n.in_stock, n.brand, n.name, n.group_slug, n.subgroup, n.pending, n.gtin, n.mpn, Number(n.meta.karfoId)], [47996, true, 'Nikon', 'Nikon Z 35mm f1.8 S', 'objektifler', 'aynasiz-objektif', false, '018208200818', 'NJMA102DA', 855]);
    assert.equal(K.copiesSource(n.description_html, K.parseDetail(NIKKOR).descHtml), false);
    assert.ok(K.copiesSource(n.source_desc_html, K.parseDetail(NIKKOR).descHtml));
    assert.ok(n.images.every((u) => u.startsWith('/img/')));
    assert.equal(await row('CS-BM1 (PINK)'), null);
    assert.ok(l2.some((l) => /eklenmeyen 1 ürün.*CS-BM1 \(PINK\) ↔ BATI-EZVIZ-1 \(bati, barkod\)/.test(l)), l2.join('\n'));
    // Fotoğraflar kayıtlı ama toplu indirilmez (gösterildikçe iner).
    assert.ok((await one("SELECT count(*)::int AS n FROM image_cache WHERE url LIKE 'https://cdn.nikoneurope.com/%' AND fetched_at IS NULL")).n >= 3);
    // Başlık kuralları karfo ürününün yerini değiştirmez.
    await regroupByTitle();
    assert.equal((await row('NJMA102DA')).group_slug, 'objektifler');
    // Fiyat değişimi (karfoshop fiyatı birebir).
    const nik = list.products.find((p) => p.stockCode === 'NJMA102DA');
    const setPrice = (tl) => Object.assign(nik, { productCartPriceStr: `${tl.toLocaleString('tr-TR')},00 ₺`, productCartPrice: tl / 1.2, productCartPriceKDV: tl - tl / 1.2 });
    setPrice(49999);
    await rescan();
    await sync();
    assert.equal((await row('NJMA102DA')).price, 49999);
    // %200 üstü: yazılmaz.
    setPrice(150000);
    await rescan();
    const l4 = await sync();
    assert.equal((await row('NJMA102DA')).price, 49999);
    assert.ok(l4.some((l) => /şüpheli fiyat değişimi.*NJMA102DA/.test(l)), l4.join('\n'));
    // Yarım liste (toplam 9, okunan 5): tarama geçersiz, ürünlere dokunulmaz.
    setPrice(49999);
    list = { ...list, products: list.products.filter((p) => p.stockCode !== 'NJMA102DA').slice(0, 5) };
    await rescan();
    const l5 = await sync();
    assert.ok(l5.some((l) => /HATA karfo tarama #\d+: liste eksik okundu/.test(l)), l5.join('\n'));
    assert.equal((await row('NJMA102DA')).in_stock, true);
    // Ürün karfoshop'tan kalktı (tam ve geçerli liste): satıştan kalkar, silinmez.
    list = { ...structuredClone(LIST), products: LIST.products.filter((p) => p.stockCode !== 'NJMA102DA') };
    list.totalProductCount = list.products.length;
    await rescan();
    await sync();
    const gone = await row('NJMA102DA');
    assert.equal(gone.in_stock, false);
    assert.equal(gone.price, 49999);
    // KARFO_MAX_AGE_DAYS (2) gündür geçerli tarama yoksa (karfoshop okunamıyor) karfo ürünleri satıştan kalkar.
    list = { isError: true, errorMessage: 'bakım' };
    await query("UPDATE products SET in_stock = true WHERE source = 'karfo'");
    await query("UPDATE karfo_scans SET started_at = started_at - interval '3 days', finished_at = finished_at - interval '3 days'");
    const l7 = await sync();
    assert.ok(l7.some((l) => /UYARI karfo: son geçerli liste taraması .*satıştan kaldırıldı/.test(l)), l7.join('\n'));
    assert.equal((await one("SELECT count(*)::int AS n FROM products WHERE source = 'karfo' AND in_stock")).n, 0);
    // Kaldırılan ürünler (data/removed.json) eklenmez: planNew testinde; burada KARFO=0 kapatır.
    process.env.KARFO = '0';
    const l6 = await sync();
    assert.ok(!l6.some((l) => /^karfo:/.test(l)));
  } finally {
    globalThis.fetch = realFetch;
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await pool().end();
  }
});

test('danışma kilitleri: her kaynağın tarama kilidi ve eşitleme kilidi tekil', async () => {
  const { readdirSync } = await import('node:fs');
  const dir = new URL('../lib/sync/', import.meta.url);
  const locks = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.js'))) {
    for (const m of readFileSync(new URL(f, dir), 'utf8').matchAll(/(?:^|\n)(?:export )?const (\w*LOCK\w*) = (\d+);/g)) locks.push({ f, name: m[1], id: Number(m[2]) });
  }
  assert.ok(locks.some((l) => l.f === 'karfo-store.js' && l.id === 772005), JSON.stringify(locks));
  const ids = locks.map((l) => l.id);
  assert.equal(new Set(ids).size, ids.length, `aynı kilit iki kaynakta: ${JSON.stringify(locks)}`);
  // lib/feed-photos.js marintek kilidinin kopyasını taşır (aynı olmalı).
  const feed = readFileSync(new URL('../lib/feed-photos.js', import.meta.url), 'utf8');
  assert.equal(Number(/MARINTEK_SCAN_LOCK = (\d+)/.exec(feed)[1]), locks.find((l) => l.f === 'marintek-store.js').id);
});
