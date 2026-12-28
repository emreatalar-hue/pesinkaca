// www.solarpanelim.com (Lexron / Soleron / Pantec / Chisage / Deye; yalnız fiyat): fiyat okuma (5.807,30 TL → 5807.30), liste ve ürün sayfası
// ayrıştırma, tarama doğrulaması (eksik sayfa / TL dışı / biçim değişikliği → tur geçersiz), 30 sn aralık, yalnız izinli adresler, kod ve ad
// eşlemesi (belirsizlik ve marka uyuşmazlığında eşleme yok), korumalar (0 fiyat, %50/%200), solardepo'ya önceliği, takvim.
// Çalıştırma: node --test test/solarpanelim.test.mjs
// Örnek sayfalar: test/fixtures/solarpanelim/ (2026-12-28, gerçek sayfalardan kısaltıldı: svg, menü ve belirteçler atıldı).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const fx = (f) => readFileSync(new URL(`./fixtures/solarpanelim/${f}`, import.meta.url), 'utf8');
const S = await import('../lib/sync/solarpanelim.js');
const A = await import('../lib/sync/solarpanelim-apply.js');
const SOL1 = fx('marka-soleron-1.html');
const SOL2 = fx('marka-soleron-2.html');
const PNT = fx('marka-pantec.html');
const PRODUCT = fx('urun-2000w-12v-modifiye-sinus-inverter-2.html');

test('solarpanelim: fiyat okuma yalnız TL', () => {
  assert.equal(S.parsePrice('5.807,30 TL'), 5807.3);
  assert.equal(S.parsePrice(' 15.155,46 TL '), 15155.46);
  assert.equal(S.parsePrice('336,01 TL'), 336.01);
  assert.equal(S.parsePrice('47.343,60 ₺'), 47343.6);
  assert.equal(S.parsePrice('86,00 USD'), null);
  assert.equal(S.parsePrice('€ 5,00'), null);
  assert.equal(S.parsePrice('5.807,30'), null, 'para birimsiz fiyat okunmaz');
  assert.equal(S.parsePrice('0,00 TL'), null, '0 fiyat yazılmaz');
  assert.equal(S.parsePrice(''), null);
});

test('solarpanelim: örnek ürün sayfası (SLRMS200012 → 5807.30, KDV dahil)', () => {
  const p = S.parseProductPage(PRODUCT);
  assert.equal(p.sku, 'SLRMS200012');
  assert.equal(p.id, '14583');
  assert.equal(p.brand, 'SOLERON');
  assert.equal(p.currency, 'TRY');
  assert.equal(p.salePrice, 5807.3, 'salePrice 5807.30004 kuruşa yuvarlanır');
  assert.equal(p.shown, 5807.3);
  assert.equal(p.price, 5807.3);
  assert.equal(p.title, '2000W-12V MODİFİYE SİNÜS İNVERTER');
  // TL dışı para birimi ya da gösterilenle tutmayan satış fiyatı → fiyat yok.
  assert.equal(S.parseProductPage(PRODUCT.replace('currency: "TRY"', 'currency: "USD"')).price, null);
  assert.equal(S.parseProductPage(PRODUCT.replace("siteCurrency = 'TL'", "siteCurrency = 'USD'")).price, null);
  assert.equal(S.parseProductPage(PRODUCT.replace('salePrice: 5807.30004', 'salePrice: 5900')).price, null);
  assert.equal(S.parseProductPage('<html>yok</html>'), null);
});

test('solarpanelim: marka liste sayfası (vitrin verisi + ürün kartları)', () => {
  const p1 = S.parseListing(SOL1);
  assert.equal(p1.total, 52);
  assert.equal(p1.hasNext, true);
  assert.equal(p1.currency, 'TL');
  assert.equal(p1.dataOk, true);
  assert.equal(p1.items.length, 30);
  const inv = p1.items.find((i) => i.sku === 'SLRMS200012');
  assert.deepEqual(inv, {
    id: '14583',
    sku: 'SLRMS200012',
    title: '2000W-12V MODİFİYE SİNÜS İNVERTER',
    brand: 'SOLERON',
    price: 5807.3,
    salePrice: 5807.3,
    url: 'https://www.solarpanelim.com/urun/2000w-12v-modifiye-sinus-inverter-2',
    inStock: true,
    problem: null,
  });
  assert.ok(p1.items.every((i) => i.price > 0 && !i.problem), 'tüm fiyatlar gösterilen fiyatla tutar');
  assert.ok(p1.items.some((i) => i.sku === 'ep_LXR12100L'), 'ep_ önekli kod olduğu gibi okunur');
  const p2 = S.parseListing(SOL2);
  assert.equal(p2.hasNext, false);
  assert.equal(p2.items.length, 22);
  assert.ok(p2.items.some((i) => !i.inStock), 'TÜKENDİ kartı stok dışı (bilgi; stok yazılmaz)');
  assert.ok(p2.items.filter((i) => !i.inStock).every((i) => i.price > 0), 'tükenen üründe de gösterilen fiyat okunur');
  const pn = S.parseListing(PNT);
  assert.equal(pn.total, 27);
  assert.equal(pn.items.length, 27);
  assert.equal(pn.hasNext, false);
  assert.ok(pn.items.every((i) => i.brand === 'PANTEC'));
  // Gösterilen fiyat satış fiyatıyla tutmazsa o ürünün fiyatı okunmaz.
  // SLRMS200012 kartının gösterilen fiyatı (aynı fiyatlı 24V kartı değişmez).
  const shownAs = (v) => SOL1.replace(/(href="\/urun\/2000w-12v-modifiye-sinus-inverter-2"[\s\S]*?class="sp-card-price-new">)5\.807,30 TL/, `$1${v}`);
  const bad = S.parseListing(shownAs('5.000,00 TL'));
  const b = bad.items.find((i) => i.sku === 'SLRMS200012');
  assert.equal(b.price, null);
  assert.match(b.problem, /tutmadı/);
  assert.equal(bad.items.find((i) => i.sku === 'SLRMS200024').price, 5807.3);
  assert.equal(S.parseListing(shownAs('107,50 USD')).items.find((i) => i.sku === 'SLRMS200012').price, null);
  // Vitrin verisi yoksa sayfa okunmamış sayılır.
  assert.equal(S.parseListing(SOL1.replace(/var showcaseItems = /, 'var x = ')).dataOk, false);
});

// --- Sahte site + tarama ----------------------------------------------------------------------------------------------------
const site = (pages) => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url, ua: opts.headers['user-agent'] });
    const p = pages[url];
    if (p === undefined) return { status: 404, headers: new Map(), text: async () => '' };
    if (typeof p === 'object') return { status: p.status, headers: new Map(Object.entries(p.headers || {})), text: async () => p.html || '', body: { cancel: async () => {} } };
    return { status: 200, headers: new Map(), text: async () => p };
  };
  return { fetchImpl, calls };
};
const B = S.SP_BASE;
const PAGES = { [`${B}/marka/soleron`]: SOL1, [`${B}/marka/soleron?tp=2`]: SOL2, [`${B}/marka/pantec`]: PNT };

test('solarpanelim: tarama liste sayfalarından, 30 sn arayla, dürüst kimlikle', async () => {
  let clock = 0;
  const waits = [];
  const sleep = async (ms) => {
    waits.push(ms);
    clock += ms;
  };
  const gate = S.memoryGate(30_000, sleep, () => clock);
  const { fetchImpl, calls } = site(PAGES);
  const read = S.makeReader({ fetchImpl, gate });
  const r = await S.crawlBrands({ read, brands: ['soleron', 'pantec'], sleep });
  assert.deepEqual(calls.map((c) => c.url), [`${B}/marka/soleron`, `${B}/marka/soleron?tp=2`, `${B}/marka/pantec`]);
  assert.equal(r.pages, 3);
  assert.equal(r.items.length, 79);
  assert.deepEqual(r.totals, { soleron: 52, pantec: 27 });
  assert.deepEqual(waits, [30_000, 30_000], 'istekler arası en az 30 sn');
  assert.ok(calls.every((c) => c.ua === S.SP_UA && /pesinkaca-sync/.test(c.ua) && !/Mozilla|Chrome/.test(c.ua)));
  assert.equal(S.spDelay({}), 30_000);
  assert.equal(S.spDelay({ SOLARPANELIM_DELAY_MS: '5000' }), 30_000, '30 sn altı kabul edilmez');
  assert.equal(S.spDelay({ SOLARPANELIM_DELAY_MS: '45000' }), 45_000);
});

test('solarpanelim: eksik / bozuk tarama geçersiz (hiçbir şey yazılmaz)', async () => {
  const run = (pages, opts = {}) => S.crawlBrands({ read: S.makeReader({ fetchImpl: site(pages).fetchImpl, gate: async () => {} }), brands: ['soleron', 'pantec'], sleep: async () => {}, ...opts });
  // 2. sayfa okunamadı.
  await assert.rejects(run({ ...PAGES, [`${B}/marka/soleron?tp=2`]: { status: 500 } }), /okunamadı/);
  // 2. sayfa boş döndü: "Toplam 52"den eksik.
  await assert.rejects(run({ ...PAGES, [`${B}/marka/soleron?tp=2`]: SOL2.replace(/var showcaseItems = \[[^\n]*\]/, 'var showcaseItems = []') }), /52 ürünün yalnız 30/);
  // TL dışı sayfa.
  await assert.rejects(run({ ...PAGES, [`${B}/marka/pantec`]: PNT.replace("siteCurrency = 'TL'", "siteCurrency = 'USD'") }), /para birimi USD/);
  // Vitrin verisi yok (tema değişti).
  await assert.rejects(run({ ...PAGES, [`${B}/marka/pantec`]: PNT.replace(/var showcaseItems = /, 'var x = ') }), /showcaseItems/);
  // Önceki taramanın %70'inden kısa.
  await assert.rejects(run(PAGES, { prevTotal: 200 }), /önceki tarama 200/);
  // Fiyatların yarısından çoğu okunamadı.
  const noPrice = (h) => h.replace(/class="sp-card-price-new">[^<]*/g, 'class="sp-card-price-new">');
  await assert.rejects(run({ [`${B}/marka/soleron`]: noPrice(SOL1), [`${B}/marka/soleron?tp=2`]: noPrice(SOL2), [`${B}/marka/pantec`]: PNT }), /fiyatı okunamadı/);
  // 429: Retry-After kadar beklenir, sonra okunur.
  let n = 0;
  const waits = [];
  const fetchImpl = async (url) => {
    if (url === `${B}/marka/pantec` && n++ === 0) return { status: 429, headers: new Map([['retry-after', '90']]), text: async () => '' };
    return { status: 200, headers: new Map(), text: async () => PAGES[url] };
  };
  const r = await S.crawlBrands({ read: S.makeReader({ fetchImpl, gate: async () => {} }), brands: ['pantec'], sleep: async (ms) => waits.push(ms) });
  assert.equal(r.items.length, 27);
  assert.deepEqual(waits, [90_000]);
});

test('solarpanelim: yalnız /marka/ ve /urun/ istenir (robots.txt yasakları ve başka alan adı asla)', async () => {
  const pages = { [`${B}/marka/soleron`]: { status: 302, headers: { location: '/uye-girisi' } } };
  const { fetchImpl, calls } = site(pages);
  const read = S.makeReader({ fetchImpl, gate: async () => {} });
  await assert.rejects(read(`${B}/marka/soleron`), /izin verilmeyen adres \(\/uye-girisi\)/);
  assert.equal(calls.length, 1, 'yasak adrese istek gitmez');
  await assert.rejects(read(`${B}/sepet`), /izin verilmeyen/);
  await assert.rejects(read('https://example.com/marka/x'), /başka adrese/);
  assert.equal(calls.length, 1);
});

// --- Eşleme -----------------------------------------------------------------------------------------------------------------
const T = (sku, title, brand, price, id = sku) => ({ id, sku, title, brand, price, salePrice: price, url: `${B}/urun/x`, inStock: true, problem: null });
const theirs = [
  T('SLRMS200012', '2000W-12V MODİFİYE SİNÜS İNVERTER', 'SOLERON', 5807.3),
  T('ep_IMS2000L', '2000W-12V MODİFİYE SİNÜS İNVERTER', 'LEXRON', 5600),
  T('PNTPMP0210DC', '24V 210W DC SOLAR DALGIÇ POMPA', 'PANTEC', 14381.41),
  T('ep_LXR7', '7AH-12V AGM AKÜ', 'LEXRON', 739.97),
  T('LXR7', '7AH-12V AGM AKÜ', 'LEXRON', 425.58),
  T('ep_SUN-3K-G', '3KW ON-GRID İNVERTER', 'DEYE', 17801.5),
  T('PNTBAT128150LTY', '150AH-12.8V LİTYUM AKÜ', 'SOLERON', 20000),
  T('ep_LXR-HC-750MPLT', '750W HALF-CUT TOPCON GÜNEŞ PANELİ', 'LEXRON', 9000),
  T('CHSSGNVR50000HVHBR3F', '50KW HİBRİT İNVERTER', 'CHISAGE', 300000),
  T('X-1', '400W SOLAR PANEL AKÜ SETİ', 'BAŞKA', 1000),
  T('ep_LXR48100L', '100AH 48V LİTYUM BATARYA LIFEPO4', 'LEXRON', 52584.3),
  T('LXR48100L', '100AH 48V LİTYUM BATARYA LIFEPO4', 'LEXRON', 50204.26),
];
const O = (sku, name, brand, mpn = null) => ({ sku, name, brand, mpn });

test('solarpanelim: kodla eşleme (birebir, önek/sonek, ep_, mpn) ve aynı marka şartı', () => {
  const ours = [
    O('SLRMS200012', 'Soleron 2000W 12V Modifiye Sinüs İnverter', 'Soleron'),
    O('ATALARPNTPMP0210DC', 'Pantec 210 W Dalgıç Pompa', 'PANTEC'),
    O('LXR7', 'Lexron 7 Ah Akü', 'Lexron'),
    O('S6ad5f', 'Deye 3 kW On Grid İnverter', '', 'SUN-3K-G'),
    O('LXRHC750MPLT-zentra', 'Lexron 750 W Panel', 'LEXRON'),
    O('CHSSGNVR50000HVHBR3F', 'Chisage 50 kW Hibrit İnverter', 'Chisage'),
    O('PNTBAT128150LTY', 'Pantec 12.8V 150Ah Lityum Akü', 'Pantec'),
    O('X-1', '400W Solar Panel Akü Seti', 'Başka'),
  ];
  const m = S.matchSolarpanelim(ours, theirs, {});
  const got = Object.fromEntries([...m.matches].map(([k, v]) => [k, `${v.item.sku} ${v.by}`]));
  assert.deepEqual(got, {
    SLRMS200012: 'SLRMS200012 kod',
    ATALARPNTPMP0210DC: 'PNTPMP0210DC kod*',
    LXR7: 'LXR7 kod', // birebir kod: ep_LXR7 kopyası (başka fiyatlı) karışmaz
    S6AD5F: 'ep_SUN-3K-G kod*', // mpn = solarpanelim kodu (ep_ öneki yok sayılır); marka adından (Deye)
    'LXRHC750MPLT-ZENTRA': 'ep_LXR-HC-750MPLT kod*',
    CHSSGNVR50000HVHBR3F: 'CHSSGNVR50000HVHBR3F kod',
  });
  // Aynı kod farklı marka (solarpanelim PNTBAT128150LTY'yi SOLERON markasıyla satıyor): eşlenmez, listelenir.
  assert.equal(m.brandMismatch.length, 1);
  assert.equal(m.brandMismatch[0].sku, 'PNTBAT128150LTY');
  assert.match(m.brandMismatch[0].why, /farklı markada/);
  assert.ok(!m.matches.has('X-1'), 'beş marka dışındaki ürün eşlemeye girmez');
  assert.ok(!m.unmatched.includes('X-1'));
});

test('solarpanelim: ad eşlemesi tekil olmalı; belirsizse eşlenmez', () => {
  // Kodu farklı (bizim iç kod), adı aynı: aynı marka içinde tekil → adla.
  const a = S.matchSolarpanelim([O('S1234abcd', 'Soleron 12V 2000W Modifiye Sinüs İnverter', 'Soleron')], theirs, {});
  assert.equal(a.matches.get('S1234ABCD')?.item.sku, 'SLRMS200012');
  assert.equal(a.matches.get('S1234ABCD')?.by, 'ad');
  // Aynı ad başka markada da var (Lexron ep_IMS2000L) ama marka ayırır.
  const l = S.matchSolarpanelim([O('Q1', 'Lexron 2000W 12V Modifiye Sinüs İnverter', 'Lexron')], theirs, {});
  assert.equal(l.matches.get('Q1')?.item.sku, 'ep_IMS2000L');
  // solarpanelim'de aynı marka + aynı adlı iki ürün (ep_LXR7 / LXR7, farklı fiyat): belirsiz.
  const b = S.matchSolarpanelim([O('LX-7AH', 'Lexron 7AH 12V AGM Akü', 'Lexron')], theirs, {});
  assert.equal(b.matches.size, 0);
  assert.match(b.ambiguous[0].why, /ad: solarpanelim'de aynı kodlu ikiz/);
  // Bizde aynı adlı iki ürün: belirsiz.
  const c = S.matchSolarpanelim([O('Z1', 'Soleron 2000W 12V Modifiye Sinüs İnverter', 'Soleron'), O('Z2', 'SOLERON 2000W-12V Modifiye Sinüs İnverter', 'SOLERON')], theirs, {});
  assert.equal(c.matches.size, 0);
  assert.equal(c.ambiguous.length, 2);
  // Biri kodla, öteki adla aynı solarpanelim ürününe düşerse ikisi de eşlenmez.
  const d = S.matchSolarpanelim([O('SLRMS200012', 'Soleron İnverter', 'Soleron'), O('Y9', 'Soleron 2000W 12V Modifiye Sinüs İnverter', 'Soleron')], theirs, {});
  assert.equal(d.matches.size, 0);
  assert.equal(d.ambiguous.filter((x) => /birden çok ürünümüze/.test(x.why)).length, 2);
  // Çok genel ad (rakamsız / kısa) adla eşlenmez.
  assert.equal(S.spNameKey('Solar Kablo'), '');
  assert.equal(S.spNameKey('Soleron Solar Kablo Siyah'), '');
  assert.equal(S.spNameKey('2000W-12V MODİFİYE SİNÜS İNVERTER'), S.spNameKey('Soleron 12V 2000W Modifiye Sinüs İnverter'));
  // Marka: alanı başka marka olan ürün adında Soleron geçse de girmez; alan boşsa adda geçen tek marka.
  assert.equal(S.ourBrand({ brand: 'Atalar', name: 'Soleron uyumlu kablo' }), '');
  assert.equal(S.ourBrand({ brand: '', name: 'Soleron 100Ah Akü' }), 'soleron');
  assert.equal(S.ourBrand({ brand: '', name: 'Soleron / Lexron akü' }), '');
  assert.equal(S.ourBrand({ brand: 'DEYE', name: 'x' }), 'deye');
});

test('solarpanelim: SOLERON markalı Lexron kodlu kopya (ep_LXR12100L) adla eşlenmez; ikizler adla eşlenmez', () => {
  const real = S.parseListing(SOL1).items.concat(S.parseListing(SOL2).items);
  const lxr = real.find((i) => i.sku === 'ep_LXR12100L');
  assert.equal(lxr.brand, 'SOLERON');
  assert.equal(lxr.title, '100AH-12.8V LİTYUM AKÜ');
  assert.equal(S.codeFamily('ep_LXR12100L'), 'lexron');
  assert.equal(S.codeFamily('SLRBAT128100LTY'), 'soleron');
  assert.equal(S.codeFamily('ep_SUN-3K-G'), '');
  const m = S.matchSolarpanelim([O('SLRBAT128100LTY', 'Soleron 12.8V 100Ah Lityum Akü', 'Soleron')], real, {});
  assert.equal(m.matches.size, 0, 'yanlış eşleşme yok (18735.02 yazılmaz)');
  assert.equal(m.ambiguous.length, 1);
  assert.match(m.ambiguous[0].why, /ep_LXR12100L kodu lexron önekli ama SOLERON markasıyla/);
  // Diğer Lexron kodlu Soleron kopyaları da adla eşlenmez.
  for (const [sku, name] of [['A1', 'Soleron 25.6V 100Ah Lityum Akü'], ['A2', 'Soleron 12.8V 200Ah Lityum Akü'], ['A3', 'Soleron 600W 12V Tam Sinüs UPS İnverter']]) {
    const r = S.matchSolarpanelim([O(sku, name, 'Soleron')], real, {});
    assert.ok(![...r.matches.values()].some((f) => /^ep_(LXR|ITS)/.test(f.item.sku)), `${name}: ep_ kopyasına eşlenmez`);
  }
  // Kod ikizi (aynı normalleştirilmiş kod, iki listeleme) tek başına kalsa da adla eşlenmez.
  const tw = [T('ep_LXR9', '9AH-12V AGM AKÜ', 'LEXRON', 1030.88), T('LXR9', '9AH-12V AGM AKÜ SERİ', 'LEXRON', 1094.77)];
  const r = S.matchSolarpanelim([O('Q9', 'Lexron 9AH 12V AGM Akü', 'Lexron')], tw, {});
  assert.equal(r.matches.size, 0);
  assert.match(r.ambiguous[0].why, /ikiz/);
});

test('solarpanelim: birebir kodla eşlenen üründe farklı fiyatlı ikiz kaydedilir (stats.solarpanelim.twins)', () => {
  const tw = [T('LXR-HC-160M16BB', '160W 32 CELL 16BB HALF-CUT TOPCON GÜNEŞ PANELİ', 'LEXRON', 5175.34, '14725'), T('ep_LXR-HC-160M16BB', '160W 32 CELL 16BB HALF-CUT TOPCON GÜNEŞ PANELİ', 'LEXRON', 4991.97, '15782')];
  const m = S.matchSolarpanelim([O('LXR-HC-160M16BB', 'Lexron 160W panel', 'Lexron')], tw, {});
  assert.equal(m.matches.get('LXR-HC-160M16BB')?.item.price, 5175.34);
  assert.deepEqual(m.twins, [{ sku: 'LXR-HC-160M16BB', used: 'LXR-HC-160M16BB', other: 'ep_LXR-HC-160M16BB', prices: [5175.34, 4991.97] }]);
  const d = A.decideSolarpanelim({ scan: { id: 3, finished_at: new Date().toISOString(), items: tw }, ours: [O('LXR-HC-160M16BB', 'Lexron 160W panel', 'Lexron')], existing: ex({ 'LXR-HC-160M16BB': 5000 }) });
  assert.deepEqual(d.report.twins, m.twins);
  assert.ok(d.lines.some((l) => /ikiz listelemesi .*LXR-HC-160M16BB 5175.34 \(diğeri ep_LXR-HC-160M16BB 4991.97\)/.test(l)), d.lines.join('\n'));
  // Aynı fiyatlı ikiz kaydedilmez.
  assert.deepEqual(S.matchSolarpanelim([O('LXR-HC-160M16BB', 'x', 'Lexron')], [tw[0], { ...tw[1], price: 5175.34 }], {}).twins, []);
});

test('solarpanelim: kod iki ürünümüzde ya da solarpanelim\'de iki kez → belirsiz; elle eşleme', () => {
  // ATALARLXR48100L → normalleştirilmiş LXR48100L: solarpanelim'de iki aday (ep_LXR48100L, LXR48100L; farklı fiyat) → belirsiz.
  const a = S.matchSolarpanelim([O('ATALARLXR48100L', 'Lexron akü', 'Lexron')], theirs, {});
  assert.equal(a.matches.size, 0);
  assert.match(a.ambiguous[0].why, /kod\*: birden çok/);
  // Birebir kod ise tekil: LXR48100L → LXR48100L.
  assert.equal(S.matchSolarpanelim([O('LXR48100L', 'Lexron akü', 'Lexron')], theirs, {}).matches.get('LXR48100L')?.item.price, 50204.26);
  // Bizde aynı kodu taşıyan iki ürün (sku + başka ürünün mpn'i).
  const b = S.matchSolarpanelim([O('SLRMS200012', 'Soleron inverter', 'Soleron'), O('BATI-77', 'Soleron inverter 2', 'Soleron', 'SLRMS200012')], theirs, {});
  assert.equal(b.matches.size, 0);
  assert.ok(b.ambiguous.every((x) => /bizde birden çok/.test(x.why)));
  // Aynı solarpanelim ürünü iki kez verilse de (aynı kimlik) tek aday sayılır.
  const c = S.matchSolarpanelim([O('SLRMS200012', 'x', 'Soleron')], [...theirs, theirs[0]], {});
  assert.equal(c.matches.get('SLRMS200012')?.by, 'kod');
  // Elle eşleme (sahibin onayı): marka denetimi atlanır.
  const d = S.matchSolarpanelim([O('PNTBAT128150LTY', 'Pantec akü', 'Pantec')], theirs, { pntbat128150lty: 'PNTBAT128150LTY' });
  assert.equal(d.matches.get('PNTBAT128150LTY')?.by, 'elle');
  // Kısa / yalnız rakam kodlar kodla eşlenmez.
  assert.equal(S.spCodeKey('ep_LXR-HC-750MPLT'), 'LXRHC750MPLT');
  assert.equal(S.spCodeKey('ATALARSLRMS200012'), 'SLRMS200012');
  const e = S.matchSolarpanelim([O('242536', 'Pantec ürün', 'Pantec')], [T('242536', 'POMPA KABLOSU', 'PANTEC', 100)], {});
  assert.equal(e.matches.size, 0);
});

// --- Karar ve korumalar -----------------------------------------------------------------------------------------------------
const ex = (o) => new Map(Object.entries(o).map(([k, v]) => [k, typeof v === 'object' ? v : { price: v, list_price: null }]));

test('solarpanelim: fiyat korumaları (0 / okunamayan fiyat yazılmaz, %50/%200 dışı yazılmaz → mevcut fiyat sabit)', () => {
  const matches = new Map([
    ['A', { item: T('A1', 'a', 'SOLERON', 5807.30004), by: 'kod' }],
    ['B', { item: { ...T('B1', 'b', 'SOLERON', null), problem: 'gösterilen fiyat okunamadı' }, by: 'kod' }],
    ['C', { item: T('C1', 'c', 'SOLERON', 1000), by: 'ad' }],
    ['D', { item: T('D1', 'd', 'SOLERON', 9000), by: 'kod' }],
    ['E', { item: T('E1', 'e', 'SOLERON', 0), by: 'elle' }],
    ['F', { item: T('F1', 'f', 'SOLERON', 777), by: 'kod' }],
  ]);
  const p = S.planSolarpanelim({ matches, existing: ex({ A: 5000, B: { price: 1200, list_price: 1300 }, C: 2500, D: 4000, E: 0 }) });
  assert.deepEqual(p.prices.get('A'), { price: 5807.3, listPrice: null }, 'gösterilen fiyat olduğu gibi, kuruşa yuvarlı; liste fiyatı yok');
  assert.deepEqual(p.prices.get('B'), { price: 1200, listPrice: 1300 }, 'fiyat okunamadı: mevcut fiyat sabit');
  assert.deepEqual(p.prices.get('C'), { price: 2500, listPrice: null }, '%50 altı yazılmaz');
  assert.deepEqual(p.prices.get('D'), { price: 4000, listPrice: null }, '%200 üstü yazılmaz');
  assert.ok(!p.prices.has('E'), '0 fiyat asla yazılmaz (mevcut fiyat da yok)');
  assert.deepEqual(p.prices.get('F'), { price: 777, listPrice: null }, 'mevcut fiyatı olmayan üründe koruma yok');
  assert.deepEqual(p.counts, { applied: 2, changed: 2, unpriced: 2, odd: 2, byCode: 4, byName: 1, byHand: 1 });
  assert.equal(p.warnings.length, 4);
  assert.deepEqual(p.matched, { A: 'A1', B: 'B1', C: 'C1', D: 'D1', E: 'E1', F: 'F1' });
});

test('solarpanelim: uygulama kararı (tarama yok / eski / biçim bozuldu / listeden kalkan)', () => {
  const now = new Date('2026-12-28T10:00:00Z');
  const items = S.parseListing(SOL1).items.concat(S.parseListing(SOL2).items);
  const scan = { id: 7, finished_at: '2026-12-28T02:46:00Z', items };
  const ours = [O('SLRMS200012', 'Soleron 2000W 12V Modifiye Sinüs İnverter', 'Soleron'), O('SLRTS200012', 'Soleron tam sinüs', 'Soleron')];
  const existing = ex({ SLRMS200012: 5500, SLRTS200012: 9000, ESKI1: 100 });
  // Tarama yok → hiçbir şey.
  assert.equal(A.decideSolarpanelim({ scan: null, ours, existing, now }).owned.size, 0);
  // Tarama 8 günden eski → uygulanmaz; ürünler kaynak fiyatına döner.
  const stale = A.decideSolarpanelim({ scan: { ...scan, finished_at: '2026-12-10T00:00:00Z' }, ours, existing, now, maxAgeDays: 8 });
  assert.equal(stale.mode, 'eski');
  assert.equal(stale.owned.size, 0);
  assert.match(stale.lines[0], /UYARI/);
  // Geçerli: SLRMS200012 → 5807.30; önceki turda eşlenen ESKI1 artık listede yok → kaynağına döner (owned'da yok).
  const ok = A.decideSolarpanelim({ scan, ours, existing, now, prevMatched: { ESKI1: 'ZZZ' } });
  assert.equal(ok.mode, 'uygulandı');
  assert.deepEqual(ok.owned.get('SLRMS200012'), { price: 5807.3, listPrice: null });
  assert.ok(ok.owned.has('SLRTS200012'));
  assert.deepEqual(ok.report.delisted, ['ESKI1']);
  assert.deepEqual(ok.report.nowUnsure, []);
  // Önceki turda eşlenip bu turda belirsizleşen ürün "listeden kalktı" sayılmaz, ayrı yazılır.
  const ours2 = [...ours, O('SLRBAT128100LTY', 'Soleron 12.8V 100Ah Lityum Akü', 'Soleron')];
  const un = A.decideSolarpanelim({ scan, ours: ours2, existing: ex({ SLRMS200012: 5500, SLRTS200012: 9000, SLRBAT128100LTY: 18000 }), now, prevMatched: { SLRBAT128100LTY: 'ep_LXR12100L' } });
  assert.deepEqual(un.report.delisted, []);
  assert.deepEqual(un.report.nowUnsure, ['SLRBAT128100LTY']);
  assert.ok(un.lines.some((l) => /eşleşmesi belirsizleşen 1 ürün/.test(l)));
  assert.ok(!un.owned.has('SLRBAT128100LTY'));
  assert.ok(ok.lines.some((l) => /kendi kaynak fiyatına döndü: ESKI1/.test(l)));
  assert.equal(ok.report.matched, 2);
  // Eşleşme önceki turun yarısının altına düştü → uygulanmaz, önceki eşlemenin fiyatları sabitlenir.
  const prev = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`P${i}`, `X${i}`]));
  const ex2 = ex({ ...Object.fromEntries(Object.keys(prev).map((k) => [k, 1000])), SLRMS200012: 5500 });
  const bad = A.decideSolarpanelim({ scan, ours, existing: ex2, now, prevMatched: prev });
  assert.equal(bad.mode, 'geçersiz');
  assert.equal(bad.owned.size, 12);
  assert.deepEqual(bad.owned.get('P3'), { price: 1000, listPrice: null });
  assert.deepEqual(bad.matched, prev, 'eşleme listesi korunur');
});

test('solarpanelim: solardepo dahil tüm kaynakların önünde (eşitleme sırası)', () => {
  // sd haritası: solardepo ilk yazar; solarpanelim üzerine yazar; dalle/irhal/keepLastSuca dolu anahtarı ezmez.
  const sd = new Map([['SLRMS200012', { price: 5600, listPrice: 5773 }]]);
  const d = A.decideSolarpanelim({ scan: { id: 1, finished_at: new Date().toISOString(), items: S.parseListing(SOL1).items }, ours: [O('SLRMS200012', 'x', 'Soleron')], existing: ex({ SLRMS200012: 5600 }) });
  for (const [k, o] of d.owned) sd.set(k, o);
  if (!sd.has('SLRMS200012')) sd.set('SLRMS200012', { price: 1, listPrice: null }); // dalle / irhal kuralı
  assert.deepEqual(sd.get('SLRMS200012'), { price: 5807.3, listPrice: null });
  const run = readFileSync(new URL('../lib/sync/run.js', import.meta.url), 'utf8');
  const at = (re) => run.search(re);
  const solardepo = at(/const r = await fetchSolardepoPrices\(\)/);
  const sp = at(/spOwned = await applySolarpanelim\(/);
  const dalle = at(/const theirs = await fetchDalleProducts\(\)/);
  const sacar = at(/stats\.sacar = await applySacar\(/);
  const reassert1 = at(/reassertSolarpanelim\(\); \/\/ marintek \/ Saçar/);
  const takeAt = at(/await take\(\s*'kadmec'/);
  const finalLoop = at(/fiyatı solarpanelim\.com \/ solardepo\.com \/ dalle/);
  assert.ok(solardepo > 0 && sp > solardepo && dalle > sp, 'solardepo → solarpanelim → dalle');
  assert.ok(reassert1 > sacar && reassert1 < takeAt, 'Saçar/marintek sonrası, kaynaklar yazılmadan önce yeniden konur');
  const reassert2 = run.lastIndexOf('reassertSolarpanelim();', finalLoop);
  assert.ok(reassert2 > takeAt && reassert2 < finalLoop, 'son fiyat yazımından hemen önce yeniden konur');
  assert.match(run, /process\.env\.SOLARPANELIM !== '0'/, 'SOLARPANELIM=0 kapatır');
  // marintek kendi ürünlerinde de solarpanelim fiyatını ezmez (priceOwned).
  assert.match(run, /applyMarintek\(\{[^}]*priceOwned: spOwned/);
  const mt = readFileSync(new URL('../lib/sync/marintek-apply.js', import.meta.url), 'utf8');
  assert.match(mt, /!own\.has\(k\) && !priceOwned\.has\(k\)/);
  assert.match(mt, /priceOwned\.get\(k\)\?\.price \?\?/);
  assert.match(mt, /if \(priceOwned\.has\(x\.sku\)\) it\.price = priceOwned\.get\(x\.sku\)\.price/);
  // Yalnız fiyat: solarpanelim stok haritası yok.
  assert.doesNotMatch(readFileSync(new URL('../lib/sync/solarpanelim-apply.js', import.meta.url), 'utf8'), /in_stock\s*=|Stock\.set/);
});

test('solarpanelim: takvim (her gün 05:40; geçersiz değer günlük varsayılana döner)', () => {
  assert.deepEqual(S.spSchedule(undefined), { days: [1, 2, 3, 4, 5, 6, 7], hour: 5, minute: 40 });
  assert.deepEqual(S.spSchedule('saçma'), { days: [1, 2, 3, 4, 5, 6, 7], hour: 5, minute: 40 });
  assert.deepEqual(S.spSchedule('1,3,5@07:10'), { days: [1, 3, 5], hour: 7, minute: 10 });
  const now = new Date('2026-12-28T03:00:00Z'); // 06:00 İstanbul
  assert.equal(S.spDue(now, []).due, true);
  assert.equal(S.spDue(now, [{ started_at: '2026-12-28T02:41:00Z', status: 'done' }]).due, false);
  assert.equal(S.spMaxAgeDays({}), 8);
  assert.equal(S.spMaxAgeDays({ SOLARPANELIM_MAX_AGE_DAYS: '0' }), 8);
});

// --- Gerçek PostgreSQL (TEST_DATABASE_URL tanımlıysa): tarama + eşitleme ------------------------------------------------------
const dbUrl = process.env.TEST_DATABASE_URL;
test('solarpanelim: tarama + eşitleme, solardepo önceliği, yalnız fiyat (gerçek PostgreSQL)', { skip: !dbUrl && 'TEST_DATABASE_URL yok' }, async () => {
  const env = { DATABASE_URL: dbUrl, SOLARDEPO: '1', SOLARDEPO_INDIRIM: '3', DALLE: '0', SUCA: '0', KBK: '0', MARINTEK: '0', SACAR: '0', TEKLIF: '0', BATI_FEED: '', SU_FEED: '', NUTMEC_API: 'https://nutmec.test/api', AT_FEED: 'https://at.test/feed', KADMEC_FEED: 'https://kadmec.test/feed', AT_BRANDS: 'soleron' };
  const saved = Object.fromEntries([...Object.keys(env), 'SOLARPANELIM'].map((k) => [k, process.env[k]]));
  Object.assign(process.env, env);
  delete process.env.SOLARPANELIM;
  const res = (u, body) => ({ ok: true, status: 200, url: u, headers: { get: () => null }, text: async () => body, json: async () => JSON.parse(body) });
  const sdPage = '<script type="application/ld+json">{"@type":"Product","brand":{"name":"Soleron"},"sku":"x","offers":{"price":"9000","priceCurrency":"TRY"}}</script>';
  const urun = (sku, name, fiyat, stok) =>
    `<urun><stok_kodu>${sku}</stok_kodu><marka>Soleron</marka><isim>${name}</isim><durum>1</durum><fiyat>${fiyat}</fiyat><pb>TL</pb><kdv>20</kdv><stok>${stok}</stok><kategori_tree>Solar &gt; İnverter</kategori_tree><aciklama>&lt;p&gt;atalar&lt;/p&gt;</aciklama><url>https://magaza.atalarmakina.com/x</url></urun>`;
  const atFeed = `<?xml version="1.0"?><urunler>${urun('SLRTS200012', 'Soleron 2000W 12V Tam Sinüs İnverter', '7.000,00', 0)}${urun('SLRMS200012', 'Soleron 2000W 12V Modifiye Sinüs İnverter', '4.000,00', 5)}</urunler>`;
  let spPages = PAGES;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.startsWith('https://www.solardepo.com/')) return res(u, sdPage);
    if (u.startsWith(B)) return site(spPages).fetchImpl(u, { headers: { 'user-agent': S.SP_UA } });
    if (u.startsWith(env.NUTMEC_API)) return res(u, JSON.stringify([{ sku: 'NUT-1', categories: [] }]));
    if (u === env.AT_FEED) return res(u, atFeed);
    if (u === env.KADMEC_FEED) return res(u, '<rss></rss>');
    throw new Error(`ağ kapalı: ${u}`);
  };
  const { syncAll, seedCategories } = await import('../lib/sync/run.js');
  const { runSolarpanelimScan } = await import('../lib/sync/solarpanelim-store.js');
  const { query, many, one } = await import('../lib/db.js');
  const { migrate } = await import('../scripts/migrate.mjs');
  const row = async (sku) => (await many('SELECT price::float AS price, list_price::float AS list_price, in_stock, source, name, slug, description_html FROM products WHERE sku = $1', [sku]))[0];
  const scan = (o = {}) => runSolarpanelimScan({ gate: async () => {}, sleep: async () => {}, brands: ['soleron', 'pantec'], fetchImpl: (u, opts) => globalThis.fetch(u, opts), ...o });
  try {
    await migrate();
    await seedCategories();
    await query("DELETE FROM products WHERE sku IN ('SLRTS200012', 'SLRMS200012')");
    await query('DELETE FROM solarpanelim_scans');
    await query("DELETE FROM sync_runs WHERE stats ? 'solarpanelimMatched'");
    // 1. tur: tarama yok → SLRTS200012 solardepo'dan (9000 × 0,97), SLRMS200012 Atalar'dan.
    const l0 = [];
    await syncAll((m) => l0.push(m));
    assert.ok(l0.some((l) => /solarpanelim: henüz geçerli tarama yok/.test(l)), l0.join('\n'));
    assert.equal((await row('SLRTS200012')).price, 8730);
    const msBefore = await row('SLRMS200012');
    // Bozuk tarama (pantec sayfası yok) → geçersiz, hiçbir şey yazılmaz.
    spPages = { ...PAGES, [`${B}/marka/pantec`]: { status: 500 } };
    const bad = await scan();
    assert.equal(bad.status, 'invalid');
    assert.equal((await one("SELECT count(*)::int AS n FROM solarpanelim_scans WHERE status = 'done'")).n, 0);
    // Geçerli tarama.
    spPages = PAGES;
    const ok = await scan();
    assert.equal(ok.status, 'done', JSON.stringify(ok));
    assert.equal(ok.total, 79);
    assert.equal(ok.pages, 3);
    // 2. tur: iki ürün solarpanelim fiyatında; solardepo ve Atalar fiyatı yazamaz; stok Atalar'dan (yalnız fiyat).
    const l1 = [];
    const st = await syncAll((m) => l1.push(m));
    assert.ok(l1.some((l) => /^solarpanelim: tarama #\d+ .*2 eşlendi/.test(l)), l1.join('\n'));
    assert.ok(l1.some((l) => /1 ürünün fiyatı solardepo yerine solarpanelim/.test(l)), l1.join('\n'));
    const ts = await row('SLRTS200012');
    assert.deepEqual([ts.price, ts.list_price, ts.in_stock], [8519.78, null, false], 'Atalar stoğu 0 → stok dışı (stok kaynağından)');
    const ms = await row('SLRMS200012');
    assert.deepEqual([ms.price, ms.in_stock, ms.slug, ms.name, ms.description_html], [5807.3, true, msBefore.slug, msBefore.name, msBefore.description_html]);
    assert.deepEqual(st.solarpanelimMatched, { SLRTS200012: 'SLRTS200012', SLRMS200012: 'SLRMS200012' });
    assert.equal(st.solarpanelim.matched, 2);
    // 3. tur: aynı tarama yeniden uygulanır; fiyat sabit kalır (solardepo/Atalar her turda yeniden okunsa da).
    await syncAll(() => {});
    assert.equal((await row('SLRTS200012')).price, 8519.78);
    // SOLARPANELIM=0 → kaynak fiyatına döner.
    process.env.SOLARPANELIM = '0';
    await syncAll(() => {});
    assert.equal((await row('SLRTS200012')).price, 8730);
  } finally {
    globalThis.fetch = realFetch;
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});
