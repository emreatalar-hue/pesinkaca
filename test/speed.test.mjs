// Hız / SEO denetimi testleri: dış fotoğraf varyantları, feed başlık harf düzeni, GTIN/MPN, gzip'li feed, zayıf stoksuz sayfalar,
// statik görsel önbellek başlıkları. Çalıştırma: node --test test/speed.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { gunzipSync } from 'node:zlib';

const { feedTitleCase, isAllCaps } = await import('../lib/feed-title.js');
const F = await import('../lib/merchant-feed.js');
const { gzipChunks, feedXmlResponse, feedGzResponse } = await import('../lib/feed-gzip.js');
const { isThinOutOfStock, hasThinDescription } = await import('../lib/thin-page.js');
const { isPublicAddress, resolvesPublic } = await import('../lib/public-host.js');
const { variantKey, responsive } = await import('../lib/img-src.js');
const { createVariantService } = await import('../lib/image-variants.js');

const BASE = 'https://pesinkaca.com';
const CFG = { threshold: 1500, fee: 300, autoFee: 300 };

test('feed başlığı: tamamen büyük harfli başlıklara Türkçe başlık düzeni', () => {
  assert.equal(feedTitleCase('SOLERON 750W BIFACIAL TOPCON GÜNEŞ PANELİ'), 'Soleron 750W Bifacial Topcon Güneş Paneli');
  assert.equal(feedTitleCase('QPORT Q-PR1.5 USB 2.0 1.5M YAZICI KABLOSU'), 'Qport Q-PR1.5 USB 2.0 1.5M Yazıcı Kablosu');
  assert.equal(feedTitleCase('HIKVISION DS-PS1-E-WE HARİCİ TİP KABLOSUZ ALARM SİRENİ (KIRMIZI)'), 'Hikvision DS-PS1-E-WE Harici Tip Kablosuz Alarm Sireni (Kırmızı)');
  assert.equal(feedTitleCase('İŞLEMCI IŞIKLI TAŞINABILIR AĞIRLIKLI'), 'İşlemci Işıklı Taşınabilir Ağırlıklı');
  assert.equal(feedTitleCase("TÜRKİYE'DE SİYAH-BEYAZ VE 5 KW 100 AH"), "Türkiye'de Siyah-Beyaz ve 5 kW 100 Ah");
  // Kısaltmalar ve model kodları korunur
  assert.equal(feedTitleCase('TP-LINK TL-SG1008P 8 PORT POE SWITCH HDMI RJ45 UTP CAT6 SFP DELL HP'), 'TP-LINK TL-SG1008P 8 Port POE Switch HDMI RJ45 UTP CAT6 SFP DELL HP');
  assert.equal(feedTitleCase('2 TB SSD HDD LED UPS IP MP GB TB AC DC'), '2 TB SSD HDD LED UPS IP MP GB TB AC DC');
  // Küçük harf içeren başlıklara dokunulmaz
  for (const t of ['Kadmec KSP1 Paslanmaz Sehpa', 'INTEL CORE i7-13700K 3.40GHz', 'Suca SC 8605 Akülü Budama Makası']) assert.equal(feedTitleCase(t), t);
  // Kontrol turu örnekleri
  assert.equal(feedTitleCase('KADIOĞLU FINDIK KIRMA MAKİNESİ'), 'Kadıoğlu Fındık Kırma Makinesi');
  assert.equal(feedTitleCase('ÇIFT ISITICI'), 'Çift Isıtıcı');
  assert.equal(feedTitleCase('ASUS TUF GAMING K3 GEN II SIYAH SWITCH RGB OPTIK MEKANIK GAMING KLAVYE'), 'ASUS TUF Gaming K3 Gen II Siyah Switch RGB Optik Mekanik Gaming Klavye');
  assert.equal(feedTitleCase('PRINTHEAD CONVERT KIT 203 DPI,ZT200 SERIES'), 'Printhead Convert Kit 203 DPI,ZT200 Series');
  assert.equal(feedTitleCase('HILOOK DVR-104G-K1(S) 4 KANAL HDCVI KAYIT CIHAZI III IV'), 'Hilook DVR-104G-K1(S) 4 Kanal HDCVI Kayıt Cihazı III IV');
  assert.equal(feedTitleCase('CUBE VPFF01 VESA YUKSEKLIK AYARLANABILIR PIVOT MONITOR AYAGI'), 'Cube VPFF01 Vesa Yukseklik Ayarlanabilir Pivot Monitor Ayagı');
  assert.equal(feedTitleCase('RUIJIE-REYEE RG-AP820-L 2 PORT POE ACCESS POİNT'), 'RUIJIE-Reyee RG-AP820-L 2 Port POE Access Point', 'emin olunamayan kelime olduğu gibi');
  assert.equal(feedTitleCase('FRISBY FNC-5180ST TAŞINABİLİR KATLANIR ALÜMİNYUM NOTEBOOK STANDI'), 'Frisby FNC-5180ST Taşınabilir Katlanır Alüminyum Notebook Standı');
  assert.equal(feedTitleCase('INTEL CORE ULTRA 7 INVERTER'), 'Intel Core Ultra 7 Inverter');
  assert.equal(feedTitleCase('MS 365 BIREYSEL 1 KULLANICI/1 YIL (ELEKTRONIK ORTAMDA GONDERILIR)'), 'MS 365 Bireysel 1 Kullanıcı/1 Yıl (Elektronik Ortamda Gonderilir)');
  assert.equal(feedTitleCase('WD MY CLOUD EX4100 8TB'), 'WD My Cloud EX4100 8TB');
  assert.equal(isAllCaps('ABC 123'), true);
  assert.equal(isAllCaps('AB 12'), false, 'çok az harf');
  assert.equal(isAllCaps('Abc DEF'), false);
});

test('feed: başlık yalnız feedde düzenlenir, GTIN/MPN ve identifier_exists', () => {
  const prod = (o = {}) => ({ sku: 'X1', slug: 'x-1', name: 'QPORT Q-PR1.5 USB 2.0 1.5M YAZICI KABLOSU', brand: 'Qport', group_slug: 'aksesuar', subgroup: 'diger', description_html: '<p>Açıklama</p>', images: ['/img/0123456789abcdef01234567.jpg'], price: 100, in_stock: true, attrs: {}, source: 'bati', ...o });
  let it = F.feedItem(prod(), BASE, CFG);
  assert.equal(it.title, 'Qport Q-PR1.5 USB 2.0 1.5M Yazıcı Kablosu');
  assert.equal(it.gtin, null);
  assert.equal(it.mpn, null, 'dağıtıcı stok kodu MPN değildir');
  assert.match(F.itemXml(it), /<g:identifier_exists>no<\/g:identifier_exists>/);
  // products.gtin (denetim basamağı doğru) → g:gtin, identifier_exists yok
  it = F.feedItem(prod({ gtin: '8691216130005' }), BASE, CFG);
  assert.equal(it.gtin, '8691216130005');
  assert.doesNotMatch(F.itemXml(it), /identifier_exists/);
  assert.match(F.itemXml(it), /<g:gtin>8691216130005<\/g:gtin>/);
  // Geçersiz barkod yazılmaz
  assert.equal(F.feedItem(prod({ gtin: '123123123' }), BASE, CFG).gtin, null);
  assert.equal(F.feedItem(prod({ gtin: '8691216130006' }), BASE, CFG).gtin, null, 'kontrol hanesi yanlış');
  // kadmec.com: üreticinin kendi kodu MPN; marka + mpn → identifier_exists yok
  it = F.feedItem(prod({ source: 'kadmec', sku: 'CKAPRO1', brand: 'Kadıoğlu Makina', name: 'Kadıoğlu CKAPRO1 Ceviz Kırma' }), BASE, CFG);
  assert.equal(it.mpn, 'CKAPRO1');
  assert.match(F.itemXml(it), /<g:mpn>CKAPRO1<\/g:mpn>/);
  assert.doesNotMatch(F.itemXml(it), /identifier_exists/);
  // Marka yoksa mpn yazılmaz, identifier_exists = no (ikisi birlikte yazılmaz)
  it = F.feedItem(prod({ mpn: 'ABC-123', brand: '' }), BASE, CFG);
  assert.match(F.itemXml(it), /identifier_exists/);
  assert.doesNotMatch(F.itemXml(it), /<g:mpn>/);
  // Stok koduyla aynı "barkod" yazılmaz (batiteknoloji gtin alanı çoğunlukla stok kodudur)
  assert.equal(F.feedItem(prod({ sku: '8691216130005', gtin: '8691216130005' }), BASE, CFG).gtin, null);
  // Feed fotoğrafı tam boy asıl adres kalır (küçültülmüş sürüm verilmez)
  it = F.feedItem(prod({ images: ['https://platincdn.com/4528/pictures/A.png'] }), BASE, CFG);
  assert.equal(it.image, 'https://platincdn.com/4528/pictures/A.png');
  const xml = F.buildFeed([prod()], BASE, CFG);
  assert.match(xml, /^<\?xml/);
  assert.match(xml, /<\/rss>\n$/);
});

test('feed gzip: bellekte gzip tampon; /feed/google.xml düz XML, .gz dosyası application/gzip', async () => {
  async function* parts() {
    yield '<?xml version="1.0" encoding="UTF-8"?>\n<rss>';
    for (let i = 0; i < 2000; i++) yield `<item><g:title>Ürün ${i} Işık Şarj</g:title></item>\n`;
    yield '</rss>\n';
  }
  const { gz, rawLength } = await gzipChunks(parts());
  const raw = gunzipSync(gz).toString('utf8');
  assert.equal(Buffer.byteLength(raw), rawLength);
  assert.match(raw, /Ürün 1999 Işık Şarj/);
  assert.ok(gz.length < rawLength / 5, 'belirgin sıkıştırma');
  const feed = { gz, rawLength, count: 2000, at: new Date() };
  const r1 = feedXmlResponse(feed);
  assert.equal(r1.headers.get('content-encoding'), null, 'Next.js bu başlığı sildiği için verilmez');
  assert.equal(r1.headers.get('content-type'), 'application/xml; charset=utf-8');
  assert.equal(r1.headers.get('x-feed-items'), '2000');
  assert.equal(await r1.text(), raw);
  const r2 = feedGzResponse(feed);
  assert.equal(r2.headers.get('content-type'), 'application/gzip');
  assert.equal(r2.headers.get('content-encoding'), null);
  assert.equal(gunzipSync(Buffer.from(await r2.arrayBuffer())).toString('utf8'), raw);
});

test('zayıf stoksuz sayfa: yalnız stokta olmayan ve açıklaması boş / başlıkla aynı ürün noindex', () => {
  const p = (o) => ({ name: 'HP 305 Siyah Kartuş', description_html: '', short_html: '', in_stock: false, ...o });
  assert.equal(isThinOutOfStock(p()), true, 'boş açıklama');
  assert.equal(isThinOutOfStock(p({ description_html: '<p>HP 305 SİYAH KARTUŞ</p>' })), true, 'başlıkla aynı');
  assert.equal(isThinOutOfStock(p({ description_html: '<p>&nbsp;</p>' })), true);
  assert.equal(isThinOutOfStock(p({ description_html: '<p>Yazıcınız için orijinal kartuş, 120 sayfa.</p>' })), false, 'açıklamalı');
  assert.equal(isThinOutOfStock(p({ in_stock: true })), false, 'stoktaki ürün değişmez');
  assert.equal(hasThinDescription(p({ short_html: '<p>Kısa bilgi var</p>' })), false);
});

test('SSRF önlemi: genel olmayan IP adresleri reddedilir', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fe80::1', 'fd00::1', '::ffff:10.0.0.1', '224.0.0.1']) {
    assert.equal(isPublicAddress(ip), false, ip);
  }
  for (const ip of ['2002:c000:204::1', '2001:0:4136:e378::1', '100::1', '::', '2001:db8::1']) assert.equal(isPublicAddress(ip), false, ip);
  for (const ip of ['104.18.1.1', '8.8.8.8', '2606:4700::1111', '2001:4860:4860::8888']) assert.equal(isPublicAddress(ip), true, ip);
  assert.equal(await resolvesPublic('ornek-genel.test', { lookupImpl: async () => [{ address: '93.184.216.34', family: 4 }] }), true);
  assert.equal(await resolvesPublic('ornek-ic.test', { lookupImpl: async () => [{ address: '93.184.216.34', family: 4 }, { address: '10.0.0.5', family: 4 }] }), false);
  assert.equal(await resolvesPublic('ornek-yok.test', { lookupImpl: async () => { throw new Error('ENOTFOUND'); } }), false);
  assert.equal(await resolvesPublic('127.0.0.1'), false);
});

test('dış fotoğraflar (sahibin mağazası + üçüncü taraf) için WebP srcset üretilir', () => {
  const pl = 'https://platincdn.com/4528/pictures/BIG.png';
  const r = responsive(pl, [240, 400, 800]);
  assert.match(r.src, /^\/img\/v\/400\/u/);
  assert.equal(r.srcSet.split(', ').length, 3);
  assert.ok(variantKey('https://cdn.pcbayi.com/content/products/main/-'));
  assert.equal(variantKey('https://kadmec.com/wp-content/uploads/2024/a.jpg'), null, 'Kadıoğlu yolu aynen');
  assert.equal(responsive('/kbk/KBK-1005.webp', [240]).srcSet, undefined, 'public görseller olduğu gibi');
});

async function findSharp() {
  for (const from of [import.meta.url, '/opt/npm-tools/node_modules/']) {
    try {
      const s = createRequire(from)('sharp');
      s.concurrency(1);
      s.cache(false);
      return s;
    } catch {
      /* sıradaki */
    }
  }
  return null;
}
const sharp = await findSharp();

test('varyant: dış fotoğraf farklı genişlikler için bir kez indirilir; indirilemezse adres 10 dk denenmez', { skip: sharp ? false : 'sharp bulunamadı' }, async () => {
  const URL1 = 'https://platincdn.com/4528/pictures/BIG.png';
  const png = await sharp({ create: { width: 1600, height: 1200, channels: 3, background: { r: 10, g: 120, b: 200 } } }).png().toBuffer();
  let downloads = 0;
  const s = createVariantService({
    getLocal: async () => null,
    isKnownRemote: async (u) => u === URL1 || u === 'https://cdn.shopify.com/a.jpg',
    fetchRemote: async (u) => {
      downloads++;
      if (u !== URL1) throw new Error('HTTP 403');
      return { type: 'image/png', buf: png };
    },
    sharp: async () => sharp,
    dir: '',
    log: () => {},
  });
  const a = await s.get('400', variantKey(URL1));
  const b = await s.get('240', variantKey(URL1));
  const c = await s.get('1200', variantKey(URL1));
  for (const r of [a, b, c]) assert.equal(r.type, 'image/webp');
  assert.equal(downloads, 1, 'kaynak bir kez indirildi');
  assert.ok(a.buf.length < png.length);
  const meta = await sharp(a.buf).metadata();
  assert.equal(meta.width, 400);
  // önbellekten
  assert.equal((await s.get('400', variantKey(URL1))).cache, 'hit');
  // indirilemeyen adres: asıl adrese yönlendirme, diğer genişlik yeniden indirilmez
  const bad = 'https://cdn.shopify.com/a.jpg';
  assert.deepEqual(await s.get('400', variantKey(bad)), { status: 302, location: bad });
  assert.deepEqual(await s.get('240', variantKey(bad)), { status: 302, location: bad });
  assert.equal(downloads, 2);
  // ürün verisinde olmayan adres: 404
  assert.deepEqual(await s.get('400', variantKey('https://cdn.cimri.io/x.jpg')), { status: 404 });
});

test('statik görseller bir hafta önbellekte; güvenlik başlıkları yerinde', async () => {
  const cfg = (await import('../next.config.mjs')).default;
  const list = await cfg.headers();
  const sec = list.find((h) => h.source === '/:path*');
  assert.ok(sec.headers.some((h) => h.key === 'Strict-Transport-Security'));
  const kbk = list.find((h) => h.source.includes('kbk'));
  assert.equal(kbk.headers[0].value, 'public, max-age=604800');
  const logo = list.find((h) => h.source.includes('logo'));
  assert.equal(logo.headers[0].value, 'public, max-age=604800');
});

test('fotoğraf indirme: Content-Length vermeyen büyük yanıt akışta kesilir (bellek sınırlı)', async () => {
  const http = await import('node:http');
  const { downloadImage, readLimited } = await import('../lib/image-cache.js');
  let sent = 0;
  let closed = false;
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'image/png' }); // Content-Length yok (chunked)
    const chunk = Buffer.alloc(256 * 1024, 7);
    const push = () => {
      while (sent < 300 * 1024 * 1024) {
        sent += chunk.length;
        if (!res.write(chunk)) return res.once('drain', push);
      }
      res.end();
    };
    res.on('close', () => (closed = true));
    push();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/big.png`;
  const before = process.memoryUsage().rss;
  try {
    await assert.rejects(downloadImage(url, {}, { allow: () => true }), /çok büyük/);
    const after = process.memoryUsage().rss;
    assert.ok(sent < 64 * 1024 * 1024, `sunucu ${Math.round(sent / 1048576)} MB gönderebildi; okuma erken kesilmeli`);
    assert.ok(after - before < 100 * 1024 * 1024, 'bellek artışı sınırlı');
    await new Promise((r) => setTimeout(r, 100));
    assert.ok(closed, 'bağlantı kapatıldı');
    // Küçük yanıt olduğu gibi okunur
    const small = await readLimited(new Response(Buffer.from('abc')), 10);
    assert.equal(small.toString(), 'abc');
    await assert.rejects(readLimited(new Response(Buffer.alloc(20)), 10), /çok büyük/);
  } finally {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
});

test('varyant: yalnız jpeg/png/webp/gif/avif girdi dönüştürülür (SVG işlenmez)', { skip: sharp ? false : 'sharp bulunamadı' }, async () => {
  const { toWebp } = await import('../lib/image-variants.js');
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="red"/></svg>');
  await assert.rejects(toWebp(sharp, svg, 240), /desteklenmeyen biçim/);
  const png = await sharp({ create: { width: 300, height: 200, channels: 3, background: { r: 1, g: 2, b: 3 } } }).png().toBuffer();
  const out = await toWebp(sharp, png, 240);
  assert.equal((await sharp(out).metadata()).format, 'webp');
});

test('varyant: ürün verisinde olmayan adres kısa süre önbellekte (veritabanı her istekte sorgulanmaz)', async () => {
  let q = 0;
  const s = createVariantService({ getLocal: async () => null, isKnownRemote: async () => (q++, false), fetchRemote: async () => null, sharp: async () => false, log: () => {} });
  const k = variantKey('https://cdn.cimri.io/a.jpg');
  assert.deepEqual(await s.get('400', k), { status: 404 });
  assert.deepEqual(await s.get('240', k), { status: 404 });
  assert.equal(q, 1);
});

test('feed: Tunçmatik marka adı doğru dönüşür', async () => {
  const { feedTitleCase } = await import('../lib/feed-title.js');
  assert.equal(feedTitleCase('TUNÇMATIK LITE II 1000VA'), 'Tunçmatik Lite II 1000VA');
});

test('feed: düz XML yanıtı yarıda iptal edilince hata fırlatmaz', async () => {
  const { feedXmlResponse } = await import('../lib/feed-gzip.js');
  const { gzipSync } = await import('node:zlib');
  const xml = '<?xml version="1.0"?><rss>' + '<item>x</item>'.repeat(200000) + '</rss>';
  const res = feedXmlResponse({ gz: gzipSync(xml), at: new Date(), count: 1 });
  const reader = res.body.getReader();
  await reader.read();
  await reader.cancel();
  // Tam okuma da çalışmalı
  const full = await feedXmlResponse({ gz: gzipSync(xml), at: new Date(), count: 1 }).text();
  assert.equal(full, xml);
});

test('feed HEAD: açık işleyici var, GET başlıklarıyla 200 döner, gövde üretmez (Next.js Aralık 2026 güvenlik yaması)', async () => {
  const { readFileSync } = await import('node:fs');
  const { gzipSync } = await import('node:zlib');
  const { feedXmlResponse, feedXmlHeadResponse, feedErrorHead } = await import('../lib/feed-gzip.js');
  const src = readFileSync(new URL('../app/feed/google.xml/route.js', import.meta.url), 'utf8');
  assert.match(src, /export async function HEAD\(/, 'google.xml rotasında HEAD işleyicisi');
  assert.match(src, /feedXmlHeadResponse\(feed\)/);
  const at = new Date('2026-12-21T10:00:00Z');
  const feed = { gz: gzipSync('<rss></rss>'), at, count: 7 };
  const head = feedXmlHeadResponse(feed);
  const get = feedXmlResponse(feed);
  assert.equal(head.status, 200);
  assert.equal(head.body, null, 'HEAD gövde üretmez');
  for (const h of ['content-type', 'cache-control', 'last-modified', 'x-feed-items', 'x-robots-tag']) {
    assert.equal(head.headers.get(h), get.headers.get(h), h);
  }
  assert.equal(await get.text(), '<rss></rss>', 'GET değişmedi');
  const err = feedErrorHead();
  assert.equal(err.status, 503);
  assert.equal(err.body, null);
});
