// Teklif kataloğu (dıştan takma motorlar, fiyatı gösterilmeyen ürünler): katalog dönüşümü, mükerrer denetimi, fiyat listesi, "Fiyat teklifi al"
// formu (doğrulama, hız sınırı, şifreleme, kişisel verisiz bildirim), sepet/feed/vitrin/JSON-LD dışlaması ve yönetici sayfası koruması.
// Çalıştırma: node --test test/teklif.test.mjs
// Örnek katalog: test/fixtures/teklif/outboards.sample.json (gerçek katalog data/marine-outboards.json; araştırma ajanı üretir).
// Sonda TEST_DATABASE_URL tanımlıysa gerçek PostgreSQL'de eşitleme (syncAll) + form denemesi yapılır; yoksa atlanır.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, writeFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const FIXTURE = new URL('./fixtures/teklif/outboards.sample.json', import.meta.url);
const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const T = await import('../lib/sync/teklif.js');
const Q = await import('../lib/quote-only.js');
const fx = () => JSON.parse(readFileSync(FIXTURE, 'utf8'));
const tmp = mkdtempSync(path.join(tmpdir(), 'teklif-'));
const writeTmp = (name, data) => {
  const f = path.join(tmp, name);
  writeFileSync(f, JSON.stringify(data));
  return f;
};
const NO_PRICES = path.join(tmp, 'yok.json');
// Sahte fotoğraf dosyaları: yalnız başlık doğru (boyut okunur), gövde dolgu (boyut kuralı için bayt sayısı).
const pad = (head, bytes) => Buffer.concat([head, Buffer.alloc(Math.max(0, bytes - head.length))]);
const png = (w, h, bytes = 0) => {
  const b = Buffer.from('89504e470d0a1a0a0000000d494844520000000000000000080600000000000000', 'hex');
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return pad(b, bytes);
};
const jpg = (w, h) => {
  const b = Buffer.from('ffd8ffe000104a46494600010100000100010000ffc0001108000000000301220002110103110100', 'hex');
  b.writeUInt16BE(h, 25);
  b.writeUInt16BE(w, 27);
  return b;
};
const webpX = (w, h) => {
  const b = Buffer.alloc(30);
  b.write('RIFF', 0);
  b.write('WEBPVP8X', 8);
  b.writeUIntLE(w - 1, 24, 3);
  b.writeUIntLE(h - 1, 27, 3);
  return b;
};

test('teklif: katalog satırı → ürün (SKU, mpn, marka, kategori, açıklama, özellikler, fotoğraf)', async () => {
  const r = await T.fetchTeklif({ file: FIXTURE, pricesFile: NO_PRICES, local: (u) => `/img/${u.length}` });
  assert.equal(r.report.catalog, 8);
  assert.equal(r.items.length, 8);
  const y = r.items.find((x) => x.sku === 'YAMAHA-F20GMHS');
  assert.deepEqual([y.source, y.mpn, y.brand, y.group, y.subgroup, y.quote, y.price, y.inStock], ['teklif', 'F20GMHS', 'Yamaha', 'deniz-motoru', 'benzinli', true, 0, true]);
  assert.match(y.desc, /^<p>Yamaha F20G[^<]*<\/p><p>İpli marşı/);
  assert.deepEqual(y.attrs['Model kodu'], ['F20GMHS, F20GML']);
  assert.deepEqual(y.attrs['Güç'], ['20 Hp (14,7 kW)']);
  assert.deepEqual(y.attrs['Motor tipi'], ['4 zamanlı']);
  assert.deepEqual(y.attrs['Silindir hacmi'], ['432 cm³']);
  assert.equal(y.imageSources.length, 2, 'izinli olmayan alan adındaki fotoğraf atılır (hotlink / SSRF yok)');
  assert.ok(y.images.every((u) => u.startsWith('/img/')));
  assert.equal(r.report.badImages, 1);
  // Marka yazımı: "Honda Marine" → Honda (sitenin üretici adı düzeni), ad markayla başlar.
  const h = r.items.find((x) => x.sku === 'HONDA-BF2.3');
  assert.equal(h.brand, 'Honda');
  assert.match(h.name, /^Honda BF2\.3/);
  assert.deepEqual(h.attrs['Güç'], ['2,3 Hp (1,7 kW)']);
  assert.deepEqual(r.items.map((x) => x.brand).sort(), ['Honda', 'Parsun', 'Suzuki', 'Suzuki', 'Tohatsu', 'Yamaha', 'Yamaha', 'Yamaha']);
  // Katalogda "Maksimum güç" (kW) varsa Güç satırı yalnız beygir gücü; küçük harfli alanlar cümle düzeninde; seçenekler; temsili görsel ve SEO başlığı.
  const f = r.items.find((x) => x.sku === 'YAMAHA-F2.5BMHS');
  assert.deepEqual([f.attrs['Güç'], f.attrs['Maksimum güç'], f.attrs['Şaft boyu'], f.attrs['Marş'], f.attrs['Kumanda'], f.attrs['Şaft seçenekleri']], [['2,5 Hp'], ['1,8 kW'], ['Kısa'], ['İpli'], ['Yekeli'], ['Kısa, Uzun']]);
  assert.deepEqual(f.meta, { representativeImage: true, seoTitle: 'Yamaha F2.5BMHS Fiyatı ve Özellikleri' });
  assert.equal(f.slugName, true, 'ad kodu içeriyor: adres yalnız addan');
  assert.deepEqual(f.attrs['Model kodu'], ['F2.5BMHS'], 'eşleme anahtarı (matchKey) Model kodu satırında tekrar etmez');
  assert.equal(y.meta.representativeImage, undefined);
  assert.equal(y.holdPhoto, true, 'sahibin fotoğrafı yoksa fotoğraf inene kadar gizli');
  // Şaft boyu satırı seçenekleri zaten yazıyorsa "Şaft seçenekleri" satırı yok.
  assert.equal(T.attrsOf({ specs: { 'Şaft boyu': 'Kısa (S) / Uzun (L)' }, options: { shaft: ['kısa', 'uzun'] } }, 'Yamaha', 'F2.5B', [])['Şaft seçenekleri'], undefined);
  // Yeni isteğe bağlı alanlar: LPG yakıt, ultra uzun şaft, notlar.
  const lpg = T.toTeklifItem({ brand: 'Tohatsu', code: 'MFS5DS-LPG', name: 'Tohatsu MFS5D LPG 5 Hp Motor', fuel: 'lpg', shaft: 'ultra uzun', hp: 5, description: 'x', notes: 'Not', images: [] }).item;
  assert.deepEqual([lpg.attrs['Yakıt'], lpg.attrs['Şaft boyu'], lpg.subgroup, lpg.meta], [['LPG'], ['Ultra uzun'], 'benzinli', {}]);
  // Açıklama HTML kaçışlı.
  assert.equal(T.descHtml('a <b>\n\nc & d'), '<p>a &lt;b&gt;</p><p>c &amp; d</p>');
  // Geçersiz satırlar ve tekrarlar raporlanır.
  const bad = writeTmp('bad.json', [...fx(), { ...fx()[0] }, { brand: 'Mercury', code: 'F5', name: 'Mercury F5', description: 'x' }, { brand: 'Yamaha', code: '', name: 'x', description: 'y' }]);
  const rb = await T.fetchTeklif({ file: bad, pricesFile: NO_PRICES });
  assert.equal(rb.report.duplicates.length, 1);
  assert.equal(rb.report.rejected.length, 2);
  assert.deepEqual(await T.fetchTeklif({ file: path.join(tmp, 'yok-katalog.json') }), { missing: true, items: [] }, 'katalog dosyası yoksa kaynak atlanır');
});

test('teklif: kod ve fiyat ayrıştırma, fiyat listesi', () => {
  assert.equal(T.cleanCode(' f20 gmhs '), 'F20GMHS');
  assert.equal(T.cleanCode('BF2.3'), 'BF2.3');
  assert.equal(T.cleanCode('<x>'), '');
  assert.equal(T.cleanCode('F20A İpli'), 'F20AIPLI');
  assert.equal(T.cleanCode('DF 2,5 S'), 'DF2.5S');
  assert.equal(T.cleanCode('BF 2.3 DH SCHU'), 'BF2.3DHSCHU');
  assert.equal(T.codeKey('F20-GMHS'), T.codeKey('f20 gmhs'));
  assert.equal(T.parsePrice('123.456,78'), 123456.78);
  assert.equal(T.parsePrice('95.000'), 95000);
  assert.equal(T.parsePrice('₺ 95.000,5'), 95000.5);
  assert.equal(T.parsePrice(45000), 45000);
  assert.equal(T.parsePrice('45000.40'), 45000.4);
  for (const v of [0, -5, 'abc', '', null, 1e9]) assert.equal(T.parsePrice(v), null, String(v));
  assert.equal(T.parsePrice('999,99', T.PRICE_MIN), null, 'fiyat listesinde 1.000 TL altı geçersiz');
  assert.equal(T.parsePrice('1.000', T.PRICE_MIN), 1000);
  const { prices, invalid } = T.parsePriceList({ _not: 'açıklama', 'F20GMHS': '123.456,78', 'XX9': 0, 'MFS5DS': 60000, 'UCUZ1': 850 });
  assert.equal(prices.get('F20GMHS').price, 123456.78);
  assert.deepEqual(invalid, ['XX9', 'UCUZ1']);
  assert.equal(T.parsePriceList([{ code: 'BF2.3', price: 1000 }]).prices.get('BF23').price, 1000);
});

test('teklif: fiyat listesindeki model fiyatlı ürüne döner, katalogda olmayan kodlar raporlanır', async () => {
  const pf = writeTmp('fiyat.json', { 'F20GML': 150000, 'mfs5ds': '60.000,00', 'YENI99': 1000, 'BOZUK': 'yok' });
  const r = await T.fetchTeklif({ file: FIXTURE, pricesFile: pf });
  const y = r.items.find((x) => x.sku === 'YAMAHA-F20GMHS');
  assert.deepEqual([y.quote, y.price, y.label, y.priceCode], [false, 150000, 'havale fiyatı', 'F20GML'], 'varyant kodu da eşleşir');
  assert.deepEqual([r.items.find((x) => x.sku === 'TOHATSU-MFS5DS').price, r.items.find((x) => x.sku === 'HONDA-BF2.3').quote], [60000, true]);
  assert.deepEqual(r.report.unknownPrices, ['YENI99']);
  assert.deepEqual(r.report.invalidPrices, ['BOZUK']);
  assert.deepEqual([r.report.priced, r.report.quote], [2, 6]);
});

test('teklif: başka kaynakta aynı model varsa eklenmez (çakışma listesi)', async () => {
  const others = [
    { sku: 'ZENTRADF2.5S', name: 'Suzuki 2,5 Hp Motor', brand: 'Suzuki', source: 'at', group_slug: 'deniz-motoru' }, // aynı kod (önek yok sayılır)
    { sku: '7001', mpn: 'MFS5DS', name: 'Tohatsu 5 Hp', brand: 'Tohatsu', source: 'marintek', group_slug: 'deniz-motoru' }, // kod = mpn
    { sku: 'B-1', name: 'Yamaha F40 FETL Dıştan Takma Motor 40 Hp', brand: 'Yamaha', source: 'bati', group_slug: 'deniz-motoru' }, // adında kod
    { sku: 'B-2', name: 'Honda BF2.3 uyumlu pervane', brand: 'Honda', source: 'bati', group_slug: 'aksesuar' }, // motor değil: engellemez
    { sku: 'B-3', name: 'Parsun T2.6CBMS Dıştan Takma Motor', brand: 'Hidea', source: 'bati', group_slug: 'deniz-motoru' }, // başka marka
    { sku: 'B-4', name: 'Yamaha F2.5BMHS motor yakıt filtresi', brand: 'Yamaha', source: 'bati', group_slug: 'deniz-motoru' }, // aksesuar adı
    { sku: 'B-5', name: 'Yamaha F2.5BMHS motor yakıt filtresi', brand: 'Yamaha', source: 'bati', group_slug: 'yedek-parca' }, // yedek parça
    { sku: 'B-6', name: 'Yamaha F20GMHS Dıştan Takma Motor Pervanesi', brand: 'Yamaha', source: 'marintek', group_slug: 'aksesuar' }, // aksesuar grubu
  ];
  const r = await T.fetchTeklif({ file: FIXTURE, pricesFile: NO_PRICES, others });
  const c = Object.fromEntries(r.report.conflicts.map((x) => [x.teklif, `${x.source} ${x.sku} ${x.reason}`]));
  assert.deepEqual(Object.keys(c).sort(), ['SUZUKI-DF2.5S', 'TOHATSU-MFS5DS', 'YAMAHA-F40FETL']);
  assert.match(c['SUZUKI-DF2.5S'], /^at ZENTRADF2\.5S aynı ürün kodu/);
  assert.match(c['TOHATSU-MFS5DS'], /üretici parça no/);
  assert.match(c['YAMAHA-F40FETL'], /motor adında model kodu/);
  assert.ok(!r.items.some((x) => Object.hasOwn(c, x.sku)));
  assert.ok(r.items.some((x) => x.sku === 'YAMAHA-F2.5BMHS') && r.items.some((x) => x.sku === 'YAMAHA-F20GMHS'), 'filtre / pervane motoru engellemez');
  assert.equal(T.isEngineRow({ group_slug: 'deniz-motoru', name: 'Yamaha F2.5BMHS motor yakıt filtresi' }), false);
  assert.equal(T.isEngineRow({ group_slug: 'deniz-motoru', name: 'Yamaha F40 FETL Dıştan Takma Motor' }), true);
  // Sitede zaten bulunan teklif ürünü çakışma yüzünden kapanmaz (yalnız yeni ürün engellenir); kaldırılanlar eklenmez.
  const k = await T.fetchTeklif({ file: FIXTURE, pricesFile: NO_PRICES, others, known: new Set(['SUZUKI-DF2.5S']), removed: new Set(['PARSUN-T2.6CBMS']) });
  assert.ok(k.items.some((x) => x.sku === 'SUZUKI-DF2.5S'));
  assert.ok(!k.items.some((x) => x.sku === 'PARSUN-T2.6CBMS'));
  assert.deepEqual(k.report.removed, ['PARSUN-T2.6CBMS']);
  assert.deepEqual(k.report.alsoElsewhere.map((x) => x.teklif), ['SUZUKI-DF2.5S'], 'sonradan başka kaynakta listelenen motor raporlanır');
});

test('teklif: distribütör fotoğrafları izin listesinde, toplu iner; gerçek katalogdaki her fotoğraf izinli', async () => {
  const { isLocalSource } = await import('../lib/img-src.js');
  const IC = await import('../lib/image-cache.js');
  assert.ok(isLocalSource('https://www.suzuki.com.tr/asset/marine/images/df99b.png'));
  assert.ok(!isLocalSource('http://www.suzuki.com.tr/a.png'), 'yalnız https');
  assert.ok(!isLocalSource('https://suzuki.com.tr.evil.example/a.png'));
  assert.ok(!isLocalSource('https://www.suzuki.com.tr/index.php'), 'resim uzantılı yol');
  assert.ok(!isLocalSource('https://www.suzuki.com.tr:8443/a.png'));
  // Toplu iner (ürün ilk fotoğraf inene kadar gizli): "gösterildikçe indir" listesinde değil.
  assert.ok(!IC.isLazySource('https://www.parsun.com.tr/urun/t26.jpg'));
  assert.doesNotMatch(IC.LAZY_SQL, /parsun|suzuki/);
  // Yönlendirme iç ağa / başka alana giderse indirilmez (her adım izin listesinden geçer).
  const hop = async () => ({ status: 302, headers: { get: (k) => (k === 'location' ? 'http://127.0.0.1/x.png' : null) }, body: { cancel: async () => {} } });
  await assert.rejects(IC.downloadImage('https://www.parsun.com.tr/urun/t26.jpg', {}, { fetchImpl: hop }), /izin verilmeyen/);
  const real = new URL('../data/marine-outboards.json', import.meta.url);
  if (existsSync(real)) {
    const rows = JSON.parse(readFileSync(real, 'utf8'));
    const { TEKLIF_EXCLUDED_HOSTS } = await import('../lib/img-src.js');
    const excluded = (u) => TEKLIF_EXCLUDED_HOSTS.some((h) => new URL(u).hostname.replace(/^www\./, '') === h);
    const bad = (Array.isArray(rows) ? rows : rows.items).flatMap((r) => (r.images || []).filter((u) => !isLocalSource(u) && !excluded(u)));
    assert.deepEqual(bad.slice(0, 10), [], 'katalogdaki fotoğrafın alan adı lib/img-src.js TEKLIF_PHOTO_HOSTS listesine eklenmeli');
  }
});

test('teklif: fiyatsız ürün kuralları (WhatsApp, JSON-LD, feed, vitrin, sepet, sıralama)', async () => {
  // WhatsApp: WHATSAPP_NUMARA (rakam) yoksa satıcının mobil hattı; mesaj ad + kod + adres.
  assert.equal(Q.quoteWhatsapp({ mobile: '+90 (532) 111 22 33' }, { WHATSAPP_NUMARA: '90 555 000 11 22' }), '905550001122');
  assert.equal(Q.quoteWhatsapp({ mobile: '+90 (532) 111 22 33' }, {}), '+90 (532) 111 22 33');
  assert.equal(Q.quoteWhatsapp({}, { WHATSAPP_NUMARA: '12' }), '');
  assert.equal(Q.quoteWhatsappText({ name: 'Yamaha F20', mpn: 'F20GMHS', sku: 'YAMAHA-F20GMHS', source: 'teklif' }, 'https://x.co/urun/a'), 'Merhaba, Yamaha F20 (Kod: Yamaha F20GMHS) için fiyat teklifi almak istiyorum. https://x.co/urun/a');
  const { waHref } = await import('../lib/contact.js');
  assert.match(waHref('905550001122', 'a b'), /^https:\/\/wa\.me\/905550001122\?text=a%20b$/);
  // Müşteriye gösterilen kod: iç SKU biçimi (YAMAHA-F20GMHS) değil, marka + model kodu.
  assert.equal(Q.shownCode('YAMAHA-F20GMHS'), 'YAMAHA-F20GMHS', 'kaynağı bilinmeyen düz kod çevrilmez');
  assert.equal(Q.shownCode({ sku: 'HONDA-BF2.3DHSCHU', source: 'teklif' }), 'Honda BF2.3DHSCHU');
  assert.equal(Q.shownCode({ sku: 'SUZUKI-X1', source: 'bati' }), 'SUZUKI-X1', 'başka kaynağın kodu değişmez');
  assert.equal(Q.shownCode({ sku: 'SUZUKI-X1' }), 'SUZUKI-X1', 'kaynaksız satır çevrilmez');
  assert.equal(Q.shownCode({ sku: 'YAMAHA-F20GMHS', shown_code: 'Yamaha F20GMHS' }), 'Yamaha F20GMHS', 'sipariş satırı: sipariş anındaki kod');
  assert.equal(Q.shownCode({ sku: 'YAMAHA-F20GMHS', codeShown: 'Yamaha F20GMHS' }), 'Yamaha F20GMHS');
  assert.equal(Q.codeShownOf({ sku: 'GM200F20', source: 'sacar' }), undefined);
  const R0 = await import('../lib/rows.js');
  assert.equal(R0.unpackRows(R0.packRows([{ id: '1', sku: 'YAMAHA-F20GMHS', codeShown: 'Yamaha F20GMHS' }]))[0].codeShown, 'Yamaha F20GMHS');
  assert.ok(!('codeShown' in R0.unpackRows(R0.packRows([{ id: '1', sku: 'A' }]))[0]));
  assert.match(read('lib/shop.js'), /INSERT INTO order_items \(order_id, product_id, sku, name, unit_price, quantity, shown_code\)/);
  // Sepet: teklif satırı varsa ayrı uyarı; stok uyarısı yalnız teklif olmayan stok dışı satır için.
  const cart = read('components/Cart.js');
  assert.match(cart, /q\.lines\.some\(\(l\) => l\.quote\) && <p className="pk-error">Fiyatı teklifle verilen ürünleri sepetten çıkarın; fiyat teklifini ürün sayfasından alabilirsiniz\.<\/p>/);
  assert.match(cart, /q\.lines\.some\(\(l\) => !l\.inStock && !l\.quote\) && <p className="pk-error">Stokta olmayan ürünleri sepetten çıkarın\.<\/p>/);
  for (const f of ['components/Vitrin.js', 'components/Cart.js', 'components/Compare.js', 'app/urun/[slug]/page.js', 'app/sepet/p/[code]/page.js', 'app/siparis/[no]/page.js', 'lib/order-format.js', 'lib/legal-docs.js']) {
    assert.match(read(f), /shownCode\(/, f);
    assert.doesNotMatch(read(f), /Kod: \{(?:p|l|i)\.sku\}|\(Kod: \$\{i\.sku\}\)|Kod: \$\{esc\(l\.sku\)\}|shownCode\((?:p|l|i)\.sku\)/, f);
  }
  // Garanti satırı: teklif ürününde "Türkiye distribütörü garantili ürünler" (Emre'nin kararı; marintek ile aynı).
  const W = await import('../lib/warranty.js');
  assert.deepEqual(W.warrantyLine({ source: 'teklif', brand: 'Yamaha' }), { strong: 'Türkiye distribütörü', rest: 'garantili ürünler.' });
  // Fotoğraf kalite kuralı: dosya başlığından boyut; en az 600 × 400 px ve 15 KB.
  const S = await import('../lib/image-size.js');
  assert.deepEqual(S.imageSize(png(800, 600)), { width: 800, height: 600 });
  assert.deepEqual(S.imageSize(jpg(1024, 768)), { width: 1024, height: 768 });
  assert.deepEqual(S.imageSize(webpX(1200, 900)), { width: 1200, height: 900 });
  assert.equal(S.imageSize(Buffer.from('bozuk dosya içeriği 1234567890')), null);
  assert.ok(S.goodPhoto({ width: 600, height: 400, size: 15 * 1024 }));
  for (const d of [{ width: 599, height: 800, size: 99999 }, { width: 800, height: 399, size: 99999 }, { width: 800, height: 600, size: 15 * 1024 - 1 }]) assert.ok(!S.goodPhoto(d), JSON.stringify(d));
  assert.match(read('app/urun/[slug]/page.js'), /\{warranty && <li>/);
  // JSON-LD: fiyatsız üründe Product/Offer yazılmaz (sahte fiyat yok).
  const { productJsonLd, productTitle } = await import('../lib/seo.js');
  assert.equal(productJsonLd({ name: 'x', slug: 'x', price: 0, in_stock: true, quote_only: true, images: [] }, 'https://x.co', 'd'), null);
  assert.equal(productTitle('Yamaha F20', 0), 'Yamaha F20', 'başlıkta fiyat yok');
  // Feed, ana sayfa, vitrinler, benzer ürünler, karşılaştırma fiyat ister.
  const MF = await import('../lib/merchant-feed.js');
  assert.match(MF.FEED_WHERE, /price > 0 AND NOT quote_only/);
  assert.equal(MF.feedItem?.({ id: '1', sku: 'A', slug: 'a', name: 'A', price: 0, quote_only: true, images: ['/img/a.jpg'], in_stock: true }, 'https://x.co') ?? null, null);
  const cat = read('lib/catalog.js');
  assert.match(cat, /const RAIL_WHERE = [^\n]*price > 0/);
  assert.match(cat, /WHERE in_stock AND NOT pending AND price > 0 AND price < \$1/, 'ana sayfa havuzu');
  assert.match(cat, /slug = ANY\(\$1\) AND NOT pending AND price > 0/, 'karşılaştırma');
  // Kategori: teklif ürünleri listelenir; fiyat aralığında yok; fiyat sıralamasında en sonda.
  const { categoryWhere } = await import('../lib/catalog.js');
  const w0 = categoryWhere({ fiyat: '0-0', sirala: 'rec', q: '' });
  assert.match(w0.where, /\(price > 0 OR quote_only\)/);
  assert.doesNotMatch(w0.where, /NOT quote_only/);
  assert.match(categoryWhere({ fiyat: '0-10000', sirala: 'rec', q: '' }).where, /NOT quote_only/);
  assert.match(categoryWhere({ fiyat: '0-0', sirala: 'asc', q: '' }).order, /^quote_only, price ASC/);
  assert.match(categoryWhere({ fiyat: '0-0', sirala: 'desc', q: '' }).order, /^quote_only, price DESC/);
  // Paketlenmiş satır teklif bayrağını taşır (kart fiyat göstermez).
  const R = await import('../lib/rows.js');
  assert.equal(R.unpackRows(R.packRows([{ id: '1', price: 0, quote: true }]))[0].quote, true);
  // Kart, ürün sayfası: fiyat yerine teklif metni; sepet, kargo, kargoya veriliş, havale kutusu, yapışkan çubuk yok.
  const vit = read('components/Vitrin.js');
  assert.match(vit, /p\.quote \? \(\s*<div className="pk-price pk-price-quote"><span>\{QUOTE_LABEL\}<\/span>/);
  const page = read('app/urun/[slug]/page.js');
  const qb = page.slice(page.indexOf('{quote ? ('), page.indexOf(') : (\n          <div className="pk-pricebox" id="pk-pricebox">'));
  assert.ok(qb.length > 200);
  for (const banned of ['AddToCart', 'SafePay', 'shipBy', 'kargo', 'Carriers', 'feeText']) assert.ok(!qb.includes(banned), banned);
  assert.match(qb, /<QuoteActions slug=\{p\.slug\} wa=\{quoteWa\} tel=\{seller\.phone \? telHref\(seller\.phone\) : ''\}/);
  assert.match(page, /\{!quote && <StickyBuy/);
  assert.match(page, /\{!quote && <AlertForm/);
  const forms = read('components/ProductForms.js');
  assert.match(forms, /\{wa && \(/, 'WhatsApp numarası yoksa düğme yok');
  assert.match(forms, /\{tel && \(/, 'telefon yoksa düğme yok');
  // KVKK: bu formda onay kutusu zorunlu (Emre'nin kararı; diğer formlarda yok, test/hukuk.test.mjs).
  assert.match(forms.slice(forms.indexOf('export function QuoteActions')), /<input type="checkbox" name="kvkk" required onInvalid=\{kvkkInvalid\} onChange=\{kvkkChange\} \/>/);
  // Sepet: teklif ürünü fiyatsız satır (sipariş açılmaz).
  const { guardLines } = await import('../lib/price-guard.js');
  const [l] = guardLines([{ sku: 'YAMAHA-F20GMHS', price: 0, inStock: true, quote: true }]);
  assert.deepEqual([l.unpriced, l.inStock], [true, false]);
  assert.match(read('lib/shop.js'), /if \(p\.quote_only\) \{\s*line\.quote = true;\s*line\.price = 0;/);
  // Açıklaması yeniden yazılmaz; eşitleme fiyat korumasıyla stok dışı yapmaz.
  assert.match(read('lib/rewrite.js'), /source NOT IN \('kbk', 'replaced', 'teklif'\)/);
  assert.match(read('lib/sync/run.js'), /WHERE in_stock AND price <= 0 AND NOT quote_only/);
});

test('teklif formu: doğrulama, hız sınırı ve kişisel verisiz bildirim', async () => {
  const { validateProductQuote, validQuoteStatus } = await import('../lib/engage-rules.js');
  const ok = { slug: 'yamaha-f20', name: 'Ayşe Yılmaz', phone: '0532 123 45 67', email: '', message: 'Uzun şaft olsun', kvkk: true };
  assert.deepEqual(validateProductQuote(ok).value, { slug: 'yamaha-f20', name: 'Ayşe Yılmaz', phone: '05321234567', email: '', message: 'Uzun şaft olsun' });
  assert.ok(validateProductQuote({ ...ok, phone: '', email: 'A@B.co' }).value.email === 'a@b.co', 'yalnız e-posta yeterli');
  assert.match(validateProductQuote({ ...ok, phone: '', email: '' }).error, /telefon numaranızı ya da e-posta/);
  assert.match(validateProductQuote({ ...ok, phone: '123' }).error, /telefon/);
  assert.match(validateProductQuote({ ...ok, email: 'bozuk' }).error, /e-posta/);
  assert.match(validateProductQuote({ ...ok, name: 'A' }).error, /Adınızı/);
  assert.match(validateProductQuote({ ...ok, slug: 'BOZUK slug' }).error, /Ürün/);
  assert.match(validateProductQuote({ ...ok, kvkk: false }).error, /KVKK/);
  assert.match(validateProductQuote({ ...ok, kvkk: 'on' }).error, /KVKK/, 'yalnız true kabul edilir');
  assert.match(validateProductQuote({ ...ok, message: 'x'.repeat(1001) }).error, /1000/);
  assert.equal(validateProductQuote({ ...ok, name: 'Ali <script>' }).value.name, 'Ali script');
  assert.ok(validQuoteStatus('arandi') && !validQuoteStatus('sil') && !validQuoteStatus('__proto__'));
  // Uç: önce doğrulama, sonra IP başına saatte 5; bal küpü doluysa kayıt yok.
  const route = read('app/api/forms/[action]/route.js');
  assert.match(route, /'urun-teklif': \[5, 3600\]/);
  assert.match(route, /'urun-teklif': validateProductQuote/);
  assert.ok(route.indexOf("body.website") < route.indexOf('const v = VALIDATE[action](body)') && route.indexOf('const v = VALIDATE') < route.indexOf('rateLimit('));
  // Bildirim: kişisel veri yok, panel bağlantısı var.
  const { productQuoteMail } = await import('../lib/engage-mail.js');
  const m = productQuoteMail({ id: 42, created_at: '2026-12-23T10:00:00Z', product_name: 'Yamaha F20GMHS', product_sku: 'F20GMHS', slug: 'yamaha-f20' }, 'https://x.co');
  assert.match(m.subject, /#42 · Yamaha F20GMHS/);
  assert.match(m.text, /https:\/\/x\.co\/admin\/teklifler\?no=42/);
  for (const pii of ['Ayşe', '0532', '@', 'Uzun şaft']) assert.ok(!m.text.includes(pii) && !m.subject.includes(pii), pii);
  const tasks = read('lib/engage-tasks.js');
  const branch = tasks.slice(tasks.indexOf("if (r.kind === 'urun')"), tasks.indexOf('let d = null;'));
  assert.ok(branch.includes('productQuoteMail(r)') && !branch.includes('decrypt') && !branch.includes('replyTo'));
});

test('teklif: yönetici sayfası ve durum ucu korumalı', () => {
  const page = read('app/admin/teklifler/page.js');
  assert.match(page, /const st = await requireAdminPage\(\);/);
  assert.match(page, /robots|ADMIN_META/);
  const api = read('app/api/admin/[action]/route.js');
  const guard = api.indexOf("if (st.state !== 'ok') return fail(401");
  assert.ok(guard > 0 && guard < api.indexOf("action === 'quote-status'"), 'durum ucu oturum denetiminden sonra');
  assert.ok(api.indexOf('sameOrigin(request)') < api.indexOf("action === 'quote-status'"));
  assert.match(api, /AND quote_only', \[v\.value\.id\]/, 'teklif ürününe elle fiyat girilmez');
  assert.match(read('components/AdminNav.js'), /'\/admin\/teklifler', 'Teklif talepleri'/);
  assert.match(read('middleware.js'), /pathname\.startsWith\('\/admin'\)/, 'IP izin listesi /admin altını kapsar');
});

// --- Gerçek veritabanı -------------------------------------------------------------------------------------------------------
const dbUrl = process.env.TEST_DATABASE_URL;
test('teklif: eşitleme + form + fiyat listesi (gerçek PostgreSQL)', { skip: !dbUrl && 'TEST_DATABASE_URL yok' }, async () => {
  const pricesFile = path.join(tmp, 'prices-db.json');
  writeFileSync(pricesFile, '{}');
  const photoDir = mkdtempSync(path.join(tmpdir(), 'teklif-foto-'));
  const env = { TEKLIF_PHOTO_DIR: photoDir, DATABASE_URL: dbUrl, SOLARDEPO: '0', DALLE: '0', SUCA: '0', KBK: '0', MARINTEK: '0', SACAR: '0', BATI_FEED: '', SU_FEED: '', AT_FEED: '', NUTMEC_API: 'https://nutmec.invalid/x', TEKLIF_FILE: FIXTURE.pathname, TEKLIF_PRICES: pricesFile, DATA_KEYS: `t1:${Buffer.alloc(32, 7).toString('base64')}`, INDEX_KEY: Buffer.alloc(32, 9).toString('base64') };
  const saved = Object.fromEntries([...Object.keys(env), 'TEKLIF'].map((k) => [k, process.env[k]]));
  Object.assign(process.env, env);
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u) => {
    throw new Error(`ağ kapalı: ${u}`);
  };
  const { syncAll } = await import('../lib/sync/run.js');
  const { query, many, one, pool } = await import('../lib/db.js');
  const { migrate } = await import('../scripts/migrate.mjs');
  const row = async (sku) => one('SELECT id, slug, price::float AS price, in_stock, quote_only, source, pending, group_slug, subgroup, mpn, brand, rewritten, attrs FROM products WHERE sku = $1', [sku]);
  const CLEAN = "source = 'teklif' OR sku IN ('ZENTRADF2.5S', 'ZENTRAF40FETL')";
  const IC = await import('../lib/image-cache.js');
  const { releaseTeklifPhotos } = await import('../lib/sync/run.js');
  // Fotoğraf sunucuları: suzuki.com.tr 403 (sunucu kimliğini reddeder; kimlik değiştirilmez), diğerleri küçük bir PNG döner.
  // Parsun: 300 × 200 (küçük), Honda: 800 × 600 ama 5 KB (sıkıştırılmış / düşük kalite), diğerleri 800 × 600, 20 KB.
  const imgFor = (u) => (/parsun/.test(u) ? png(300, 200, 20_000) : /hondamarine/.test(u) ? png(800, 600, 5_000) : png(800, 600, 20_000));
  IC.setImageFetch(async (u) => (/suzuki\.com\.tr/.test(String(u)) ? new Response('yasak', { status: 403 }) : new Response(imgFor(String(u)), { status: 200, headers: { 'content-type': 'image/png' } })));
  try {
    await migrate();
    await query(`DELETE FROM quote_requests WHERE kind = 'urun'`);
    await query(`DELETE FROM products WHERE ${CLEAN}`);
    await query("DELETE FROM image_cache WHERE url ~ '^https://www\\.(yamaha-motor|hondamarine|suzuki|tohatsu|parsun)\\.com\\.tr/'");
    process.env.TEKLIF = '0';
    await syncAll(() => {}); // kategoriler
    delete process.env.TEKLIF;
    // Başka kaynakta aynı model (Atalar, önekli kod): teklif ürünü eklenmez.
    await query(`INSERT INTO products (sku, slug, source, name, brand, group_slug, price, in_stock) VALUES ('ZENTRADF2.5S', 'suzuki-df25-test', 'at', 'Suzuki DF2.5 Motor', 'Suzuki', 'deniz-motoru', 30000, true)`);
    const log = [];
    const stats = await syncAll((m) => log.push(m));
    assert.ok(log.some((l) => /^teklif: katalogda 8 model; 7 ürün işleniyor \(7 fiyat teklifiyle, 0 fiyat listesinden fiyatlı\); başka kaynakta aynı model olduğu için eklenmeyen 1: SUZUKI-DF2\.5S = at ZENTRADF2\.5S/.test(l)), log.join('\n'));
    assert.ok(log.some((l) => /^teklif: kullanılabilir fotoğrafı olmadığı için gizli bekleyen 7 ürün/.test(l)), log.join('\n'));
    assert.equal(stats.teklif.conflicts.length, 1);
    assert.equal(stats.teklif.photoWaiting, 7);
    assert.equal(await row('SUZUKI-DF2.5S'), null);
    let y = await row('YAMAHA-F20GMHS');
    assert.deepEqual([y.source, y.price, y.in_stock, y.quote_only, y.pending, y.group_slug, y.subgroup, y.mpn, y.brand, y.rewritten], ['teklif', 0, true, true, true, 'deniz-motoru', 'benzinli', 'F20GMHS', 'Yamaha', false], 'fotoğraf inene kadar gizli');
    assert.equal(y.slug, 'yamaha-f20gmhs-20-hp-4-zamanli-distan-takma-motor-kisa-saft-ipli-mars', 'adres addan, kod tekrar etmez');
    assert.ok(!y.slug.includes('--'));
    // Fotoğraf turu (scripts/sync.mjs: applyRemovedProducts → warmImages → releaseTeklifPhotos): inen ürünler açılır; 403 veren Suzuki
    // gizli kalır; data/removed.json'daki teklif ürünü fotoğrafı inse de açılmaz.
    const RM = await import('../lib/removed.js');
    const removedFile = new URL('../data/removed.json', import.meta.url);
    const removedBefore = readFileSync(removedFile, 'utf8');
    writeFileSync(removedFile, JSON.stringify({ ...JSON.parse(removedBefore), 'TOHATSU-MFS5DS': 'test: kaldırıldı' }, null, 2));
    try {
      await RM.applyRemovedProducts();
      await IC.warmImages({ delayMs: 0 });
      const g = await releaseTeklifPhotos();
      assert.deepEqual([g.shown, g.waiting, g.lowQuality.sort()], [3, 3, ['HONDA-BF2.3', 'PARSUN-T2.6CBMS']], JSON.stringify(g));
      assert.equal((await row('PARSUN-T2.6CBMS')).pending, true, 'düşük kaliteli fotoğraf ürünü açmaz');
      assert.equal((await one("SELECT meta->>'lowQuality' AS l FROM products WHERE sku = 'HONDA-BF2.3'")).l, 'true');
      assert.deepEqual(await one("SELECT width, height FROM image_cache WHERE url LIKE '%t26.jpg'"), { width: 300, height: 200 }, 'boyut saklanır');
      assert.equal((await row('TOHATSU-MFS5DS')).pending, true, 'kaldırılan teklif ürünü fotoğraf kapısıyla açılmaz');
      assert.ok(await one("SELECT 1 FROM image_cache WHERE url LIKE '%mfs5d%' AND fetched_at IS NOT NULL"), 'fotoğrafı inmiş olsa da');
    } finally {
      writeFileSync(removedFile, removedBefore);
    }
    assert.equal((await releaseTeklifPhotos()).shown, 1, 'listeden çıkınca bir sonraki kapı turunda açılır');
    assert.equal((await row('SUZUKI-DF9.9BS')).pending, true);
    y = await row('YAMAHA-F20GMHS');
    assert.equal(y.pending, false);
    assert.equal((await one('SELECT thumb FROM products WHERE id = $1', [y.id])).thumb.startsWith('/img/'), true);
    const meta = (await one("SELECT meta FROM products WHERE sku = 'YAMAHA-F2.5BMHS'")).meta;
    assert.deepEqual([meta.representativeImage, meta.seoTitle, meta.images.length], [true, 'Yamaha F2.5BMHS Fiyatı ve Özellikleri', 1]);
    // İkinci tur: hiçbir şey değişmez, fiyat koruması stok dışı yapmaz.
    await syncAll(() => {});
    assert.equal((await row('YAMAHA-F20GMHS')).in_stock, true);

    // Görünürlük: kategori ve arama evet; fiyat aralığı, ana sayfa, vitrin, feed hayır.
    const C = await import('../lib/catalog.js');
    const cp = await C.categoryPage('deniz-motoru', null, 1, { fiyat: '0-0', sirala: 'asc', q: '' });
    const qrows = cp.rows.filter((r) => r.quote);
    assert.equal(qrows.length, 4, 'fotoğrafı inmemiş Suzuki ile düşük kaliteli Honda ve Parsun gizli');
    assert.equal(qrows.find((r) => r.sku === 'YAMAHA-F20GMHS').codeShown, 'Yamaha F20GMHS');
    assert.equal(cp.hasQuote, true, 'sayılar "satışta" yazılır');
    assert.ok(cp.rows.findIndex((r) => r.quote) > cp.rows.findLastIndex((r) => !r.quote), 'fiyata göre sıralamada en sonda');
    assert.ok(cp.subs.some((s) => s.slug === 'benzinli'));
    const band = await C.categoryPage('deniz-motoru', null, 1, { fiyat: '0-10000', sirala: 'rec', q: '' });
    assert.ok(!band.rows.some((r) => r.quote));
    assert.ok(!(await C.homeProducts()).some((r) => r.quote));
    for (const sql of [C.RAIL_SQL.fresh]) assert.ok(!(await many(sql, [500, 200000, ['x']])).some((r) => r.quote_only));
    const MF = await import('../lib/merchant-feed.js');
    assert.equal((await many(`SELECT 1 FROM products WHERE source = 'teklif' AND ${MF.FEED_WHERE}`)).length, 0);
    const { searchPage } = await import('../lib/search.js');
    const sp = await searchPage('F20GMHS');
    assert.ok(sp.rows.some((r) => r.sku === 'YAMAHA-F20GMHS' && r.quote), JSON.stringify(sp.rows));
    assert.equal((await searchPage('F20GMHS', { fiyat: '0-10000' })).total, 0);
    // Sepet: fiyatsız satır, sipariş açılmaz.
    const SHOP = await import('../lib/shop.js');
    const q = await SHOP.quote([{ sku: 'YAMAHA-F20GMHS', qty: 1 }]);
    assert.deepEqual([q.lines[0].unpriced, q.lines[0].quote, q.lines[0].inStock, q.total, q.shipping], [true, true, false, 0, 0]);
    assert.match((await SHOP.createOrder({ items: [{ sku: 'YAMAHA-F20GMHS', qty: 1 }], customer: {}, expectedTotal: 0 })).error, /fiyatı belirlenmemiş/);
    // Elle fiyat girilemez (tetikleyici siler), elle gizle/göster stok bozmaz.
    await query('UPDATE products SET admin_price = 5000, admin_hidden = false WHERE id = $1', [y.id]);
    const ya = await one('SELECT admin_price, price::float AS price, in_stock FROM products WHERE id = $1', [y.id]);
    assert.deepEqual([ya.admin_price, ya.price, ya.in_stock], [null, 0, true]);

    // Teklif formu: şifreli kayıt, panelde çözülür, durum güncellenir.
    const E = await import('../lib/engage.js');
    const { validateProductQuote } = await import('../lib/engage-rules.js');
    const v = validateProductQuote({ slug: y.slug, name: 'Ayşe Yılmaz', phone: '0532 123 45 67', email: 'ayse@example.com', message: 'Uzun şaft', kvkk: true });
    const made = await E.createProductQuote(v.value);
    assert.ok(made.ok);
    const raw = await one('SELECT * FROM quote_requests WHERE id = $1', [made.id]);
    assert.deepEqual([raw.kind, raw.product_sku, raw.status, raw.quantity], ['urun', 'Yamaha F20GMHS', 'yeni', 1]);
    assert.ok(raw.consent_at, 'KVKK onay zamanı saklanır');
    for (const pii of ['Ayşe', '05321234567', 'ayse@example.com', 'Uzun şaft']) assert.ok(!JSON.stringify(raw).includes(pii), `düz metin yok: ${pii}`);
    const list = await E.adminQuotes({ status: 'yeni' });
    const mine = list.find((r) => r.id === made.id);
    assert.deepEqual(mine.data, { name: 'Ayşe Yılmaz', phone: '05321234567', email: 'ayse@example.com', note: 'Uzun şaft' });
    assert.equal(mine.slug, y.slug);
    assert.equal((await E.setQuoteStatus(made.id, 'arandi')).status, 'arandi');
    assert.ok(!(await E.adminQuotes({ status: 'yeni' })).some((r) => r.id === made.id));
    assert.ok((await E.quoteCounts()).arandi >= 1);
    // Fiyatlı ürüne teklif formu açılmaz.
    assert.match((await E.createProductQuote({ ...v.value, slug: 'suzuki-df25-test' })).error, /sepete/);
    // Hız sınırı (uçtaki anahtar ve sınırla): 6. istek reddedilir.
    const { rateLimit } = await import('../lib/security.js');
    const key = `form-urun-teklif:test-${Date.now()}`;
    const res = [];
    for (let i = 0; i < 6; i++) res.push(await rateLimit(key, 5, 3600));
    assert.deepEqual(res, [true, true, true, true, true, false]);

    // Fiyat listesi: F20GML (varyant) fiyatı → normal ürün; listede olup katalogda olmayan kod raporlanır.
    writeFileSync(pricesFile, JSON.stringify({ F20GML: '150.000,00', YENI99: 1000 }));
    const l2 = [];
    const s2 = await syncAll((m) => l2.push(m));
    const yp = await row('YAMAHA-F20GMHS');
    assert.deepEqual([yp.price, yp.quote_only, yp.in_stock], [150000, false, true]);
    assert.deepEqual(s2.teklif.unknownPrices, ['YENI99']);
    assert.ok(l2.some((l) => /fiyat listesinde olup katalogda olmayan 1 kod: YENI99/.test(l)), l2.join('\n'));
    assert.equal((await many(`SELECT 1 FROM products WHERE id = $1 AND ${MF.FEED_WHERE}`, [y.id])).length, 1, 'fiyatlı ürün feed\'e girer');
    const q2 = await SHOP.quote([{ sku: 'YAMAHA-F20GMHS', qty: 1 }]);
    assert.deepEqual([q2.lines[0].unpriced, q2.lines[0].inStock, q2.total], [undefined, true, 150000]);
    // Fiyat listeden çıkınca yeniden teklife döner.
    writeFileSync(pricesFile, '{}');
    await syncAll(() => {});
    const yq = await row('YAMAHA-F20GMHS');
    assert.deepEqual([yq.price, yq.quote_only, yq.in_stock], [0, true, true]);
    // Sahibin fotoğrafı (public/teklif-foto/<SKU>/): Suzuki hemen açılır, ilk fotoğraf sahibinki.
    mkdirSync(path.join(photoDir, 'SUZUKI-DF9.9BS'));
    writeFileSync(path.join(photoDir, 'SUZUKI-DF9.9BS', '1.webp'), 'x');
    const l3 = [];
    const s3 = await syncAll((m) => l3.push(m));
    const sz = await one("SELECT pending, thumb, images FROM products WHERE sku = 'SUZUKI-DF9.9BS'");
    assert.deepEqual([sz.pending, sz.thumb, s3.teklif.ownPhotos, s3.teklif.photoWaiting], [false, '/teklif-foto/SUZUKI-DF9.9BS/1.webp', 1, 2], l3.join('\n'));
    // Sitede teklif ürünü olan motor sonradan başka kaynakta da listelenirse teklif ürünü kalır, raporlanır.
    await query(`INSERT INTO products (sku, slug, source, name, brand, group_slug, price, in_stock) VALUES ('ZENTRAF40FETL', 'yamaha-f40-test', 'at', 'Yamaha F40FETL Motor', 'Yamaha', 'deniz-motoru', 400000, true)`);
    const s4 = await syncAll(() => {});
    assert.deepEqual(s4.teklif.alsoElsewhere.map((x) => [x.teklif, x.sku]), [['YAMAHA-F40FETL', 'ZENTRAF40FETL']]);
    assert.equal((await row('YAMAHA-F40FETL')).in_stock, true);
    // Katalogdan çıkan model satıştan kalkar (silinmez).
    const smaller = writeTmp('small.json', fx().filter((r) => r.code !== 'BF2.3'));
    process.env.TEKLIF_FILE = smaller;
    await syncAll(() => {});
    assert.equal((await row('HONDA-BF2.3')).in_stock, false);
  } finally {
    globalThis.fetch = realFetch;
    IC.setImageFetch(null);
    await query("DELETE FROM image_cache WHERE url ~ '^https://www\\.(yamaha-motor|hondamarine|suzuki|tohatsu|parsun)\\.com\\.tr/'").catch(() => {});
    await query(`DELETE FROM quote_requests WHERE kind = 'urun'`).catch(() => {});
    await query(`DELETE FROM products WHERE ${CLEAN}`).catch(() => {});
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await pool().end();
  }
});

test('Vitrin: liste hesabı arama durumu q değişkenini gölgelemez (ana sayfa çökmesi)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../components/Vitrin.js', import.meta.url), 'utf8');
  const memo = src.slice(src.indexOf('const list = useMemo'), src.indexOf('}, [rows, cat, band, q, sort, server]);'));
  assert.ok(memo.length > 100, 'liste hesabı bulundu');
  assert.doesNotMatch(memo, /\b(const|let|var)\s+q\s*=/, 'useMemo içinde q yeniden tanımlanmaz');
});
