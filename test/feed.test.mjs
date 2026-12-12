import test from 'node:test';
import assert from 'node:assert/strict';

const F = await import('../lib/merchant-feed.js');
const CFG = { threshold: 1500, fee: 300 };
const BASE = 'https://pesinkaca.com';

const prod = (o = {}) => ({
  id: '00000000-0000-0000-0000-000000000001',
  sku: 'KD-100',
  slug: 'ceviz-soyma-makinesi-kd-100',
  name: 'Ceviz Soyma Makinesi &amp; Kazan',
  brand: 'Kadmec',
  group_slug: 'ceviz-soyma',
  subgroup: 'diger',
  description_html: '<p>Güçlü <strong>motor</strong>.</p><ul><li>220&nbsp;V</li><li>3&#8211;5 kW</li></ul>',
  short_html: '',
  images: ['/img/abc123', 'https://cdn.example.com/a.jpg', '/img/abc123'],
  thumb: '/img/abc123',
  price: '1499.5',
  in_stock: true,
  attrs: {},
  ...o,
});

test('feed: temel ürün alanları', () => {
  const it = F.feedItem(prod(), BASE, CFG);
  assert.equal(it.id, 'KD-100');
  assert.equal(it.title, 'Ceviz Soyma Makinesi & Kazan');
  assert.equal(it.link, 'https://pesinkaca.com/urun/ceviz-soyma-makinesi-kd-100');
  assert.equal(it.image, 'https://pesinkaca.com/img/abc123');
  assert.deepEqual(it.extraImages, ['https://cdn.example.com/a.jpg'], 'tekrar eden fotoğraf atılır');
  assert.equal(it.availability, 'in_stock');
  assert.equal(it.price, '1499.50 TRY');
  assert.equal(it.shipping, '300.00 TRY');
  assert.equal(it.brand, 'Kadmec');
  assert.equal(it.gtin, null);
  assert.equal(it.description, 'Güçlü motor.\n220 V\n3–5 kW');
  assert.equal(it.productType, 'Ceviz Soyma Makineleri');
});

test('feed: kargo lib/shipping.js kuralına uyar (eşik dahil ücretsiz)', () => {
  assert.equal(F.feedItem(prod({ price: 1500 }), BASE, CFG).shipping, '0.00 TRY');
  assert.equal(F.feedItem(prod({ price: 1499.99 }), BASE, CFG).shipping, '300.00 TRY');
  assert.equal(F.feedItem(prod({ price: 250000 }), BASE, CFG).shipping, '0.00 TRY');
  assert.equal(F.feedItem(prod({ price: 100 }), BASE, { threshold: 2000, fee: 0 }).shipping, '0.00 TRY');
  assert.equal(F.feedItem(prod({ price: 100 }), BASE, { threshold: 2000, fee: 150 }).shipping, '150.00 TRY');
});

test('feed: stokta olmayan ürün out_of_stock olarak girer', () => {
  assert.equal(F.feedItem(prod({ in_stock: false }), BASE, CFG).availability, 'out_of_stock');
});

test('feed: görünmeyen/eksik ürünler atlanır', () => {
  assert.equal(F.feedItem(prod({ price: 0 }), BASE, CFG), null);
  assert.equal(F.feedItem(prod({ price: null }), BASE, CFG), null);
  assert.equal(F.feedItem(prod({ pending: true }), BASE, CFG), null);
  assert.equal(F.feedItem(prod({ slug: '' }), BASE, CFG), null);
  assert.equal(F.feedItem(prod({ slug: 'Bad Slug' }), BASE, CFG), null);
  assert.equal(F.feedItem(prod({ images: [], thumb: null }), BASE, CFG), null);
  assert.equal(F.feedItem(prod({ images: ['javascript:alert(1)'], thumb: null }), BASE, CFG), null);
  assert.equal(F.feedItem(prod({ sku: 'X'.repeat(51) }), BASE, CFG), null);
  assert.equal(F.feedItem(prod({ name: '<b></b>' }), BASE, CFG), null);
  assert.ok(F.feedItem(prod({ images: [], thumb: '/img/t1' }), BASE, CFG), 'images boşsa thumb kullanılır');
});

test('feed: fotoğraflar mutlak, en çok 1 + 10', () => {
  assert.equal(F.absoluteImage('//cdn.x.com/a b.jpg', BASE), null);
  assert.equal(F.absoluteImage('//cdn.x.com/a.jpg', BASE), 'https://cdn.x.com/a.jpg');
  assert.equal(F.absoluteImage('img/rel.jpg', BASE), null);
  assert.equal(F.absoluteImage({ url: '/img/z' }, BASE), 'https://pesinkaca.com/img/z');
  const many = Array.from({ length: 20 }, (_, i) => `/img/p${i}`);
  const it = F.feedItem(prod({ images: many }), BASE, CFG);
  assert.equal(it.image, 'https://pesinkaca.com/img/p0');
  assert.equal(it.extraImages.length, 10);
  assert.equal(it.extraImages[9], 'https://pesinkaca.com/img/p10');
});

test('feed: başlık 150, açıklama 5000 karakteri aşmaz; açıklama yedekleri', () => {
  const long = Array.from({ length: 60 }, () => 'kelime').join(' ');
  const t = F.feedItem(prod({ name: long }), BASE, CFG).title;
  assert.ok(Array.from(t).length <= 150 && t.endsWith('…'));
  const d = F.feedItem(prod({ description_html: '<p>' + 'a '.repeat(4000) + '</p>' }), BASE, CFG).description;
  assert.ok(Array.from(d).length <= 5000);
  assert.equal(F.feedItem(prod({ description_html: '', short_html: '<p>Kısa &quot;metin&quot;</p>' }), BASE, CFG).description, 'Kısa "metin"');
  assert.equal(F.feedItem(prod({ description_html: '', short_html: '' }), BASE, CFG).description, 'Ceviz Soyma Makinesi & Kazan');
  assert.equal(F.htmlToText('<script>x()</script><style>.a{}</style>Metin<!-- yorum -->'), 'Metin');
  assert.equal(F.truncate('😀'.repeat(10), 5).length <= 10, true, 'vekil çiftleri bölünmez');
});

test('feed: XML kaçırma ve denetim karakterleri', () => {
  assert.equal(F.xmlEscape(`a&b<c>"d'`), 'a&amp;b&lt;c&gt;&quot;d&apos;');
  assert.equal(F.xmlEscape('x\u0000y\u0008z\u001F\u007F\u0085￾w'), 'xyzw');
  assert.equal(F.xmlEscape('ok\uD800bad'), 'okbad', 'eşlenmemiş vekil atılır');
  assert.equal(F.xmlEscape('tab\tnl\n😀ş'), 'tab\tnl\n😀ş');
  assert.equal(F.decodeEntities('&#x1F600;&#0;&#55296;&bilinmez;&Uuml;'), '😀&bilinmez;Ü');
});

test('feed: GTIN yalnız geçerli denetim basamağıyla', () => {
  assert.equal(F.validGtin('4006381333931'), '4006381333931');
  assert.equal(F.validGtin('4006381333932'), null);
  assert.equal(F.validGtin('96385074'), '96385074');
  assert.equal(F.validGtin('0000000000000'), null);
  assert.equal(F.findGtin({ Barkod: '4006381333931' }), '4006381333931');
  assert.equal(F.findGtin({ Renk: '4006381333931' }), null);
  assert.equal(F.findGtin([]), null);
  const it = F.feedItem(prod({ attrs: { EAN: ['x', '4006381333931'] } }), BASE, CFG);
  assert.equal(it.gtin, '4006381333931');
  assert.match(F.itemXml(it), /<g:gtin>4006381333931<\/g:gtin>/);
  assert.doesNotMatch(F.itemXml(it), /identifier_exists/);
});

test('feed: kategori yolu ve taban adres', () => {
  assert.equal(F.productType('ceviz-soyma', 'diger'), 'Ceviz Soyma Makineleri');
  assert.equal(F.productType('bilgisayar', 'tablet'), 'Bilgisayar > Tablet'.replace('Bilgisayar', F.productType('bilgisayar', 'diger')));
  assert.equal(F.productType('yok-boyle', 'x'), '');
  assert.equal(F.baseUrl(undefined), 'https://pesinkaca.com');
  assert.equal(F.baseUrl('https://test.example.com/'), 'https://test.example.com');
});

test('feed: tam belge yapısı', () => {
  const xml = F.buildFeed([prod({ name: 'A <b>&</b> "B"', brand: '' }), prod({ price: 0, sku: 'GIZLI' }), prod({ sku: 'KD-2', in_stock: false })], BASE, CFG);
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">'));
  assert.ok(xml.endsWith('</channel>\n</rss>\n'));
  assert.equal((xml.match(/<item>/g) || []).length, 2);
  assert.doesNotMatch(xml, /GIZLI/);
  assert.match(xml, /<g:title>A &amp; &quot;B&quot;<\/g:title>/);
  assert.match(xml, /<g:condition>new<\/g:condition>/);
  assert.match(xml, /<g:identifier_exists>no<\/g:identifier_exists>/);
  assert.match(xml, /<g:shipping><g:country>TR<\/g:country><g:service>Standart<\/g:service><g:price>300.00 TRY<\/g:price><\/g:shipping>/);
  assert.match(xml, /<g:availability>out_of_stock<\/g:availability>/);
  assert.equal((xml.match(/<g:brand>/g) || []).length, 1, 'boş marka yazılmaz');
  // Kaçırılmamış "&" ya da "<" kalmamalı (etiketler dışında).
  const text = xml.replace(/<\/?[a-zA-Z:?][^>]*>/g, '');
  assert.doesNotMatch(text, /<|&(?!(amp|lt|gt|quot|apos);)/);
});

test('feed: SQL koşulu site kurallarını içerir', () => {
  for (const s of ['NOT pending', 'price > 0', "slug <> ''", 'jsonb_array_length(images) > 0', 'thumb']) assert.ok(F.FEED_WHERE.includes(s), s);
});
