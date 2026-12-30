// marintek.store: ayrıştırıcı, fiyat formülü ve KDV doğrulaması, kur yedeği, karar (stok kapatma, kısmi okuma koruması), tüm katalog
// (kategori ağacı ve eşleme, EUR / yalnız TL fiyat, gerçek kodlar, çakışma önleme), tarayıcı, takvim ve ana sayfa payı.
// Çalıştırma: node --test test/marintek.test.mjs
// Örnek sayfalar: test/fixtures/marintek/ (X-Cape, 2026-12-18) ve test/fixtures/marintek2/ (tüm katalogdan örnekler ve "Tüm
// kategoriler" sayfası, 2026-12-21; TCMB today.xml 18.12.2026: USD 51,4011, EUR 55,1148); CSRF belirteçleri silindi.
// Sonda TEST_DATABASE_URL tanımlıysa gerçek PostgreSQL'de tarama + eşitleme (syncAll) denemesi yapılır; yoksa atlanır.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const fx = (f) => readFileSync(new URL(`./fixtures/marintek/${f}`, import.meta.url), 'utf8');
const M = await import('../lib/sync/marintek.js');
const B = M.MARINTEK_BASE;
const SLUGS = ['x-cape-katlanir-tabanli-sisme-bot', 'x-cape-aluminyum-tabanli-sisme-bot', 'x-cape-ahsap-tabanli-sisme-bot', 'x-cape-sisme-tabanli-bot', 'x-cape-koltuk', 'x-cape-e-konsol'];
const page = (slug, html = fx(`${slug}.html`)) => M.parseMarintekProduct(html, `${B}/tr/urun/${slug}/`);
const RATE = 51.3823;

test('marintek: tutar, USD ve TCMB kuru okunur', () => {
  assert.equal(M.parseUsd('$ 749,15 + KDV'), 749.15);
  assert.equal(M.parseUsd('$ 1.234,50 + KDV'), 1234.5);
  assert.equal(M.parseUsd('749,15 TL'), null, 'dolar işareti yoksa USD sayılmaz');
  assert.deepEqual(M.parseTcmbUsd(fx('tcmb.xml')), { rate: 51.3823, date: '17.12.2026' });
  assert.equal(M.parseTcmbUsd('<xml/>'), null);
  assert.equal(M.parseTcmbUsd('<Currency CurrencyCode="USD"><BanknoteSelling>0</BanknoteSelling></Currency>'), null);
});

test('marintek: fiyat formülü USD × 1,20 × kur × (1 − %5) ve KDV doğrulaması', () => {
  assert.equal(M.grossTry(749.15, RATE), 46191.66, 'marintek TL fiyatı ile aynı');
  assert.equal(M.marintekPrice(749.15, RATE, 5), 43882.08);
  assert.equal(M.marintekPrice(749.15, RATE, 0), 46191.66);
  assert.equal(M.marintekPrice(0, RATE, 5), null, '0 fiyat yazılmaz');
  assert.equal(M.marintekPrice(749.15, null, 5), null, 'kur yoksa fiyat yok');
  assert.equal(M.checkVat(749.15, 46191.66, RATE), true);
  assert.equal(M.checkVat(749.15, 46191.66 * 1.009, RATE), true, '%1 içinde yuvarlama/kur farkı kabul');
  assert.equal(M.checkVat(749.15, 46191.66 / 1.2, RATE), false, 'TL fiyatı KDV hariç görünüyorsa tutmaz');
  assert.equal(M.checkVat(749.15, 46191.66 * 1.05, RATE), false);
  assert.equal(M.checkVat(null, 46191.66, RATE), false);
});

test('marintek: indirim yüzdesi MARINTEK_INDIRIM (geçersizse 5)', () => {
  const old = process.env.MARINTEK_INDIRIM;
  try {
    delete process.env.MARINTEK_INDIRIM;
    assert.equal(M.marintekRate(), 5);
    process.env.MARINTEK_INDIRIM = '7';
    assert.equal(M.marintekRate(), 7);
    for (const bad of ['-1', '60', 'abc', ' ']) {
      process.env.MARINTEK_INDIRIM = bad;
      assert.equal(M.marintekRate(), 5, bad);
    }
  } finally {
    if (old === undefined) delete process.env.MARINTEK_INDIRIM;
    else process.env.MARINTEK_INDIRIM = old;
  }
});

test('marintek: kategori sayfası 6 ürünü listeler', () => {
  const c = M.parseMarintekCategory(fx('kategori.html'));
  assert.equal(c.expected, 6);
  assert.deepEqual(c.products.map((p) => p.slug), SLUGS);
  assert.equal(c.products[0].url, `${B}/tr/urun/x-cape-katlanir-tabanli-sisme-bot/`);
  assert.equal(M.parseProductUrl('https://example.com/tr/urun/x/'), null, 'başka alan adı');
  assert.equal(M.parseProductUrl('/tr/urun/x-cape-ahsap-tabanli-sisme-bot/2250511b/'), null, 'çeşit sayfası ürün listesine girmez');
});

test('marintek: çeşit listeli ürün sayfası (ahşap tabanlı) ayrıştırılır', () => {
  const p = page('x-cape-ahsap-tabanli-sisme-bot');
  assert.equal(p.title, 'X-Cape Ahşap tabanlı şişme bot');
  assert.equal(p.brand, 'X-Cape');
  assert.deepEqual(p.variants.map((v) => v.sku), ['2250511B', '2250512B', '2250513B', '2250514B', '2250515B']);
  const v = p.variants[0];
  assert.equal(v.usd, 749.15);
  assert.equal(v.tl, 46191.66);
  assert.equal(v.inStock, true);
  assert.equal(v.stockText, 'Stokta');
  assert.deepEqual(v.attrs.slice(0, 2), [['Renk', 'Koyu Gri-Açık Gri'], ['Boy (cm)', '230']]);
  assert.match(v.images[0], /^https:\/\/marintek\.store\/media\/urun\/37\/[0-9a-f]{64}-800\.webp$/);
  assert.equal(M.variantName(p, p.variants[4]), 'X-Cape Ahşap Tabanlı Şişme Bot 270 cm Koyu Gri-Açık Gri');
  for (const x of p.variants) assert.equal(M.checkVat(x.usd, x.tl, RATE), true, x.sku);
});

test('marintek: tek ürünlü sayfa (koltuk) JSON verisinden ayrıştırılır', () => {
  const p = page('x-cape-koltuk');
  assert.equal(p.variants.length, 1);
  const v = p.variants[0];
  assert.deepEqual([v.sku, v.usd, v.tl, v.inStock], ['2250615B', 588.98, 36315.78, true]);
  assert.equal(v.images.length, 2);
  assert.deepEqual(p.props, [['Boy', '47 cm'], ['En', '81 cm'], ['Yükseklik', '37 cm']]);
  assert.equal(M.variantName(p, v), 'X-Cape Koltuk');
  const it = M.toMarintekItem(p, v, 34500, { local: (u) => `/img/${u.length}` });
  assert.equal(it.source, 'marintek');
  assert.equal(it.brand, 'X-Cape');
  assert.equal(it.group, 'sisme-bot');
  assert.equal(it.listPrice, null);
  assert.ok(it.images.every((i) => i.startsWith('/img/')), 'hotlink yok');
  assert.match(it.desc, /^<p>X-Cape koltuk\. Fiber tabanlı botlarla kombine edilebilir<\/p><h2>Teknik bilgiler<\/h2><ul><li>Boy: 47 cm<\/li>/);
  assert.doesNotMatch(it.desc, /<img|<a /);
  assert.equal(it.url, `${B}/tr/urun/x-cape-koltuk/2250615b/`);
});

test('marintek: tüm örnek sayfalarda 13 çeşit, hepsi USD + KDV ile tutarlı', () => {
  const all = SLUGS.flatMap((s) => page(s).variants);
  assert.equal(all.length, 13);
  assert.ok(all.every((v) => v.inStock && M.checkVat(v.usd, v.tl, RATE)));
  assert.equal(M.derivedRate(all), 51.3823, 'sayfa oranından türetilen kur TCMB ile aynı');
  assert.equal(M.derivedRate([]), null);
});

test('marintek: "Stokta" yazmayan ya da JSON-LD\'de stok dışı çeşit stokta sayılmaz', () => {
  const html = fx('x-cape-ahsap-tabanli-sisme-bot.html');
  // 2250513B kartında stok metni "Tükendi"
  const i = html.indexOf('2250513B</a>');
  const changed = html.slice(0, i) + html.slice(i).replace('<p class="cesit-stok s-in">Stokta</p>', '<p class="cesit-stok s-out">Tükendi</p>');
  const v = page('x-cape-ahsap-tabanli-sisme-bot', changed).variants;
  assert.deepEqual(v.map((x) => x.inStock), [true, true, false, true, true]);
  // JSON-LD'de 2250511B OutOfStock: kart "Stokta" dese de stok dışı
  const ld = html.replace(/("sku": "2250511B", "priceCurrency": "TRY", "price": "[0-9.]+", "availability": "https:\/\/schema\.org\/)InStock/, '$1OutOfStock');
  assert.notEqual(ld, html);
  assert.equal(page('x-cape-ahsap-tabanli-sisme-bot', ld).variants[0].inStock, false);
  const k = fx('x-cape-koltuk.html').replace('"stock": "in"', '"stock": "out"');
  assert.equal(page('x-cape-koltuk', k).variants[0].inStock, false);
});

// Sitedeki X-Cape ürünleri (2026-12-18 canlı fiyatlarından bir kısmı)
const OURS = [
  { sku: '2250511B', name: 'X-Cape Ahşap Tabanlı 230 cm Şişme Bot', source: 'su', price: 44435.52, in_stock: true },
  { sku: '2250516B', name: 'X-Cape Ahşap Tabanlı 270 cm Şişme Bot', source: 'su', price: 54310.08, in_stock: true },
  { sku: '2250551B', name: 'X-Cape Alüminyum Tabanlı 230 cm Şişme Bot', source: 'su', price: 45916.7, in_stock: false },
];
const allVariants = () => SLUGS.flatMap((s) => {
  const p = page(s);
  return p.variants.map((v) => ({ ...v, slug: s, brand: p.brand, name: M.variantName(p, v) }));
});

test('marintek: karar — fiyat, açma/kapama, yeni ürün', () => {
  const r = M.planMarintek({ ours: OURS, variants: allVariants(), rate: RATE, indirim: 5 });
  assert.deepEqual(r.prices.get('2250511B'), { price: 43882.08, listPrice: null });
  assert.equal(r.stock.get('2250511B'), true);
  assert.equal(r.stock.get('2250516B'), false, "marintek'te olmayan X-Cape kodu satıştan kalkar");
  assert.equal(r.prices.has('2250516B'), false, 'kapanan üründe fiyat kaynağında kalır');
  assert.equal(r.stock.get('2250551B'), true, "marintek'te stokta olan açılır");
  assert.equal(r.prices.get('2250551B').price, M.marintekPrice(772.03, RATE, 5));
  assert.deepEqual(r.add.map((v) => v.sku).sort(), ['2250512B', '2250513B', '2250514B', '2250515B', '2250552B', '2250571B', '2250572B', '2250581B', '2250582B', '2250614B', '2250615B'].sort());
  assert.equal(r.warnings.length, 0);
  assert.equal(r.map['2250511B'], 'x-cape-ahsap-tabanli-sisme-bot');
});

test('marintek: KDV doğrulaması tutmazsa fiyat yazılmaz, yeni ürün eklenmez', () => {
  const vs = allVariants().map((v) => (v.sku === '2250511B' || v.sku === '2250615B' ? { ...v, tl: v.tl / 1.2 } : v));
  const r = M.planMarintek({ ours: OURS, variants: vs, rate: RATE, indirim: 5 });
  assert.equal(r.prices.get('2250511B').price, 44435.52, 'mevcut fiyat kalır');
  assert.equal(r.stock.get('2250511B'), true, 'stok yine marintekten');
  assert.ok(!r.add.some((v) => v.sku === '2250615B'));
  assert.equal(r.warnings.length, 2);
  assert.equal(r.rows.find((x) => x.sku === '2250511B').check, 'TUTMADI');
});

test('marintek: kur yedeği — TCMB yokken sayfa oranı, kur hiç yoksa fiyat güncellenmez', () => {
  const vs = allVariants();
  const page = M.derivedRate(vs);
  const r = M.planMarintek({ ours: OURS, variants: vs, rate: page, indirim: 5 });
  assert.equal(r.prices.get('2250511B').price, 43882.08);
  const none = M.planMarintek({ ours: OURS, variants: vs, rate: null, indirim: 5 });
  assert.equal(none.prices.get('2250511B').price, 44435.52, 'kur yok: fiyat değişmez');
  assert.equal(none.add.length, 0, 'kur yok: yeni ürün eklenmez');
});

test('marintek: %50 / %200 fiyat koruması', () => {
  const ours = [{ ...OURS[0], price: 20000 }];
  const r = M.planMarintek({ ours, variants: allVariants(), rate: RATE, indirim: 5 });
  assert.deepEqual(r.prices.get('2250511B'), { price: 20000, listPrice: null });
  assert.equal(r.stock.get('2250511B'), true, 'son durum korunur');
  assert.equal(r.warnings.length, 1);
});

test('marintek: kısmi okuma — okunamayan sayfanın ürünleri korunur, eksik kod kapatılmaz', () => {
  const vs = allVariants().filter((v) => v.slug !== 'x-cape-aluminyum-tabanli-sisme-bot');
  const r = M.planMarintek({ ours: OURS, variants: vs, rate: RATE, indirim: 5, failedSlugs: ['x-cape-aluminyum-tabanli-sisme-bot'], prevMap: { '2250551B': 'x-cape-aluminyum-tabanli-sisme-bot' } });
  assert.deepEqual(r.prices.get('2250551B'), { price: 45916.7, listPrice: null }, 'okunamayan sayfa: son durum');
  assert.equal(r.stock.get('2250551B'), false);
  assert.equal(r.stock.get('2250516B'), true, 'okunamayan sayfa varken marintekte bulunmayan kod kapatılmaz');
  assert.equal(r.prices.get('2250511B').price, 43882.08, 'okunan sayfalar güncellenir');
});

test('marintek: son çekimle tur (fresh=false) — günün kuruyla yeniden fiyat, yeni ürün yok; kaldırılan ürün eklenmez', () => {
  const r = M.planMarintek({ ours: OURS, variants: allVariants(), rate: 52, checkRate: RATE, indirim: 5, fresh: false });
  assert.equal(r.prices.get('2250511B').price, M.marintekPrice(749.15, 52, 5));
  assert.equal(r.add.length, 0);
  const rm = M.planMarintek({ ours: OURS, variants: allVariants(), rate: RATE, indirim: 5, removed: new Set(['2250615B']) });
  assert.ok(!rm.add.some((v) => v.sku === '2250615B'));
});

test('marintek: X-Cape ürünü tanıma', () => {
  assert.equal(M.isXCape({ brand: 'X-Cape', name: 'a' }), true);
  assert.equal(M.isXCape({ brand: null, name: 'X-Cape 230 cm Katlanır Tabanlı Bot' }), true);
  assert.equal(M.isXCape({ brand: 'Sublue', name: 'Sublue Swii' }), false);
  assert.equal(M.isXCape({ source: 'marintek', name: 'b' }), true);
});

// ---------------------------------------------------------------------------------------------------------------------------------
// Tüm katalog (Emre'nin kararı, 2026-12-21)
const fx2 = (f) => readFileSync(new URL(`./fixtures/marintek2/${f}`, import.meta.url), 'utf8');
const page2 = (slug, html = fx2(`${slug}.html`)) => M.parseMarintekProduct(html, `${B}/tr/urun/${slug}/`);
const C = await import('../lib/sync/marintek-cats.js');
const RATES = { USD: 51.4011, EUR: 55.1148 };
const SLUGS2 = ['mj38-jig-yem', 'hella-marine-ledli-merdiven-lambasi', 'm2-13', 'm2-13-2', 'minn-kota-riptide-instinct', 'krom-paslanmaz-cilasi', 'vetus-yag-filtreleri', 'minnkota-elektrikli-distan-takma-motor', 'michigan-wheel-pervane-2', 'bravo-gp-5-sisme-bot-pompasi', 'tente-citcit-parcalari', 'minn-kota-riptide-terrova'];
const variants2 = () => SLUGS2.flatMap((s) => {
  const p = page2(s);
  return p.variants.map((v) => ({ sku: v.sku, slug: s, cur: v.cur, fx: v.fx, usd: v.usd, tl: v.tl, inStock: v.inStock, brand: p.brand, name: M.variantName(p, v) }));
});

test('marintek katalog: döviz (USD / EUR) ve TCMB USD + EUR okunur', () => {
  assert.deepEqual(M.parseFx('€ 0,84 + KDV'), { cur: 'EUR', amount: 0.84 });
  assert.deepEqual(M.parseFx('$ 1.234,50 + KDV'), { cur: 'USD', amount: 1234.5 });
  assert.deepEqual(M.parseFx('<s>$ 900,00</s> $ 749,15 + KDV'), { cur: 'USD', amount: 749.15 }, 'üstü çizili eski fiyat okunmaz');
  assert.equal(M.parseFx('1.044,97 TL'), null);
  assert.equal(M.parseUsd('€ 15,80 + KDV'), null, 'euro dolar sayılmaz');
  assert.deepEqual(M.parseTcmb(fx2('tcmb.xml')), { USD: 51.4011, EUR: 55.1148, date: '18.12.2026' });
});

test('marintek katalog: ürün sayfaları — gerçek kodlar, EUR/USD, teklif, stok, yol', () => {
  const v = page2('vetus-yag-filtreleri');
  assert.deepEqual(v.variants.map((x) => x.sku).slice(0, 2), ['VED/STM0051', 'VED/STM4910'], 'kod birebir (eğik çizgili kod dahil, önek yok)');
  assert.deepEqual([v.variants[0].cur, v.variants[0].fx, v.variants[0].tl, v.variants[0].usd], ['EUR', 15.8, 1044.97, null]);
  assert.deepEqual(v.crumbs.map((c) => c.mt), ['vetus-motor', 'yedek-parca']);
  const m = page2('m2-13');
  assert.deepEqual([m.variants[0].sku, m.variants[0].cur, m.variants[0].fx, m.variants[0].inStock, m.variants[0].stockText], ['1566514D', 'EUR', 5370, false, 'Tükendi']);
  const q = page2('m2-13-2').variants[0];
  assert.deepEqual([q.cur, q.fx, q.tl, q.inStock, q.stockText], [null, null, null, false, 'Teklif ile']);
  const i = page2('minn-kota-riptide-instinct').variants;
  assert.ok(i.length === 3 && i.every((x) => !x.inStock && x.cur === null && x.stockText === 'Teklif ile'));
  const j = page2('mj38-jig-yem');
  assert.equal(j.variants.length, 18);
  assert.deepEqual([j.variants[0].sku, j.variants[0].cur, j.variants[0].fx, j.variants[0].tl, j.variants[0].inStock], ['34281201', 'USD', 7.05, 434.9, true]);
  assert.deepEqual(page2('michigan-wheel-pervane-2').crumbs.map((c) => c.mt), ['motor-aksami', 'pervane', 'michigan-wheel-pervaneler', 'yamaha-outboard']);
  // Örnek 12 sayfanın tüm fiyatlı çeşitleri TCMB efektif satışla KDV doğrulamasından geçer (küçük tutarlar dahil: $0,60).
  const all = variants2();
  const priced = all.filter((x) => x.cur);
  assert.equal(priced.length, 50);
  assert.equal(all.length, 60);
  for (const x of priced) assert.equal(M.checkVat(x.fx, x.tl, RATES[x.cur]), true, `${x.sku} ${x.cur} ${x.fx} ${x.tl}`);
  assert.deepEqual(M.derivedRates(all), { USD: 51.4011, EUR: 55.1148 });
});

test('marintek katalog: fiyat — USD/EUR × 1,20 × kur × 0,95; yalnız TL × 0,95; teklif ürünü fiyatsız', () => {
  const v = (o) => M.variantPrice(o, RATES, RATES, 5);
  assert.deepEqual(v({ cur: 'EUR', fx: 15.8, tl: 1044.97 }), { valid: true, price: 992.73, why: '' }, '15,80 € × 1,20 × 55,1148 × 0,95');
  assert.equal(M.marintekPrice(15.8, 55.1148, 5), 992.73);
  assert.deepEqual(v({ cur: 'USD', fx: 20.83, tl: 1284.82 }), { valid: true, price: 1220.58, why: '' });
  assert.deepEqual(v({ cur: 'TRY', fx: null, tl: 1284.82 }), { valid: true, price: 1220.58, why: '' }, 'yalnız TL: TL × 0,95');
  assert.deepEqual(v({ cur: null, fx: null, tl: null }), { valid: false, price: null, why: 'fiyat yok' });
  assert.equal(v({ cur: 'EUR', fx: 15.8, tl: 1044.97 / 1.2 }).why, 'KDV tutmadı', 'TL KDV hariç görünüyorsa yazılmaz');
  assert.equal(M.variantPrice({ cur: 'EUR', fx: 15.8, tl: 1044.97 }, { USD: 51.4 }, { USD: 51.4 }, 5).why, 'EUR kuru yok');
  // Yalnız TL fiyatı olan sayfa (JSON'da cur yok): TRY.
  const html = fx2('krom-paslanmaz-cilasi.html').replace('"cur": "USD", "fx_sale": "$ 20,83"', '"cur": null, "fx_sale": null');
  const t = page2('krom-paslanmaz-cilasi', html).variants[0];
  assert.deepEqual([t.cur, t.fx, t.tl], ['TRY', null, 1284.82]);
  assert.equal(v(t).price, 1220.58);
  // Kuruş yuvarlaması: $0,60 (gerçekte ~$0,6003) → %1 dışı ama kuruş payı içinde; $0,60 için 0,40 TL fark kabul edilmez.
  assert.equal(M.checkVat(0.6, 37.01, 51.4011), true);
  assert.equal(M.checkVat(0.6, 37.6, 51.4011), false);
});

test('marintek katalog: kategori ağacı — 31 üst / 279 alt; bölüm grupları, eşlemeler, katlama', () => {
  const tree = C.parseMarintekTree(fx2('kategoriler.html'));
  assert.equal(tree.length, 31);
  assert.equal(tree.reduce((n, t) => n + t.subs.length, 0), 279);
  const built = C.buildMarineTree(tree, new Set(['elektronik', 'aksesuar']));
  // Şişme Bot ve Minn Kota Motor var olan gruplara eşlenir (bölümde yok); sonda "Diğer Tekne Malzemeleri".
  assert.equal(built.groups.length, 30);
  assert.ok(!built.groups.some((g) => g.mt === 'sisme-bot' || g.mt === 'minn-kota-motor'));
  assert.equal(built.groups.at(-1).slug, 'tekne-diger');
  assert.equal(built.groups.reduce((n, g) => n + g.subs.length, 0), 276, 'Şişme Bot (2) ve Elektrikli Dıştan Takma Motor (1) çıkar');
  const bal = built.groups.find((g) => g.mt === 'balikcilik');
  assert.equal(bal.slug, 'tekne-balikcilik');
  assert.deepEqual(bal.subs.slice(0, 2).map((s) => [s.slug, s.name]), [['balik-bulucu', 'Balık Bulucu'], ['cannon-downrigger', 'Cannon Downrigger']]);
  for (const g of built.groups) {
    assert.match(g.slug, /^tekne-[a-z0-9-]+$/);
    assert.equal(new Set(g.subs.map((s) => s.slug)).size, g.subs.length, g.slug);
    for (const s of g.subs) assert.match(s.slug, /^[a-z0-9-]{1,60}$/), assert.notEqual(s.slug, 'diger');
  }
  // Ad düzeltmeleri: Türkçe bağlaç küçük, bariz yazım hataları.
  const names = built.groups.flatMap((g) => g.subs.map((s) => s.name));
  assert.ok(names.includes('Temizlik/Bakım Kimyasalları') && names.includes('Duş ve Duş Yuvası') && names.includes('VHF Aksesuarları'));
  assert.ok(!names.some((n) => / Ve /.test(n)));
  // Yer: üst → grup, ikinci seviye → alt grup, derin seviye ikinciye katlanır; eşlemeler.
  const P = (c) => C.placeMarintek(c);
  assert.deepEqual(P(['elektrik', 'ic-aydinlatma', 'ledli-lamba']), { group: 'tekne-elektrik', subgroup: 'ic-aydinlatma', known: true, mapped: false });
  assert.deepEqual(P(['motor-aksami', 'pervane', 'michigan-wheel-pervaneler', 'yamaha-outboard']).subgroup, 'pervane');
  assert.deepEqual(P(['sisme-bot', 'sisme-bot-ekipmanlari']), { group: 'sisme-bot', subgroup: null, known: true, mapped: true });
  assert.equal(P(['minn-kota-motor']).group, 'deniz-motoru');
  assert.equal(P(['balikcilik', 'elektrikli-distan-takma-motor']).group, 'deniz-motoru');
  assert.equal(P(['vetus-motor']).group, 'deniz-motoru', 'Vetus deniz motorları');
  assert.deepEqual(P(['vetus-motor', 'yedek-parca']), { group: 'tekne-vetus-motor', subgroup: 'yedek-parca', known: true, mapped: false });
  assert.deepEqual(P(['cayro-dengeleyici']), { group: 'tekne-cayro-dengeleyici', subgroup: 'diger', known: true, mapped: false });
  assert.deepEqual(P(['yeni-ust-kategori', 'x']), { group: 'tekne-diger', subgroup: 'diger', known: false, mapped: false });
  assert.deepEqual(P(['elektrik', 'yeni-alt']), { group: 'tekne-elektrik', subgroup: 'diger', known: false, mapped: false });
  assert.equal(P([]).group, 'tekne-diger');
});

test('marintek katalog: site kategorileri — gruplar, alt gruplar, bölüm; başlık kuralı yok, çakışma yok', async () => {
  const groups = (await import('../lib/sync/groups.js')).default;
  const { SUBGROUPS, subgroupFor, subgroupName } = await import('../lib/sync/subgroups.js');
  const { DEPARTMENTS, toDepartments } = await import('../lib/departments.js');
  const slugs = groups.map((g) => g.slug);
  assert.equal(new Set(slugs).size, slugs.length, 'grup adresleri tekil');
  const marine = groups.filter((g) => C.isMarineGroup(g.slug));
  assert.equal(marine.length, C.MARINE_GROUPS.length);
  assert.ok(marine.every((g) => g.pattern === null && g.text.length === 2 && g.text[1].includes('1.500 TL altındaki her ürün için 300 TL')));
  assert.match(marine.find((g) => g.slug === 'tekne-kitap').text[0], /^Kitap kategorisinde İngilizce ve Türkçe alt kategorilerindeki ürünler listelenir\./);
  const dept = DEPARTMENTS.find((d) => d.key === 'tekne');
  assert.equal(dept.name, 'Tekne ve Yat Malzemeleri');
  assert.deepEqual(dept.groups, ['su-alti-scooter', 'deniz-motoru', 'sisme-bot', 'su-alti-kamera', ...C.MARINE_GROUPS]);
  for (const g of ['su-alti-scooter', 'deniz-motoru', 'sisme-bot', 'su-alti-kamera']) assert.equal(DEPARTMENTS.filter((d) => d.groups.includes(g)).length, 1, g);
  assert.equal(DEPARTMENTS.some((d) => d.key === 'deniz' || d.name === 'Deniz Araçları'), false, 'Deniz Araçları başlığı kaldırıldı');
  const menu = toDepartments([{ slug: 'tekne-elektrik', name: 'Elektrik', n: 900 }, { slug: 'sisme-bot', name: 'Şişme Bot', n: 50 }]);
  assert.deepEqual(menu.map((d) => d.key), ['tekne']);
  assert.deepEqual(menu[0].items.map((c) => c.slug), ['sisme-bot', 'tekne-elektrik']);
  assert.equal(SUBGROUPS['tekne-elektrik'].length, 16);
  assert.equal(subgroupName('tekne-elektrik', 'ic-aydinlatma'), 'İç Aydınlatma');
  assert.equal(subgroupFor('tekne-elektrik', 'Hella Marine İç Aydınlatma Ledli Lamba'), 'diger', 'başlıkla alt grup seçilmez (marintek yerinden yazılır)');
  // Başlık kuralları başka kaynaktan ürünü bu gruplara almaz.
  const { groupFromTitle } = await import('../lib/sync/title-groups.js');
  for (const n of ['Elektrikli sintine pompası', 'Can yeleği 150N', 'Paslanmaz çapa 10 kg']) assert.ok(!C.isMarineGroup(groupFromTitle(n, 'aksesuar') || 'aksesuar'), n);
});

test('marintek katalog: ad, açıklama ve kaynak ürünü (gerçek kod, kategori, yerel fotoğraf)', () => {
  const h = page2('hella-marine-ledli-merdiven-lambasi');
  const names = h.variants.map((v) => M.variantName(h, v));
  assert.equal(new Set(names).size, names.length, 'çeşit adları tekil');
  assert.equal(names[0], 'Hella Marine Ledli merdiven lambası - Led Soğuk Beyaz');
  const k = page2('krom-paslanmaz-cilasi');
  assert.equal(M.variantName(k, k.variants[0]), 'Star Brite Krom, paslanmaz cilası', 'marka başta, başlık birebir');
  // İnç işareti (Emre'nin kararı, 2026-12-25): yalnız ad düzeltilir, açıklama birebir.
  for (const [x, y] of [['Ø 1/2¨', 'Ø 1/2"'], ['Ø 1¨¼', 'Ø 1¼"'], ['Diş 1 1/2“, Boy 3', 'Diş 1 1/2", Boy 3'], ['1”x30 mm', '1"x30 mm'], ["1.5''", '1.5"'], ['5/16´´', '5/16"'], ['1½¨', '1½"'], ['“Model 2” kapak', '“Model 2” kapak'], ['Tip 2 “Mini” kapak', 'Tip 2 “Mini” kapak'], ['1/2 “ x 20mm', '1/2" x 20mm'], ['8´li paket', '8´li paket'], ['Joystick’li', 'Joystick’li'], ['1/2"', '1/2"']]) assert.equal(M.inchMarks(x), y);
  const vana = { title: 'Küresel vana', brand: 'Osculati', desc: [], props: [], variants: ['1/2¨', '1¨¼'].map((x, i) => ({ sku: `17368${i}`, attrs: [['Ø', x]] })) };
  assert.deepEqual(vana.variants.map((v) => M.variantName(vana, v)), ['Osculati Küresel vana - Ø 1/2"', 'Osculati Küresel vana - Ø 1¼"']);
  assert.match(M.variantDesc(vana, vana.variants[0]), /Ø: 1\/2¨/);
  assert.equal(M.baseName({ title: 'Minnkota E0-24 elektrikli dıştan takma motor', brand: 'Minn Kota' }), 'Minnkota E0-24 elektrikli dıştan takma motor', 'marka zaten başlıkta');
  assert.equal(M.baseName({ title: 'Hella UPL150 çalışma lambası', brand: 'Hella Marine' }), 'Hella UPL150 çalışma lambası', 'marka tekrarı yok');
  assert.equal(M.baseName({ title: 'PIS SU TANKI SEVIYE GÖSTERGESI', brand: 'Osculati' }), 'Osculati Pis Su Tankı Seviye Göstergesi', 'BÜYÜK harfli başlık: Türkçe başlık düzeni');
  assert.equal(M.baseName({ title: 'HORTUM KELEPÇESİ AISI316 12MM', brand: 'Osculati' }), 'Osculati Hortum Kelepçesi AISI316 12MM', 'model kodları korunur');
  assert.equal(M.baseName({ title: 'Pis su tankı seviye göstergesi.24V', brand: 'Osculati' }), 'Osculati Pis su tankı seviye göstergesi. 24V');
  assert.equal(M.fixDots('M.WHEEL KOD 101027, M2.13, marintek.store'), 'M.WHEEL KOD 101027, M2.13, marintek.store', 'kısaltma, sayı ve adres bozulmaz');
  assert.equal(C.joinNames(['Makara', 'Stoper ve Kilit', 'Vinç Kolu']), 'Makara, Stoper ve Kilit, Vinç Kolu');
  assert.equal(C.joinNames(['İngilizce', 'Türkçe']), 'İngilizce ve Türkçe');
  assert.equal(C.joinNames(['A', 'Sigorta, Panel, Switch ve Aksesuarları', 'B']), 'A; Sigorta, Panel, Switch ve Aksesuarları; B', 'virgüllü ad varsa noktalı virgül');
  assert.equal(C.fixName('Tank, Esnek'), 'Esnek Tank');
  assert.equal(C.fixName('Su Tankları, Plastik'), 'Plastik Su Tankları');
  assert.equal(C.fixName('Tanklar, Portatif'), 'Portatif Tanklar');
  for (const g of C.MARINE.groups) {
    const t = C.marineGroupText(g)[0];
    assert.doesNotMatch(t, / ve [^,;]* ve /, `"ve … ve": ${g.slug}`);
    assert.doesNotMatch(t, /, (Esnek|Plastik|Portatif)[;,]/, `ters ad: ${g.slug}`);
    assert.doesNotMatch(t, /\s[,;]|[,;]\S|  /, `noktalama/boşluk: ${g.slug}`);
    if (g.subs.some((x) => x.name.includes(','))) assert.ok(t.includes('; '), `virgüllü adlar noktalı virgülle: ${g.slug}`);
    else assert.ok(!t.includes(';'), g.slug);
    for (const x of [g, ...g.subs]) {
      assert.doesNotMatch(x.name, /^[^,]+, \p{L}+$/u, `"Ad, Sıfat" kalmasın: ${x.name}`);
      assert.doesNotMatch(x.name, / Ve |\s{2}|^\s|\s$|Bakim|Mlz\.|Vhf/, `yazım: ${x.name}`);
    }
  }
  const t = page2('minn-kota-riptide-terrova');
  assert.doesNotMatch(M.variantDesc(t, t.variants[0]), /http|linke|<a /, 'bağlantı ve bağlantı cümlesi alınmaz');
  const m = page2('m2-13');
  const d = M.variantDesc(m, m.variants[0]);
  assert.match(d, /^<p>Vetus Diesel M2\.13 deniz motoru<\/p><ul><li>Motor hacmi: 635 cm³<\/li><li>Bor x strok: 76 mm x 70 mm<\/li>/, 'açıklama birebir; "Ad: değer" satırları liste');
  const it = M.toMarintekItem(k, k.variants[0], 1220.58, { local: (u) => `/img/${u.slice(-20)}`, place: C.placeMarintek(k.crumbs.map((c) => c.mt)) });
  assert.deepEqual([it.sku, it.source, it.group, it.subgroup, it.brand, it.price, it.listPrice, it.inStock], ['6543208', 'marintek', 'tekne-boya-bakim', 'temizlik-bakim-kimyasallari', 'Star Brite', 1220.58, null, true]);
  assert.deepEqual(it.subcategories, ['Boya/Bakım', 'Temizlik/Bakım Kimyasalları'], 'marintek kategori yolu (ad düzeltmeli)');
  assert.ok(it.images.length && it.images.every((x) => x.startsWith('/img/')), 'hotlink yok');
  assert.equal(it.url, `${B}/tr/urun/krom-paslanmaz-cilasi/6543208/`);
  const v = page2('vetus-yag-filtreleri');
  assert.equal(M.toMarintekItem(v, v.variants[0], 992.73, { place: C.placeMarintek(['vetus-motor', 'yedek-parca']) }).sku, 'VED/STM0051');
});

test('marintek katalog: karar — EUR fiyatlar, teklif/tükendi, çakışan kod eklenmez, kaldırılan eklenmez', () => {
  const vs = variants2();
  const ours = [
    { sku: '1364183', name: 'Hella Marine Ledli merdiven lambası - Led Soğuk Beyaz', source: 'marintek', price: 3000, in_stock: true },
    { sku: '1566514D', name: 'Vetus M2.13', source: 'marintek', price: 330000, in_stock: true },
    { sku: '7453372B', name: 'Minn Kota Riptide INSTINCT', source: 'marintek', price: 250000, in_stock: true },
    { sku: 'GONE-1', name: 'Eski ürün', source: 'marintek', price: 100, in_stock: true },
  ];
  const blocked = new Map([['6543208', 'çakışma: aynı ürün kodu, at 6543208']]);
  const r = M.planMarintek({ ours, variants: vs, rates: RATES, indirim: 5, blocked, removed: new Set(['6688019']) });
  assert.deepEqual(r.prices.get('1364183'), { price: 3282.91, listPrice: null });
  assert.equal(r.stock.get('1364183'), true);
  assert.equal(r.prices.get('1566514D').price, 337401.78, 'stok dışı üründe de fiyat güncellenir');
  assert.equal(r.stock.get('1566514D'), false, 'Tükendi → satıştan kalkar');
  assert.equal(r.prices.get('7453372B').price, 250000, 'teklif ürünü: fiyat yazılmaz');
  assert.equal(r.stock.get('7453372B'), false, 'teklif ürünü satılmaz');
  assert.equal(r.stock.get('GONE-1'), false, "marintek'te yok → kapanır");
  const added = new Set(r.add.map((x) => x.sku));
  assert.ok(added.has('VED/STM0051') && added.has('34281201') && added.has('1036897'));
  assert.ok(!added.has('6543208'), 'çakışan kod eklenmez');
  assert.ok(!added.has('6688019'), 'kaldırılan eklenmez');
  assert.ok(!added.has('1566711D') && !added.has('7453387B'), 'fiyatsız (teklif) çeşit eklenmez');
  assert.equal(r.warnings.length, 0, 'teklif ürünleri uyarı üretmez');
  assert.ok(r.counts.quote >= 10 && r.counts.blocked === 1 && r.counts.removed === 1);
  assert.equal(r.rows.find((x) => x.sku === '6543208').stock, 'eklenmez (çakışma: aynı ürün kodu, at 6543208)');
  // Son tarama turu (fresh=false): yeni ürün yok, fiyat günün kuruyla.
  const r2 = M.planMarintek({ ours, variants: vs, rates: { USD: 52, EUR: 56 }, checkRates: RATES, indirim: 5, fresh: false });
  assert.equal(r2.add.length, 0);
  assert.equal(r2.prices.get('1364183').price, M.marintekPrice(52.25, 56, 5));
});

test('marintek katalog: çakışma — aynı kod, kod = mpn, aynı ad, aynı marka + model; ilgisiz ürün eklenir', async () => {
  const { findConflicts, chooseRates } = await import('../lib/sync/marintek-apply.js');
  const vs = [
    { sku: '6543208', name: 'Star Brite Krom, paslanmaz cilası', brand: 'Star Brite' },
    { sku: '7453306', name: 'Minnkota E0-24 elektrikli dıştan takma motor', brand: 'Minn Kota' },
    { sku: '1210-0001-P', name: 'Jabsco Impeller 1210-0001-P', brand: 'Jabsco' },
    { sku: '2250511B', name: 'X-Cape Ahşap Tabanlı Şişme Bot 230 cm', brand: 'X-Cape' },
    { sku: '1566514D', name: 'Vetus M2.13', brand: 'Vetus' },
    { sku: '34281201', name: 'Protackle MJ38 Jig Yem - Boy 15cm, Renk 01', brand: 'Protackle' },
  ];
  const others = [
    { sku: 'ATALAR6543208', name: 'Başka ad', brand: '', mpn: null, source: 'at' },
    { sku: 'X1', name: 'Bir şey', brand: 'Minn Kota', mpn: '7453306', source: 'su' },
    { sku: 'X2', name: 'jabsco impeller 1210-0001-p', brand: 'Jabsco', mpn: null, source: 'bati' },
    { sku: 'X3', name: 'Vetus M2.13 Dizel Deniz Motoru', brand: 'Vetus', mpn: null, source: 'su' },
    { sku: 'X4', name: 'Protackle Jig', brand: 'Protackle', mpn: null, source: 'bati' },
  ];
  const c = findConflicts(vs, others);
  assert.deepEqual(c.get('6543208'), { reason: 'aynı ürün kodu', sku: 'ATALAR6543208', source: 'at', name: 'Başka ad' });
  assert.equal(c.get('7453306').reason, 'kod = üretici parça no');
  assert.equal(c.get('1210-0001-P').reason, 'aynı ad');
  assert.equal(c.get('1566514D').reason, 'aynı marka + model');
  assert.equal(c.has('34281201'), false);
  assert.equal(c.has('2250511B'), false);
  // Kurlar: fiyat TCMB; doğrulama sayfa oranı TCMB'ye %2'den yakınsa sayfa oranı.
  assert.deepEqual(chooseRates({ USD: 51.4, EUR: 55.1 }, { USD: 51.41, EUR: 60 }), { rates: { USD: 51.4, EUR: 55.1 }, checkRates: { USD: 51.41, EUR: 55.1 }, source: { USD: 'TCMB', EUR: 'TCMB' } });
  assert.deepEqual(chooseRates(null, { USD: 51.41 }), { rates: { USD: 51.41 }, checkRates: { USD: 51.41 }, source: { USD: 'sayfa oranı' } });
});

test('marintek katalog: geçersiz tur eşikleri (tam katalog ölçeği) ve toplu kapatma koruması', () => {
  assert.equal(M.invalidScan({ total: 4311, failed: 216 }), false, '%5 içi geçerli');
  assert.equal(M.invalidScan({ total: 4311, failed: 217 }), true);
  assert.equal(M.invalidScan({ total: 40, failed: 20 }), false, 'küçük taramada en az 20 sayfa payı');
  assert.equal(M.invalidScan({ total: 40, failed: 21 }), true);
  assert.equal(M.massClose(9000, 1800), false);
  assert.equal(M.massClose(9000, 1801), true);
  assert.equal(M.massClose(100, 50), false);
  assert.equal(M.massClose(100, 51), true);
});

// Sahte marintek: site haritası dizini → iki ürün site haritası → "Tüm kategoriler" → ürün sayfaları.
const sitemapIndex = `<?xml version="1.0"?><sitemapindex><sitemap><loc>${B}/sitemap-sayfalar.xml</loc></sitemap><sitemap><loc>${B}/sitemap-urunler.xml</loc></sitemap><sitemap><loc>${B}/sitemap-urunler.xml?p=2</loc></sitemap><sitemap><loc>${B}/sitemap-cesitler.xml</loc></sitemap><sitemap><loc>https://example.com/sitemap-urunler.xml</loc></sitemap></sitemapindex>`;
const urlset = (slugs) => `<?xml version="1.0"?><urlset>${slugs.map((s) => `<url><loc>${B}/tr/urun/${s}/</loc></url><url><loc>${B}/en/product/${s}-en/</loc></url><url><loc>${B}/tr/urun/${s}/abc123/</loc></url>`).join('')}</urlset>`;
const ALL_SLUGS = [...SLUGS, ...SLUGS2];
const fakeSite = ({ fail = [], gone = [], slugs = ALL_SLUGS, throttle = {} } = {}) => {
  const calls = [];
  const fn = async (url) => {
    calls.push(url);
    const res = (status, body = '', headers = {}) => ({ ok: status >= 200 && status < 400, status, url, headers: { get: (k) => headers[k.toLowerCase()] ?? null }, text: async () => body });
    if (url === `${B}/sitemap.xml`) return res(200, sitemapIndex);
    if (url === `${B}/sitemap-urunler.xml`) return res(200, urlset(slugs.slice(0, 10)));
    if (url === `${B}/sitemap-urunler.xml?p=2`) return res(200, urlset(slugs.slice(10)));
    if (url === `${B}/tr/kategoriler/`) return res(200, fx2('kategoriler.html'));
    if (url === M.TCMB_URL) return res(200, fx2('tcmb.xml'));
    const slug = /\/tr\/urun\/([a-z0-9-]+)\/$/.exec(url)?.[1];
    if (throttle[slug] > 0) {
      throttle[slug]--;
      return res(429, '', { 'retry-after': '7' });
    }
    if (fail.includes(slug)) return res(503);
    if (gone.includes(slug)) return res(404);
    if (SLUGS.includes(slug)) return res(200, fx(`${slug}.html`));
    if (SLUGS2.includes(slug)) return res(200, fx2(`${slug}.html`));
    return res(404);
  };
  return { fn, calls };
};

test('marintek katalog: tarayıcı — site haritası, sırayla ve aralıklı, robots yasakları istenmez, sayfa sayfa teslim', async () => {
  const f = fakeSite({ throttle: { 'm2-13': 1 } });
  const waits = [];
  const pages = [];
  const r = await M.crawlMarintek({ fetchImpl: f.fn, sleep: async (ms) => waits.push(ms), delayMs: 1200, onPage: async (x) => pages.push(x) });
  assert.equal(r.total, 18);
  assert.equal(r.ok, 18);
  assert.equal(r.failed, 0);
  assert.equal(r.variants, 73, 'X-Cape 13 + örnek 60 çeşit');
  assert.ok(r.tree.includes('kat-dizin'));
  assert.equal(pages.length, 18);
  assert.ok(pages.every((p) => p.status === 'ok' && p.product.variants.length));
  assert.ok(waits.includes(7000), '429: Retry-After kadar beklenir');
  assert.equal(waits.filter((w) => w === 1200).length, 18 + 2 + 1, 'her istekten önce 1,2 sn (2 site haritası + ağaç + 18 sayfa)');
  assert.ok(f.calls.every((u) => !/\/(sepet|hesabim|odeme|giris|siparis|teklif|ara)\//.test(u) && !/example\.com|\/en\//.test(u)));
  assert.ok(!f.calls.some((u) => /\/tr\/urun\/[a-z0-9-]+\/[a-z0-9]+\/$/.test(u)), 'çeşit sayfaları ayrıca okunmaz');
});

test('marintek katalog: tarayıcı — okunamayan / kaldırılan sayfa, kısa liste ve art arda hata turu durdurur', async () => {
  const pages = [];
  const r = await M.crawlMarintek({ fetchImpl: fakeSite({ fail: ['krom-paslanmaz-cilasi'], gone: ['m2-13-2'] }).fn, sleep: async () => {}, onPage: async (x) => pages.push(x) });
  assert.deepEqual([r.ok, r.gone, r.failed], [16, 1, 1]);
  assert.deepEqual(r.failedSlugs, ['krom-paslanmaz-cilasi']);
  assert.deepEqual(pages.filter((p) => p.status !== 'ok').map((p) => [p.slug, p.status]).sort(), [['krom-paslanmaz-cilasi', 'failed'], ['m2-13-2', 'gone']]);
  await assert.rejects(M.crawlMarintek({ fetchImpl: fakeSite().fn, sleep: async () => {}, prevTotal: 4311 }), /yalnız 18 ürün var \(önceki tarama 4311\)/);
  await assert.rejects(M.crawlMarintek({ fetchImpl: fakeSite({ fail: ALL_SLUGS }).fn, sleep: async () => {}, maxStreak: 5 }), /art arda 5 ürün sayfası okunamadı/);
});

test('marintek katalog: takvim — Pzt/Çar/Cum 15:00 İstanbul, kaçırılan dilim bir kez, en çok 3 deneme', async () => {
  const S = await import('../lib/sync/marintek-schedule.js');
  const sched = S.parseSchedule('1,3,5@15:00');
  assert.deepEqual(sched, { days: [1, 3, 5], hour: 15, minute: 0 });
  assert.deepEqual(S.parseSchedule('bozuk'), sched, 'geçersiz ayar → varsayılan');
  const at = (s) => new Date(s);
  // 21.12.2026 Pazartesi; İstanbul UTC+3 → 15:00 = 12:00Z.
  assert.equal(S.lastSlot(at('2026-12-21T12:00:00Z'), sched).toISOString(), '2026-12-21T12:00:00.000Z');
  assert.equal(S.lastSlot(at('2026-12-21T11:59:00Z'), sched).toISOString(), '2026-12-18T12:00:00.000Z', 'pazartesi 14:59 → cuma dilimi');
  assert.equal(S.lastSlot(at('2026-12-24T09:00:00Z'), sched).toISOString(), '2026-12-23T12:00:00.000Z', 'perşembe → çarşamba');
  assert.equal(S.lastSlot(at('2026-12-27T20:00:00Z'), sched).toISOString(), '2026-12-25T12:00:00.000Z', 'pazar → cuma');
  assert.equal(S.nextSlot(at('2026-12-21T12:00:00Z'), sched).toISOString(), '2026-12-23T12:00:00.000Z');
  const now = at('2026-12-21T12:00:30Z');
  assert.deepEqual(S.marintekDue(now, [], sched), { due: true, slot: at('2026-12-21T12:00:00Z'), reason: 'takvim' });
  // Sunucu 15:00'te kapalıydı, 17:20'de açıldı: kaçırılan dilim bir kez çalışır.
  const late = at('2026-12-21T14:20:00Z');
  assert.equal(S.marintekDue(late, [{ started_at: '2026-12-18T12:00:05Z', status: 'done' }], sched).reason, 'kaçırılan dilim');
  assert.equal(S.marintekDue(late, [{ started_at: '2026-12-21T14:20:00Z', status: 'done' }], sched).due, false, 'yapıldıktan sonra tekrar yok');
  assert.equal(S.marintekDue(late, [{ started_at: '2026-12-21T14:00:00Z', status: 'running' }], sched).due, false, 'sürüyor');
  assert.equal(S.marintekDue(late, [{ started_at: '2026-12-21T14:00:00Z', status: 'invalid' }], sched).due, false, 'son denemeden beri 60 dk dolmadı');
  assert.equal(S.marintekDue(at('2026-12-21T15:01:00Z'), [{ started_at: '2026-12-21T14:00:00Z', status: 'invalid' }], sched).reason, 'yeniden deneme (2. deneme)');
  const three = [1, 2, 3].map((h) => ({ started_at: `2026-12-21T1${h + 1}:00:00Z`, status: 'invalid' }));
  assert.equal(S.marintekDue(at('2026-12-21T20:00:00Z'), three, sched).due, false, 'dilim başına en çok 3 deneme');
  assert.equal(S.marintekDue(at('2026-12-23T12:01:00Z'), three, sched).due, true, 'sonraki dilimde yeniden');
  // İlk dağıtım / uzun kapalılık: telafi taraması sonraki dilime 4 saatten az kala başlamaz (üst üste gelmesin).
  assert.match(S.marintekDue(at('2026-12-21T08:30:00Z'), [], sched).reason, /sonraki dilim 4 saatten yakın/, 'pazartesi 11:30: 15:00 beklenir');
  assert.equal(S.marintekDue(at('2026-12-21T08:30:00Z'), [], sched).due, false);
  assert.equal(S.marintekDue(at('2026-12-21T07:59:00Z'), [], sched).reason, 'kaçırılan dilim', 'pazartesi 10:59: telafi çalışır');
  assert.equal(S.marintekDue(at('2026-12-22T09:00:00Z'), [], sched).reason, 'kaçırılan dilim', 'salı: sonraki dilim çarşamba');
});

test('marintek katalog: ana sayfa payı — bölüm ürünleri havuzun en çok %10 u, ilk sıralarda da en çok %10', async () => {
  const { capShare, limitCapped } = await import('../lib/rails.js');
  const list = [...Array.from({ length: 300 }, (_, i) => ({ id: `m${i}`, m: true })), ...Array.from({ length: 200 }, (_, i) => ({ id: `o${i}`, m: false }))];
  const out = capShare(list, (p) => p.m, 0.1, 100);
  assert.equal(out.filter((p) => !p.m).length, 200, 'diğer ürünler eksiksiz');
  assert.equal(out.filter((p) => p.m).length, 20, '200 × %10');
  assert.equal(out.slice(0, 100).filter((p) => p.m).length, 10, 'ilk 100 içinde en çok 10');
  assert.deepEqual(out.filter((p) => !p.m).map((p) => p.id), list.filter((p) => !p.m).map((p) => p.id), 'sıra korunur');
  assert.equal(capShare(list, (p) => p.m, 0, 100).filter((p) => p.m).length, 0);
  assert.deepEqual(limitCapped([{ m: 1 }, { m: 0 }, { m: 1 }, { m: 1 }], (p) => p.m, 2).length, 3);
  const cat = readFileSync(new URL('../lib/catalog.js', import.meta.url), 'utf8');
  const { MARINE_PARTS_SQL } = await import('../lib/catalog.js');
  assert.equal(MARINE_PARTS_SQL('$4'), "NOT ((group_slug = ANY($4) AND subgroup = 'yedek-parca') OR (source IN ('marintek', 'deka') AND (lower(name) LIKE '%yedek par%' OR lower(subcategories::text) LIKE '%yedek par%')))");
  assert.match(cat, /AND \$\{MARINE_PARTS_SQL\('\$4'\)\}/, 'ana sayfa havuzu');
  assert.match(cat, /AND \$\{MARINE_PARTS_SQL\('\$3'\)\}/, 'yeni eklenenler');
  assert.match(cat, /WHERE NOT marine OR rn <= 2/, 'yeni eklenenlerde bölümden en çok 2');
});

test('marintek katalog: fotoğraflar gösterildikçe iner (toplu indirme / haftalık kontrol yok), yeniden yazma düşük öncelikli, bekletme yok', () => {
  const ic = readFileSync(new URL('../lib/image-cache.js', import.meta.url), 'utf8');
  assert.match(ic, /export const LAZY_SQL = "url NOT LIKE 'https:\/\/marintek\.store\/%'"/);
  assert.equal((ic.match(/\$\{LAZY_SQL\}/g) || []).length, 2, 'yeni indirme ve haftalık kontrol sorgularında');
  const rw = readFileSync(new URL('../lib/rewrite.js', import.meta.url), 'utf8');
  assert.match(rw, /ORDER BY coalesce\(hold_pending, pending\) DESC, \(rewrite_retries > 0\), \(source = 'marintek'\), \(source = 'bati'\)/);
  const run = readFileSync(new URL('../lib/sync/run.js', import.meta.url), 'utf8');
  assert.match(run, /if \(process\.env\.MARINTEK_HOLD === '1'\) HOLD\.add\('marintek'\);\nelse HOLD\.delete\('marintek'\);/);
  const sync = readFileSync(new URL('../scripts/sync.mjs', import.meta.url), 'utf8');
  assert.match(sync, /const d = await scanDue\(\);/);
  assert.doesNotMatch(run, /MARINTEK_INTERVAL_HOURS/, 'eski 2 saat aralığı kalktı');
});

// Gerçek veritabanıyla tarama + eşitleme denemesi (runMarintekScan + syncAll): sualtiscooter benzeri liste (X-Cape ve marintek koduyla
// çakışan bir ürün), sahte marintek (X-Cape + katalog örnekleri), TCMB; diğer kaynaklar kapalı.
const dbUrl = process.env.TEST_DATABASE_URL;
test('marintek katalog: tarama + eşitleme (gerçek PostgreSQL)', { skip: !dbUrl && 'TEST_DATABASE_URL yok' }, async () => {
  const env = { DATABASE_URL: dbUrl, SOLARDEPO: '0', DALLE: '0', SUCA: '0', KBK: '0', BATI_FEED: '', NUTMEC_API: 'https://nutmec.invalid/x', SU_FEED: 'https://su.test/feed' };
  const saved = Object.fromEntries([...Object.keys(env), 'MARINTEK', 'MARINTEK_HOLD'].map((k) => [k, process.env[k]]));
  Object.assign(process.env, env);
  delete process.env.MARINTEK_HOLD;
  const entry = (id, sku, title, price, avail, brand = 'X-Cape') =>
    `<entry><g:id>${id}</g:id><g:mpn>${sku}</g:mpn><g:title>${title}</g:title><g:price>${price} TRY</g:price><g:availability>${avail}</g:availability><g:brand>${brand}</g:brand><g:product_type>Şişme Bot</g:product_type><g:description>d</g:description><g:link>https://www.sualtiscooter.com/x</g:link></entry>`;
  const feed = `<?xml version="1.0"?><feed xmlns:g="http://base.google.com/ns/1.0">${[
    entry(32, '2250511B', 'X-Cape Ahşap Tabanlı 230 cm Şişme Bot', '46287.00', 'in_stock'),
    entry(39, '2250516B', 'X-Cape Ahşap Tabanlı 270 cm Şişme Bot', '56573.00', 'in_stock'),
    entry(42, '2250551B', 'X-Cape Alüminyum Tabanlı 230 cm Şişme Bot', '47829.90', 'out_of_stock'),
    entry(77, '6543208', 'Star Brite Krom Paslanmaz Cilası 237 ml', '1500.00', 'in_stock', 'Star Brite'),
  ].join('')}</feed>`;
  let tcmb = fx2('tcmb.xml');
  let site = fakeSite();
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    const res = (status, body = '') => ({ ok: status < 400, status, url: u, headers: { get: () => null }, text: async () => body, json: async () => JSON.parse(body) });
    if (u === env.SU_FEED) return res(200, feed);
    if (u === M.TCMB_URL) return res(200, tcmb);
    if (u.startsWith(B)) return site.fn(u);
    throw new Error(`ağ kapalı: ${u}`);
  };
  const { syncAll } = await import('../lib/sync/run.js');
  const { runMarintekScan } = await import('../lib/sync/marintek-store.js');
  const { query, many, one, pool } = await import('../lib/db.js');
  const { migrate } = await import('../scripts/migrate.mjs');
  const row = async (sku) => (await many('SELECT price::float AS price, in_stock, source, name, pending, images, group_slug, subgroup FROM products WHERE sku = $1', [sku]))[0];
  const scan = (opts = {}) => runMarintekScan({ sleep: async () => {}, ...opts });
  const TEST = "sku LIKE '22505%B' OR sku LIKE '22506%B' OR source = 'marintek' OR sku = '6543208'";
  try {
    await migrate();
    await query(`DELETE FROM products WHERE ${TEST}`);
    await query('DELETE FROM marintek_pages');
    await query('DELETE FROM marintek_scans');
    // 1. tur: marintek kapalı, su listesiyle ürünler oluşur.
    process.env.MARINTEK = '0';
    await syncAll(() => {});
    assert.equal((await row('2250511B')).price, 44435.52);
    delete process.env.MARINTEK;
    // 2. tur: henüz tarama yok → son durum korunur.
    const l0 = [];
    await syncAll((m) => l0.push(m));
    assert.ok(l0.some((l) => /marintek: henüz tamamlanmış tarama yok/.test(l)), l0.join('\n'));
    // Tarama: 18 sayfa okunur, sayfa sayfa yazılır.
    const s1 = await scan();
    assert.equal(s1.status, 'done', JSON.stringify(s1));
    assert.equal((await one("SELECT count(*)::int AS n FROM marintek_pages WHERE status = 'ok'")).n, 18);
    // 3. tur: yeni tarama uygulanır.
    const l1 = [];
    await syncAll((m) => l1.push(m));
    const line = l1.find((l) => /^marintek: tarama #/.test(l));
    assert.match(line, /uygulandı/, l1.join('\n'));
    assert.match(line, /başka kaynakla çakıştığı için eklenmeyen 1/);
    // X-Cape (su satırı): fiyat TCMB USD ile, stok marintek'ten.
    assert.deepEqual(await row('2250511B').then((r) => [r.price, r.in_stock, r.source]), [M.marintekPrice(749.15, 51.4011, 5), true, 'su']);
    assert.equal((await row('2250516B')).in_stock, false, "marintek'te yok → kapandı");
    // Yeni ürünler: gerçek kodlar, Marintek kategorileri, bekletmesiz, yerel fotoğraf.
    const lamp = await row('1364183');
    assert.deepEqual([lamp.source, lamp.group_slug, lamp.subgroup, lamp.in_stock, lamp.pending, lamp.price], ['marintek', 'tekne-elektrik', 'ic-aydinlatma', true, false, 3282.91]);
    assert.ok(lamp.images.length && lamp.images.every((i) => i.startsWith('/img/')));
    assert.deepEqual(await row('VED/STM0051').then((r) => [r.group_slug, r.subgroup, r.price]), ['tekne-vetus-motor', 'yedek-parca', 992.73]);
    assert.deepEqual(await row('1566514D').then((r) => [r.group_slug, r.in_stock, r.price]), ['deniz-motoru', false, 337401.78], 'Vetus motoru deniz motorlarında, tükendi');
    assert.equal((await row('7453306')).group_slug, 'deniz-motoru');
    assert.equal((await row('6688019')).group_slug, 'sisme-bot');
    assert.equal(await row('1566711D'), undefined, 'teklif ürünü eklenmez');
    assert.equal((await row('6543208')).source, 'su', 'çakışan ürün kendi kaynağında kalır');
    const k = await row('2250615B');
    assert.deepEqual([k.source, k.name, k.group_slug], ['marintek', 'X-Cape Koltuk', 'sisme-bot']);
    const imgs = await one("SELECT count(*)::int AS n, count(*) FILTER (WHERE fetched_at IS NOT NULL)::int AS f FROM image_cache WHERE url LIKE 'https://marintek.store/%'");
    assert.ok(imgs.n > 30 && imgs.f === 0, 'fotoğraflar kayıtlı ama indirilmedi (gösterildikçe iner)');
    const { warmImages } = await import('../lib/image-cache.js');
    await warmImages({ delayMs: 0 });
    assert.equal((await one("SELECT count(*)::int AS n FROM image_cache WHERE url LIKE 'https://marintek.store/%' AND (fetched_at IS NOT NULL OR fail > 0)")).n, 0, 'toplu ön indirme yok');
    assert.ok((await one('SELECT applied_at FROM marintek_scans WHERE id = $1', [s1.id])).applied_at);
    // 4. tur: yeni tarama yok → fiyatlar günün kuruyla (EUR 56).
    tcmb = tcmb.replace('<BanknoteSelling>55.1148</BanknoteSelling>', '<BanknoteSelling>56.0000</BanknoteSelling>');
    const l2 = [];
    await syncAll((m) => l2.push(m));
    assert.ok(l2.some((l) => /son tarama: fiyatlar günün kuruyla yeniden hesaplandı/.test(l)), l2.join('\n'));
    assert.equal((await row('1364183')).price, M.marintekPrice(52.25, 56, 5));
    assert.equal((await row('VED/STM0051')).price, M.marintekPrice(15.8, 56, 5));
    // 5. tarama: lamba sayfası okunamıyor (ürünleri korunur), jig yem site haritasından kalktı (kapanır), Vetus hibrit kaldırıldı.
    site = fakeSite({ fail: ['hella-marine-ledli-merdiven-lambasi'], gone: ['m2-13-2'], slugs: ALL_SLUGS.filter((s) => s !== 'mj38-jig-yem') });
    const s2 = await scan();
    assert.equal(s2.status, 'done');
    await syncAll(() => {});
    assert.equal((await row('1364183')).in_stock, true, 'okunamayan sayfanın ürünü korunur');
    assert.equal((await row('34281201')).in_stock, false, 'listeden kalkan ürün satıştan kalkar (silinmez)');
    assert.equal((await row('VED/STM0051')).in_stock, true);
    // 6. geçersiz tarama (art arda hata): ürünlere dokunulmaz, son geçerli tarama kullanılmaya devam eder.
    site = fakeSite({ fail: ALL_SLUGS });
    const s3 = await scan({ maxStreak: 5 });
    assert.equal(s3.status, 'invalid');
    const l3 = [];
    await syncAll((m) => l3.push(m));
    assert.ok(l3.some((l) => new RegExp(`marintek: tarama #${s2.id} .*son tarama`).test(l)), l3.join('\n'));
    assert.equal((await row('VED/STM0051')).in_stock, true);
    assert.equal((await row('2250511B')).in_stock, true);
  } finally {
    globalThis.fetch = realFetch;
    await query(`DELETE FROM products WHERE ${TEST}`).catch(() => {});
    await query('DELETE FROM marintek_pages').catch(() => {});
    await query('DELETE FROM marintek_scans').catch(() => {});
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await pool().end();
  }
});
