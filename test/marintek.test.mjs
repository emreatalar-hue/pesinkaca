// marintek.store (X-Cape şişme botları): ayrıştırıcı, fiyat formülü ve KDV doğrulaması, kur yedeği, karar (stok kapatma, kısmi okuma
// koruması) ve tarayıcı. Çalıştırma: node --test test/marintek.test.mjs
// Örnek sayfalar test/fixtures/marintek/ altındadır (2026-12-18'de alınan gerçek sayfalar; CSRF belirteçleri silindi) ve TCMB
// today.xml (17.12.2026 bülteni, USD efektif satış 51,3823).
// Sonda TEST_DATABASE_URL tanımlıysa gerçek PostgreSQL'de eşitleme (syncAll) denemesi yapılır; yoksa atlanır.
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

// Sahte ağ: kategori + ürün sayfaları; fail: okunamayacak sayfalar.
const fakeFetch = ({ fail = [], gone = [], category = fx('kategori.html') } = {}) => {
  const calls = [];
  const fn = async (url) => {
    calls.push(url);
    const slug = /\/tr\/urun\/([a-z0-9-]+)\/$/.exec(url)?.[1];
    const res = (status, body = '') => ({ ok: status < 400, status, url, text: async () => body });
    if (url === `${B}${M.MARINTEK_CATEGORY}`) return res(200, category);
    if (fail.includes(slug)) return res(503);
    if (gone.includes(slug)) return res(404);
    if (slug && SLUGS.includes(slug)) return res(200, fx(`${slug}.html`));
    return res(404);
  };
  return { fn, calls };
};

test('marintek: tarayıcı sırayla, aralıklı okur; robots yasaklı yol istenmez', async () => {
  const f = fakeFetch();
  const waits = [];
  const got = await M.fetchMarintek({ fetchImpl: f.fn, sleep: async (ms) => waits.push(ms), delayMs: 1200 });
  assert.equal(got.products.length, 6);
  assert.equal(got.variants.length, 13);
  assert.equal(got.variants[0].slug, 'x-cape-katlanir-tabanli-sisme-bot');
  assert.equal(got.variants[0].brand, 'X-Cape');
  assert.equal(f.calls.length, 7);
  assert.ok(waits.length === 6 && waits.every((w) => w === 1200));
  assert.ok(f.calls.every((u) => !/\/(sepet|hesabim|odeme|giris|siparis|teklif|ara)\//.test(u)));
});

test('marintek: tarayıcı — okunamayan sayfa failed, çoğu okunamazsa / kategori eksikse tur iptal', async () => {
  const one = await M.fetchMarintek({ fetchImpl: fakeFetch({ fail: ['x-cape-koltuk'] }).fn, sleep: async () => {} });
  assert.deepEqual(one.failedSlugs, ['x-cape-koltuk']);
  assert.equal(one.variants.length, 12);
  const g = await M.fetchMarintek({ fetchImpl: fakeFetch({ gone: ['x-cape-e-konsol'] }).fn, sleep: async () => {} });
  assert.deepEqual(g.gone, ['x-cape-e-konsol']);
  assert.equal(g.failed.length, 0);
  await assert.rejects(M.fetchMarintek({ fetchImpl: fakeFetch({ fail: SLUGS.slice(0, 4) }).fn, sleep: async () => {} }), /okunamadı/);
  const cut = fx('kategori.html').replace(/<a href="\/tr\/urun\/x-cape-koltuk\/"[^>]*>/g, '<a>').replace(/\{"@type": "ListItem", "position": 5[^}]*\}, /, '');
  await assert.rejects(M.fetchMarintek({ fetchImpl: fakeFetch({ category: cut }).fn, sleep: async () => {} }), /6 ürün yazıyor/);
});

// Gerçek veritabanıyla eşitleme denemesi (syncAll): sualtiscooter benzeri liste + marintek örnek sayfaları + TCMB, diğer kaynaklar kapalı.
const dbUrl = process.env.TEST_DATABASE_URL;
test('marintek: eşitleme (syncAll) — fiyat, kapatma, ekleme, okunamayınca koruma', { skip: !dbUrl && 'TEST_DATABASE_URL yok' }, async () => {
  const env = { DATABASE_URL: dbUrl, SOLARDEPO: '0', DALLE: '0', SUCA: '0', KBK: '0', BATI_FEED: '', NUTMEC_API: 'https://nutmec.invalid/x', SU_FEED: 'https://su.test/feed', MARINTEK_INTERVAL_HOURS: '2' };
  const saved = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  Object.assign(process.env, env);
  const entry = (id, sku, title, price, avail) =>
    `<entry><g:id>${id}</g:id><g:mpn>${sku}</g:mpn><g:title>${title}</g:title><g:price>${price} TRY</g:price><g:availability>${avail}</g:availability><g:brand>X-Cape</g:brand><g:product_type>Şişme Bot</g:product_type><g:description>d</g:description><g:link>https://www.sualtiscooter.com/x</g:link></entry>`;
  const feed = `<?xml version="1.0"?><feed xmlns:g="http://base.google.com/ns/1.0">${[
    entry(32, '2250511B', 'X-Cape Ahşap Tabanlı 230 cm Şişme Bot', '46287.00', 'in_stock'),
    entry(39, '2250516B', 'X-Cape Ahşap Tabanlı 270 cm Şişme Bot', '56573.00', 'in_stock'),
    entry(42, '2250551B', 'X-Cape Alüminyum Tabanlı 230 cm Şişme Bot', '47829.90', 'out_of_stock'),
  ].join('')}</feed>`;
  let marintekDown = false;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    const res = (status, body = '') => ({ ok: status < 400, status, url: u, text: async () => body, json: async () => JSON.parse(body) });
    if (u === env.SU_FEED) return res(200, feed);
    if (u === M.TCMB_URL) return res(200, fx('tcmb.xml'));
    if (u.startsWith(B)) {
      if (marintekDown) return res(503);
      if (u === `${B}${M.MARINTEK_CATEGORY}`) return res(200, fx('kategori.html'));
      const slug = /\/tr\/urun\/([a-z0-9-]+)\/$/.exec(u)?.[1];
      return slug && SLUGS.includes(slug) ? res(200, fx(`${slug}.html`)) : res(404);
    }
    throw new Error(`ağ kapalı: ${u}`);
  };
  const { syncAll } = await import('../lib/sync/run.js');
  const { query, many, pool } = await import('../lib/db.js');
  const { migrate } = await import('../scripts/migrate.mjs');
  const row = async (sku) => (await many('SELECT price::float AS price, in_stock, source, name, pending, images FROM products WHERE sku = $1', [sku]))[0];
  try {
    await migrate();
    await query("DELETE FROM products WHERE sku LIKE '22505%B' OR sku LIKE '22506%B'");
    await query("DELETE FROM sync_runs WHERE stats ? 'marintek'");
    // 1. tur: marintek kapalıyken su listesiyle ürünler oluşur.
    process.env.MARINTEK = '0';
    await syncAll(() => {});
    assert.equal((await row('2250511B')).price, 44435.52);
    // 2. tur: marintek açık.
    delete process.env.MARINTEK;
    const lines = [];
    await syncAll((m) => lines.push(m));
    assert.ok(lines.some((l) => /^marintek: 6\/6 ürün sayfası, 13 çeşit okundu/.test(l)), lines.join('\n'));
    assert.deepEqual(await row('2250511B').then((r) => [r.price, r.in_stock, r.source]), [43882.08, true, 'su']);
    assert.equal((await row('2250516B')).in_stock, false, "marintek'te yok → kapandı");
    const alu = await row('2250551B');
    assert.deepEqual([alu.price, alu.in_stock], [M.marintekPrice(772.03, RATE, 5), true], "marintek'te stokta → açıldı");
    const k = await row('2250615B');
    assert.deepEqual([k.source, k.name, k.in_stock, k.pending, k.price], ['marintek', 'X-Cape Koltuk', true, false, M.marintekPrice(588.98, RATE, 5)]);
    assert.ok(k.images.length && k.images.every((i) => i.startsWith('/img/')), 'fotoğraflar yerel');
    const yeni = await row('2250513B');
    assert.equal(yeni.source, 'marintek');
    assert.equal(yeni.pending, true, 'uzun açıklamalı yeni ürün yeniden yazılana kadar bekler');
    // 3. tur: marintek okunamıyor + aralık dolmuş sayılsın → son durum korunur.
    await query("UPDATE sync_runs SET stats = jsonb_set(stats, '{marintek,at}', to_jsonb('2000-01-01T00:00:00Z'::text)) WHERE stats ? 'marintek'");
    marintekDown = true;
    const l3 = [];
    await syncAll((m) => l3.push(m));
    assert.ok(l3.some((l) => /HATA marintek okunamadı/.test(l)), l3.join('\n'));
    assert.deepEqual(await row('2250511B').then((r) => [r.price, r.in_stock]), [43882.08, true], 'su fiyatına dönmez');
    assert.equal((await row('2250516B')).in_stock, false, 'su listesi stokta dese de kapalı kalır');
    assert.equal((await row('2250615B')).in_stock, true, 'marintek satırı kapanmaz');
    assert.equal((await row('2250551B')).in_stock, true);
    // 4. tur: aralık dolmadı → sayfa okunmaz, fiyatlar son çekimle yeniden hesaplanır.
    marintekDown = false;
    await query("UPDATE sync_runs SET stats = jsonb_set(stats, '{marintek,at}', to_jsonb(now()::text)) WHERE id = (SELECT max(id) FROM sync_runs WHERE stats ? 'marintek')");
    const l4 = [];
    await syncAll((m) => l4.push(m));
    assert.ok(l4.some((l) => /saat dolmadı, sayfalar okunmadı/.test(l)), l4.join('\n'));
    assert.equal((await row('2250511B')).price, 43882.08);
    assert.equal((await row('2250516B')).in_stock, false);
  } finally {
    globalThis.fetch = realFetch;
    await query("DELETE FROM products WHERE sku LIKE '22505%B' OR sku LIKE '22506%B'").catch(() => {});
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await pool().end();
  }
});
