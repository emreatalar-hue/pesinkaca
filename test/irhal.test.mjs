// irhaltarim.com.tr (Suca fiyat/stok/yeni ürün kaynağı): ayrıştırıcı, fiyat kuralı, tarayıcı ve eşleme. Çalıştırma: node --test test/irhal.test.mjs
// Örnek sayfalar test/fixtures/irhal/ altındadır (2026-12-12'de alınan gerçek sayfalar; products.json: 182 Suca ürününün özeti).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const fx = (f) => readFileSync(new URL(`./fixtures/irhal/${f}`, import.meta.url), 'utf8');
const URLS = {
  22900: 'https://www.irhaltarim.com.tr/urun/suca-sc-8638a-led-ekranli-akulu-sarjli-budama-makasi-38-mm-16-8v-4-ah/22900',
  20922: 'https://www.irhaltarim.com.tr/urun/suca-sc-8614a-led-ekranli-uzatmali-budama-makasi-35-mm/20922',
  20520: 'https://www.irhaltarim.com.tr/urun/suca-8611-akulu-budama-makasi-govde-komple/20520',
};
const I = await import('../lib/sync/irhal.js');
const page = (id, rate = 5) => I.parseIrhalProduct(fx(`${id}.html`), URLS[id], { rate });

test('irhal: Türkçe tutar ve fiyat kuralı (havale düşükse havale, değilse -%5)', () => {
  assert.equal(I.parseTrPrice('10.296,00 TL'), 10296);
  assert.equal(I.parseTrPrice(' 369,97 TL'), 369.97);
  assert.equal(I.parseTrPrice('1.234.567,5 TL'), 1234567.5);
  assert.equal(I.parseTrPrice('468 TL'), 468);
  assert.equal(I.parseTrPrice('1234,00 TL'), 1234, 'binlik ayraçsız, kuruşlu');
  assert.equal(I.parseTrPrice('10296 TL'), 10296, 'binlik ayraçsız, kuruşsuz');
  assert.equal(I.parseTrPrice('10296,5 TL'), 10296.5);
  assert.equal(I.parseTrPrice('1.234 TL'), 1234, 'binlik ayraçlı, kuruşsuz');
  assert.equal(I.parseTrPrice('Fiyat sorunuz'), null);
  assert.equal(I.parseTrPrice('0,00 TL'), null);
  assert.equal(I.irhalPrice(10660, 10127, 5), 10127, 'havale düşük → havale fiyatı');
  assert.equal(I.irhalPrice(377.52, 369.97, 5), 369.97, 'küçük havale indirimi de havale fiyatıdır');
  assert.equal(I.irhalPrice(10296, 10296, 5), 9781.2, 'havale = fiyat → fiyat - %5');
  assert.equal(I.irhalPrice(10296, null, 5), 9781.2, 'havale yok → fiyat - %5');
  assert.equal(I.irhalPrice(10296, 10500, 5), 9781.2, 'havale daha yüksekse dikkate alınmaz');
  assert.equal(I.irhalPrice(10296, 10296, 7), 9575.28, 'oran parametresi');
  assert.equal(I.irhalPrice(null, 900, 5), 900, 'fiyat okunamadı, havale var');
  assert.equal(I.irhalPrice(null, null, 5), null, 'fiyat yok → null (0 yazılmaz)');
  assert.equal(I.irhalPrice(0, 0, 5), null);
  const old = process.env.IRHAL_INDIRIM;
  try {
    delete process.env.IRHAL_INDIRIM;
    assert.equal(I.irhalRate(), 5);
    for (const [v, want] of [['3', 3], ['0', 0], ['7.5', 7.5], ['-1', 5], ['abc', 5], ['50', 5], ['', 5]]) {
      process.env.IRHAL_INDIRIM = v;
      assert.equal(I.irhalRate(), want, `IRHAL_INDIRIM=${v}`);
    }
  } finally {
    if (old === undefined) delete process.env.IRHAL_INDIRIM;
    else process.env.IRHAL_INDIRIM = old;
  }
});

test('irhal: ürün sayfası — havale = fiyat (22900), stokta, galeri fotoğrafları', () => {
  const p = page(22900);
  assert.equal(p.id, '22900');
  assert.equal(p.sku, 'IRHAL-22900');
  assert.equal(p.url, URLS[22900]);
  assert.equal(p.title, 'Suca SC 8638A LED Ekranlı Akülü Şarjlı Budama Makası 38 mm 16.8V 4 Ah');
  assert.equal(p.brand, 'SUCA');
  assert.equal(p.isSuca, true);
  assert.equal(p.price, 10296);
  assert.equal(p.havale, 10296);
  assert.equal(p.tek, 10296);
  assert.equal(p.ourPrice, 9781.2, 'havale = gösterilen fiyat → %5 indirim');
  assert.equal(p.listPrice, null, 'liste (üstü çizili) fiyat yok');
  assert.equal(p.inStock, true);
  assert.equal(p.images.length, 8);
  assert.equal(p.images[0], 'https://www.irhaltarim.com.tr/Images/Urun/20102026212444.webp', 'büyük fotoğraf (foto-zoom), küçük "b" sürümü değil');
  for (const u of p.images) assert.match(u, /^https:\/\/www\.irhaltarim\.com\.tr\/Images\/Urun\/\d+\.webp$/);
  assert.ok(!p.images.some((u) => /Firma|logo/i.test(u)), 'site logosu alınmaz');
  assert.ok(!p.images.some((u) => /11122026175532|10052026225724/.test(u)), 'ilgili ürünlerin fotoğrafları alınmaz');
  assert.match(p.descriptionHtml, /Budama Devrimi/);
  assert.match(p.descriptionHtml, /16,8V&nbsp; 4 Ah 2 Adet/);
  assert.doesNotMatch(p.descriptionHtml, /Tek Çekim|navs-top-odeme|Yorumlar/, 'açıklama yalnızca Ürün Bilgisi sekmesi');
  assert.deepEqual(p.categories, ['BAHÇE', 'Budama Makasları Ve Budama Testereleri', 'Akülü Budama Makasları']);
});

test('irhal: ürün sayfası — havale düşük (20922), "Stoklar Tükendi / Gelince Haber Ver" stok dışı', () => {
  const p = page(20922);
  assert.equal(p.title, 'Suca SC 8614A LED Ekranlı Uzatmalı Budama Makası 35 mm');
  assert.equal(p.price, 10660);
  assert.equal(p.havale, 10127, 'ana bloktaki "( % 5 indirim )" eki tutara karışmaz');
  assert.equal(p.tek, 10660);
  assert.equal(p.ourPrice, 10127, 'havale fiyatı gösterilen fiyattan düşük → havale fiyatı');
  assert.equal(p.inStock, false, 'Sepete Ekle yok, Stoklar Tükendi');
  assert.deepEqual(p.images, ['https://www.irhaltarim.com.tr/Images/Urun/27102024165314.webp', 'https://www.irhaltarim.com.tr/Images/Urun/19052024152653.webp']);
  // Sayfadaki diğer "Tükendi" yazıları (ilgili ürün kartları) stok kararını etkilemez: 22900 ve 20520'de de geçer.
  assert.match(fx('22900.html'), /Tükendi/);
  assert.equal(page(22900).inStock, true);
});

test('irhal: ürün sayfası — yedek parça (20520), kategori ve kısa açıklama', () => {
  const p = page(20520);
  assert.equal(p.title, 'Suca 8611 Akülü Budama Makası Gövde Komple');
  assert.equal(p.price, 2512.12);
  assert.equal(p.havale, 2512.12);
  assert.equal(p.ourPrice, 2386.51);
  assert.equal(p.inStock, true);
  assert.equal(p.images.length, 3);
  assert.equal(p.categories.at(-1), 'Budama Makasları Yedek Parçaları');
  const it = I.toIrhalItem(p, { local: (u) => `/img/${u.split('/').pop()}` });
  assert.equal(it.group, 'yedek-parca');
  assert.deepEqual(it.subcategories, ['Budama Makasları Ve Budama Testereleri', 'Budama Makasları Yedek Parçaları'], 'kök "BAHÇE" atılır');
  assert.equal(page(20520, 10).ourPrice, 2260.91, 'oran sayfa ayrıştırmada uygulanır');
  // Ürün sayfası değilse null.
  assert.equal(I.parseIrhalProduct('<html><h1>Kategori</h1></html>', URLS[20520]), null);
});

test('irhal: kaynak ürününe çevirme — suca kaynağı, IRHAL kodu, yerel fotoğraf, açıklamada bağlantı/görsel yok', () => {
  const p = page(22900);
  const it = I.toIrhalItem(p, { local: (u) => `/img/${u.split('/').pop()}` });
  assert.equal(it.source, 'suca');
  assert.equal(it.sku, 'IRHAL-22900');
  assert.equal(it.name, p.title);
  assert.equal(it.price, 9781.2);
  assert.equal(it.listPrice, null);
  assert.equal(it.label, 'havale fiyatı');
  assert.equal(it.inStock, true);
  assert.equal(it.brand, 'Suca');
  assert.deepEqual(it.attrs, { Marka: ['Suca'] });
  assert.equal(it.images.length, 6, 'en çok 6 fotoğraf');
  assert.equal(it.images[0], '/img/20102026212444.webp');
  assert.equal(it.imageSources[0], 'https://www.irhaltarim.com.tr/Images/Urun/20102026212444.webp');
  assert.equal(it.thumb, it.images[0]);
  assert.equal(it.url, URLS[22900]);
  assert.doesNotMatch(it.desc, /<a\b|<img\b|kategori\?marka/i, 'irhaltarim bağlantıları ve görselleri atılır');
  assert.match(it.desc, /SUCA/);
  assert.ok(it.desc.replace(/<[^>]+>/g, '').trim().length > 200, 'uzun açıklama: yeni ürün yeniden yazılana kadar bekletilir (run.js holdNew)');
  assert.equal(it.group, 'budama');
  const out = I.toIrhalItem(page(20922));
  assert.equal(out.inStock, false);
  assert.equal(I.toIrhalItem({ ...p, ourPrice: null }).inStock, false, 'fiyatsız ürün stokta görünmez');
});

test('irhal: sitemap — yalnız /urun/<ad>/<sayı> ve adında suca geçenler, tekrarsız', () => {
  const xml = `<?xml version="1.0"?><urlset>
    <url><loc>https://www.irhaltarim.com.tr/urun/suca-sc-8638a-led/22900</loc></url>
    <url><loc> https://www.irhaltarim.com.tr/urun/suca-sc-8638a-led/22900 </loc></url>
    <url><loc>https://www.irhaltarim.com.tr/urun/sucak-makinesi/1</loc></url>
    <url><loc>https://www.irhaltarim.com.tr/urun/gardenpro-zincir-suca/21672</loc></url>
    <url><loc>https://www.irhaltarim.com.tr/urun/stihl-ms-180/5</loc></url>
    <url><loc>https://www.irhaltarim.com.tr/kategori/suca/2343</loc></url>
    <url><loc>http://www.irhaltarim.com.tr/urun/suca-x/7</loc></url>
    <url><loc>https://www.irhaltarim.com.tr/urun/suca-x/7?a=1</loc></url>
  </urlset>`;
  assert.deepEqual(I.parseIrhalSitemap(xml).map((u) => u.id), ['22900', '21672']);
  assert.deepEqual(I.parseProductUrl(URLS[20520]), { url: URLS[20520], slug: 'suca-8611-akulu-budama-makasi-govde-komple', id: '20520' });
  assert.equal(I.parseProductUrl('https://www.irhaltarim.com.tr/sepetekle/20520'), null);
});

const sitemapOf = (ids) => `<urlset>${ids.map((id) => `<url><loc>https://www.irhaltarim.com.tr/urun/suca-urun-${id}/${id}</loc></url>`).join('')}</urlset>`;
const res = (status, body = '', url) => ({ ok: status >= 200 && status < 300, status, url, text: async () => body });
const productHtml = (id) => fx('22900.html').replaceAll('22900', String(id));

test('irhal: tarayıcı — sırayla, aralıklı, kimlik bildiren UA; 404 kaldırılmış sayılır; geçici hata yeniden denenir', async () => {
  const ids = Array.from({ length: 12 }, (_, i) => 30000 + i);
  const calls = [];
  const sleeps = [];
  let failedOnce = false;
  const fetchImpl = async (url, opts) => {
    calls.push({ url, ua: opts.headers['user-agent'], signal: !!opts.signal });
    if (url.endsWith('/sitemap.xml')) return res(200, sitemapOf(ids), url);
    const id = Number(url.split('/').pop());
    if (id === 30003) return res(404, '', url);
    if (id === 30005 && !failedOnce) {
      failedOnce = true;
      return res(503, '', url);
    }
    if (id === 30007) throw new Error('bağlantı koptu');
    // Kaldırılan ürün ana sayfaya yönlenir (fetch yönlendirmeyi izler; res.url son adres).
    if (id === 30009) return res(200, '<html><h1>irhaltarim</h1></html>', 'https://www.irhaltarim.com.tr/');
    // Başka bir ürün sayfasına yönlenme kaldırma sayılmaz.
    if (id === 30010) return res(200, productHtml(id), `https://www.irhaltarim.com.tr/urun/yeni-ad/${id}`);
    return res(200, productHtml(id), url);
  };
  const r = await I.fetchIrhalProducts({ fetchImpl, min: 5, delayMs: 1000, sleep: async (ms) => sleeps.push(ms) });
  assert.equal(r.total, 12);
  assert.deepEqual(r.gone, ['30003', '30009'], '404 ve /urun/ dışına yönlenme: kaldırılmış');
  assert.equal(r.failed.length, 1, '30007 iki denemede de okunamadı');
  assert.match(r.failed[0], /^30007 \(bağlantı koptu\)$/);
  assert.deepEqual(r.failedIds, ['30007'], 'okunamayan sayfa kimlikleri ayrıca düz liste');
  assert.equal(r.products.length, 9);
  assert.ok(r.products.some((p) => p.id === '30010'));
  assert.ok(r.products.every((p) => p.ourPrice === 9781.2 && p.sku === `IRHAL-${p.id}`));
  assert.ok(calls.every((c) => c.ua === 'pesinkaca-sync/1.0 (+https://pesinkaca.com)' && c.signal));
  // robots.txt: yalnızca sitemap ve /urun/ sayfaları istenir.
  assert.ok(calls.every((c) => /^https:\/\/www\.irhaltarim\.com\.tr\/(?:sitemap\.xml|urun\/[a-z0-9-]+\/\d+)$/.test(c.url)));
  assert.ok(!calls.some((c) => /\/(?:ajax|listeler|sepetekle|tavsiye|yorum|iletisim)/.test(c.url)));
  // Her ürün isteğinden önce bekleme; yeniden denemede iki katı.
  assert.equal(sleeps.filter((ms) => ms === 1000).length, 12);
  assert.equal(sleeps.filter((ms) => ms === 2000).length, 2, '30005 ve 30007 yeniden denendi');
});

test('irhal: tarayıcı — çok hata ya da az ürün turu iptal eder (yarım liste kaldırma sayılmaz)', async () => {
  const ids = Array.from({ length: 60 }, (_, i) => 40000 + i);
  const sleep = async () => {};
  const flaky = async (url) => (url.endsWith('/sitemap.xml') ? res(200, sitemapOf(ids), url) : Number(url.split('/').pop()) % 7 === 0 ? res(500, '', url) : res(200, productHtml(1), url));
  await assert.rejects(I.fetchIrhalProducts({ fetchImpl: flaky, min: 5, sleep }), /ürün sayfası okunamadı.*tur iptal edildi/);
  const broken = async (url) => (url.endsWith('/sitemap.xml') ? res(200, sitemapOf(ids), url) : res(200, '<html>bakımda</html>', url));
  await assert.rejects(I.fetchIrhalProducts({ fetchImpl: broken, min: 5, sleep }), /tur iptal edildi/, 'sayfa biçimi değişti');
  await assert.rejects(I.fetchIrhalProducts({ fetchImpl: async (u) => res(200, sitemapOf(ids.slice(0, 3)), u), min: 5, sleep }), /sitemap'te yalnızca 3 Suca ürünü/);
  await assert.rejects(I.fetchIrhalProducts({ fetchImpl: async (u) => res(503, '', u), min: 5, sleep }), /sitemap HTTP 503/);
  const gone = async (url) => (url.endsWith('/sitemap.xml') ? res(200, sitemapOf(ids), url) : Number(url.split('/').pop()) % 2 ? res(404, '', url) : res(200, productHtml(1), url));
  await assert.rejects(I.fetchIrhalProducts({ fetchImpl: gone, min: 40, sleep }), /yalnızca 30 ürün okundu/);
  const away = async (url) => (url.endsWith('/sitemap.xml') ? res(200, sitemapOf(ids), 'https://evil.example/sitemap.xml') : res(200, '', url));
  await assert.rejects(I.fetchIrhalProducts({ fetchImpl: away, min: 5, sleep }), /başka adrese yönlendi/);
});

test('irhal: eşleme — 182 ürünlük veri, elle eşlemeler, varyantlar, belirsizlik ve engelleme', async () => {
  const data = JSON.parse(fx('products.json'));
  const products = data.map((x) => ({ id: x.id, title: x.name, isSuca: x.brand === 'SUCA', ourPrice: I.irhalPrice(x.price, x.havale, 5), inStock: x.sepet }));
  const byId = new Map(products.map((p) => [p.id, p]));
  // Elle eşleme tablosundaki her kimlik veride var ve başlığı beklenen modeli taşıyor.
  const expect = { S6ADF4C7B6954D: /8638A .*16\.8V 4 Ah/, 'ATALAR8611-5803': /SC 8611 \+ 5808 Akülü/, PRS8750: /Yedek Akü/, PRS8749: /Bıçak Takımı/, '8903-14': /Sc-8101 Asma/, 935920074840: /8638A Budama Makası ve SC 5805 Budama Testere Seti$/, 935920074842: /8635A .*Seti Uzatma Aparatlı/,
    PRS2978735: /^Suca 8612-8645 .*Batarya 25\.2v$/, PRS172768926: /^Suca 8601-8603-8604 .*Dişli Gövdesi$/, PRS904427112: /^Suca SC 8645 Budama Makası Uzatma Aparatı/,
    PRS904427111: /^Suca SC 7612 Uzatma Aparatı \(8635A/, PRS4235357: /Lityum Batarya 21V$/, PRS1727552309: /^Suca SC 8611-SC 8640 .*Bıçak Hareket Dişlisi$/,
    PRS4235360: /^Suca 8605-8611-8640 .*Bıçak Hareket Dişlisi$/, PRS875141334: /8608A-8614A .*Şarj Adaptörü$/, PRS343106351: /Bataryası 21v 4 Ah$/,
    S692D9368C8553: /^Suca SC 8610A LED Ekranlı Akülü Şarjlı Budama Makası 32 mm$/, 'SC-8601-K': /^Suca SC-8601 Akülü Budama Makası 2 Bataryalı$/ };
  for (const [k, id] of Object.entries(I.IRHAL_MANUAL_MATCH)) assert.match(byId.get(id)?.title || '', expect[k], `${k} → ${id}`);
  const ours = [
    { sku: 'S6adf4c7b6954d', name: 'Suca SC 8638A LED Ekranlı Akülü Şarjlı Budama Makası 38 mm' },
    { sku: 'ATALAR8611-5803', name: 'Suca SC 8611 + 5808 Akülü Budama Makası ve Testere 40 mm' },
    { sku: 'ATALAR861153', name: 'Suca SC 8611 + 5808 Uzatma Aparatlı Akülü Budama Makası ve Testere 40 mm' },
    { sku: 'PRS8749', name: 'Suca 8601-8603-8610 Akülü Budama Makası  Bıçak Takımı 25 mm' },
    { sku: '8614AATALAR-2', name: 'Suca SC 8614A LED Ekranlı 2.7 metre Uzatma Aparatlı Budama Makası 35 mm' },
    { sku: 'PRS4235356', name: 'Suca SC 8605 Akülü Şarjlı Budama Makası 40 mm 2 Akülü' },
    { sku: 'PRS497664', name: 'Suca SC 8605 Akülü Şarjlı Budama Makası 40 mm 3 Akülü' }, // irhaltarim'de 3 akülü yok
    { sku: 'PRS1727552817', name: 'Suca SC 5808 Lityum Akülü Testere Yedek Zincir 1/4 - 22.5 Diş' }, // irhaltarim markası Gardenpro
    { sku: 'S692d9368c8553', name: 'Suca SC 8610 LED Ekranlı Akülü Şarjlı Budama Makası' }, // Emre: 8610A 32 mm ile aynı (elle)
    { sku: '8903-14', name: 'Suca Sc-8101 Asma Bağlama Makası – Bağlama Bandı Ve Zımba Hediyeli' }, // eski sucagarden satırı
    { sku: '93592007501', name: 'Suca SC 8638A LED Ekranlı Akülü Şarjlı Budama Makası 38 mm 2Ah Bataryalı' }, // eski sucagarden satırı
    { sku: '935920074841', name: 'Suca SC 8635 Budama Makası ve SC 5805 Budama Testere Seti' }, // karşılığı kesin değil
    { sku: 'PRS875141290', name: 'Suca 8611 Akülü Budama Makası Tetik Kartı' }, // alt küme: "SC 8611-SC 8640 ... Tetik Kartı"
    { sku: 'PRS172768908', name: 'Suca 8608-8614-5803 Akülü Budama Lityum Akü 4000 mAh' }, // alt küme, kapasite aynı
    { sku: 'X2000', name: 'Suca 8608-5803 Akülü Budama Lityum Akü 4000 mAh' }, // 2000 mAh adayı kapasite çelişkisi; 4000 adayı tek
  ];
  const r = I.matchIrhal(ours, products);
  const got = Object.fromEntries([...r.matches].map(([k, v]) => [k, `${v.item.id}/${v.by}`]));
  assert.deepEqual(got, {
    S6ADF4C7B6954D: '22900/elle',
    'ATALAR8611-5803': '21053/elle',
    ATALAR861153: '21054/baslik',
    PRS8749: '13877/elle',
    '8614AATALAR-2': '20922/baslik',
    PRS4235356: '17253/baslik',
    PRS1727552817: '21672/baslik',
    '8903-14': '13494/elle',
    93592007501: '20415/baslik',
    PRS875141290: '21073/baslik-alt',
    PRS172768908: '20253/baslik-alt',
    X2000: '20253/baslik-alt',
    S692D9368C8553: '20551/elle',
  });
  // Alt küme eşlemesi yalnız irhaltarim'de (matchIrhal) açıktır; varsayılan matchSuca birebir kod kümesi ister.
  const { matchSuca } = await import('../lib/sync/suca.js');
  assert.equal(matchSuca([ours[12]], products.map((p) => ({ ...p, sku: `IRHAL-${p.id}` }))).matches.size, 0);
  // Birden çok alt küme adayı → belirsiz, eşlenmez; adayların ikisi de yeni ürün olarak eklenmez (engellenir).
  const amb = I.matchIrhal([{ sku: 'Y1', name: 'Suca 8611 Akülü Budama Makası Bıçak Hareket Dişlisi' }], products, {});
  assert.deepEqual(amb.ambiguous, ['Y1']);
  assert.ok(amb.blockedTheirs.has(byId.get('21621')) && amb.blockedTheirs.has(byId.get('20427')));
  assert.ok(!r.matches.has('PRS497664') && !r.matches.has('935920074841'));
  // Elle eşleme olmadan 8610 ürünümüz eşlenmez ve onunla aynı olabilecek 8610A yeni ürün olarak eklenmez.
  const noManual = I.matchIrhal([ours[8]], products, {});
  assert.ok(!noManual.matches.size && noManual.blockedTheirs.has(byId.get('20551')));
  assert.ok(!r.blockedTheirs.has(byId.get('23074')), '"Testeresi" ≠ "Testere Seti": engellenmez (sahibine soruldu)');
  // Gardenpro markalı ürün eşlenirse fiyat için kullanılır; eşlenmezse yeni ürün olarak eklenmez (isSuca=false).
  assert.equal(byId.get('21672').isSuca, false);
});

test('irhal: fiyat koruması ve öncelik run.js içinde (solardepo → dalle → irhaltarim; %50–%200; 0 yazılmaz)', () => {
  assert.equal(I.oddPrice(10000, 4999), true);
  assert.equal(I.oddPrice(10000, 20001), true);
  assert.equal(I.oddPrice(10000, 9781.2), false);
  assert.equal(I.oddPrice(0, 5), false, 'mevcut fiyat yoksa koruma yok');
  assert.equal(I.oddPrice('1000.00', 400), true);
  const run = readFileSync(new URL('../lib/sync/run.js', import.meta.url), 'utf8');
  const sol = run.indexOf('fetchSolardepoPrices()');
  const dal = run.indexOf('fetchDalleProducts()');
  const irh = run.indexOf('fetchIrhalProducts({ rate })');
  assert.ok(sol > 0 && sol < dal && dal < irh, 'sıra: solardepo, dalle, irhaltarim');
  assert.match(run, /if \(!sd\.has\(sku\)\) \{\s+sd\.set\(sku, \{ price: item\.ourPrice, listPrice: null \}\);/, 'öncelikli kaynağın fiyatı ezilmez; liste fiyatı yok');
  assert.match(run, /if \(oddPrice\(cur, item\.ourPrice\)\) \{/);
  assert.match(run, /if \(!\(item\.ourPrice > 0\)\) \{[\s\S]{0,200}sucaStock\.set\(sku, false\);/, 'fiyatsız eşleşmede fiyat yazılmaz');
  assert.match(run, /if \(!\(Number\(o\.price\) > 0\)\) continue;/, 'son fiyat döngüsü 0 yazmaz');
  assert.match(run, /keepLast\(`HATA irhaltarim okunamadı/, 'okunamazsa son eşleme korunur');
  assert.match(run, /got\.products\.length < lastN \* 0\.7/, 'önceki taramanın %70\'inden az ürün → tur geçersiz');
  assert.match(run, /going\.length > Math\.max\(10, Math\.ceil\(live\.length \* 0\.3\)\)/, 'toplu kaldırma koruması');
  assert.match(run, /IRHAL_INTERVAL_HOURS/);
  // Okunamayan sayfa: son turdaki eşleme haritasıyla (stats.irhalMap) o sayfaya eşlenmiş ürünler sabitlenir, IRHAL-* satırı kalkmaz.
  assert.match(run, /const pinned = Object\.entries\(prevMap\)\.filter\(\(\[, id\]\) => failedIds\.has\(String\(id\)\)\)/);
  assert.match(run, /keepLastSuca\(pinned, existing, sd, sucaStock\);\s+for \(const k of pinned\) sucaGuarded\.add\(k\);/);
  assert.match(run, /if \(pinnedSet\.has\(sku\)\) continue;/, 'sabitlenen ürün başka adaya eşlenmez');
  assert.match(run, /stats\.irhalMap = irhalMap;/);
  assert.match(run, /stats\.irhalMap = prevMap;/, 'okunamayan/atlanan turda harita taşınır');
  assert.match(run, /for \(const id of suca\.failedIds\) seen\.add\(`IRHAL-\$\{id\}`\);/);
  assert.ok(run.indexOf('seen.add(`IRHAL-${id}`)') < run.indexOf('Başarıyla okunan kaynaklarda artık bulunmayan'), 'satıştan kaldırma döngüsünden önce');
  assert.match(run, /if \(suca\.noMap\) for \(const \[k, row\] of existing\) if \(row\.source === 'suca'\) seen\.add\(k\);/, 'ilk turda harita yokken eski satırlar korunur');
  assert.match(run, /suca\.blocked\.has\(p\) \|\| IRHAL_NO_ADD\[p\.id\]/, 'sorusu açık ürün eklenmez');
  assert.ok(!I.IRHAL_NO_ADD['20032'] && I.IRHAL_NO_ADD['23074']);
  assert.equal(I.IRHAL_MANUAL_MATCH.S692D9368C8553, '20551');
  assert.equal(I.IRHAL_MANUAL_MATCH['SC-8601-K'], '13496');
  assert.doesNotMatch(run + readFileSync(new URL('../lib/sync/suca.js', import.meta.url), 'utf8'), /fetchSucaProducts|sucaPrice|wp-json|SUCA_MANUAL_MATCH/, 'sucagarden okuması kaldırıldı');
});

test('irhal: fotoğraflar yerel saklanır (hotlink yok); logo ve başka yollar değil', async () => {
  const { isLocalSource, isProxyableRemote } = await import('../lib/img-src.js');
  assert.equal(isLocalSource('https://www.irhaltarim.com.tr/Images/Urun/20102026212444.webp'), true);
  assert.equal(isLocalSource('https://www.irhaltarim.com.tr/Images/urun/b20102026212444.webp'), true);
  assert.equal(isLocalSource('https://www.irhaltarim.com.tr/Images/Firma/logo.webp'), false);
  assert.equal(isLocalSource('https://www.irhaltarim.com.tr/Images/Urun/../Firma/logo.webp'), false);
  assert.equal(isLocalSource('http://www.irhaltarim.com.tr/Images/Urun/1.webp'), false);
  assert.equal(isLocalSource('https://evil.irhaltarim.com.tr/Images/Urun/1.webp'), false);
  assert.equal(isProxyableRemote('https://www.irhaltarim.com.tr/Images/Urun/1.webp'), false, 'varyant yolu kaynaktan indirmez');
  assert.equal(isLocalSource('https://www.sucagarden.com.tr/wp-content/uploads/2026/12/1.webp'), true, 'eski sucagarden fotoğrafları sunulmaya devam eder');
});
