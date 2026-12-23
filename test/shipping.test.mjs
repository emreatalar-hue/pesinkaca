// Kargo kuralı: satır başı kargo + otomotiv parçalarında "sepete tek kargo" (Emre'nin kararı, 2026-12-14).
// Saf modüller; veritabanı gerekmez.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const S = await import('../lib/shipping.js');
const { shippingFor, shippingConfig, isAutoPart, isAutoShippingExtra, unitShippingFee, priceNote, shippingSplit, autoRuleSentence, AUTO_SHIP_LABEL, lineShipLabel, AUTO_SOURCES } = S;
const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

const kbk = (sku, price, qty = 1, o = {}) => ({ sku, price, qty, source: 'kbk', ...o });
const other = (sku, price, qty = 1, o = {}) => ({ sku, price, qty, source: 'kadmec', ...o });

test('otomotiv parçası tanımı: source kbk (alt kategori tek başına yetmez)', () => {
  assert.deepEqual([...AUTO_SOURCES], ['kbk']);
  assert.equal(isAutoPart({ source: 'kbk' }), true);
  assert.equal(isAutoPart({ auto: true }), true, 'sunucunun işaretlediği satır / kart');
  assert.equal(isAutoPart({ source: 'kadmec' }), false);
  assert.equal(isAutoPart({ group_slug: 'otomotiv-yedek-parca', subgroup: 'ford-transit' }), false, 'kategori elle değiştirilebilir; kargo kuralı kaynağa bakar');
  assert.equal(isAutoPart({ auto: 'true' }), false);
  assert.equal(isAutoPart(null), false);
});

test('yalnız otomotiv parçaları: eşik altı tek 300 TL, eşik ve üzeri ücretsiz, adet toplama girer', () => {
  // 400 + 300 × 2 = 1.000 TL → bir kez 300 TL (satır başına değil).
  let s = shippingFor([kbk('K1', 400), kbk('K2', 300, 2)]);
  assert.equal(s.total, 300);
  assert.equal(s.count, 1);
  assert.deepEqual(s.lines, [{ sku: 'K1', fee: 0, auto: true }, { sku: 'K2', fee: 0, auto: true }]);
  assert.deepEqual(s.auto, { lines: 2, subtotal: 1000, fee: 300, remaining: 500 });
  // Tek ürün, adet eşiği geçirir: 800 × 2 = 1.600 → ücretsiz.
  s = shippingFor([kbk('K1', 800, 2)]);
  assert.equal(s.total, 0);
  assert.deepEqual(s.auto, { lines: 1, subtotal: 1600, fee: 0, remaining: 0 });
  // Tam eşik (1.500) ücretsizdir; 1.499,99 değildir.
  assert.equal(shippingFor([kbk('K1', 500, 3)]).total, 0);
  assert.equal(shippingFor([kbk('K1', 1000), kbk('K2', 499.99)]).total, 300);
  assert.equal(shippingFor([kbk('K1', 1000), kbk('K2', 499.99)]).auto.remaining, 0.01);
  // Birim fiyatı eşik üstü tek otomotiv parçası: ücretsiz.
  assert.equal(shippingFor([kbk('K1', 2500)]).total, 0);
  // Çok sayıda ucuz otomotiv parçası: yine tek ücret.
  assert.equal(shippingFor(Array.from({ length: 6 }, (_, i) => kbk(`K${i}`, 100))).total, 300);
});

test('karışık sepet: otomotiv grubu tek ücret + diğer satırlar satır başı kural', () => {
  const lines = [
    kbk('K1', 400),
    other('A', 250, 3), // ucuz: 300 (adet çoğaltmaz)
    other('B', 1499.9), // ucuz: 300
    other('C', 1500, 2), // eşik: ücretsiz
    kbk('K2', 600),
  ];
  const s = shippingFor(lines);
  assert.equal(s.total, 900, 'otomotiv 1.000 TL → 300 bir kez; A ve B 2 × 300');
  assert.equal(s.count, 3);
  assert.deepEqual(s.lines, [
    { sku: 'K1', fee: 0, auto: true },
    { sku: 'A', fee: 300 },
    { sku: 'B', fee: 300 },
    { sku: 'C', fee: 0 },
    { sku: 'K2', fee: 0, auto: true },
  ]);
  assert.equal(s.auto.fee, 300);
  // Otomotiv toplamı eşiği geçince yalnız satır başı ücretler kalır; otomotiv dışı pahalı ürün otomotiv toplamına girmez.
  assert.equal(shippingFor([kbk('K1', 900), kbk('K2', 300, 2), other('A', 250)]).total, 300);
  assert.equal(shippingFor([kbk('K1', 400), other('M', 25000)]).total, 300, 'motor otomotiv eşiğini doldurmaz');
  // Otomotiv dışı ürünler eskisi gibi (otomotiv satırı yoksa auto boş).
  const old = shippingFor([other('A', 250, 3), other('B', 1499.9), other('C', 1500, 2), other('D', 900, 1, { inStock: false })]);
  assert.equal(old.total, 600);
  assert.deepEqual(old.auto, { lines: 0, subtotal: 0, fee: 0, remaining: 0 });
  // auto bayrağıyla (sepet yanıtı / kayıtlı satır) aynı sonuç.
  assert.equal(shippingFor([{ sku: 'K1', price: 400, qty: 1, auto: true }, { sku: 'A', price: 250, qty: 1 }]).total, 600);
});

test('stokta olmayan / fiyatsız otomotiv satırı hesaba girmez', () => {
  assert.equal(shippingFor([kbk('K1', 400, 1, { inStock: false })]).total, 0);
  assert.equal(shippingFor([kbk('K1', 0)]).total, 0, 'fiyatsız satır grubu oluşturmaz');
  assert.equal(shippingFor([kbk('K1', 400, 1, { inStock: false }), kbk('K2', 1200)]).total, 300, 'stok dışı satır toplama girmez');
  assert.equal(shippingFor([kbk('K1', 400, 0)]).total, 300, 'geçersiz adet 1 sayılır');
});

test('ortam: KARGO_UCRETI_OTOMOTIV (varsayılan KARGO_UCRETI), KARGO_ESIK ortak', () => {
  assert.equal(shippingConfig({}).autoFee, 300);
  assert.deepEqual(shippingConfig({ KARGO_UCRETI: '250' }), { threshold: 1500, fee: 250, autoFee: 250 });
  assert.deepEqual(shippingConfig({ KARGO_UCRETI_OTOMOTIV: '199,90' }), { threshold: 1500, fee: 300, autoFee: 199.9 });
  assert.deepEqual(shippingConfig({ KARGO_UCRETI: '250', KARGO_UCRETI_OTOMOTIV: 'yok' }), { threshold: 1500, fee: 250, autoFee: 250 }, 'geçersiz: satır başı ücret');
  const cfg = shippingConfig({ KARGO_ESIK: '2.000', KARGO_UCRETI_OTOMOTIV: '150' });
  assert.equal(shippingFor([kbk('K1', 1600), other('A', 1600)], cfg).total, 450, 'eşik 2.000: otomotiv 150 + satır 300');
  const free = shippingConfig({ KARGO_UCRETI_OTOMOTIV: '0' });
  assert.equal(shippingFor([kbk('K1', 400), other('A', 400)], free).total, 300, 'otomotiv ücreti 0: yalnız satır başı');
  // Eski biçimli ayar (autoFee yok): satır başı ücret kullanılır.
  assert.equal(shippingFor([kbk('K1', 400)], { threshold: 1500, fee: 300 }).total, 300);
});

test('tek ürün ücreti, kart/ürün notu ve metinler', () => {
  assert.equal(isAutoShippingExtra(1499.99), true);
  assert.equal(isAutoShippingExtra(1500), false);
  assert.equal(isAutoShippingExtra(0), false);
  assert.equal(unitShippingFee(400, true), 300);
  assert.equal(unitShippingFee(400, true, shippingConfig({ KARGO_UCRETI_OTOMOTIV: '150' })), 150);
  assert.equal(unitShippingFee(2000, true), 0);
  assert.equal(unitShippingFee(400, false), 300);
  assert.equal(priceNote(400, { auto: true }), 'KDV dahil · Sepete tek kargo: 1.500 TL altı otomotiv siparişine bir kez +300 TL');
  assert.equal(priceNote(2000, { auto: true }), 'kargo ve KDV dahil');
  assert.equal(priceNote(999), 'KDV dahil, kargo hariç (+300 TL kargo)', 'otomotiv dışı not değişmez');
  assert.equal(AUTO_SHIP_LABEL, 'Otomotiv parçaları kargosu (tek seferlik)');
  assert.equal(lineShipLabel(), 'Kargo (1.500 TL altındaki her ürün için 300 TL)');
  assert.match(autoRuleSentence(), /^Otomotiv yedek parçalarında sepete tek kargo uygulanır: .*1\.500 TL ve üzerindeyse kargo ücretsizdir, altındaysa .*yalnız bir kez 300 TL kargo/);
});

test('kayıtlı siparişin kargo dökümü (sipariş sayfası, e-posta)', () => {
  const items = [
    { sku: 'K1', unit_price: '400.00', quantity: 2, source: 'kbk' },
    { sku: 'A', unit_price: '250.00', quantity: 1, source: 'kadmec' },
  ];
  assert.deepEqual(shippingSplit(items, '600.00'), { lineFees: 300, autoFee: 300, autoLines: 1 });
  assert.equal(shippingSplit(items, 900), null, 'kayıtlı tutar kuralla uyuşmazsa döküm verilmez');
  assert.deepEqual(shippingSplit([{ sku: 'K1', price: 400, qty: 1, auto: true }], 300), { lineFees: 0, autoFee: 300, autoLines: 1 });
  // Ürün silinmiş (source yok) eski satır: satır başı kurala göre ayrıştırılır.
  assert.deepEqual(shippingSplit([{ sku: 'P', unit_price: 1200, quantity: 2 }], 300), { lineFees: 300, autoFee: 0, autoLines: 0 });
});

test('sözleşme metinleri: otomotiv tek kargo satırı ve kural cümlesi', async () => {
  const { orderDocs, preInfoHtml, contractHtml } = await import('../lib/legal-docs.js');
  const seller = { title: 'Satıcı Ltd', address: 'İzmir', phone: '1', email: 'a@b.c' };
  const order = {
    customer: { name: 'A' },
    lines: [
      { name: 'KBK Keçe', sku: 'KBK-1', price: 400, qty: 2, shippingFee: 0, auto: true },
      { name: 'Pompa', sku: 'P-1', price: 250, qty: 1, shippingFee: 300 },
    ],
    subtotal: 1050,
    discount: 0,
    shipping: 600,
    shippingAuto: 300,
    total: 1650,
  };
  const d = orderDocs({ seller, payDays: 3, order });
  for (const html of [d.preInfo, d.contract]) {
    assert.match(html, /Otomotiv parçaları kargosu \(tek seferlik\)<\/td><td align="right">300 TL/);
    assert.match(html, /Kargo \(1\.500 TL altındaki her ürün için 300 TL\)<\/td><td align="right">300 TL/);
    assert.match(html, /KBK Keçe <small>\(Kod: KBK-1\)<\/small> <small>\(otomotiv parçası, sepete tek kargo\)<\/small>/);
    assert.match(html, /Otomotiv yedek parçalarında sepete tek kargo uygulanır/);
  }
  // Yalnız otomotiv, ücretsiz: tek "Kargo / Ücretsiz" satırı, otomotiv notu yok.
  const free = orderDocs({ seller, payDays: 3, order: { ...order, lines: [{ ...order.lines[0], qty: 4 }], subtotal: 1600, shipping: 0, shippingAuto: 0, total: 1600 } });
  assert.match(free.preInfo, /<td colspan="3" align="right">Kargo<\/td><td align="right">Ücretsiz/);
  assert.doesNotMatch(free.preInfo, /otomotiv parçası, sepete tek kargo/);
  // Otomotivsiz sipariş: tablo eski satır adını korur.
  const plain = orderDocs({ seller, payDays: 3, order: { ...order, lines: [order.lines[1]], subtotal: 250, shipping: 300, shippingAuto: 0, total: 550 } });
  assert.match(plain.preInfo, /Kargo \(1\.500 TL altındaki her ürün için 300 TL\)<\/td><td align="right">300 TL/);
  assert.doesNotMatch(plain.preInfo, /tek seferlik/);
  // Genel sayfalar da kuralı anlatır.
  assert.match(preInfoHtml({ seller, payDays: 3 }), /otomotiv yedek parçaları hariç.*Otomotiv yedek parçalarında sepete tek kargo uygulanır/s);
  assert.match(contractHtml({ seller, payDays: 3 }), /otomotiv yedek parçaları hariç.*Otomotiv yedek parçalarında sepete tek kargo uygulanır/s);
});

test('müşteri e-postası: otomotiv tek kargo ayrı satır', async () => {
  const { buildCustomerMail } = await import('../lib/customer-mail.js');
  const o = { id: 'x', order_no: 'PK-261214-00001', status: 'odeme-bekleniyor', total: '1650.00', subtotal: '1050.00', discount: '0', shipping: '600.00', created_at: '2026-12-14T09:00:00Z' };
  const items = [
    { sku: 'KBK-1', name: 'KBK Keçe', unit_price: '400.00', quantity: 2, source: 'kbk' },
    { sku: 'P-1', name: 'Pompa', unit_price: '250.00', quantity: 1, source: 'kadmec' },
  ];
  const m = buildCustomerMail('onay', { o, c: { name: 'A', email: 'a@b.c' }, items, key: 'k'.repeat(32), base: 'https://pesinkaca.com', bank: { accounts: [], missing: true }, seller: {}, payDays: 3 });
  assert.match(m.text, /Kargo \(1\.500 TL altındaki her ürün için 300 TL\): 300 TL/);
  assert.match(m.text, /Otomotiv parçaları kargosu \(tek seferlik\): 300 TL/);
  // Kayıtlı tutar uyuşmazsa tek "Kargo" satırı.
  const odd = buildCustomerMail('onay', { o: { ...o, shipping: '450.00', total: '1500.00' }, c: { name: 'A', email: 'a@b.c' }, items, key: null, base: 'https://pesinkaca.com', bank: { accounts: [], missing: true }, seller: {}, payDays: 3 });
  assert.match(odd.text, /\nKargo: 450 TL/);
});

test('Merchant feed ve JSON-LD: otomotiv parçasının tek başına kargo ücreti', async () => {
  const F = await import('../lib/merchant-feed.js');
  const { productJsonLd } = await import('../lib/seo.js');
  const p = { id: '1', sku: 'KBK-1', slug: 'kbk-kece-kbk-1', name: 'KBK Keçe', brand: 'KBK', group_slug: 'otomotiv-yedek-parca', subgroup: 'ford-transit', description_html: '<p>Keçe</p>', short_html: '', images: ['/kbk/1.webp'], thumb: '/kbk/1.webp', price: '400', in_stock: true, attrs: {}, source: 'kbk' };
  assert.equal(F.feedItem(p, 'https://pesinkaca.com', { threshold: 1500, fee: 300 }).shipping, '300.00 TRY');
  assert.equal(F.feedItem(p, 'https://pesinkaca.com', { threshold: 1500, fee: 300, autoFee: 150 }).shipping, '150.00 TRY');
  assert.equal(F.feedItem({ ...p, price: '1800' }, 'https://pesinkaca.com', { threshold: 1500, fee: 300 }).shipping, '0.00 TRY');
  assert.match(F.FEED_COLS, /\bsource\b/);
  assert.equal(productJsonLd(p, 'https://pesinkaca.com', '').offers.shippingDetails.shippingRate.value, 300);
  assert.equal(productJsonLd({ ...p, price: '1800' }, 'https://pesinkaca.com', '').offers.shippingDetails.shippingRate.value, 0);
});

test('kaynak kontrolleri: sunucu hesabı, sepet, ürün sayfası, kartlar aynı kuralı kullanır', () => {
  const shop = read('lib/shop.js');
  assert.match(shop, /cols: 'p\.slug, p\.name, p\.price, p\.in_stock, p\.thumb, p\.source(?:, p\.quote_only)?'/, 'quote kaynağı okur (eski kodlar lib/sku-alias.js ile çözülür)');
  assert.match(shop, /auto: isAutoPart\(p\)/);
  assert.match(shop, /shippingAuto: ship\.auto/);
  assert.match(read('app/api/shop/[action]/route.js'), /shippingAuto: q\.shippingAuto/);
  assert.match(read('components/Cart.js'), /AUTO_SHIP_LABEL/);
  assert.match(read('app/urun/[slug]/page.js'), /isAutoShippingExtra\(price\)/);
  assert.match(read('components/Vitrin.js'), /priceNote\(p\.price, \{ auto: p\.auto === true \}\)/);
  assert.match(read('lib/catalog.js'), /price_label, source(?:, quote_only)?'/);
  assert.match(read('lib/search.js'), /price_label, source(?:, quote_only)? FROM products/);
  assert.match(read('lib/customer-mail-tasks.js'), /p\.source FROM order_items i LEFT JOIN products p/);
  assert.match(read('next.config.mjs'), /KARGO_UCRETI_OTOMOTIV/);
});
