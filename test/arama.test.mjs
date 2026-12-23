// Arama, yazarken öneri, kategori marka/stok süzgeci ve onaya bağlı ölçüm (GA4 + Google Ads) testleri.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const search = await import('../lib/search.js');
const { parseQuery, variantsOf, stemWord, buildMatchSql, fold, categoryHits, FOLD_FROM, FOLD_TO } = search;

const vs = (q) => parseQuery(q).map((t) => t.variants);

test('arama: Türkçe harf ve büyük/küçük harf katlama', () => {
  assert.equal(fold('ÇAPA Makinesİ IĞDIR Şöğüt'), 'capa makinesi igdir sogut');
  assert.deepEqual(parseQuery('ÇAPA makinesi').map((t) => t.term), parseQuery('capa MAKINESI').map((t) => t.term));
  // Şemadaki pk_fold() aynı eşlemeyi kullanır (veritabanı ve JS aynı sonucu verir).
  assert.ok(read('db/schema.sql').includes(`lower(translate($1, '${FOLD_FROM}', '${FOLD_TO}'))`));
});

test('arama: kök toleransı (pompa/pompası/pompalar), sıfat eki korunur', () => {
  for (const w of ['pompasi', 'pompalar', 'pompalari', 'pompa']) assert.equal(stemWord(w), 'pompa', w);
  assert.equal(stemWord('pompali'), 'pompali', '-lı sıfatı ayrı kelimedir');
  assert.equal(stemWord('motoru'), 'motor');
  assert.equal(stemWord('akusu'), 'aku');
  assert.equal(stemWord('bicagi'), 'bica', 'ğ/k yumuşaması: bıçak ve bıçağı');
  assert.equal(stemWord('mini'), 'mini', 'kısa kelimeye dokunulmaz');
  assert.equal(stemWord('gm3bp'), 'gm3bp', 'rakamlı koda dokunulmaz');
});

test('arama: eş anlamlı ve yazım tablosu', () => {
  const [a] = vs('makinesi');
  const [b] = vs('makinası');
  assert.deepEqual([...a].sort(), [...b].sort(), 'makinesi = makinası');
  assert.ok(a.includes('makine') && a.includes('makina'));
  assert.ok(vs('jenaratör')[0].includes('jenerator'));
  assert.ok(vs('jeneratör')[0].includes('jenarator'));
  assert.ok(vs('dalgıç')[0].includes('dalgic'));
  assert.ok(vs('kompressör')[0].includes('kompresor'));
  assert.ok(vs('inventer')[0].includes('inverter') && vs('inventer')[0].includes('invertor'));
  assert.ok(vs('panal')[0].includes('panel'));
  assert.ok(vs('akü')[0].includes('aku'));
  // "moto pomp" tek kelimeye çevrilir ve iki yazım da aranır.
  const mp = parseQuery('moto pomp');
  assert.equal(mp.length, 1);
  assert.ok(mp[0].variants.includes('motopomp') && mp[0].variants.includes('moto pomp'));
  // Önek eşleşmesi: jenaratörlü → jeneratörlü
  assert.ok(variantsOf('jenaratorlu').includes('jeneratorlu'));
});

test('arama: bağlaçlar atılır, en çok 6 kelime, kısa kelime kelime başında aranır', () => {
  assert.deepEqual(parseQuery('çim ve ot için makine').map((t) => t.term), ['cim', 'ot', 'makine']);
  assert.equal(parseQuery('a b c d e f g h i j k l').length <= 6, true);
  assert.equal(parseQuery('aku')[0].short, true);
  assert.equal(parseQuery('gm3')[0].short, false, 'rakamlı kod alt dizgi olarak aranır');
  assert.deepEqual(parseQuery(''), []);
  assert.deepEqual(parseQuery('   '), []);
});

test('arama: kategori adları kapsamda (grup ve alt grup)', () => {
  const h = categoryHits(['jenerator']);
  assert.ok(h.groups.includes('guc-urunleri'), 'Motor, Jeneratör ve Güç Ürünleri');
  assert.deepEqual(categoryHits(['diger']).subs.filter((s) => s.endsWith('/diger')), [], '"Diğer" alt kategorisi kapsam dışı');
});

test('arama: SQL parametreli; alaka puanı fiyat içermez; kullanıcı sıralaması korunur', () => {
  const evil = "pompa'; DROP TABLE products; --";
  const { sql, params } = buildMatchSql(parseQuery(evil));
  assert.ok(!/DROP|pompa/.test(sql), 'kullanıcı metni SQL metnine girmez');
  assert.ok(params.some((p) => typeof p === 'string' && p.includes('pompa')));
  assert.match(sql, /WHERE \(price > 0 OR quote_only\) AND NOT pending/);
  const rec = buildMatchSql(parseQuery('pompa'), { sort: 'rec' }).sql;
  const orderBy = rec.slice(rec.lastIndexOf('ORDER BY'));
  assert.ok(!/price/.test(orderBy), 'önerilen sırada fiyat ölçüt değil');
  assert.match(orderBy, /^ORDER BY sc DESC, in_stock DESC/);
  assert.match(buildMatchSql(parseQuery('pompa'), { sort: 'asc' }).sql, /ORDER BY quote_only, price ASC, id/); // teklif ürünleri en sonda
  assert.match(buildMatchSql(parseQuery('pompa'), { sort: 'desc' }).sql, /ORDER BY quote_only, price DESC, id/);
  // Puan sırası: tüm kelimeler adda (30) > tam kelime (8) / kelime başı (5) > marka/kategori (4).
  assert.match(rec, /THEN 30 ELSE 0 END/);
  // Kelimeler AND (katı), gevşek modda OR + en az n-1 kelime.
  const two = buildMatchSql(parseQuery('dalgic pompa'));
  assert.match(two.sql, /\) AND \(/);
  const loose = buildMatchSql(parseQuery('hp 250 g8'), { mode: 'loose' });
  assert.match(loose.sql, />= 2/);
  // İndeks ifadesi şemadakiyle aynı (trigram indeksi kullanılabilsin).
  assert.ok(read('db/schema.sql').includes("pk_fold(name || ' ' || coalesce(brand, '') || ' ' || sku) gin_trgm_ops"));
  assert.ok(rec.includes("pk_fold(name || ' ' || coalesce(brand, '') || ' ' || sku) LIKE"));
  // Yedek yol (indeks yok): katlama satır başına bir kez.
  assert.match(buildMatchSql(parseQuery('pompa'), { indexed: false }).sql, /WITH f AS MATERIALIZED/);
});

test('arama: pg_trgm yoksa şema yine uygulanır (uzantı hatası yakalanır)', () => {
  const s = read('db/schema.sql');
  assert.match(s, /BEGIN\n    CREATE EXTENSION IF NOT EXISTS pg_trgm;\n  EXCEPTION WHEN OTHERS THEN/);
  assert.match(s, /IF EXISTS \(SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm'\) THEN/);
  assert.match(read('lib/search.js'), /indexname = 'products_search_trgm'/);
});

test('arama sayfası: sayfalama, çipler, noindex', () => {
  const page = read('app/ara/page.js');
  assert.match(page, /robots: \{ index: false, follow: true \}/);
  assert.match(page, /pageWindow\(res\.page, res\.pages\)/);
  assert.match(page, /grup: g\.slug/);
});

test('kategori süzgeci: marka (çoklu) ve stok anahtarı yalnız seçilince; varsayılan aynen', async () => {
  const { parseCatFilters, isFiltered, pageHref, brandKey } = await import('../lib/rows.js');
  const { categoryWhere } = await import('../lib/catalog.js');
  assert.deepEqual(parseCatFilters({}), { fiyat: '0-0', sirala: 'rec', q: '' }, 'varsayılan süzgeç değişmedi');
  assert.equal(categoryWhere(parseCatFilters({})).where, categoryWhere().where, 'varsayılan liste: tüm ürünler');
  assert.ok(!/in_stock/.test(categoryWhere().where), 'varsayılan listede stok koşulu yok');
  const f = parseCatFilters({ marka: ['GoldMoto', 'Garden Pro,HONDA'], stok: '1' });
  assert.deepEqual(f.marka, ['garden pro', 'goldmoto', 'honda']);
  assert.equal(f.stok, true);
  assert.ok(isFiltered(f) && isFiltered({ ...parseCatFilters({}), stok: true }) && isFiltered({ ...parseCatFilters({}), marka: ['x'] }));
  assert.equal(parseCatFilters({ stok: '0' }).stok, undefined);
  assert.equal(parseCatFilters({ marka: "x'; DROP" }).marka, undefined, 'geçersiz karakterli marka yok sayılır');
  assert.equal(brandKey('  İŞÇİ  Makina '), 'isci makina');
  assert.equal(pageHref('/kategori/bahce', 2, f), '/kategori/bahce?marka=garden+pro&marka=goldmoto&marka=honda&stok=1&sayfa=2');
  const w = categoryWhere(f);
  assert.match(w.where, /= ANY\(\$\d+\)/);
  assert.match(w.where, /AND in_stock$/);
  assert.ok(!/goldmoto|honda/.test(w.where), 'marka parametre olur');
  assert.ok(!/ANY/.test(categoryWhere(f, { skipBrand: true }).where), 'marka sayımında marka seçimi uygulanmaz');
  // Filtreli sayfalar noindex + canonical temel kategori (isFiltered üzerinden).
  for (const p of ['app/kategori/[slug]/page.js', 'app/kategori/[slug]/[alt]/page.js']) assert.match(read(p), /if \(isFiltered\(parseCatFilters\(sp\)\)\) return .*robots: \{ index: false, follow: true \}, alternates: \{ canonical: `\/kategori\//);
  const v = read('components/Vitrin.js');
  assert.match(v, /name="stok" value="1" defaultChecked=\{Boolean\(sf\.stok\)\}/);
  assert.match(v, /name="marka" value=\{b\.key\}/);
});

test('yazarken öneri: uç nokta ve kutu', () => {
  const r = read('app/api/oneri/route.js');
  assert.match(r, /q\.length < 2/);
  assert.match(r, /memLimiter\(\{ limit: ONERI_LIMIT/);
  assert.match(r, /'cache-control': 'public, max-age=60/);
  assert.match(r, /status: 429/);
  const b = read('components/SearchBox.js');
  assert.match(b, /role="combobox"/);
  assert.match(b, /role="listbox"/);
  assert.match(b, /aria-activedescendant/);
  assert.match(b, /e\.key === 'Escape'/);
  assert.match(b, /new AbortController\(\)/);
  assert.match(b, /DELAY_MS = 200/);
  assert.match(b, /action="\/ara" method="get"/, 'JS kapalıyken form çalışır');
  assert.match(read('app/layout.js'), /<SearchBox \/>/);
});

test('süreç içi hız sınırı', async () => {
  const { memLimiter } = await import('../lib/mem-limit.js');
  let t = 0;
  const allow = memLimiter({ limit: 3, windowMs: 1000, max: 2, now: () => t });
  assert.deepEqual([allow('a'), allow('a'), allow('a'), allow('a')], [true, true, true, false]);
  assert.equal(allow('b'), true);
  t = 1000;
  assert.equal(allow('a'), true, 'pencere yenilenir');
});

test('ölçüm: değişkenler boşsa hiçbir şey yüklenmez, CSP değişmez', async () => {
  const a = await import('../lib/analytics.js');
  assert.equal(a.analyticsConfig({}), null);
  assert.equal(a.analyticsConfig({ GA4_ID: 'yanlis', GOOGLE_ADS_ID: '123' }), null, 'geçersiz biçim yok sayılır');
  assert.deepEqual(a.googleCspSources(null), { script: [], connect: [], frame: [] });
  const layout = read('app/layout.js');
  assert.match(layout, /\{ga && <Analytics cfg=\{ga\} nonce=\{nonce\} \/>\}/, 'Analytics yalnız ayar varsa');
  // Google adresi yalnız Analytics bileşeninde ve yalnız onaydan sonra eklenen betikte geçer.
  for (const f of ['app/layout.js', 'components/Cart.js', 'components/StickyBuy.js', 'app/urun/[slug]/page.js', 'app/siparis/[no]/page.js']) {
    assert.ok(!/googletagmanager|google-analytics/.test(read(f)), f);
  }
  const mw = read('middleware.js');
  assert.match(mw, /g\.frame\.length \? `frame-src\$\{add\(g\.frame\)\}` : "frame-src 'none'"/);
});

test('ölçüm: ayar doluyken CSP alanları ve onay kuralları', async () => {
  const a = await import('../lib/analytics.js');
  const cfg = a.analyticsConfig({ GA4_ID: 'g-abc123', GOOGLE_ADS_ID: 'AW-123456789', GOOGLE_ADS_PURCHASE_LABEL: 'AbC_d-1' });
  assert.deepEqual(cfg, { ga4: 'G-ABC123', ads: 'AW-123456789', label: 'AbC_d-1' });
  const csp = a.googleCspSources(cfg);
  assert.ok(csp.script.includes('https://www.googletagmanager.com'));
  for (const h of ['https://*.google-analytics.com', 'https://*.analytics.google.com', 'https://www.google.com', 'https://googleads.g.doubleclick.net', 'https://www.googleadservices.com']) assert.ok(csp.connect.includes(h), h);
  assert.deepEqual(csp.frame, ['https://www.googletagmanager.com']);
  const gaOnly = a.googleCspSources(a.analyticsConfig({ GA4_ID: 'G-ABC123' }));
  assert.ok(!gaOnly.connect.includes('https://www.googleadservices.com'), 'yalnız GA4: reklam alanı yok');
  // Onay: karar yoksa hiçbir etiket; analiz → yalnız GA4; pazarlama → yalnız Ads (analiz onayı reklam için kullanılmaz).
  assert.deepEqual(a.activeTags(cfg, { decided: false, analytics: true, marketing: true }), []);
  assert.deepEqual(a.activeTags(cfg, { decided: true, analytics: true, marketing: false }), ['G-ABC123']);
  assert.deepEqual(a.activeTags(cfg, { decided: true, analytics: false, marketing: true }), ['AW-123456789']);
  assert.deepEqual(a.activeTags(cfg, { decided: true, analytics: false, marketing: false }), []);
  assert.deepEqual(a.consentState({ decided: true, analytics: true, marketing: false }), { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
  assert.equal(a.CONSENT_DEFAULT.analytics_storage, 'denied');
  assert.equal(a.CONSENT_DEFAULT.ad_storage, 'denied');
  // Olay verisi
  const items = [a.gaItem({ sku: 'X1', name: 'Pompa', price: 1499.999, qty: 2 }), a.gaItem({ sku: 'X2', name: 'Hortum', price: 10 })];
  assert.equal(items[0].price, 1500);
  assert.equal(a.itemsValue(items), 3010);
  assert.equal(a.purchaseKey('PK-2026-ABC'), 'pk_ga_tx_PK-2026-ABC');
  const now = Date.UTC(2026, 11, 16, 12);
  assert.equal(a.isFreshOrder(new Date(now - 3600_000).toISOString(), now), true);
  assert.equal(a.isFreshOrder(new Date(now - 2 * 86400_000).toISOString(), now), false, 'eski sipariş yeniden sayılmaz');
  assert.equal(a.isFreshOrder(null, now), false);
});

test('ölçüm: olay noktaları ve sepete ekleme akışı korunur', () => {
  const an = read('components/Analytics.js');
  assert.match(an, /gtag\('consent', 'default', CONSENT_DEFAULT\);\n\s+gtag\('consent', 'update', consentState\(consent\)\);/);
  assert.match(an, /if \(nonce\) s\.nonce = nonce;/);
  assert.ok(an.indexOf("gtag('consent', 'default'") < an.indexOf('document.head.appendChild(s)'), 'izin varsayılanı betikten önce');
  assert.match(an, /if \(!tags\.length\) \{/, 'onay yoksa betik yüklenmez');
  const cart = read('components/Cart.js');
  assert.match(cart, /if \(info\) showAdded\(\{ \.\.\.info, qty \}\);\n\s+if \(ga\) trackItems\('add_to_cart'/);
  assert.match(cart, /trackItems\('begin_checkout'/);
  assert.match(read('components/StickyBuy.js'), /if \(info\) showAdded\(\{ \.\.\.info, qty: 1 \}\); if \(ga\) trackItems\('add_to_cart'/);
  assert.match(read('app/urun/[slug]/page.js'), /<GaEvent name="view_item"/);
  const order = read('app/siparis/[no]/page.js');
  assert.match(order, /<GaEvent name="purchase" items=\{gaPurchase\.items\} params=\{gaPurchase\.params\} once=\{purchaseKey\(o\.orderNo\)\} \/>/);
  assert.match(order, /transaction_id: o\.orderNo, value: Number\(o\.total\), currency: 'TRY'/);
  // Çerez penceresi: pazarlama kategorisi ayrı; reddetmek kabul etmek kadar kolay.
  const cc = read('components/CookieConsent.js');
  assert.match(cc, /decide\(\{ analytics: false, marketing: false \}\)/);
  assert.match(cc, /Pazarlama çerezleri/);
  assert.match(read('.env.example'), /^GA4_ID=$/m);
  assert.match(read('.env.example'), /^GOOGLE_ADS_ID=$/m);
});

test('ölçüm: Google\'a giden adres temizlenir (sipariş anahtarı, parola belirteci gitmez)', async () => {
  const a = await import('../lib/analytics.js');
  const O = 'https://pesinkaca.com';
  assert.equal(a.cleanPageUrl(`${O}/siparis/PK-2026-ABC123?k=GIZLIANAHTAR&dekont=ok`, O), `${O}/siparis/[no]`);
  assert.equal(a.cleanPageUrl(`${O}/siparis/PK-2026-ABC123/sozlesme?k=GIZLI`, O), `${O}/siparis/[no]/sozlesme`);
  assert.equal(a.cleanPageUrl(`${O}/sifre-yenile?t=BELIRTEC`, O), `${O}/`);
  assert.equal(a.cleanPageUrl(`${O}/ara?q=pompa&sayfa=2&k=x&t=y&gclid=abc&utm_source=z&email=a@b.c`, O), `${O}/ara?q=pompa&sayfa=2`);
  assert.equal(a.cleanPageUrl(`${O}/kategori/bahce?marka=goldmoto&marka=honda&stok=1&fiyat=0-10000&sirala=asc`, O), `${O}/kategori/bahce?marka=goldmoto&marka=honda&stok=1&fiyat=0-10000&sirala=asc`);
  assert.equal(a.cleanPageUrl('https://www.google.com/search?q=gizli', O), 'https://www.google.com/', 'dış adresten yalnız köken');
  assert.equal(a.cleanPageUrl('javascript:alert(1)', O), '');
  for (const p of ['/sifre-yenile', '/sifremi-unuttum', '/hesap', '/hesap/siparisler', '/giris', '/kayit', '/admin/urunler']) assert.ok(a.isUntrackedPath(p), p);
  for (const p of ['/', '/urun/x', '/siparis/PK-1', '/ara', '/odeme']) assert.ok(!a.isUntrackedPath(p), p);
  const f = a.pageFields({ origin: O, href: `${O}/siparis/PK-1?k=SECRET` }, `${O}/odeme?k=SECRET`);
  assert.deepEqual(f, { page_location: `${O}/siparis/[no]`, page_referrer: `${O}/odeme`, page_path: '/siparis/[no]' });
  // Onay geri alınınca silinecek çerezler
  const names = ['_ga', '_ga_ABC123', '_gid', '_gcl_au', '_gcl_aw', 'pk_consent', '__Host-pk_s'];
  assert.deepEqual(a.cookiesToClear(names, { analytics: false, marketing: false }), ['_ga', '_ga_ABC123', '_gid', '_gcl_au', '_gcl_aw']);
  assert.deepEqual(a.cookiesToClear(names, { analytics: true, marketing: false }), ['_gcl_au', '_gcl_aw']);
  assert.deepEqual(a.cookiesToClear(names, { analytics: false, marketing: true }), ['_ga', '_ga_ABC123', '_gid']);
  const an = read('components/Analytics.js');
  assert.match(an, /gtag\('set', 'url_passthrough', false\);/);
  assert.match(an, /gtag\('set', st\.page\);/);
  assert.match(an, /gtag\('config', t, \{ \.\.\.st\.page \}\);/);
  assert.match(an, /\.\.\.params, \.\.\.st\.page, send_to/);
  assert.match(an, /isUntrackedPath\(window\.location\.pathname\)/);
  for (const f2 of ['app/siparis/[no]/page.js', 'app/sifre-yenile/page.js']) assert.match(read(f2), /referrer: 'no-referrer'/, f2);
  assert.match(read('next.config.mjs'), /Referrer-Policy', value: 'strict-origin-when-cross-origin'/);
});

test('başlık araması: yer tutucu kutuya sığan en uzun metin (kesilmez)', async () => {
  const { pickFit, SEARCH_PLACEHOLDERS } = await import('../lib/fit-text.js');
  const m = (t) => t.length * 8;
  assert.equal(pickFit(400, m), 'Ürün, marka ya da kod ara');
  assert.equal(pickFit(180, m), 'Ürün ya da kod ara');
  assert.equal(pickFit(100, m), 'Ürün ara');
  assert.equal(pickFit(10, m), 'Ürün ara', 'hiçbiri sığmazsa en kısa');
  assert.equal(SEARCH_PLACEHOLDERS.length, 3);
  const sb = (await import('node:fs')).readFileSync(new URL('../components/SearchBox.js', import.meta.url), 'utf8');
  assert.match(sb, /placeholder=\{ph\}/);
  assert.match(sb, /useFitPlaceholder\(input, SEARCH_PLACEHOLDERS\)/);
  const rd = (f) => (async () => (await import('node:fs')).readFileSync(new URL(f, import.meta.url), 'utf8'))();
  assert.match(await rd('../components/useFitPlaceholder.js'), /new ResizeObserver\(fit\)/);
  const vt = await rd('../components/Vitrin.js');
  assert.equal((vt.match(/placeholder=\{ph\}/g) || []).length, 2, 'kategori ve liste araması da sığdırılır');
});
