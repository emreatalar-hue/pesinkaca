// SEO ve fiyat koruması testleri (veritabanı ve dış paket gerektirmez): node --test test/seo.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('fiyat koruması: 0 / negatif / boş fiyat satılmaz', async () => {
  const { isPriced, guardPrice, guardLines, UNPRICED_ERROR } = await import('../lib/price-guard.js');
  for (const v of [0, '0', '0.00', -5, null, undefined, '', 'abc', NaN, Infinity]) assert.equal(isPriced(v), false, String(v));
  for (const v of [0.01, 1, '1500.00', 249990]) assert.equal(isPriced(v), true, String(v));

  const zero = { price: 0, inStock: true };
  assert.equal(guardPrice(zero), true);
  assert.deepEqual(zero, { price: 0, inStock: false });
  const nul = { price: null, inStock: true };
  assert.equal(guardPrice(nul), true);
  assert.equal(nul.price, 0, 'fiyat sütunu boş olamaz: 0 yazılır');
  assert.equal(nul.inStock, false);
  const neg = { price: -10, inStock: true };
  guardPrice(neg);
  assert.deepEqual(neg, { price: 0, inStock: false });
  const ok = { price: '1250.50', inStock: true };
  assert.equal(guardPrice(ok), false);
  assert.deepEqual(ok, { price: 1250.5, inStock: true }, 'fiyatlı ürünün stoğu değişmez');
  const outOk = { price: 99, inStock: false };
  guardPrice(outOk);
  assert.equal(outOk.inStock, false, 'stokta olmayan fiyatlı ürün stokta yapılmaz');

  const lines = guardLines([{ sku: 'A', price: 0, inStock: true }, { sku: 'B', price: 500, inStock: true }]);
  assert.equal(lines[0].unpriced, true);
  assert.equal(lines[0].inStock, false, 'fiyatsız satır ara toplama ve kargoya girmez');
  assert.equal(lines[1].unpriced, undefined);
  assert.equal(lines[1].inStock, true);
  assert.match(UNPRICED_ERROR, /fiyatı belirlenmemiş/);
});

test('fiyat koruması: sipariş, eşitleme ve listeler koda bağlı', () => {
  const shop = read('lib/shop.js');
  assert.match(shop, /guardLines\(lines\)/, 'quote fiyatsız satırları işaretler');
  assert.match(shop, /l\.unpriced\)\) return \{ error: UNPRICED_ERROR/, 'createOrder fiyatsız satırı reddeder');
  const run = read('lib/sync/run.js');
  assert.match(run, /if \(guardPrice\(it\)\)/, 'upsert fiyat korumasını uygular');
  assert.match(run, /UPDATE products SET in_stock=false, updated_at=now\(\) WHERE in_stock AND price <= 0/, 'eşitleme sonunda son koruma');
  assert.match(run, /if \(!\(Number\(o\.price\) > 0\)\) continue;/, 'solardepo/dalle 0 fiyat yazmaz');
  const cat = read('lib/catalog.js');
  assert.match(cat, /AND in_stock AND NOT pending AND \(price > 0 OR \(\$5::boolean AND quote_only\)\) ORDER BY \(subgroup/, 'benzer ürünlerde 0 TL yok (teklif ürünleri yalnız teklif ürünü sayfasında, fiyatsız kartla)');
  assert.match(cat, /slug = ANY\(\$1\) AND NOT pending AND price > 0/, 'karşılaştırmada 0 TL yok');
  assert.match(cat, /LISTED_SQL\(\), 'NOT pending'/, 'kategori listesi');
  assert.match(read('lib/search.js'), /WHERE \(price > 0 OR quote_only\) AND NOT pending/, 'arama');
  const page = read('app/urun/[slug]/page.js');
  assert.match(page, /fiyat bilgisi için bize ulaşın/);
  assert.match(page, /inStock=\{p\.in_stock && priced\}/);
});

test('teslim süresi ayarı: varsayılan 1–3 iş günü, ortamdan değiştirilebilir', async () => {
  const { deliveryConfig, parseDayRange, handlingText, HANDLING_DAYS, TRANSIT_DAYS, DEFAULT_HANDLING_DAYS } = await import('../lib/shipping.js');
  assert.deepEqual(HANDLING_DAYS, { min: 1, max: 3 });
  assert.deepEqual(TRANSIT_DAYS, { min: 1, max: 3 });
  assert.deepEqual(deliveryConfig({}), { handling: { min: 1, max: 3 }, transit: { min: 1, max: 3 } });
  assert.deepEqual(deliveryConfig({ KARGOYA_VERILIS_MIN: '2', KARGOYA_VERILIS_MAX: '2', TESLIMAT_GUN: '1–4' }), { handling: { min: 2, max: 2 }, transit: { min: 1, max: 4 } });
  for (const bad of ['3-1', 'abc', '-1', '1-99', '']) assert.deepEqual(parseDayRange(bad, DEFAULT_HANDLING_DAYS), { min: 1, max: 3 }, bad);
  assert.equal(handlingText(), '1–3 iş günü');
  assert.equal(handlingText({ min: 2, max: 2 }), '2 iş günü');
});

test('ürün başlığı: 60 karakteri aşarsa site eki atılır', async () => {
  const { productTitle, TITLE_SUFFIX } = await import('../lib/seo.js');
  assert.equal(productTitle('Sublue Mix', 12999), 'Sublue Mix fiyatı: 12.999 TL');
  assert.equal(('Sublue Mix fiyatı: 12.999 TL' + TITLE_SUFFIX).length <= 60, true);
  const long = 'Husqvarna 135R Benzinli Tırpan Profesyonel Seri Uzun Model';
  assert.deepEqual(productTitle(long, 21500.5), { absolute: `${long} fiyatı: 21.500,50 TL` });
  assert.equal(productTitle('Ürün X', 0), 'Ürün X', 'fiyatsız üründe "0 TL" yazılmaz');
  assert.doesNotMatch(JSON.stringify(productTitle(long, 0)), /0 TL/);
});

test('ürün JSON-LD: durum, kargo süresi, iade politikası; 0 fiyat yazılmaz', async () => {
  const { productJsonLd, RETURN_POLICY } = await import('../lib/seo.js');
  const base = 'https://pesinkaca.com';
  const p = { name: 'Ürün', sku: 'A1', slug: 'urun-a1', price: '999.00', in_stock: true, images: ['/img/x.webp', 'https://cdn/y.jpg'], brand: 'Marka' };
  const ld = productJsonLd(p, base, 'Açıklama');
  assert.equal(ld['@type'], 'Product');
  assert.deepEqual(ld.image, ['https://pesinkaca.com/img/x.webp', 'https://cdn/y.jpg']);
  const o = ld.offers;
  assert.equal(o.price, '999.00');
  assert.equal(o.priceCurrency, 'TRY');
  assert.equal(o.availability, 'https://schema.org/InStock');
  assert.equal(o.itemCondition, 'https://schema.org/NewCondition');
  assert.equal(o.shippingDetails.shippingRate.value, 300, '1.500 TL altı: 300 TL kargo');
  assert.equal(o.shippingDetails.shippingDestination.addressCountry, 'TR');
  const dt = o.shippingDetails.deliveryTime;
  assert.equal(dt['@type'], 'ShippingDeliveryTime');
  assert.deepEqual(dt.handlingTime, { '@type': 'QuantitativeValue', minValue: 1, maxValue: 3, unitCode: 'DAY' });
  assert.deepEqual(dt.transitTime, { '@type': 'QuantitativeValue', minValue: 1, maxValue: 3, unitCode: 'DAY' });
  assert.equal(dt.businessDays.dayOfWeek.length, 5);
  assert.ok(!dt.businessDays.dayOfWeek.some((d) => /Saturday|Sunday/.test(d)));
  const rp = o.hasMerchantReturnPolicy;
  assert.equal(rp.applicableCountry, 'TR');
  assert.equal(rp.returnPolicyCategory, 'https://schema.org/MerchantReturnFiniteReturnWindow');
  assert.equal(rp.merchantReturnDays, 14);
  assert.equal(rp.returnMethod, 'https://schema.org/ReturnByMail');
  assert.equal(rp.returnFees, 'https://schema.org/FreeReturn');
  assert.equal(RETURN_POLICY.merchantReturnDays, 14);

  assert.equal(productJsonLd({ ...p, price: 2500 }, base, '').offers.shippingDetails.shippingRate.value, 0, '1.500 TL ve üzeri: ücretsiz');
  assert.equal(productJsonLd({ ...p, in_stock: false }, base, '').offers.availability, 'https://schema.org/OutOfStock');

  for (const price of [0, '0.00', null]) {
    // Google'a göre Offer.price zorunlu: fiyatsız üründe Product verisi hiç yazılmaz (kırıntı verisi kalır).
    assert.equal(productJsonLd({ ...p, price }, base, ''), null, 'fiyatsız ürün: JSON-LD yok');
  }
});

test('iade politikası sözleşmeyle uyumlu (14 gün, iade kargosu ücretsiz)', () => {
  // Sözleşme metinlerinin tek kaynağı lib/legal-docs.js (FreeReturn: iade kargosu alıcıdan alınmaz).
  const s = read('lib/legal-docs.js');
  assert.match(s, /14 gün içinde/);
  assert.match(s, /İade kargo ücreti alıcıdan alınmaz/);
});

test('kategori: meta açıklama ve BreadcrumbList', async () => {
  const { categoryDescription, categoryCrumbLd, plainText, clipText } = await import('../lib/seo.js');
  assert.equal(plainText('<p>Bahçe &amp; tarım <strong>ürünleri</strong></p><script>x()</script>&#304;zmir&nbsp;'), 'Bahçe & tarım ürünleri İzmir');
  const long = '<p>' + 'Bahçe ve tarım makineleri için geniş ürün yelpazesi, KDV dahil peşin fiyatlarla. '.repeat(5) + '</p>';
  const d = categoryDescription(long, 'şablon');
  assert.ok(d.length <= 155, String(d.length));
  assert.match(d, /^Bahçe ve tarım/);
  assert.match(d, /…$/);
  assert.doesNotMatch(d, /</);
  assert.equal(categoryDescription('', 'şablon'), 'şablon');
  assert.equal(categoryDescription('<p>Kısa</p>', 'şablon'), 'şablon', 'çok kısa yazıda şablon');
  assert.equal(clipText('a b c', 155), 'a b c');

  const base = 'https://pesinkaca.com';
  const main = categoryCrumbLd(base, { slug: 'bahce', name: 'Bahçe' });
  assert.equal(main['@type'], 'BreadcrumbList');
  assert.deepEqual(main.itemListElement.map((x) => [x.position, x.name, x.item]), [[1, 'Ana sayfa', `${base}/`], [2, 'Bahçe', `${base}/kategori/bahce`]]);
  const sub = categoryCrumbLd(base, { slug: 'bahce', name: 'Bahçe' }, { slug: 'cim-bicme', name: 'Çim biçme' });
  assert.equal(sub.itemListElement.length, 3);
  assert.equal(sub.itemListElement[2].item, `${base}/kategori/bahce/cim-bicme`);
});

test('site haritası, canonical ve 404 kaynakta doğru', () => {
  const sm = read('app/sitemap.js');
  assert.match(sm, /updated_at/);
  assert.doesNotMatch(sm, /synced_at/, 'lastmod eşitleme zamanı değil, gerçek değişiklik zamanı');
  assert.match(sm, /p\.in_stock AND \$\{LISTED\}/);
  assert.match(sm, /NOT p\.pending AND \(p\.price > 0 OR p\.quote_only\)/, 'fiyatı 0 olan ürün haritada yok (teklif ürünü hariç)');
  assert.match(sm, /HAVING count\(\*\) FILTER \(WHERE p\.in_stock\) > 0/, 'boş kategori haritada yok');
  const schema = read('db/schema.sql');
  assert.match(schema, /ADD COLUMN IF NOT EXISTS updated_at timestamptz;\nUPDATE products SET updated_at = synced_at WHERE updated_at IS NULL;/);
  const run = read('lib/sync/run.js');
  assert.match(run, /content_hash=\$13, source_url=\$14, synced_at=now\(\), updated_at=now\(\)/, 'içerik değişince');
  assert.match(run, /in_stock=\$4, quote_only=\$5, synced_at=now\(\), updated_at=now\(\)/, 'fiyat/stok değişince');
  assert.match(run, /photo_source='at', updated_at=now\(\)/, 'fotoğraf değişince');
  assert.match(read('app/page.js'), /alternates: \{ canonical: '\/' \}/);
  for (const [f, u] of [['app/kvkk/page.js', '/kvkk'], ['app/mesafeli-satis-sozlesmesi/page.js', '/mesafeli-satis-sozlesmesi'], ['app/on-bilgilendirme/page.js', '/on-bilgilendirme']]) {
    assert.match(read(f), new RegExp(`canonical: '${u}'`), f);
  }
  for (const f of ['app/kategori/[slug]/page.js', 'app/kategori/[slug]/[alt]/page.js']) {
    const s = read(f);
    assert.match(s, /canonical: pageHref/, f);
    assert.match(s, /categoryCrumbLd\(/, f);
    assert.match(s, /categoryDescription\(/, f);
  }
  const nf = read('app/not-found.js');
  assert.match(nf, /action="\/ara"/);
  assert.match(nf, /Popüler kategoriler/);
  assert.match(read('app/urun/[slug]/page.js'), /if \(!p\) notFound\(\);/, 'olmayan ürün 404');
});

test('aynı adlı ürünler: arama başlığına ayırt edici bilgi eklenir', async () => {
  const { twinLabel } = await import('../lib/twin-title.js');
  const { productTitle } = await import('../lib/seo.js');
  const T = (name, ...html) => html.map((description_html, i) => twinLabel({ name, description_html }, html.filter((_, j) => j !== i).map((h) => ({ description_html: h })), `K${i}`));
  const li = (...x) => `<ul>${x.map((v) => `<li>${v}</li>`).join('')}</ul>`;
  assert.equal(twinLabel({ name: 'A', description_html: li('Renk: Mavi') }, [], 'K1'), '', 'adaşı olmayan ürünün başlığı değişmez');
  assert.deepEqual(T('Kulp', li('Boy: 65 cm', 'Renk: Mavi'), li('Boy: 80 cm', 'Renk: Mavi')), ['Boy: 65 cm', 'Boy: 80 cm']);
  assert.deepEqual(T('Kulp', li('Ebat: 18x60 cm', 'Ağırlık: 1.3 kg'), li('Ebat: 18x60 CM', 'Ağırlık: 1.8 KG')), ['Kod: K0', 'Kod: K1'], 'yazım farkı ayırt edici sayılmaz, ağırlık yazılmaz');
  assert.deepEqual(T('Kulp', li('Boy: 65 cm'), '<p>Kulp.</p>'), ['Kod: K0', 'Kod: K1'], 'adaşta yazmayan özellik ayırt edici sayılmaz');
  assert.deepEqual(T('Epifanes tiner', '<p>Epifanes tiner, 5 litre.</p>', '<h2>Ne işe yarar?</h2><p>Boya inceltmek için kullanılır.</p>'), ['5 litre', 'Kod: K1'], 'ara başlık ve cümle başlığa girmez');
  assert.deepEqual(T('Menteşe', '<p>Menteşe, paslanmaz çelik. 55x37 mm. Ters</p>', '<p>Menteşe, paslanmaz çelik. 47x30 mm. Ters</p>'), ['55x37 mm', '47x30 mm']);
  assert.deepEqual(T('Fener', '<p>Çekmeli versiyon. Boyu 30 cm.</p>', '<p>Bu fener çekmeli sürümde sunulur.</p>'), ['Boyu 30 cm', 'Kod: K1']);
  assert.deepEqual(T('Kulp', '<p>Paslanmaz çelik malzeme.</p>', '<p>Kulp paslanmaz çeliktir.</p>'), ['Kod: K0', 'Kod: K1'], 'adaşta da olan özellik fark gibi yazılmaz');
  assert.deepEqual(T('Fener', '<p>12V DC çalışma.</p>', '<p>Fener 12 V ile çalışır.</p>'), ['Kod: K0', 'Kod: K1'], 'adaşta da yazan voltaj fark sayılmaz');
  assert.deepEqual(T('Lamba', '<p>Pirinç. 12/24V DC.</p>', '<p>Sarı. 10-30V DC.</p>'), ['Kod: K0', 'Kod: K1'], 'malzeme eş adı ve örtüşen voltaj aralığı fark sayılmaz');
  assert.deepEqual(T('Hortum', '<p>Yamaha. Komple.</p>', '<p>Mercury (1998 ve sonrası). Komple.</p>'), ['Yamaha', 'Mercury (1998 ve sonrası)']);
  assert.deepEqual(T('Kamera', li('Çözünürlük: 1MP görüntü çözünürlüğü'), li('Çözünürlük: 2K')), ['Kod: K0', 'Çözünürlük: 2K'], 'özellik adını yineleyen değer yazılmaz');
  assert.equal(productTitle('Kulp', 100, 'Renk: Mavi'), 'Kulp (Renk: Mavi) fiyatı: 100 TL');
  assert.deepEqual(productTitle('Hortum', 100, 'Mercury (1998 ve sonrası)'), { absolute: 'Hortum – Mercury (1998 ve sonrası) fiyatı: 100 TL' }, 'iç içe parantez olmaz');
  assert.equal(productTitle('Kulp', 0, 'Kod: K1'), 'Kulp (Kod: K1)');
});
