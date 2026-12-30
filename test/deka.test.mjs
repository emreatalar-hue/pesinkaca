// dekamarine.com (Deka Marine, Ticimax): liste (fiyat = gösterilen KDV dahil TL fiyatı × 0,95; "+ KDV" → net + KDV), stok (marintek kuralı),
// ürün sayfası (kategori yolu, fotoğraflar), robots.txt / istek kapısı / tarayıcı kimliği, kategori yerleşimi ("Tekne ve Yat Malzemeleri"),
// fiyat korumaları, toplu kapatma, mükerrer (özellikle marintek), data/removed.json, dekamarine metninin yayınlanmaması, ortak Ticimax
// modülü, tarama zamanı ve danışma kilidi.
// Çalıştırma: node --test test/deka.test.mjs (TEST_DATABASE_URL varsa gerçek PostgreSQL ile tarama + eşitleme de).
// Örnekler: test/fixtures/deka/ (2026-12-30, gerçek liste yanıtı ve ürün sayfalarından kısaltıldı).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const fx = (f) => readFileSync(new URL(`./fixtures/deka/${f}`, import.meta.url), 'utf8');
const D = await import('../lib/sync/deka.js');
const C = await import('../lib/sync/deka-cats.js');
const A = await import('../lib/sync/deka-apply.js');
const S = await import('../lib/sync/deka-store.js');
const LIST = JSON.parse(fx('liste.json'));
const POLY = fx('urun-polyform-g2.html');
const BLOWER = fx('urun-tmc-blower.html');
const items = () => D.parseListPage(LIST).items;
const byCode = () => new Map(items().map((i) => [i.code, i]));

// --- Liste: fiyat ve stok -------------------------------------------------------------------------------------------------------
test('deka liste: "+ KDV" gösterilen TL fiyatı net + KDV okunur, bizim fiyat × 0,95 (kuruşa yuvarlı)', () => {
  const by = byCode();
  // Polyform G-2 (USD ürün): dekamarine "₺938,95 + KDV" → KDV dahil 1.126,75 (ürün sayfasında "KDV Dahil 1126,75") → bizde 1.070,41.
  const poly = by.get('3421062');
  assert.equal(poly.price, 1126.75);
  assert.equal(D.dekaPrice(poly.price), 1070.41);
  assert.equal(D.dekaPrice(poly.price, 5), 1070.41);
  // EUR ürün (Nuova Rade iskele halatı esneticisi): ₺808,55 + KDV → 970,26 → 921,75.
  assert.equal(by.get('0135264').price, 970.26);
  assert.equal(D.dekaPrice(970.26), 921.75);
  // TRY ürün (Force zincir): ₺110,00 + KDV → 132 → 125,40.
  assert.equal(by.get('0271510').price, 132);
  assert.equal(D.dekaPrice(132), 125.4);
  // İndirim: DEKA_INDIRIM (varsayılan 5; geçersiz/50 ve üstü → 5).
  assert.equal(D.dekaRate({}), 5);
  assert.equal(D.dekaRate({ DEKA_INDIRIM: '7' }), 7);
  assert.equal(D.dekaRate({ DEKA_INDIRIM: '80' }), 5);
  assert.equal(D.dekaRate({ DEKA_INDIRIM: 'x' }), 5);
  assert.equal(D.dekaPrice(0), null);
  assert.equal(D.dekaPrice(null), null);
});

test('deka liste: 0 / tutmayan / TL yazmayan fiyat okunmaz; stok yalnız satın alınabilir + stok > 0 + fiyatlı', () => {
  const by = byCode();
  // Maxwell irgat: ₺0,00 → fiyat yok, stok dışı.
  assert.equal(by.get('0308162').price, null);
  assert.equal(by.get('0308162').inStock, false);
  // Stokta olmayan (inStock false, stok 0) ürün: fiyat okunur ama stok dışı.
  assert.ok(by.get('0213014').price > 0);
  assert.equal(by.get('0213014').inStock, false);
  assert.equal(by.get('3421062').inStock, true);
  const raw = LIST.products.find((p) => p.stockCode === '3421062');
  assert.equal(D.toListItem({ ...raw, productCartPriceStr: '₺900,00' }).price, null, 'gösterilen net sayısal netle ±1 TL tutmalı');
  assert.equal(D.toListItem({ ...raw, productCartPriceStr: '$18.17' }).price, null, 'yalnız TL tutar');
  assert.equal(D.toListItem({ ...raw, productCartPriceKDV: 0 }).price, null);
  assert.equal(D.toListItem({ ...raw, showPrice: false }).price, null);
  assert.equal(D.toListItem({ ...raw, inStock: true, totalStockAmount: 0 }).inStock, false);
  // Listede kategori kimliği, yaprak kategori ve barkod da saklanır (karfo listesinde yoktur).
  const nr = by.get('0135264');
  assert.equal(nr.barcode, '3162420442642');
  assert.ok(nr.categoryId > 0);
  assert.match(nr.url, /^https:\/\/www\.dekamarine\.com\/iskele-halati/);
  assert.match(by.get('2005504').image, /^https:\/\/static\.ticimax\.cloud\/59002\/uploads\/urunresimleri\/buyuk\//);
});

test('deka liste: yarım / bozuk tarama geçersiz; 67 sayfalık katalog okunur, 150 sayfa üstü reddedilir', async () => {
  const it = items();
  assert.throws(() => D.validateListing({ items: it.slice(0, 3), total: it.length }), /eksik/);
  assert.throws(() => D.validateListing({ items: it, total: it.length, prevTotal: 500 }), /önceki tarama/);
  assert.throws(() => D.validateListing({ items: it.map((i) => ({ ...i, price: null })), total: it.length }), /fiyatı okundu/);
  // 6.598 ürün / 100 = 66 sayfa (karfo sınırı 50; dekamarine 150).
  const pages = [];
  const make = (n) => ({ ...LIST, totalProductCount: 6598, products: Array.from({ length: n === 66 ? 98 : 100 }, (_, k) => ({ ...LIST.products[0], productId: (n - 1) * 100 + k + 1 })) });
  const r = await D.crawlListing({ session: { getJson: async (u) => (pages.push(u), make(Number(/PageNumber%22%3A(\d+)/.exec(u)[1]))) } });
  assert.equal(r.pages, 66);
  assert.equal(r.items.length, 6598);
  assert.doesNotMatch(pages[0], /OrderBy/, 'Ticimax varsayılan sıralaması (denemede tekrarsız)');
  await assert.rejects(D.crawlListing({ session: { getJson: async () => ({ ...LIST, totalProductCount: 20000 }) } }), /sayfa sayısı/);
});

// --- İstek oturumu --------------------------------------------------------------------------------------------------------------
test('deka oturum: robots.txt yasakları ve başka alan adı istenmez; her istek kapıdan; dürüst tarayıcı kimliği; 429 Retry-After', async () => {
  const calls = [];
  let gates = 0;
  const fetchImpl = async (u, o) => {
    calls.push({ u, ua: o.headers['user-agent'] });
    if (u.endsWith('/yonlen')) return new Response('', { status: 302, headers: { location: 'https://www.karfoshop.com/x' } });
    return new Response('{"ok":1}', { status: 200 });
  };
  const s = D.makeSession({ fetchImpl, gate: async () => void gates++ });
  for (const p of ['/Print/1', '/Handlers/a', '/Uploads/languages/tr.js', '/Templates/x', '/cdn-cgi/l/x']) await assert.rejects(s.getHtml(`https://www.dekamarine.com${p}`), /robots/);
  await assert.rejects(s.getHtml('https://dekamarine.com/x'), /başka adrese/);
  await assert.rejects(s.getHtml('https://www.dekamarine.com/yonlen'), /başka adrese/);
  assert.deepEqual(await s.getJson(D.listUrl(1)), { ok: 1 });
  assert.match(D.listUrl(1), /^https:\/\/www\.dekamarine\.com\/api\/product\/GetProductList\?/);
  assert.ok(calls.every((c) => c.ua === D.DEKA_UA && /^pesinkaca-sync\/1\.0/.test(c.ua)));
  assert.equal(gates, calls.length);
  assert.equal(D.dekaDelay({}), 4000);
  assert.equal(D.dekaDelay({ DEKA_DELAY_MS: '1000' }), 3000);
  assert.equal(D.dekaDelay({ DEKA_DELAY_MS: '6000' }), 6000);
  let n = 0;
  const waits = [];
  const s2 = D.makeSession({ fetchImpl: async () => (n++ === 0 ? new Response('', { status: 429, headers: { 'retry-after': '120' } }) : new Response('{}', { status: 200 })), sleep: async (ms) => void waits.push(ms) });
  assert.deepEqual(await s2.getJson(D.listUrl(1)), {});
  assert.deepEqual(waits, [120_000]);
});

test('deka tarama zamanı: en sık 2 saatte bir, tam saatlerden kaçınılır (saatin 23. dakikasından sonra)', () => {
  const at = (iso) => new Date(iso).getTime();
  assert.equal(S.scanDueAt(null), true);
  // Son tarama 10:23 İstanbul (07:23Z); 12:10'da dakika < 23 → bekle; 12:23'te başlar.
  assert.equal(S.scanDueAt('2026-12-30T07:23:00Z', at('2026-12-30T09:10:00Z'), {}), false);
  assert.equal(S.scanDueAt('2026-12-30T07:23:00Z', at('2026-12-30T09:23:00Z'), {}), true);
  assert.equal(S.scanDueAt('2026-12-30T07:23:00Z', at('2026-12-30T08:40:00Z'), {}), false, '2 saat dolmadı');
  assert.equal(S.scanDueAt('2026-12-30T07:23:00Z', at('2026-12-30T11:15:00Z'), { DEKA_INTERVAL_HOURS: '4', DEKA_SCAN_MINUTE: '5' }), true);
});

// --- Ürün sayfası ---------------------------------------------------------------------------------------------------------------
test('deka ürün sayfası: kod, kategori yolu, fotoğraflar (mağaza 59002), açıklama görselleri yalnız izinli kaynaktan', () => {
  const d = D.parseDetail(POLY);
  assert.equal(d.id, 2);
  assert.equal(d.code, '3421062');
  assert.deepEqual(C.dekaCrumbNames(d.breadcrumb), ['Demirleme&Bağlama', 'Usturmaça ve Ekipmanı', 'Sosis Usturmaça', 'Polyform']);
  assert.ok(d.images.length >= 1 && d.images.every((u) => u.startsWith('https://static.ticimax.cloud/59002/uploads/urunresimleri/buyuk/')));
  assert.ok(D.plainText(d.descHtml).length > 200);
  const b = D.parseDetail(BLOWER);
  assert.deepEqual(C.dekaCrumbNames(b.breadcrumb), ['Havalandırma', 'Blower']);
  const html = '<img src="https://static.ticimax.cloud/59002/uploads/editoruploads/a.jpg"><img src="https://static.ticimax.cloud/1545/uploads/editoruploads/b.jpg"><img src="https://evil.example/c.jpg"><img src="/Uploads/languages/x.jpg"><img src="https://static.ticimax.cloud/cdn-cgi/image/width=100/59002/uploads/urunresimleri/buyuk/d.jpg">';
  assert.deepEqual(D.descImages(html), ['https://static.ticimax.cloud/59002/uploads/editoruploads/a.jpg']);
  assert.equal(D.parseDetail('<html>ürün değil</html>'), null);
});

test('deka fotoğrafları: Ticimax 59002 deposu yerel saklanır ve gösterildikçe iner (hotlink yok); karfo kuralı değişmez', async () => {
  const ic = await import('../lib/image-cache.js');
  for (const u of ['https://static.ticimax.cloud/59002/uploads/urunresimleri/buyuk/a.jpg', 'https://static.ticimax.cloud/59002/uploads/editoruploads/b.png']) {
    assert.equal(ic.isLocalSource(u), true, u);
    assert.equal(ic.isLazySource(u), true, u);
  }
  assert.match(ic.LAZY_SQL, /static\.ticimax\.cloud\/59002\/uploads\//);
  assert.match(ic.LAZY_SQL, /static\.ticimax\.cloud\/1545\/uploads\//);
  for (const u of ['https://static.ticimax.cloud/59002/uploads/languages/x.jpg', 'https://static.ticimax.cloud/59003/uploads/urunresimleri/buyuk/a.jpg']) assert.equal(ic.isLocalSource(u), false, u);
});

// --- Marka, ad, kod -------------------------------------------------------------------------------------------------------------
test('deka marka ve ad: sitedeki (marintek) yazım, büyük harfli markalar başlık düzeninde, marka adda tekrar etmez', () => {
  assert.equal(D.dekaBrand('QUICK - SIGMAR'), 'Quick');
  assert.equal(D.dekaBrand('Markasız'), '');
  assert.equal(D.dekaBrand('QUATTRO MARINE'), 'Quattro Marine');
  assert.equal(D.dekaBrand('KWING  METAL'), 'Kwing Metal');
  assert.equal(D.dekaBrand('VICTRON ENERGY'), 'Victron Energy');
  assert.equal(D.dekaBrand('TMC'), 'TMC');
  assert.equal(D.dekaBrand('KORD İPLİK'), 'Kord İplik');
  assert.equal(D.dekaBrand('NUOVA RADE', new Map([['NUOVARADE', 'Nuova Rade']])), 'Nuova Rade');
  assert.equal(D.dekaBrand('SCANSTRUT', new Map([['SCANSTRUT', 'Scanstrut']])), 'Scanstrut');
  assert.equal(D.dekaName('Polyform G-2 Usturmaça Beyaz 12x40 Cm', 'Polyform'), 'Polyform G-2 Usturmaça Beyaz 12x40 Cm');
  assert.equal(D.dekaName('Danforth tip çıpa, galvaniz 5Kg', 'Quattro Marine'), 'Quattro Marine Danforth tip çıpa, galvaniz 5Kg');
  assert.equal(D.dekaName('Tmc Salyangoz Blower 24V', 'TMC'), 'Tmc Salyangoz Blower 24V');
  assert.equal(D.dekaName('Paslanmaz Menteşe 1/2¨', ''), 'Paslanmaz Menteşe 1/2"');
  // Kod: dekamarine stok kodu; boş / kısa / tekrarlı / sitede başka üründe kullanılan kodda DEKA-<kimlik>.
  assert.equal(D.skuFor({ id: 2, code: '3421062' }), '3421062');
  assert.equal(D.skuFor({ id: 2, code: '' }), 'DEKA-2');
  assert.equal(D.skuFor({ id: 2, code: 'A12' }), 'DEKA-2');
  assert.equal(D.skuFor({ id: 2, code: '3421062' }, new Set(['3421062'])), 'DEKA-2');
  assert.equal(D.skuFor({ id: 2, code: '3421062' }, new Set(), new Set(['3421062'])), 'DEKA-2');
});

// --- Kategori -------------------------------------------------------------------------------------------------------------------
test('deka kategori: "Tekne ve Yat Malzemeleri" gruplarına (marintek alt grupları), yeni grup açılmaz', async () => {
  assert.deepEqual(C.invalidRules(), []);
  const p = (path, title = '', leaf = '') => C.placeDeka({ path, title, leaf });
  assert.deepEqual(p(['Demirleme&Bağlama', 'Çıpa', 'Danforth']), { group: 'tekne-demirleme-rihtim', subgroup: 'cipa', by: 'kategori' });
  assert.deepEqual(p(['Demirleme&Bağlama', 'Usturmaça ve Ekipmanı', 'Sosis Usturmaça', 'Polyform']), { group: 'tekne-guverte', subgroup: 'usturmaca-ve-ekipmani', by: 'kategori' });
  assert.deepEqual(p(['Demirleme&Bağlama', 'Irgat Ekipmanı', 'Solenoid']).subgroup, 'irgat-ekipmani');
  assert.deepEqual(p(['Demirleme&Bağlama', 'Irgat', 'Maxwell Irgat', 'HRC Serisi']).subgroup, 'irgat');
  assert.deepEqual(p(['Elektrik&Elektronik', 'Victron Energy', 'Redresör', 'Blue Smart', 'IP22']), { group: 'tekne-elektrik', subgroup: 'sarj-ekipmani-invertor', by: 'kategori' });
  assert.equal(p(['Elektrik&Elektronik', 'Victron Energy', 'Akü ve Aksesuarları', 'Akü Birleştiriciler']).subgroup, 'aku-aksesuarlari');
  assert.deepEqual(p(['Elektrik&Elektronik', 'Elektronik', 'Anten']), { group: 'tekne-elektronik', subgroup: 'anten', by: 'kategori' });
  assert.equal(p(['Elektrik&Elektronik', 'Elektrik', 'Seyir Feneri', 'Kıç Feneri']).subgroup, 'seyir-feneri');
  assert.deepEqual(p(['Havalandırma', 'Blower']), { group: 'tekne-havalandirma', subgroup: 'blower', by: 'kategori' });
  assert.deepEqual(p(['Pis Su - Tuvalet - Sintine', 'Sintine - Pis Su', 'Elektrikli Sintine Pompası']), { group: 'tekne-sintine', subgroup: 'elektrikli-sintine-pompasi', by: 'kategori' });
  assert.deepEqual(p(['Motor/Makine Aksamı', 'Yakıt Sistemi', 'Tank Havalandırma']), { group: 'tekne-yakit-sistemi', subgroup: 'tank-havalandirma', by: 'kategori' });
  assert.deepEqual(p(['Hırdavat', 'Menteşe']), { group: 'tekne-guverte', subgroup: 'mentese', by: 'kategori' });
  assert.deepEqual(p(['Şişme Bot', 'Römork', 'Römork Ekipmanı']), { group: 'tekne-romork', subgroup: 'romork-ekipmani', by: 'kategori' });
  assert.equal(p(['Şişme Bot', 'Bot pompası']).group, 'sisme-bot');
  // Su sporu: "ip" yalnız tam kelime ("Dalış Ekipmanı" ringo değil).
  assert.equal(p(['Su Sporu/Dalış Malz.', 'Dalış Ekipmanı']).subgroup, 'yuzme-dalis-malzemesi');
  assert.equal(p(['Su Sporu/Dalış Malz.', 'Kayak-Ringo-Wakeboard İpleri']).subgroup, 'ringo');
  assert.equal(p(['Su Sporu/Dalış Malz.', 'Ekipman']).subgroup, 'diger');
  // Torqeedo: var olan Deniz Motorları grubu (alt kategori başlıktan).
  assert.deepEqual(p(['Torqeedo Elektrikli Motor', 'Travel'], 'Torqeedo Travel 1103C Elektrikli Dıştan Takma Motor'), { group: 'deniz-motoru', subgroup: 'elektrikli', by: 'kategori' });
  assert.equal(p(['Torqeedo Elektrikli Motor', 'Torqeedo aksesuar - yedek parça'], 'Torqeedo Power 24-3500 Batarya').subgroup, 'batarya-aksesuar');
  // Bilinen üst kategori, tanınmayan alt yol → grubun 'diger' alt grubu; bilinmeyen / boş yol → tekne-diger.
  assert.deepEqual(p(['Güvenlik', 'Yeni Alt']), { group: 'tekne-guvenlik', subgroup: 'diger', by: 'üst kategori' });
  assert.deepEqual(p(['Kategorisiz']), { group: 'tekne-diger', subgroup: 'diger', by: 'varsayılan' });
  assert.deepEqual(p([], '', 'İzoleli'), { group: 'tekne-elektrik', subgroup: 'sarj-ekipmani-invertor', by: 'kategori' });
  assert.deepEqual(p([], '', 'Kategoriler'), { group: 'tekne-diger', subgroup: 'diger', by: 'varsayılan' });
  // Gruplar sitede tanımlı (yeni grup açılmaz).
  const groups = (await import('../lib/sync/groups.js')).default.map((g) => g.slug);
  for (const t of C.RULES) assert.ok(groups.includes(t.group), t.group);
  // Başlık kuralları deka ürünlerinin yerini değiştirmez.
  const run = readFileSync(new URL('../lib/sync/run.js', import.meta.url), 'utf8');
  assert.match(run, /r\.source === 'karfo' \|\| r\.source === 'deka' \? r\.group_slug : groupFromTitle/);
  assert.match(run, /r\.source === 'karfo' \|\| r\.source === 'deka' \? r\.subgroup \|\| 'diger'/);
});

// --- Açıklama: dekamarine metni yayınlanmaz --------------------------------------------------------------------------------------
test('deka açıklama: yeniden yazılana kadar dekamarine metninden cümle yok; kaynak yalnız yeniden yazım için; görseller sunucumuzdan', () => {
  for (const page of [POLY, BLOWER]) {
    const d = D.parseDetail(page);
    const it = items().find((i) => i.id === d.id);
    const p = A.dekaProduct(it, d);
    assert.equal(D.copiesSource(p.desc, d.descHtml), false, 'gösterilen açıklama kaynak cümlesi taşımamalı');
    assert.doesNotMatch(p.desc, /https?:\/\//, 'hotlink yok');
    assert.doesNotMatch(p.sourceDesc, /https?:\/\//);
    assert.match(p.desc, /Ürün kodu/);
    assert.ok(p.images.every((u) => /^\/img\/[a-f0-9]{24}\./.test(u)));
    assert.ok(p.imageSources.every((u) => u.startsWith('https://static.ticimax.cloud/59002/')));
  }
  const d = D.parseDetail(POLY);
  const p = A.dekaProduct(items().find((i) => i.id === 2), d);
  assert.ok(D.copiesSource(p.sourceDesc, d.descHtml), 'kaynak metin yeniden yazım için saklanır');
  assert.equal(p.brand, 'Polyform');
  assert.equal(p.group, 'tekne-guverte');
  assert.deepEqual(p.path, ['Demirleme&Bağlama', 'Usturmaça ve Ekipmanı', 'Sosis Usturmaça', 'Polyform']);
});

test('deka yeniden yazım: kaynağa döndürülmez, birebir cümle kaydedilmez, gövde düzeni pesinkaca\'ya özgü iskeletle değişir (atalarmarine\'den farklı)', async () => {
  const src = readFileSync(new URL('../lib/rewrite.js', import.meta.url), 'utf8');
  assert.match(src, /source NOT IN \('kbk', 'replaced', 'teklif', 'karfo'\) AND source <> 'deka'/);
  assert.match(src, /p\.source === 'deka' && copiesSource/);
  // Kısa istem: deka ürününde zenginleştirmesiz kısa istem (SHORT_SYSTEM_BRIEF) + deka düzeni; red nedeni notu (shortRequest) da gider.
  assert.match(src, /call\(dekaRewriteNote\(p, shortRequest\(facts, p\.rewrite_error\), true\), dekaSystem\(p, p\.source === 'deka' \? SHORT_SYSTEM_BRIEF : SHORT_SYSTEM, true\)\)/);
  assert.match(src, /call\(dekaRewriteNote\(p, user\), dekaSystem\(p, SYSTEM\)\)/);
  assert.match(src, /if \(dekaLayoutProblem\(p, html\)\) throw new Error\(`Denetimden geçmedi: \$\{dekaLayoutProblem\(p, html\)\}`\)/);
  // Diğer kaynakların istemi ve mesajı değişmez.
  assert.equal(D.dekaRewriteNote({ source: 'marintek' }, 'X'), 'X');
  assert.equal(D.dekaSystem({ source: 'karfo' }, 'S'), 'S');
  // Uzun kaynak: genel sistem istemindeki "HTML gövde:" satırı deka iskeletiyle DEĞİŞİR (çakışan düzen satırı kalmaz).
  const SYSTEM = /const SYSTEM = `([\s\S]*?)`;/.exec(src)[1];
  assert.match(SYSTEM, /^HTML gövde: .*öne çıkan özellikler/m, 'genel istem bu satırı taşır');
  const sys = D.dekaSystem({ source: 'deka' }, SYSTEM);
  assert.doesNotMatch(sys, /öne çıkan özellikler|Teknik bilgiler|ne işe yarar,|Seçerken/i);
  assert.equal((sys.match(/^HTML gövde/gm) || []).length, 1);
  assert.match(sys, /KISA: /, 'çıktı biçimi (KISA / ---) korunur');
  assert.match(sys, /\n---\nHTML gövde \(pesinkaca\.com düzeni\)/);
  for (const h of D.DEKA_HEADINGS) assert.ok(sys.includes(`<h2>${h}</h2>`), h);
  assert.match(sys, /kendi cümlelerinle anlat\. Kaynakta kullanım yeri yoksa kullanım senaryosu uydurma/);
  assert.match(sys, /Söylemiyorsa bu bölümü yazma/);
  assert.match(sys, /Yalnızca mevcut açıklamaya sadık kal|kaynakta bulunan bilgileri kullan/, 'genel kurallar korunur');
  assert.doesNotMatch(sys, /[Tt]ekne(de|deki) /, 'kullanım yeri dayatılmaz (su sporu, dalış ürünleri de var)');
  // Kısa kaynak: SHORT_SYSTEM'in gövde biçimi ve örneği deka iskeletiyle değişir; "Teknik bilgiler" hiç kalmaz.
  const RS = await import('../lib/rewrite-short.js');
  assert.match(RS.SHORT_SYSTEM, /Teknik bilgiler/);
  const ss = D.dekaSystem({ source: 'deka' }, RS.SHORT_SYSTEM, true);
  assert.doesNotMatch(ss, /Teknik bilgiler|öne çıkan özellikler/i);
  assert.match(ss, /<h2>Teknik özet<\/h2>/);
  assert.match(ss, /Çıktı biçimi[\s\S]*KISA: [\s\S]*\n---\n<p>ürünün ne olduğunu/);
  assert.equal((ss.match(/Örnek \(bilgi/g) || []).length, 1);
  assert.ok(ss.startsWith(RS.SHORT_SYSTEM.slice(0, 200)), 'kurallar korunur');
  // Kullanıcı mesajında yalnız kısa hatırlatma.
  assert.match(D.dekaRewriteNote({ source: 'deka' }, 'X'), /^X\n\nHatırlatma: /);
  assert.doesNotMatch(D.dekaRewriteNote({ source: 'deka' }, 'Y', true), /teknede/i);
  // Ortak düzen denetimi: "Seçerken / Öne çıkan / Teknik bilgiler / Ne işe yarar" başlıklı deka metni kaydedilmez.
  for (const h of ['Seçerken dikkat', 'Öne çıkan özellikler', 'Teknik bilgiler', 'Ne işe yarar?']) assert.equal(D.dekaLayoutProblem({ source: 'deka' }, `<p>x</p><h2>${h}</h2>`), 'ortak düzen', h);
  assert.equal(D.dekaLayoutProblem({ source: 'marintek' }, '<h2>Teknik bilgiler</h2>'), '');
  const sample = '<p>Gece demirde güverteyi aydınlatan bir projektör.</p><h2>Kullanımı</h2><p>Direğe takılır.</p><h2>Teknik özet</h2><ul><li>Gerilim: 12 V</li></ul><h2>Montaj ve uyumluluk</h2><p>Vidayla sabitlenir.</p>';
  assert.equal(D.dekaLayoutProblem({ source: 'deka' }, sample), '');
  // Bu düzende yazılmış metin denetim ve yeniden sıraya alma desenlerine takılmaz; yalnız marka yazan "Teknik özet" listesi atılır.
  assert.doesNotMatch(sample, new RegExp(RS.REDO_PATTERN, 'i'));
  assert.equal(RS.tidyShort(sample), sample);
  assert.equal(RS.tidyShort('<p>a</p><h2>Teknik özet</h2><ul><li>Marka: Trem</li></ul>'), '<p>a</p>');
  assert.match('<h2>Teknik özet</h2><ul><li>Marka: Trem</li></ul>', new RegExp(RS.REDO_PATTERN, 'i'));
  // Görünen açıklamayı kaynak metne çeviren tek sorgu (rewrite.js "redo") deka'yı dışarıda bırakır.
  const redo = src.split('\n').filter((l) => /description_html = source_desc_html/.test(l));
  assert.equal(redo.length, 1);
});

// --- Fiyat / stok planı (marintek stok kuralı) ------------------------------------------------------------------------------------
test('deka fiyat/stok planı: × 0,95, %50/%200 koruması, 0 fiyat yazılmaz, listeden kalkan stok dışı, kaldırılana dokunulmaz', () => {
  const list = [
    { id: 1, code: 'A', price: 1000, inStock: true }, // 950
    { id: 2, code: 'B', price: 4000, inStock: true }, // 3800: %200 üstü (mevcut 1000)
    { id: 3, code: 'C', price: null, inStock: false }, // fiyat yok
    { id: 4, code: 'D', price: 900, inStock: false }, // dekamarine'de stok yok
    { id: 6, code: 'F', price: 1000, inStock: true }, // sayfası etkin değil
    { id: 7, code: 'G', price: 1000, inStock: true }, // kaldırılmış (data/removed.json)
  ];
  const ours = [
    { id: 'a', sku: 'A', deka_id: 1, price: 900, in_stock: false },
    { id: 'b', sku: 'B', deka_id: 2, price: 1000, in_stock: true },
    { id: 'c', sku: 'C', deka_id: 3, price: 700, in_stock: true },
    { id: 'd', sku: 'D', deka_id: 4, price: 855, in_stock: true },
    { id: 'e', sku: 'E', deka_id: 5, price: 300, in_stock: true }, // dekamarine'de artık yok
    { id: 'f', sku: 'F', deka_id: 6, price: 950, in_stock: true },
    { id: 'g', sku: 'G', deka_id: 7, price: 10, in_stock: true },
  ];
  const plan = A.planPrices({ items: list, ours, details: new Map([[6, { active: false }]]), removed: new Set(['G']), indirim: 5 });
  const u = new Map(plan.updates.map((x) => [x.sku, x]));
  assert.deepEqual([u.get('A').price, u.get('A').inStock], [950, true]);
  assert.equal(u.get('B'), undefined, 'şüpheli fiyat: dokunulmaz (stok korunur)');
  assert.deepEqual(plan.guarded, ['B (1000 → 3800)']);
  assert.deepEqual([u.get('C').price, u.get('C').inStock], [700, false]);
  assert.deepEqual([u.get('D').price, u.get('D').inStock], [855, false]);
  assert.deepEqual([u.get('E').price, u.get('E').inStock], [300, false]);
  assert.equal(u.get('F').inStock, false);
  assert.equal(u.get('G'), undefined);
  assert.deepEqual(plan.missing, ['E']);
  assert.equal(plan.held, false);
  // Ticimax bildirdiğinden az ürün okunduysa (±%2 içinde geçerli tarama) listede görünmeyen ürün kalkmaz (stok açılıp kapanmasın).
  // Yalnız bir önceki geçerli taramada görülmüşse (seen ≥ keepSince); daha önce de görünmemişse kalkar.
  const part = A.planPrices({ items: list, ours, details: new Map([[6, { active: false }]]), removed: new Set(['G']), indirim: 5, reported: list.length + 1, seen: new Map([[5, 2000]]), keepSince: 1000 });
  assert.deepEqual(part.kept, ['E']);
  assert.equal(part.updates.find((x) => x.sku === 'E'), undefined);
  assert.deepEqual(part.missing, []);
  const old = A.planPrices({ items: list, ours, removed: new Set(['G']), indirim: 5, reported: list.length + 1, seen: new Map([[5, 500]]), keepSince: 1000 });
  assert.deepEqual([old.kept, old.missing], [[], ['E']]);
  assert.equal(old.updates.find((x) => x.sku === 'E').inStock, false);
  const never = A.planPrices({ items: list, ours, removed: new Set(['G']), indirim: 5, reported: list.length + 1 });
  assert.deepEqual(never.missing, ['E'], 'hiç görülmemiş ürün korunmaz');
  assert.equal(A.planPrices({ items: list, ours, removed: new Set(['G']), indirim: 5, reported: list.length }).missing[0], 'E');
  // DEKA-<kimlik> kodlu ürün kimlikten bulunur.
  assert.equal(A.planPrices({ items: [{ id: 9, code: '', price: 100, inStock: true }], ours: [{ id: 'x', sku: 'DEKA-9', price: 95, in_stock: false }], indirim: 5 }).updates[0].inStock, true);
  // Toplu kapatma koruması (marintek kuralı): stoktakilerin en az 50'si ve %20'den fazlası kapanacaksa hiçbiri kapanmaz.
  const many = Array.from({ length: 200 }, (_, i) => ({ id: `x${i}`, sku: `S${i}`, deka_id: i + 100, price: 95, in_stock: true }));
  const keep = many.slice(0, 120).map((r) => ({ id: r.deka_id, code: r.sku, price: 100, inStock: true }));
  const held = A.planPrices({ items: keep, ours: many, indirim: 5 });
  assert.equal(held.held, true);
  assert.equal(held.updates.filter((x) => !x.inStock).length, 0);
  const few = A.planPrices({ items: many.slice(0, 160).map((r) => ({ id: r.deka_id, code: r.sku, price: 100, inStock: true })), ours: many, indirim: 5 });
  assert.equal(few.held, false);
  assert.equal(few.updates.filter((x) => !x.inStock).length, 40);
  assert.equal(A.massClose(200, 51), true);
  assert.equal(A.massClose(200, 50), false);
  assert.equal(A.massClose(100, 49), false);
});

// --- Yeni ürün ve mükerrer --------------------------------------------------------------------------------------------------------
test('deka yeni ürün: marintek / diğer kaynakta karşılığı olan, kaldırılan, fiyatsız ve sayfası okunmamış ürün eklenmez', () => {
  const it = items();
  const details = new Map([[2, D.parseDetail(POLY)], [4, D.parseDetail(BLOWER)], [5, { ...D.parseDetail(BLOWER), id: 5, title: '', brand: 'NUOVA RADE', breadcrumb: [] }], [6, { ...D.parseDetail(BLOWER), id: 6, title: '', brand: 'NUOVA RADE', breadcrumb: [] }], [360, { ...D.parseDetail(BLOWER), id: 360 }], [6055, { ...D.parseDetail(BLOWER), id: 6055, title: 'Sigmar Boiler Compact 20L 1200W', brand: 'QUICK - SIGMAR' }]]);
  const site = [
    // marintek: aynı kod + marka (Nuova Rade iskele halatı esneticisi).
    { sku: '0135264', mpn: null, gtin: null, name: 'Nuova Rade İskele halatı Esneticisi - Boy 220 mm', brand: 'Nuova Rade', source: 'marintek', price: 923.69 },
    // marintek: aynı ad + marka, fiyat yakın.
    { sku: '9999001', mpn: null, gtin: null, name: 'Tmc salyangoz blower 24V 3679 L/dak Ø 76mm', brand: 'TMC', source: 'marintek', price: 2500 },
    // farklı kaynakta aynı barkod.
    { sku: 'OSC-1', mpn: null, gtin: '3162420442659', name: 'Başka ad', brand: 'Osculati', source: 'marintek', price: 1100 },
  ];
  const plan = A.planNew({ items: it, ours: [], details, removed: new Set(['5167020']), findDuplicate: A.makeDupIndex(site), indirim: 5 });
  const added = plan.add.map((p) => p.sku);
  assert.ok(added.includes('3421062'), JSON.stringify(plan.duplicates));
  const poly = plan.add.find((p) => p.sku === '3421062');
  assert.deepEqual([poly.price, poly.inStock, poly.group, poly.subgroup, poly.brand, poly.dekaId], [1070.41, true, 'tekne-guverte', 'usturmaca-ve-ekipmani', 'Polyform', 2]);
  assert.equal(poly.mpn, '3421062');
  const dup = new Map(plan.duplicates.map((x) => [x.code, x]));
  assert.deepEqual([dup.get('0135264').other, dup.get('0135264').source, dup.get('0135264').by, dup.get('0135264').price, dup.get('0135264').otherPrice], ['0135264', 'marintek', 'kod + marka', 921.75, 923.69]);
  assert.equal(dup.get('0135265').by, 'barkod');
  assert.equal(dup.get('2005504').by, 'ad + marka');
  assert.ok(!added.includes('0308162'), 'fiyatsız eklenmez');
  assert.equal(plan.noPrice, 1);
  assert.ok(!added.includes('5167020'), 'kaldırılan eklenmez');
  assert.equal(plan.removedN, 1);
  assert.ok(plan.noDetail >= 5, 'sayfası okunmamış ürün eklenmez');
  // Aynı ad ama fiyatı çok farklı (1,5 kattan fazla): ayrı çeşit sayılır, eklenir.
  const far = A.planNew({ items: it, ours: [], details, findDuplicate: A.makeDupIndex([{ ...site[1], price: 9000 }]), indirim: 5 });
  assert.ok(far.add.some((p) => p.sku === '2005504'));
  // Kod aynı ama marka farklı (olası; Osculati / Nuova Rade aynı kodlar): eklenmez, listelenir.
  const other = A.planNew({ items: it, ours: [], details, findDuplicate: A.makeDupIndex([{ sku: '3421062', name: 'Osculati Usturmaça', brand: 'Osculati', source: 'marintek', price: 1000 }]), indirim: 5 });
  assert.equal(other.duplicates.find((x) => x.code === '3421062').by, 'kod (farklı marka; olası)');
  // Zaten sitede olan deka ürünü (kimlik ya da kodla) yeniden eklenmez.
  const again = A.planNew({ items: it, ours: [{ sku: 'X', deka_id: 2 }, { sku: '2005504', deka_id: null }], details, indirim: 5 });
  assert.ok(!again.add.some((p) => p.dekaId === 2 || p.sku === '2005504'));
  // Ürün sayfasında yolu olmayan ürün, aynı kategorideki başka ürünün yolunu alır; o da yoksa yaprak ad / Diğer.
  const p5 = plan.add.find((p) => p.dekaId === 6) || far.add.find((p) => p.dekaId === 6);
  assert.ok(p5);
  assert.equal(A.pathsByCategory(it, details).size >= 2, true);
});

// --- Danışma kilidi ve kaynak listesi ------------------------------------------------------------------------------------------
test('deka danışma kilidi 772006 tekil; DEKA=0 kapatır; işçide ayrı iş; ortam değişkenleri .env.example\'da', async () => {
  const { readdirSync } = await import('node:fs');
  const dir = new URL('../lib/sync/', import.meta.url);
  const locks = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.js'))) {
    for (const m of readFileSync(new URL(f, dir), 'utf8').matchAll(/(?:^|\n)(?:export )?const (\w*LOCK\w*) = (\d+);/g)) locks.push({ f, id: Number(m[2]) });
  }
  assert.ok(locks.some((l) => l.f === 'deka-store.js' && l.id === 772006), JSON.stringify(locks));
  assert.equal(new Set(locks.map((l) => l.id)).size, locks.length, JSON.stringify(locks));
  assert.equal(S.SCAN_LOCK, 772006);
  const run = readFileSync(new URL('../lib/sync/run.js', import.meta.url), 'utf8');
  assert.match(run, /process\.env\.DEKA !== '0'/);
  const worker = readFileSync(new URL('../scripts/sync.mjs', import.meta.url), 'utf8');
  assert.match(worker, /runDekaScan/);
  assert.match(worker, /runDekaDetails/);
  const env = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
  for (const k of ['DEKA', 'DEKA_INDIRIM', 'DEKA_DELAY_MS', 'DEKA_INTERVAL_HOURS', 'DEKA_SCAN_MINUTE', 'DEKA_DETAIL_MINUTES', 'DEKA_DETAIL_DAYS', 'DEKA_MAX_AGE_DAYS']) assert.match(env, new RegExp(`^# ${k}=`, 'm'), k);
  // Ortak Ticimax modülü: karfo da aynı ayrıştırıcıyı kullanır.
  const karfo = readFileSync(new URL('../lib/sync/karfo.js', import.meta.url), 'utf8');
  assert.match(karfo, /from '\.\/ticimax\.js'/);
  const warranty = await import('../lib/warranty.js');
  assert.ok(warranty);
});

// --- Gerçek veritabanıyla tarama + eşitleme ------------------------------------------------------------------------------------
const dbUrl = process.env.TEST_DATABASE_URL;
test('deka: liste taraması + ürün sayfaları + eşitleme (gerçek PostgreSQL)', { skip: !dbUrl && 'TEST_DATABASE_URL yok' }, async () => {
  const env = { DATABASE_URL: dbUrl, SOLARDEPO: '0', DALLE: '0', SUCA: '0', KBK: '0', MARINTEK: '0', SACAR: '0', TEKLIF: '0', KARFO: '0', BATI_FEED: '', SU_FEED: '', NUTMEC_API: 'https://nutmec.test/api', AT_FEED: 'https://at.test/feed', KADMEC_FEED: 'https://kadmec.test/feed' };
  const saved = Object.fromEntries([...Object.keys(env), 'DEKA'].map((k) => [k, process.env[k]]));
  Object.assign(process.env, env);
  delete process.env.DEKA;
  let list = structuredClone(LIST);
  const requested = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    requested.push(u);
    const res = (body) => ({ ok: true, status: 200, url: u, headers: { get: () => null }, text: async () => body, json: async () => JSON.parse(body) });
    if (u.startsWith('https://www.dekamarine.com/api/product/GetProductList')) return new Response(JSON.stringify(list), { status: 200 });
    if (u === 'https://www.dekamarine.com/g-2-polyform-usturmaca-beyaz-12x40cm-2') return new Response(POLY, { status: 200 });
    if (u === 'https://www.dekamarine.com/tmc-salyangoz-blower-24v-3679-ldak-76mm') return new Response(BLOWER, { status: 200 });
    // marintek'te de olan ürün (aynı kod + marka): ürün sayfası okunur, ama eklenmez.
    if (u === 'https://www.dekamarine.com/iskele-halati-esneticisi-220x40mm') return new Response(NUOVA, { status: 200 });
    if (u.startsWith('https://www.dekamarine.com/')) return new Response('', { status: 404 });
    if (u.startsWith(env.NUTMEC_API)) return res('[]');
    if (u === env.AT_FEED) return res('<?xml version="1.0"?><urunler></urunler>');
    if (u === env.KADMEC_FEED) return res('<rss></rss>');
    throw new Error(`ağ kapalı: ${u}`);
  };
  const { syncAll, seedCategories, regroupByTitle } = await import('../lib/sync/run.js');
  const { query, one, pool } = await import('../lib/db.js');
  const { migrate } = await import('../scripts/migrate.mjs');
  const row = (sku) => one("SELECT price::float AS price, list_price, in_stock, brand, name, group_slug, subgroup, pending, description_html, source_desc_html, mpn, meta, images, subcategories FROM products WHERE sku = $1 AND source = 'deka'", [sku]);
  const sync = async () => {
    const lines = [];
    await syncAll((m) => lines.push(m));
    return lines;
  };
  const scan = () => S.runDekaScan({ gate: async () => {}, sleep: async () => {} });
  const NUOVA = POLY.replace('"productId":2,"productName":"Polyform G-2 Usturmaça Beyaz 12x40 Cm","stockCode":"3421062","brandName":"POLYFORMUS"', '"productId":5,"productName":"İskele Halatı Esneticisi 220X40mm","stockCode":"0135264","brandName":"NUOVA RADE"').replace('"id":2,"urunAdi":"Polyform G-2 Usturmaça Beyaz 12x40 Cm","stokKodu":"3421062', '"id":5,"urunAdi":"İskele Halatı Esneticisi 220X40mm","stokKodu":"0135264');
  try {
    await migrate();
    await seedCategories();
    await query("DELETE FROM products WHERE source = 'deka' OR sku = '0135264'");
    for (const t of ['deka_items', 'deka_details', 'deka_scans', 'source_gates']) await query(`DELETE FROM ${t}`);
    // marintek'te aynı ürün (aynı kod + marka): dekamarine'den eklenmez, marintek ürünü kalır.
    await query("INSERT INTO products (sku, slug, source, name, brand, group_slug, subgroup, price, in_stock) VALUES ('0135264', 't-mt-0135264', 'marintek', 'Nuova Rade İskele halatı Esneticisi - Boy 220 mm', 'Nuova Rade', 'tekne-demirleme-rihtim', 'iskele-halati-esnetici', 923.69, true)");
    // Tarama yokken eşitleme deka ürünlerine dokunmaz.
    const l0 = await sync();
    assert.ok(l0.some((l) => /deka: henüz geçerli liste taraması yok/.test(l)), l0.join('\n'));
    const s1 = await scan();
    assert.equal(s1.status, 'done');
    assert.equal((await S.scanDue()), false, 'tarama hemen tekrarlanmaz');
    const sc = await one('SELECT total, listed FROM deka_scans WHERE id = $1', [s1.id]);
    assert.deepEqual([sc.total, sc.listed], [11, 11], "total: Ticimax'ın bildirdiği, listed: okunan");
    // 1. tur: ürün sayfası henüz yok → ürün eklenmez.
    const l1 = await sync();
    assert.ok(l1.some((l) => /deka: tarama #\d+ \(11 ürün; indirim %5\).*ürün sayfası bekleyen 10/.test(l)), l1.join('\n'));
    assert.equal((await one("SELECT count(*)::int AS n FROM products WHERE source = 'deka'")).n, 0);
    // Ürün sayfaları: iki sayfa okunur, diğerleri 404 (kaldırılmış).
    const d = await S.runDekaDetails({ gate: async () => {}, sleep: async () => {} });
    assert.equal(d.ok, 3);
    assert.ok(requested.every((u) => !/\/(Print|Handlers|Templates|cdn-cgi)\//i.test(u)));
    const l2 = await sync();
    const p = await row('3421062');
    assert.ok(p, l2.join('\n'));
    assert.deepEqual([p.price, p.list_price, p.in_stock, p.brand, p.group_slug, p.subgroup, p.pending, p.mpn, Number(p.meta.dekaId)], [1070.41, null, true, 'Polyform', 'tekne-guverte', 'usturmaca-ve-ekipmani', false, '3421062', 2]);
    assert.deepEqual(p.subcategories, ['Demirleme&Bağlama', 'Usturmaça ve Ekipmanı', 'Sosis Usturmaça', 'Polyform']);
    assert.equal(D.copiesSource(p.description_html, D.parseDetail(POLY).descHtml), false, 'dekamarine metni yayınlanmaz');
    assert.ok(D.copiesSource(p.source_desc_html, D.parseDetail(POLY).descHtml));
    assert.ok(p.images.every((u) => u.startsWith('/img/')));
    // Görseller kayıtlı ama toplu indirilmez (gösterildikçe iner).
    assert.ok((await one("SELECT count(*)::int AS n FROM image_cache WHERE url LIKE 'https://static.ticimax.cloud/59002/%' AND fetched_at IS NULL")).n >= 2);
    // Blower: TMC, tekne-havalandirma/blower.
    const b = await row('2005504');
    assert.deepEqual([b.group_slug, b.subgroup, b.price], ['tekne-havalandirma', 'blower', D.dekaPrice(2754.54)]);
    // Başlık kuralları deka ürününün yerini değiştirmez.
    await regroupByTitle();
    assert.equal((await row('3421062')).group_slug, 'tekne-guverte');
    // Fiyat değişimi: yeni tarama (2 saat sonra) uygulanır.
    const poly = list.products.find((x) => x.stockCode === '3421062');
    Object.assign(poly, { productCartPriceStr: '₺1.000,00', productCartPrice: 1000, productCartPriceKDV: 200 });
    await query("UPDATE deka_scans SET started_at = started_at - interval '3 hours'");
    await scan();
    await sync();
    assert.equal((await row('3421062')).price, 1140);
    // Ürün dekamarine'de stok dışı → satıştan kalkar (fiyat korunur).
    Object.assign(poly, { inStock: false, totalStockAmount: 0 });
    await scan();
    await sync();
    assert.deepEqual([(await row('3421062')).in_stock, (await row('3421062')).price], [false, 1140]);
    // Geçersiz tarama (yarım liste): son geçerli durum korunur.
    Object.assign(poly, { inStock: true, totalStockAmount: 5 });
    await scan();
    await sync();
    assert.equal((await row('3421062')).in_stock, true);
    list = { ...list, products: list.products.slice(0, 4) };
    const bad = await scan();
    assert.equal(bad.status, 'invalid');
    await sync();
    assert.equal((await row('3421062')).in_stock, true);
    // Ürün dekamarine listesinden kalktı (tam ve geçerli liste): satıştan kalkar, silinmez.
    list = { ...structuredClone(LIST), products: LIST.products.filter((x) => x.stockCode !== '3421062') };
    list.totalProductCount = list.products.length;
    await scan();
    const l6 = await sync();
    assert.equal((await row('3421062')).in_stock, false, l6.join('\n'));
    // marintek ürünü değişmedi, mükerrer listelendi.
    const mt = await one("SELECT source, price::float AS price FROM products WHERE sku = '0135264'");
    assert.deepEqual([mt.source, mt.price], ['marintek', 923.69]);
    assert.ok(l2.some((l) => /eklenmeyen 1 \(marintek 1\): 0135264 ↔ 0135264 \(marintek, kod \+ marka; 921\.75 \/ 923\.69 TL\)/.test(l)), l2.join('\n'));
    assert.equal(await row('0135264'), null);
    // DEKA_MAX_AGE_DAYS (3) gündür geçerli tarama yoksa deka ürünleri satıştan kalkar.
    await query("UPDATE products SET in_stock = true WHERE source = 'deka'");
    await query("UPDATE deka_scans SET started_at = started_at - interval '4 days', finished_at = finished_at - interval '4 days'");
    const l7 = await sync();
    assert.ok(l7.some((l) => /UYARI deka: son geçerli liste taraması .*satıştan kaldırıldı/.test(l)), l7.join('\n'));
    assert.equal((await one("SELECT count(*)::int AS n FROM products WHERE source = 'deka' AND in_stock")).n, 0);
    // DEKA=0 kapatır.
    process.env.DEKA = '0';
    const l8 = await sync();
    assert.ok(!l8.some((l) => /^deka:/.test(l)));
  } finally {
    globalThis.fetch = realFetch;
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await query("DELETE FROM products WHERE source = 'deka' OR sku = '0135264'").catch(() => {});
    await pool().end();
  }
});
