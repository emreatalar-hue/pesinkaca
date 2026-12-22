// Saçar Makina (www.sacarmakina.com.tr): fiyat (net × 1,22), liste/ürün sayfası ayrıştırma, bayi girişi (başarısızsa tur durur),
// stok, yedek parça ayıklama, Atalar önceliği ve çakışma, kategori yerleşimi, kategoriler arası tekilleştirme, 30 sn aralık, takvim.
// Çalıştırma: node --test test/sacar.test.mjs
// Örnek sayfalar: test/fixtures/sacar/ (2026-12-22, girişsiz sayfalardan kısaltıldı; belirteçler silindi). Girişsiz sayfalardaki fiyatlar
// liste fiyatıdır; testlerde giriş yapılmış sayfa, iskelette isMember = 1 + "Çıkış Yap" ve kartlara net fiyat yazılarak üretilir.
// Sonda TEST_DATABASE_URL tanımlıysa gerçek PostgreSQL'de tarama + eşitleme (syncAll) denemesi yapılır; yoksa atlanır.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const fx = (f) => readFileSync(new URL(`./fixtures/sacar/${f}`, import.meta.url), 'utf8');
const S = await import('../lib/sync/sacar.js');
const C = await import('../lib/sync/sacar-cats.js');
const B = S.SACAR_BASE;

// --- Sahte site ------------------------------------------------------------------------------------------------------------
const CARDS = Object.fromEntries(
  fx('cards.html')
    .split(/<!-- CARD /)
    .slice(1)
    .map((c) => [c.slice(0, c.indexOf(' -->')), c.slice(c.indexOf('-->') + 3)])
);
// WB30XT (SACAR_REPLACE): WB20 kartından türetilir (gerçek Saçar sayfasında "Honda WB30 Benzinli Su Pompası 3''", kod WB30XT); stokta.
CARDS.WB30XT = CARDS.WB20.replace(/honda-wb20-gx160-benzinli-su-pompasi-2parmak/g, 'honda-wb30-benzinli-su-pompasi-3-parmak')
  .replace(/GodMoto Honda WB20 Benzinli Su Pompası 2''/g, "Honda WB30 Benzinli Su Pompası 3''")
  .replace(/<div>WB20(\s*)<\/div>/, '<div>WB30XT$1</div>')
  .replace(/<a href="javascript:void\(0\);" class="no-stock-button">STOK SORUNUZ<\/a>/, '<a href="javascript:void(0);" class="add-to-cart-button" data-selector="add-to-cart" data-context="showcase" data-product-id="999">SEPETE EKLE</a>');
const NET = { WB30XT: '25.000,00 TL', GM200F20: '5.370,44 TL', WP50: '5.370,44 TL', GM12DJ: '61.250,00 TL', WB20: '18.000,00 TL', GM3DEYAP: '40.000,00 TL', DLE170M: '70.000,00 TL', 'STN-10SE-002': '0,00 TL', 'STN-20RE': '9.876,54 TL', 'SM-01121': '10,00 TL', PA080S: '5.000,00 TL' };
const card = (code, net = NET[code]) => CARDS[code].replace(/(class="showcase-price-new">\s*)[^<]*/, `$1${net}`);
const page = ({ slug = 'x', total, codes = [], member = false, finish = true, next = false, nets = {} }) =>
  fx('list-skeleton.html')
    .replace(/\{\{SLUG\}\}/g, slug)
    .replace('{{TITLE}}', slug)
    .replace('{{NEXT}}', next ? `<link rel="next" href="${B}/kategori/${slug}?tp=2">` : '')
    .replace('{{MEMBER}}', member ? '1' : '0')
    .replace('{{USER}}', member ? '<a href="/uye-cikisi">Çıkış Yap</a>' : '<a href="/uye-girisi">Giriş Yap</a>')
    .replace('{{TOTAL}}', String(total ?? codes.length))
    .replace('{{FINISH}}', finish ? 'true' : 'false')
    .replace('{{CARDS}}', codes.map((c) => card(c, nets[c])).join('\n'));
// Kategori → sayfalar (her sayfa kodları). Motor kategorisi iki sayfa (rel=next yok, yalnız data-is-page-finish="false").
const SITE = {
  'goldmoto-benzinli-dizel-motor-modelleri-fiyatlari': [['GM200F20', 'WP50'], ['GM12DJ']],
  'benzinli-dizel-su-motoru-pompasi-modelleri-fiyatlari': [['WP50', 'WB20', 'GM3DEYAP']],
  'jenerator-modelleri-benzinli-dizel-monofaze-trifaze-canta-portatif': [['GM12DJ']],
  'cift-yatakli-kayis-kasnakli-alternatorler-1500-devir': [[]],
  'model-ucaklar': [['DLE170M', 'STN-10SE-002', 'STN-20RE']],
  'spot-urunler': [['SM-01121', 'PA080S']],
};
const PRODUCT_OF = { GM200F20: 'benzinli-motor-6-5-hp-krank-mili-frezeli-gm200f20' };
const productHtml = (code, title, brand = 'GOLDMOTO') =>
  fx('product-gm200f20.html')
    .replace(/<div>GM200F20<\/div>/, `<div>${code}</div>`)
    .replace(/myassets\/products\/933\/gm200f20-/g, `myassets/products/933/${code.toLowerCase().replace(/[^a-z0-9]/g, '')}-`)
    .replace(/<h1>[^<]*<\/h1>/, `<h1>${title}</h1>`)
    .replace(/(<div class="product-list-row product-brands">[\s\S]*?<a [^>]*>)GOLDMOTO(<\/a>)/, `$1${brand}$2`);

/** Sahte Saçar: çerezli oturum, giriş (doğru e-posta/şifre), girişli/girişsiz liste sayfaları, ürün sayfaları. */
function fakeSacar({ email = 'bayi@example.com', pass = 'dogru', site = SITE, nets = {}, dropSession = false, failPages = [], totals = {}, currency = 'TL' } = {}) {
  const calls = [];
  let listCalls = 0;
  const res = (status, body = '', headers = {}, url = '') => ({
    status,
    ok: status < 400,
    url,
    headers: { get: (k) => headers[k.toLowerCase()] ?? null, getSetCookie: () => [].concat(headers['set-cookie'] || []) },
    text: async () => body,
    body: { cancel: async () => {} },
  });
  const fn = async (url, opts = {}) => {
    const u = new URL(url);
    const cookie = opts.headers?.cookie || '';
    const member = /\bmember=1\b/.test(cookie);
    calls.push({ url: String(url), method: opts.method || 'GET', member, body: opts.body || null });
    if (u.pathname === '/uye-girisi' && opts.method === 'POST') {
      const f = new URLSearchParams(opts.body);
      if (f.get('email') === email && f.get('pass') === pass && /PHPSESSID=/.test(cookie)) return res(302, '', { location: '/hesabim', 'set-cookie': ['member=1; path=/; HttpOnly'] }, url);
      return res(200, fx('login.html'), {}, url);
    }
    if (u.pathname === '/uye-girisi') return res(200, fx('login.html'), { 'set-cookie': ['PHPSESSID=abc; path=/; HttpOnly', 'anticsrf=t; path=/'] }, url);
    if (u.pathname === '/hesabim') return res(200, page({ slug: 'hesabim', member, codes: [] }), {}, url);
    const cat = /^\/kategori\/([a-z0-9-]+)$/.exec(u.pathname)?.[1];
    if (cat && site[cat]) {
      listCalls++;
      if (failPages.includes(cat)) return res(503, '', {}, url);
      const pages = site[cat];
      const n = Number(u.searchParams.get('tp') || 1);
      const codes = pages[n - 1] || [];
      const total = totals[cat] ?? new Set(pages.flat()).size;
      const loggedIn = member && !(dropSession && listCalls > 2);
      // Girişsiz sayfa liste fiyatı gösterir (fixture'daki asıl fiyat).
      const html = page({ slug: cat, total, codes, member: loggedIn, finish: n >= pages.length, nets: loggedIn ? nets : Object.fromEntries(codes.map((c) => [c, (CARDS[c].match(/class="showcase-price-new">\s*([^<]*)/) || [])[1]])) });
      return res(200, html.replace("siteCurrency = 'TL'", `siteCurrency = '${currency}'`), {}, url);
    }
    const slug = /^\/urun\/([a-z0-9-]+)$/.exec(u.pathname)?.[1];
    if (slug) {
      const code = Object.keys(CARDS).find((c) => CARDS[c].includes(`href="/urun/${slug}"`));
      if (!code) return res(404, '', {}, url);
      const title = S.parseListing(page({ codes: [code] })).items[0].title;
      const brand = { DLE170M: 'DLE', 'STN-20RE': 'Stinger Engines', PA080S: 'PALMERA', WP50: 'GMPOWER' }[code] || 'GOLDMOTO';
      return res(200, productHtml(code, title, brand), {}, url);
    }
    return res(404, '', {}, url);
  };
  return { fn, calls };
}
const noGate = async () => {};
const creds = { email: 'bayi@example.com', pass: 'dogru' };

// --- Fiyat ve ayrıştırma -----------------------------------------------------------------------------------------------------
test('saçar: fiyat "5.370,44 TL" → 5370.44 → × 1,22 = 6551.94; 0,00 TL ve okunamayan fiyat yazılmaz', () => {
  assert.equal(S.parsePrice('5.370,44 TL'), 5370.44);
  assert.equal(S.parsePrice('\n\t\t\t\t\t5.370,44 TL\n\t\t\t\t'), 5370.44);
  assert.equal(S.sacarPrice(5370.44), 6551.94, 'Emre\'nin örneği: 5.370,44 × 1,22 = 6.551,94');
  assert.equal(S.sacarPrice(S.parsePrice('155.680,17 TL')), Math.round(155680.17 * 1.22 * 100) / 100);
  assert.equal(S.parsePrice('0,00 TL'), null);
  assert.equal(S.sacarPrice(S.parsePrice('0,00 TL')), null);
  assert.equal(S.sacarPrice(0), null);
  assert.equal(S.sacarPrice(-5), null);
  assert.equal(S.sacarPrice('abc'), null);
  assert.equal(S.parsePrice('Fiyat için arayınız'), null);
  // Yalnız TL: dövizli gösterim yazılmaz (ürün stok dışı kalır).
  assert.equal(S.parsePrice('86,00 USD'), null);
  assert.equal(S.parsePrice('152,00 USD + KDV'), null);
  assert.equal(S.parsePrice('€ 75,00'), null);
  assert.equal(S.parsePrice('$86'), null);
  assert.equal(S.parsePrice('5.370,44'), null, 'para birimsiz fiyat okunmaz');
  assert.equal(S.parsePrice('5.370,44 ₺'), 5370.44);
  assert.equal(S.parsePrice('5.370,44 TRY'), 5370.44);
  const usd = S.parseListing(page({ codes: ['GM200F20'], member: true, nets: { GM200F20: '86,00 USD' } }));
  assert.equal(usd.items[0].net, null);
  assert.equal(S.sacarPrice(usd.items[0].net), null);
  assert.equal(S.pageCurrency(page({ codes: [] })), 'TL');
});

test('saçar: giriş algılama — "Hoş Geldiniz" girişsiz sayfada da var; isMember = 1 / Çıkış Yap gerekir', () => {
  assert.equal(S.isLoggedIn(fx('login.html')), false);
  assert.equal(S.isLoggedIn(page({ codes: ['GM200F20'] })), false, 'girişsiz liste: Hoş Geldiniz var ama giriş yok');
  assert.match(page({ codes: [] }), /Hoş Geldiniz/);
  assert.equal(S.isLoggedIn(page({ codes: [], member: true })), true);
  assert.equal(S.isLoggedIn('<script>var isMember = 1,x=1</script>'), false, 'isMember = 1 tek başına yetmez; çıkış bağlantısı da gerekir');
  assert.equal(S.isLoggedIn('<script>var isMember = 0;</script><a href="/uye-cikisi">Çıkış Yap</a>'), false, 'isMember = 0 varsa metin giriş sayılmaz');
  assert.equal(S.isLoggedIn('<a href="/uye-cikisi">Çıkış Yap</a>'), false, 'yalnız metin giriş sayılmaz');
  assert.equal(S.isLoggedIn('<script>var isMember = 1;</script><a href="/uye-cikisi">Hesabım</a>'), true);
  assert.equal(S.isLoggedIn(fx('product-gm200f20.html')), false, 'girişsiz ürün sayfasında da "Net Alış Fiyatınız" yazar; giriş sayılmaz');
  assert.match(fx('product-gm200f20.html'), /Net Alış Fiyatınız/);
});

test('saçar: giriş formu — alanlar ve gizli belirteçler', () => {
  const f = S.parseLoginForm(fx('login.html'));
  assert.deepEqual(f, { action: '', hidden: {} });
  const withToken = fx('login.html').replace('<div class="user-login-page-row">', '<input type="hidden" name="token" value="abc&amp;1"><div class="user-login-page-row">');
  assert.deepEqual(S.parseLoginForm(withToken).hidden, { token: 'abc&1' });
  assert.equal(S.parseLoginForm('<form name="x"></form>'), null);
});

test('saçar: liste sayfası — kod, başlık, net fiyat, stok, tam boy fotoğraf, toplam, sonraki sayfa', () => {
  const r = S.parseListing(page({ slug: 'k', total: 343, codes: ['GM200F20', 'WB20', 'GM3DEYAP', 'STN-10SE-002', 'PA080S'], member: true, finish: false }));
  assert.equal(r.total, 343);
  assert.equal(r.hasNext, true, 'data-is-page-finish="false" sonraki sayfa demek');
  assert.equal(r.loggedIn, true);
  assert.deepEqual(r.items.map((i) => i.code), ['GM200F20', 'WB20', 'GM3DEYAP', 'STN-10SE-002', 'PA080S']);
  const gm = r.items[0];
  assert.deepEqual([gm.title, gm.net, gm.inStock, gm.url], ['Benzinli Motor 6.5 Hp Krank Mili Frezeli GM200F20', 5370.44, true, `${B}/urun/benzinli-motor-6-5-hp-krank-mili-frezeli-gm200f20`]);
  assert.equal(gm.image, `${B}/idea/bu/62/myassets/products/933/gm200f20-3-photoaid-removed-background.png`, '_min ve ?revision atılır');
  assert.equal(r.items[1].inStock, false, 'STOK SORUNUZ → stok yok');
  assert.equal(r.items[2].inStock, false);
  assert.equal(r.items[3].net, null, '0,00 TL → fiyat yok');
  assert.equal(r.items[4].title, 'SİSLEME MAKİNESİ (SOĞUK) PALMERA');
  const last = S.parseListing(page({ codes: ['GM12DJ'], finish: true }));
  assert.equal(last.hasNext, false);
  assert.equal(S.productPath('/kombin/x'), null, 'kombin adresleri alınmaz');
  assert.equal(S.productPath('https://evil.example/urun/x'), null);
  assert.equal(S.imageUrl('//www.sacarmakina.com.tr/idea/bu/62/myassets/products/933/a-5_min.JPG?revision=1'), `${B}/idea/bu/62/myassets/products/933/a-5.JPG`);
  assert.equal(S.imageUrl('//www.sacarmakina.com.tr/idea/bu/62/themes/x/assets/images/loader.gif'), null);
});

test('saçar: ürün sayfası — başlık, stok kodu, marka, kategori, açıklama, fotoğraflar', () => {
  const p = S.parseProduct(fx('product-gm200f20.html'), `${B}/urun/${PRODUCT_OF.GM200F20}`);
  assert.equal(p.title, 'Benzinli Motor 6.5 Hp Krank Mili Frezeli GM200F20');
  assert.equal(p.code, 'GM200F20');
  assert.equal(p.brand, 'GOLDMOTO');
  assert.deepEqual(p.categories, [{ slug: 'goldmoto', name: 'GOLDMOTO' }]);
  assert.match(p.descHtml, /TEKNİK ÖZELLİKLER/);
  assert.match(p.descHtml, /Donanım ve Uygulama/);
  assert.equal(p.images.length, 6);
  assert.ok(p.images.every((i) => i.startsWith(`${B}/idea/bu/62/myassets/products/933/`) && !/_min/.test(i)));
  const conta = S.parseProduct(fx('product-takim-conta.html'), `${B}/urun/takim-conta-37`);
  assert.deepEqual([conta.code, conta.brand, conta.categories[0].slug], ['STN-70T-002', 'Stinger Engines', 'model-ucaklar']);
  assert.equal(S.parseProduct('<html><h1>x</h1></html>', `${B}/urun/x`), null);
});

test('saçar: marka yazımı ve ürün adı', () => {
  assert.equal(S.brandName('GOLDMOTO'), 'GoldMoto');
  assert.equal(S.brandName('GMPOWER'), 'GM Power');
  assert.equal(S.brandName('GM POWER'), 'GM Power');
  assert.equal(S.brandName('DLE'), 'DLE');
  assert.equal(S.brandName('HONDA'), 'Honda');
  assert.equal(S.brandName('XICOY'), 'Xicoy');
  assert.equal(S.brandName('Stinger Engines'), 'Stinger Engines');
  assert.equal(S.brandName('PALMERA'), 'Palmera');
  assert.equal(S.brandName('HEEWING'), 'Heewing', 'Türkçe harfsiz markada I → i (ı değil)');
  assert.equal(S.brandName('İTALYAN'), 'İtalyan');
  for (const [b, want] of [['ÇAĞDAŞ', 'Çağdaş'], ['İNCİ', 'İnci'], ['IŞIK', 'Işık'], ['ŞAHİN', 'Şahin'], ['KIRAÇ', 'Kıraç'], ['ILGAZ', 'Ilgaz'], ['HATZ', 'Hatz'], ['KALE', 'Kale'], ['BRİGGS & STRATTON', 'Briggs & Stratton'], ['RADIOMASTER', 'RadioMaster'], ['NGH', 'NGH'], ['XICOY', 'Xicoy'], ['STINGER ENGINES', 'Stinger Engines'], ['ANTOR', 'Antor']]) assert.equal(S.brandName(b), want, b);
  assert.equal(S.brandName(''), null);
  assert.equal(S.displayName({ title: 'Benzinli Motor 6.5 Hp Krank Mili Frezeli GM200F20', brand: 'GOLDMOTO', code: 'GM200F20' }), 'GoldMoto Benzinli Motor 6.5 Hp Krank Mili Frezeli GM200F20');
  assert.equal(S.displayName({ title: "GodMoto Honda WB20 Benzinli Su Pompası 2''", brand: 'GOLDMOTO', code: 'WB20' }), "GoldMoto Honda WB20 Benzinli Su Pompası 2''", 'yazım hatası düzelir');
  assert.equal(S.displayName({ title: 'BENZİNLİ MOTOR 20cc 2.8hp', brand: 'Stinger Engines', code: 'STN-20RE' }), 'Stinger Engines Benzinli Motor 20cc 2.8Hp STN-20RE', 'birim yazımı sitedeki gibi "Hp"');
  assert.equal(S.displayName({ title: 'DLE170M Havacılık Motoru', brand: 'DLE', code: 'DLE170M' }), 'DLE170M Havacılık Motoru', 'marka başlıkta (model kodunun başında) varsa eklenmez');
  assert.equal(S.displayName({ title: "GM POWER WP50 Benzinli Su Pompası 2''", brand: 'GMPOWER', code: 'WP50' }), "GM Power WP50 Benzinli Su Pompası 2''");
  assert.equal(S.displayName({ title: 'BENZİNLİ MOTOR 63cc 6.5gp', brand: 'Stinger Engines', code: 'STN-63SE' }), 'Stinger Engines Benzinli Motor 63cc 6.5Hp STN-63SE', '"gp" yazım hatası → Hp');
  assert.equal(S.displayName({ title: '1D81Z HATZ DIESEL MOTOR MARŞLI 15 HP', brand: 'HATZ', code: '1D81Z' }), '1D81Z Hatz Diesel Motor Marşlı 15 Hp', '"DIESEL" baş harfi büyük; "HP" → "Hp"');
  assert.equal(S.displayName({ title: 'LİPO PİL - BATARYA - 7800mah 23.1V 25C Li Hv 6S1P', brand: 'HEEWING', code: 'HW-001' }), 'Heewing Lipo Pil - Batarya - 7800mAh 23.1V 25C Li Hv 6S1P HW-001', 'mah → mAh');
  assert.equal(S.displayName({ title: 'Briggs & Stratton Vanguard™ 6.5 Gross HP Benzinli Motor', brand: 'BRIGGS & STRATTON', code: 'B1' }), 'Briggs & Stratton Vanguard™ 6.5 Gross Hp Benzinli Motor B1');
  assert.equal(S.displayName({ title: 'GoldMoto GM440GE Benzinli Motor GoKart 15 Hp Marşlı', brand: 'GOLDMOTO', code: 'GM440GE' }), 'GoldMoto GM440GE Benzinli Motor GoKart 15 Hp Marşlı', 'zaten doğru ad değişmez');
  assert.equal(S.displayName({ title: 'HEEWING FPV SERİSİ T2 CRUZA VTOL PNP 45 FULL SET', brand: 'HEEWING', code: 'HW-T2-V-PNP-45FULL' }), 'Heewing FPV Serisi T2 Cruza VTOL PNP 45 Full Set HW-T2-V-PNP-45FULL', 'kısaltmalar büyük kalır');
  assert.equal(S.displayName({ title: 'BENZİNLİ JENERATÖR 3,5 KVA AVR ARF UAV İHA OHV', brand: 'GOLDMOTO', code: 'X1' }), 'GoldMoto Benzinli Jeneratör 3,5 kVA AVR ARF UAV İHA OHV X1');
});

test('saçar: yedek parça ayıklama (yalnız ana ürünler eklenir)', () => {
  const spare = ['TAKIM CONTA', 'GİRİŞ VALFİ - KARBÜRATÖR BOĞAZI - İNSİLATÖR', 'KARBÜRATÖR DLE130', 'SEGMAN DLE65-21070008', 'ATEŞELEME BOBİNİ DLE61-Z28', 'CİVATA TAKIMI', 'SİLİNDİR DLE35RA DLE35RA-K25', 'PİSTON', 'SUSTURUCU EGZOZ DLE85', 'KARBÜRATÖR GAZ AYAR İĞNESİ DLE130', 'GoldMoto Kaynak & Jeneratör Seçim Anahtarı 6500 MD200W-002KL', 'Kale KLJ6500 Gösterge Paneli Komple Monofaze KLJ6500-001', 'GoldMoto Kaynak Jeneratör Beyni Kale 6500 6+4=10 Kablolu MD200W-003KL', 'NSM Çift Yataklıya Çevirme Kiti K80 B34 N7ATK010', 'GoldMoto Kayış Kasnağı HSV5781105-01'];
  for (const t of spare) assert.equal(S.isSparePart({ title: t }), true, t);
  assert.equal(S.isSparePart({ title: 'GoldMoto Yağ Pompası', code: 'SM-12174' }), true, 'SM- kodu Saçar yedek parçası');
  assert.equal(S.isSparePart({ title: 'Benzinli Motor', categories: [{ slug: 'x', name: 'GOLDMOTO YEDEK PARÇA' }] }), true);
  const main = ['Benzinli Motor 6.5 Hp Krank Mili Frezeli GM200F20', 'BENZİNLİ MOTOR 70cc 7.9hp ÇİFT SİLİNDİRLİ', 'GoldMoto GM170FE-G5 Dizel Motor 5 Hp İpli ve Marşlı Krank Mili Konik ve Kamalı', 'GoldMoto GM12DJ Dizel Jeneratör 10kVA Monofaze Marşlı', 'GoldMoto GM17KDJ Dizel Jeneratör 17Kva Monofaze Marşlı Kabinli', "GM POWER WP50 Benzinli Su Pompası 2''", 'Alternatör Trifaze Çift Yataklı 12 kVA STC12KW', 'DLE170M Havacılık Motoru', "EKSTRA NG PLUS 67'' 1.7M BEYAZ GRİ KIRMIZI - PNP", 'SERVO MOTOR 48kg - 93gr - ALÜMİNYUM KOLLU', 'Hawkeye Little pilot 4 FPV monitor', 'SİSLEME MAKİNESİ (SOĞUK) PALMERA', 'Briggs & Stratton Vanguard™ 6.5 Hp Benzinli Motor Krank Mili Konik', 'Goldmoto GM17BJG Benzinli Jeneratör 16.7kVA Monofaze Marşlı DJI T30 T40 T50 hızlı şarj için'];
  for (const t of main) assert.equal(S.isSparePart({ title: t, code: 'X1' }), false, t);
  // Makine başlığında özellik olarak geçen sözcükler parça sayılmaz.
  const mainToo = ["GoldMoto GM5.5BJ AVR'li Benzinli Jeneratör 5.5 kVA Monofaze", 'GoldMoto GM2V80E 18 HP Tek Silindir Su Soğutmalı Marşlı Dizel Motor', 'Benzinli Motor 15Hp Elektrik Starter ile Marşlı', 'GoldMoto Benzinli Jeneratör 7 kVA 25 Lt Depo', 'Benzinli Motor 9Hp İpli Krank Mili Kamalı GM270', 'Briggs & Stratton Vanguard™ 6.5 Gross HP Benzinli Motor Krank Mili Konik 13H3320114B8AV7001'];
  for (const t of mainToo) assert.equal(S.isSparePart({ title: t, code: 'X1' }), false, t);
  for (const f of ['product-gm200f20.html']) assert.equal(S.isSparePart(S.parseProduct(fx(f), `${B}/urun/x`)), false, 'GM200F20 ana ürün');
  // Gerçek Saçar liste sayfalarından (2026-12-22): motor kategorisindeki Lombardini parçaları (ED…-S) ve DLE/Stinger parçaları.
  const real = [
    ['ED0016401230-S', 'KOL YATAK 0,25 RY103 RY110 - 15LD400 15LD440'],
    ['ED0016112120-S', 'ANA YATAK 1,00MM'],
    ['ED0016112110-S', 'ANA YATAK 0,50'],
  ];
  const MOTOR = ['goldmoto-benzinli-dizel-motor-modelleri-fiyatlari'];
  for (const [code, t] of real) {
    assert.equal(S.isSparePart({ title: t, code: 'X1', cats: MOTOR }), true, `${t} (makine kategorisinde, makine adı yok)`);
    assert.equal(S.isSparePart({ title: t, code: 'X1' }), true, `${t} (yatak)`);
    assert.equal(S.isSparePart({ title: 'Herhangi bir ad', code }), true, `${code} (ED…-S Lombardini parça kodu)`);
  }
  assert.equal(S.isSparePart({ title: 'Alternatör Trifaze Çift Yataklı 12 kVA STC12KW', cats: ['cift-yatakli-kayis-kasnakli-alternatorler-1500-devir'] }), false, 'Çift Yataklı alternatör ana ürün');
  assert.equal(S.isSparePart({ title: 'Alternatör Monofaze Çift Yataklı 3kW 3.75kVA ST3KW' }), false);
  assert.equal(S.isSparePart({ title: 'Hawkeye Little pilot 4 FPV monitor', cats: ['model-ucaklar'] }), false, 'makine kategorisi dışında kural yok');
  assert.equal(S.isSparePart({ title: 'Benzinli Motor 6.5 Hp', cats: [...MOTOR, 'spot-urunler'] }), false);
  assert.equal(S.isSparePart({ title: 'DLE 130 Twin Silindir Model Uçak Motoru' }), false, 'model uçak motoru ana ürün');
  assert.equal(S.isSparePart({ title: 'Dizel Jeneratör 3 kVA Teker Kitli' }), false);
  // Makine başlığında özellik olarak geçen fan, kafa, priz, çark, pervane, yakıt tankı, kumanda paneli, gövde: ana ürün.
  const J = ['jenerator-modelleri-benzinli-dizel-monofaze-trifaze-canta-portatif'];
  const P = ['benzinli-dizel-su-motoru-pompasi-modelleri-fiyatlari'];
  const MO = ['goldmoto-benzinli-dizel-motor-modelleri-fiyatlari'];
  const MU = ['model-ucaklar'];
  const featureMain = [
    ['GoldMoto GM3500 Benzinli Jeneratör 3.5 kVA Yakıt Tankı 25 Lt', J], ['Benzinli Jeneratör 7 kVA Büyük Yakıt Tankı', J], ["Dizel Su Pompası 3'' Pik Döküm Çark", P],
    ["Su Pompası 1'' Paslanmaz Çark", P], ['BENZİNLİ MOTOR 20cc 2.8hp PERVANE DAHİL', MU], ['Benzinli Jeneratör 3,5 kVA 230V Priz Çıkışlı', J],
    ['Dizel Motor 10 Hp Hava Soğutmalı Fan', MO], ['Dizel Motor 7 Hp Çift Kafa', MO], ['Dizel Jeneratör 10 kVA Kumanda Paneli Dijital', J],
    ['Benzinli Jeneratör 2 kVA Alüminyum Gövdesi', J], ['Benzinli Jeneratör 7 kVA Teker Kiti Dahil', J], ['Model Uçak Gövde Kiti', MU], ["Motopomp Dizel 4'' Yakıt Tanklı", P],
    ['Lombardini 15LD440 Dizel Motor', MO], ['Zirai İlaçlama Pompası Benzinli 3 Pistonlu', ['spot-urunler']], ['Dalgıç Pompa 1.5 Hp Paslanmaz Gövdeli', ['spot-urunler']],
  ];
  for (const [t, cats] of featureMain) assert.equal(S.isSparePart({ title: t, code: 'X1', cats }), false, t);
  const featureSpare = [
    ['Jeneratör Yakıt Tankı 25 Lt', J], ['Model Uçak Pervanesi 22x10', MU], ['Motor Silindir Kafa GM200', MO], ['Jeneratör Priz 16A', J],
    ['Benzinli Motor 6.5 Hp Silindir Kapağı', ['spot-urunler']], ['Motor Takozu GM200', ['spot-urunler']], ['Servo Uzatma Kablosu 30cm', MU],
    ["Su Pompası Çarkı 2''", P], ['GoldMoto Jeneratör Rotor Stator 5 kVA', J], ['Motor Krank Mili 25mm', ['spot-urunler']], ['DLE 60 Krank Mili', MU],
    ['DLE 60 Silindir Kafa', MU], ['Alternatör AVR Regülatör', ['cift-yatakli-kayis-kasnakli-alternatorler-1500-devir']], ['Kayış 1500 devir', ['cift-yatakli-kayis-kasnakli-alternatorler-1500-devir']],
    ['Yakıt Deposu Kapağı', ['spot-urunler']], ['Volan Manyetik GM200', ['spot-urunler']],
  ];
  for (const [t, cats] of featureSpare) assert.equal(S.isSparePart({ title: t, code: 'X1', cats }), true, t);
  const parts = ['Pervane 22x10', 'İp Çekme Komple 168F', 'Pompa Fanı WP20', 'Pompa Gövdesi WP30', 'Çark WP50', 'Gaz Kolu', 'Kumanda Paneli Jeneratör', 'Servo Kolu Seti', 'Pervane Göbeği', 'Yakıt Tankı 25 Lt', 'Kamalı Mil 25mm 168F', 'Ayak Takımı', 'Voltmetre', 'Priz 220V Jeneratör', 'Yakıt Pompası Dizel 186F', 'Enjektör 186F', 'Kafa Silindir 178F', 'Supap Takımı GM200', 'Volan GM200', 'Krank Mili GM440', 'Biyel Kolu GM170F', 'Karter GM186', 'Jikle Teli GM200', 'Yakıt Musluğu', 'Kömür Fırça Seti', 'Marş Motoru GM440E', 'Marş Dişlisi GM186', 'Gaz Teli GM200', 'Conta Takımı GM200', 'AVR Regülatör 5 kVA', 'Starter GM200', 'Yakıt Depo GM200'];
  for (const t of parts) assert.equal(S.isSparePart({ title: t }), true, t);
});

test('saçar: gerçek anlık görüntü — ana kategorilerdeki 223 ürünün tamamı beklenen sınıfta (yalnız parçalar düşer, makine düşmez)', () => {
  const { items } = JSON.parse(fx('all-items.json'));
  assert.equal(items.length, 223);
  const wrong = items.filter((i) => S.isSparePart({ title: i.title, code: i.code, cats: i.cats }) !== i.spare).map((i) => `${i.code} ${i.title}`);
  assert.deepEqual(wrong, []);
  const spare = new Set(items.filter((i) => i.spare).map((i) => i.code));
  for (const c of ['ED0016401230-S', 'ED0016112120-S', 'ED0016112110-S', 'STN-10SE-002', 'SM-01121', 'KLJ6500-001', 'N7ATK010']) assert.ok(spare.has(c), c);
  for (const c of ['GM200F20', 'WP50', 'GM12DJ', 'STC12KW', 'ST3KW', 'DLE170M', 'HW-T2-V-PNP-45FULL', 'STN-63SE', 'PA080S', '13H3320114B8AV7001', '4LD640LY3']) assert.ok(!spare.has(c), c);
  assert.equal(spare.size, 77);
  assert.ok(items.every((i) => i.cats.every((c) => S.MAIN_CATEGORIES.some((m) => m.slug === c))), 'kategoriler sayfa ekisiz (model-ucaklar_tp_2 değil)');
});

test('saçar: gerçek anlık görüntü — ana ürünlerin yeri (grup + alt kategori)', async () => {
  const { subgroupFor } = await import('../lib/sync/subgroups.js');
  const { items } = JSON.parse(fx('all-items.json'));
  const place = (code) => {
    const i = items.find((x) => x.code === code);
    const n = S.displayName({ title: i.title, code: i.code, brand: '' });
    const g = C.placeSacar(i.cats, n).group;
    return `${g}/${subgroupFor(g, n)}`;
  };
  for (const c of ['HW-T1-PNP-P-GY', 'HW-T1-V-PNP-GY', 'HW-T2-V-PNP-45', 'HW-T2-V-PNP-45FULL', 'HW-F01-PNP', 'MU-EXTNG-91D-SW']) assert.equal(place(c), 'model-ucaklar/ucak', c);
  for (const c of ['HW-001', 'MU-Y-PW-48AH', 'HW-003', 'HW-002']) assert.equal(place(c), 'model-ucaklar/servo-elektronik', c);
  for (const c of ['STN-20RE', 'STN-63SE', 'STN-185GE', 'HX180', 'NGH-GTT170', 'DLE170M']) assert.equal(place(c), 'model-ucaklar/motor', c);
  assert.equal(place('GM12DJ'), 'guc-urunleri/dizel-jenerator');
  assert.equal(place('WP50'), 'guc-urunleri/su-motoru');
  assert.equal(place('STC12KW'), 'guc-urunleri/alternator');
  assert.equal(place('GM200F20'), 'guc-urunleri/benzinli-motor');
  assert.equal(place('PA080S').split('/')[0], 'ilaclama');
  const groups = {};
  for (const i of items.filter((x) => !x.spare)) {
    const g = C.placeSacar(i.cats, S.displayName({ title: i.title, code: i.code, brand: '' })).group;
    groups[g] = (groups[g] || 0) + 1;
  }
  assert.deepEqual(groups, { 'guc-urunleri': 106, 'model-ucaklar': 39, ilaclama: 1 });
});

// --- Oturum, giriş ve tarama --------------------------------------------------------------------------------------------------
test('saçar: giriş bilgisi yalnız SACAR_EPOSTA / SACAR_SIFRE; biri yoksa kaynak kapalı', () => {
  assert.equal(S.sacarCredentials({}), null);
  assert.equal(S.sacarCredentials({ SACAR_EPOSTA: 'a@b.c' }), null);
  assert.equal(S.sacarCredentials({ SACAR_SIFRE: 'x' }), null);
  assert.deepEqual(S.sacarCredentials({ SACAR_EPOSTA: ' a@b.c ', SACAR_SIFRE: 'x' }), { email: 'a@b.c', pass: 'x' });
  assert.equal(S.sacarDelay({}), 30_000);
  assert.equal(S.sacarDelay({ SACAR_DELAY_MS: '1000' }), 30_000, "robots.txt Crawl-delay 30'un altına inilmez");
  assert.equal(S.sacarDelay({ SACAR_DELAY_MS: '45000' }), 45_000);
});

test('saçar: giriş başarısızsa tur durur, hiçbir fiyat okunmaz; hata mesajında giriş bilgisi yok', async () => {
  const f = fakeSacar();
  const session = S.makeSession({ fetchImpl: f.fn, gate: noGate });
  await assert.rejects(S.crawlListings({ session, creds: { email: 'bayi@example.com', pass: 'yanlis' } }), (err) => {
    assert.match(err.message, /bayi girişi yapılamadı/);
    assert.doesNotMatch(err.message, /yanlis|bayi@example\.com/);
    return true;
  });
  assert.equal(f.calls.filter((c) => c.url.includes('/kategori/')).length, 0, 'liste sayfası istenmedi');
  await assert.rejects(S.crawlListings({ session: S.makeSession({ fetchImpl: f.fn, gate: noGate }), creds: null }), /SACAR_EPOSTA/);
  // Oturum düşer ve yeniden girişten sonra da liste girişsiz görünürse tur durur (liste fiyatı yazılmaz).
  const g = fakeSacar({ dropSession: true });
  await assert.rejects(S.crawlListings({ session: S.makeSession({ fetchImpl: g.fn, gate: noGate }), creds }), /oturum düştü/);
});

test('saçar: tarama — giriş, sayfalama, kategoriler arası tekilleştirme, girişli net fiyat, 30 sn aralık', async () => {
  const f = fakeSacar();
  let clock = 0;
  const waits = [];
  const gate = S.memoryGate(30_000, async (ms) => {
    waits.push(ms);
    clock += ms;
  }, () => clock);
  const session = S.makeSession({ fetchImpl: async (u, o) => {
    clock += 1000; // her istek 1 sn sürsün
    return f.fn(u, o);
  }, gate });
  const r = await S.crawlListings({ session, creds });
  const codes = r.items.map((i) => i.code).sort();
  assert.deepEqual(codes, ['DLE170M', 'GM12DJ', 'GM200F20', 'GM3DEYAP', 'PA080S', 'SM-01121', 'STN-10SE-002', 'STN-20RE', 'WB20', 'WP50']);
  const by = Object.fromEntries(r.items.map((i) => [i.code, i]));
  assert.deepEqual(by.WP50.cats, ['goldmoto-benzinli-dizel-motor-modelleri-fiyatlari', 'benzinli-dizel-su-motoru-pompasi-modelleri-fiyatlari'], 'iki kategoride görünen ürün tek kayıt, kategorileri birikir');
  assert.deepEqual(by.GM12DJ.cats, ['goldmoto-benzinli-dizel-motor-modelleri-fiyatlari', 'jenerator-modelleri-benzinli-dizel-monofaze-trifaze-canta-portatif']);
  assert.equal(by.GM200F20.net, 5370.44, 'girişli sayfadaki net alış fiyatı (girişsiz liste fiyatı 9.491,93 TL değil)');
  assert.match(CARDS.GM200F20, /9\.491,93 TL/);
  assert.equal(r.pages, 7, 'motor 2 sayfa (data-is-page-finish), diğerleri 1');
  // İstekler: giriş sayfası, giriş POST, yönlendirme, 7 liste sayfası = 10; her biri arasında en az 30 sn.
  assert.equal(f.calls.length, 10);
  assert.deepEqual(f.calls.slice(0, 3).map((c) => [c.method, new URL(c.url).pathname]), [['GET', '/uye-girisi'], ['POST', '/uye-girisi'], ['GET', '/hesabim']]);
  assert.ok(f.calls.slice(3).every((c) => c.member), 'tüm liste sayfaları girişli çerezle istendi');
  assert.equal(waits.length, 9);
  assert.ok(waits.every((w) => w >= 29_000), JSON.stringify(waits));
  assert.ok(!f.calls.some((c) => /tum-yedek-parca|kategori\/urunler|kombin/.test(c.url)), 'yedek parça / ürünler / kombin sayfaları istenmez');
  const body = new URLSearchParams(f.calls[1].body);
  assert.deepEqual([body.get('email'), body.get('pass'), body.get('remember')], ['bayi@example.com', 'dogru', '1']);
});

test('saçar: tarama — net fiyatlar, eksik sayfa ve kısa liste turu geçersiz kılar', async () => {
  const nets = Object.fromEntries(Object.entries(NET));
  const f = fakeSacar({ nets });
  const r = await S.crawlListings({ session: S.makeSession({ fetchImpl: f.fn, gate: noGate }), creds });
  const by = Object.fromEntries(r.items.map((i) => [i.code, i]));
  assert.equal(by.GM200F20.net, 5370.44);
  assert.equal(S.sacarPrice(by.GM200F20.net), 6551.94);
  assert.equal(by['STN-10SE-002'].net, null);
  const g = fakeSacar({ nets, failPages: ['model-ucaklar'] });
  await assert.rejects(S.crawlListings({ session: S.makeSession({ fetchImpl: g.fn, gate: noGate }), creds, sleep: async () => {} }), /liste sayfası okunamadı/);
  const h = fakeSacar({ nets });
  await assert.rejects(S.crawlListings({ session: S.makeSession({ fetchImpl: h.fn, gate: noGate }), creds, prevTotal: 200 }), /yalnız 10 ürün okundu/);
  // Sayfa TL dışında bir para birimiyle gösteriliyorsa → geçersiz (fiyat yazılmaz).
  const u = fakeSacar({ nets, currency: 'USD' });
  await assert.rejects(S.crawlListings({ session: S.makeSession({ fetchImpl: u.fn, gate: noGate }), creds }), /para birimi USD/);
  // Kategori "Toplam N"inden belirgin eksik (sayfa kesildi) → geçersiz.
  const k = fakeSacar({ nets, totals: { 'goldmoto-benzinli-dizel-motor-modelleri-fiyatlari': 7 } });
  await assert.rejects(S.crawlListings({ session: S.makeSession({ fetchImpl: k.fn, gate: noGate }), creds }), /yalnız 3 tanesi okundu/);
});

test('saçar: ürün sayfaları — her biri bir istek, kalınan yerden sürer, kod tutmazsa okunmuş sayılmaz', async () => {
  const f = fakeSacar();
  const session = S.makeSession({ fetchImpl: f.fn, gate: noGate });
  const got = [];
  const r = await S.crawlDetails({ session, want: [{ code: 'GM200F20', url: `${B}/urun/${PRODUCT_OF.GM200F20}` }, { code: 'YOK', url: `${B}/urun/olmayan-urun` }, { code: 'BASKA', url: `${B}/urun/${PRODUCT_OF.GM200F20}` }], onDetail: async (x) => got.push(x), retries: 0 });
  assert.deepEqual([r.ok, r.gone, r.failed], [1, 1, 1]);
  assert.deepEqual(got.map((x) => [x.code, x.status]), [['GM200F20', 'ok'], ['YOK', 'gone'], ['BASKA', 'failed']]);
  assert.equal(got[0].product.brand, 'GOLDMOTO');
  let t = 0;
  const s = await S.crawlDetails({ session, want: [{ code: 'GM200F20', url: `${B}/urun/${PRODUCT_OF.GM200F20}` }], deadline: 10, now: () => (t += 100) });
  assert.equal(s.stopped, true, 'süre dolunca durur; kalanlar sonraki turda');
});

// --- Eşleme, öncelik, karar -----------------------------------------------------------------------------------------------------
const SITE_ROWS = [
  { sku: 'GM200F20', name: 'GoldMoto 6.5 Hp Krank Mili Frezeli Benzinli Motor GM200F20', brand: 'Goldmoto', source: 'at', price: 7000, in_stock: true },
  { sku: 'ATALARGM4DEP', name: 'GoldMoto GM4DEP Dizel Su Pompası', brand: 'Goldmoto', source: 'at', price: 30000, in_stock: true },
  { sku: 'GM4BPT-atalar', name: "GoldMoto GM4BPT Benzinli Çamur Su Pompası 4''", brand: 'Goldmoto', source: 'at', price: 30000, in_stock: true },
  { sku: 'GM13BJI-zentra', name: 'GoldMoto GM13.BJI Drone İçin Hızlı Şarj Jeneratör', brand: 'Goldmoto', source: 'at', price: 50000, in_stock: true },
  { sku: 'WP50G', name: 'GMPOWER WP50 Benzinli Su Motoru', brand: 'Gmpower', source: 'at', price: 8000, in_stock: true },
  { sku: 'ATALARGM17BG', name: 'GoldMoto GM17BJG Marşlı 16,7kVA Monofaze Benzinli Jeneratör', brand: 'Goldmoto', source: 'at', price: 150000, in_stock: true },
  { sku: 'HondaWB30-atalar', name: 'GoldMoto Honda WB30 Benzinli Su Pompası 3 Parmak', brand: 'Goldmoto', source: 'at', price: 30000, in_stock: true },
  { sku: 'BATIGM12DJ', name: 'GoldMoto GM12DJ 10kVA Monofaze Marşlı Dizel Jeneratör', brand: 'Goldmoto', source: 'bati', price: 70000, in_stock: true },
  { sku: 'X-1', name: 'GoldMoto GM9.5DJ Dizel Jeneratör', brand: 'Goldmoto', source: 'at', price: 1, in_stock: true },
  { sku: 'X-2', name: 'GoldMoto GM9.5DJ Dizel Jeneratör 8.7 kVA', brand: 'Goldmoto', source: 'at', price: 1, in_stock: true },
  { sku: 'ATALARGX160', name: 'Honda GX160 Benzinli Motor', brand: 'Honda', source: 'at', price: 20000, in_stock: true },
  { sku: '168F', name: 'Fenglin 168F Benzinli Motor 6.5 Hp', brand: 'Fenglin', source: 'at', price: 6000, in_stock: true },
  { sku: 'HUS-3P', name: 'BENZİNLİ SU MOTORU 3 PARMAK', brand: 'Hustil', source: 'at', price: 9000, in_stock: true },
];
test('saçar: eşleme — öncelik yalnız elle ya da aynı stok kodu + aynı marka ailesi; addaki kod / aynı ad / farklı marka yalnız eklemeyi engeller', () => {
  const G = 'GOLDMOTO';
  const items = [
    { code: 'GM200F20', title: 'Benzinli Motor 6.5 Hp Krank Mili Frezeli GM200F20', brand: G },
    { code: 'GM4DEP', title: 'GoldMoto GM4DEP Dizel Su Pompası 4', brand: G },
    { code: 'GM4BPT', title: "GoldMoto GM4BPT Benzinli Çamur Su Pompası 4''", brand: G },
    { code: 'GM13BJI', title: 'GoldMoto GM13BJI Jeneratör', brand: G },
    { code: 'WP50', title: "GM POWER WP50 Benzinli Su Pompası 2''", brand: 'GMPOWER' },
    { code: 'GM17BJG', title: 'GoldMoto GM17BJG Benzinli Jeneratör 16.7kVA', brand: G },
    { code: 'WB30XT', title: "Honda WB30 Benzinli Su Pompası 3''", brand: 'HONDA' },
    { code: 'GM12DJ', title: 'GoldMoto GM12DJ Dizel Jeneratör 10kVA Monofaze Marşlı', brand: G },
    { code: 'GM9.5DJ', title: 'GoldMoto GM9.5DJ Dizel Jeneratör 8.7Kva Monofaze Marşlı', brand: G },
    { code: 'DLE170M', title: 'DLE170M Havacılık Motoru', brand: 'DLE' },
    { code: 'WB20XT', title: 'Honda WB20XT Su Pompası GX160 Motorlu', brand: 'HONDA' },
    { code: '168F', title: 'GoldMoto 168F Benzinli Motor 6.5 Hp', brand: G },
    { code: 'GM3BPX', title: 'BENZİNLİ SU MOTORU 3 PARMAK', brand: G },
    { code: 'GM4BP', title: 'GoldMoto GM4BP Benzinli Su Pompası', brand: '' },
  ];
  const site = [...SITE_ROWS, { sku: 'GM4BP', name: 'GoldMoto GM4BP Benzinli Su Pompası', brand: 'Goldmoto', source: 'at', price: 1, in_stock: true }];
  const r = S.matchSacar(items, site);
  const m = Object.fromEntries([...r.matches].map(([k, x]) => [k, [x.row.sku, x.by]]));
  assert.deepEqual(m, {
    GM200F20: ['GM200F20', 'kod'],
    GM4DEP: ['ATALARGM4DEP', 'kod'],
    GM4BPT: ['GM4BPT-atalar', 'kod'],
    GM13BJI: ['GM13BJI-zentra', 'kod'],
    GM12DJ: ['BATIGM12DJ', 'kod'],
  }, 'yalnız aynı kod + aynı marka ailesi kesin');
  const b = Object.fromEntries([...r.blocked].map(([k, x]) => [k, [x.row.sku, x.by]]));
  assert.deepEqual(b.WP50, ['WP50G', 'olası: addaki kod'], 'Saçar kodu sitedeki adda: öncelik yok, eklenmez, onaya listelenir');
  assert.deepEqual(b.GM17BJG, ['ATALARGM17BG', 'olası: addaki kod']);
  assert.equal(r.matches.has('WB20XT'), false, 'Honda WB20XT (GX160 motorlu pompa) ≠ Honda GX160 motoru');
  assert.deepEqual(b.WB20XT, ['ATALARGX160', 'olası: addaki kod'], 'ama eklenmeden önce sahibine sorulur');
  assert.equal(r.matches.has('168F'), false, 'GoldMoto 168F ≠ Fenglin 168F');
  assert.match(b['168F'][1], /farklı marka/);
  assert.equal(r.matches.has('GM3BPX'), false, 'genel ad (BENZİNLİ SU MOTORU 3 PARMAK) Hustil ürünüyle eşleşmez');
  assert.deepEqual(b.GM3BPX, ['HUS-3P', 'olası: aynı ad']);
  assert.match(b.WB30XT[1], /olası/, 'WB30 ≠ WB30XT: olası, eklenmez');
  assert.ok(r.blocked.has('GM9.5DJ') && r.ambiguous.some((a) => a.code === 'GM9.5DJ'), 'iki site ürünü → belirsiz');
  assert.equal(r.matches.has('DLE170M') || r.blocked.has('DLE170M'), false, 'sitede yok → eklenebilir');
  assert.ok(r.pending.has('GM4BP') && !r.matches.has('GM4BP'), 'Saçar markası bilinmiyor → ürün sayfası okunana kadar bekler');
  assert.match(r.blocked.get('GM4BP').by, /markası bekleniyor/);
  // İki Saçar kodu aynı site ürününe düşerse ikisi de kesin sayılmaz.
  const two = S.matchSacar([{ code: 'GM200F20', title: 'a', brand: G }, { code: 'GM-200F20', title: 'b', brand: G }], SITE_ROWS);
  assert.equal(two.matches.size, 0);
  assert.equal(two.blocked.size, 2);
  // Elle eşleme önce gelir.
  const man = S.matchSacar([{ code: 'WB30XT', title: 'Honda WB30' }], SITE_ROWS, { 'HondaWB30-atalar': 'WB30XT' });
  assert.equal(man.matches.get('WB30XT').by, 'elle');
  assert.equal(S.codeKey('gm-1.5 bp'), 'GM15BP');
  assert.equal(S.codeKey('ATALAR-GM22BJG'), 'GM22BJG');
});

test('saçar: SACAR_REPLACE — yalnız dört ürün; yeni Saçar ürünü olası eşleşmeye takılmadan eklenir, eski ürün eşlemeye girmez', async () => {
  const A = await import('../lib/sync/sacar-apply.js');
  assert.deepEqual(A.SACAR_REPLACE, { C132XSB: 'NSMC132XSB', S64480c94dd080: 'GM10TBJ', ATALARGM17BG: 'GM17BJG', 'HondaWB30-atalar': 'WB30XT' });
  const site = [
    { id: 'a', sku: 'ATALARGM17BG', name: 'GoldMoto GM17BJG Marşlı 16,7kVA Monofaze Benzinli Jeneratör', brand: 'Goldmoto', source: 'at', price: 1 },
    { id: 'b', sku: 'C132XSB', name: 'Nsm C132XSB Alternatör Monofaze 6.5 Kw Çift Yataklı 1500DE M132XSB', brand: 'Goldmoto', source: 'at', price: 1 },
    { id: 'c', sku: 'WP50G', name: 'GMPOWER WP50 Benzinli Su Motoru', brand: 'Gmpower', source: 'at', price: 1 },
  ];
  const items = [
    { code: 'GM17BJG', title: 'GoldMoto GM17BJG Benzinli Jeneratör 16.7kVA Monofaze Marşlı DJI T30 T40 T50 hızlı şarj için', net: 100000, inStock: true },
    { code: 'NSMC132XSB', title: 'Nsm C132XSB Alternatör Monofaze 6.5 Kw Çift Yataklı 1500DE M132XSB', net: 50000, inStock: true, cats: ['cift-yatakli-kayis-kasnakli-alternatorler-1500-devir'] },
    { code: 'WP50', title: "GM POWER WP50 Benzinli Su Pompası 2''", net: 5000, inStock: true },
  ];
  const r = A.classify({ items, ours: [], site });
  assert.deepEqual(r.candidates.map((c) => c.code).sort(), ['GM17BJG', 'NSMC132XSB'], 'dört üründen ikisi eklenir; WP50 (onay bekleyen olası eşleşme) eklenmez');
  assert.ok(r.match.blocked.has('WP50'));
  const run = readFileSync(new URL('../lib/sync/run.js', import.meta.url), 'utf8');
  assert.match(run, /SELECT old_key, code_key FROM sku_aliases'/, 'Atalar tüm takma adları atlar');
  const ap = readFileSync(new URL('../lib/sync/sacar-apply.js', import.meta.url), 'utf8');
  assert.match(ap, /UYARI saçar: SACAR_REPLACE ürünü başka bir ürünle olası eşleşmeye takıldı/, 'engellenen SACAR_REPLACE açıkça günlüğe yazılır');
});

test('saçar: tarayıcı listeleri yerinde güncellenir — karşılaştırma, favoriler, sepet (sıra korunur, tekrar atılır)', async () => {
  const R = await import('../lib/rename-rules.js');
  assert.deepEqual(R.renameList(['a', 'eski', 'b'], [{ from: 'eski', to: 'yeni' }]), { list: ['a', 'yeni', 'b'], changed: true });
  assert.deepEqual(R.renameList(['yeni', 'a', 'eski'], [{ from: 'eski', to: 'yeni' }]), { list: ['yeni', 'a'], changed: true }, 'yeni zaten varsa tekrar atılır');
  assert.deepEqual(R.renameList(['a', 'b'], []), { list: ['a', 'b'], changed: false });
  assert.deepEqual(R.renameList(['a'], [{ from: 'x', to: 'x' }, null]), { list: ['a'], changed: false });
  assert.deepEqual(R.renameCart([{ sku: 'X', qty: 1 }, { sku: 'ESKI', qty: 2 }, { sku: 'Y', qty: 1 }], [{ from: 'ESKI', to: 'YENI' }]), { items: [{ sku: 'X', qty: 1 }, { sku: 'YENI', qty: 2 }, { sku: 'Y', qty: 1 }], changed: true }, 'satır sırası korunur');
  assert.deepEqual(R.renameCart([{ sku: 'ESKI', qty: 7 }, { sku: 'A', qty: 1 }, { sku: 'YENI', qty: 6 }], [{ from: 'ESKI', to: 'YENI' }], 10), { items: [{ sku: 'YENI', qty: 10 }, { sku: 'A', qty: 1 }], changed: true }, 'aynı ürün ilk yerinde toplanır, en çok 10');
  const cmp = readFileSync(new URL('../components/Compare.js', import.meta.url), 'utf8');
  assert.match(cmp, /const rn = renameList\(list, r\.renamed\);\n        if \(rn\.changed\) write\(rn\.list\);/, 'karşılaştırma eksikleri hesaplamadan önce listeyi günceller');
  const fav = readFileSync(new URL('../components/Favorites.js', import.meta.url), 'utf8');
  assert.match(fav, /export function renameFavorites\(pairs\)/);
  assert.match(fav, /api\('favori-urunler', \{ ids: state\.ids \}\)\.then\(\(r\) => r\?\.ok && r\.renamed\?\.length && renameFavorites\(r\.renamed\)\)/, 'oturumda bir kez misafir favorileri çözülür (kalp yeni üründe dolu)');
  const fv = readFileSync(new URL('../components/FavoritesView.js', import.meta.url), 'utf8');
  assert.match(fv, /if \(r\.ok && r\.renamed\?\.length\) renameFavorites\(r\.renamed\);/);
  const cart = readFileSync(new URL('../components/Cart.js', import.meta.url), 'utf8');
  assert.match(cart, /const r = renameCart\(read\(\), pairs, MAX_QTY\);/);
});

test('saçar: yedek parçalar eşlemeye girmez (asıl motorun eşleşmesini bozmaz), eklenmez', async () => {
  const { classify } = await import('../lib/sync/sacar-apply.js');
  const items = [
    { code: 'GM200F20', title: 'Benzinli Motor 6.5 Hp Krank Mili Frezeli GM200F20', net: 5000, inStock: true },
    { code: 'SM-1234', title: 'GM200F20 Karbüratör', net: 100, inStock: true },
    { code: 'GM200F20-K', title: 'GM200F20 Karbüratör', net: 100, inStock: true },
    { code: 'DLE170M', title: 'DLE170M Havacılık Motoru', net: 70000, inStock: true },
  ];
  const details = new Map([['GM200F20', { brand: 'GOLDMOTO', title: items[0].title, categories: [] }]]);
  const r = classify({ items, ours: [], site: SITE_ROWS, details });
  assert.deepEqual([...r.spare].sort(), ['GM200F20-K', 'SM-1234']);
  assert.equal(r.match.matches.get('GM200F20')?.row.sku, 'GM200F20', 'parça (adında GM200F20 geçen) asıl motorun eşleşmesini iptal etmez');
  assert.deepEqual(r.candidates.map((c) => c.code), ['DLE170M']);
  assert.deepEqual(r.pending, []);
});

test('saçar: karar — kendi ürünleri, Atalar önceliği (fiyat/stok Saçar), 0 fiyat stok dışı, %50/%200 koruması, listeden kalkan', () => {
  const items = [
    { code: 'GM200F20', net: 5370.44, inStock: true },
    { code: 'WB20', net: 18000, inStock: false },
    { code: 'GM12DJ', net: 61250, inStock: true },
    { code: 'DLE170M', net: 70000, inStock: true },
    { code: 'STN-20RE', net: null, inStock: true },
    { code: 'PA080S', net: 5000, inStock: true },
  ];
  const ours = [
    { sku: 'DLE170M', price: 80000, in_stock: false },
    { sku: 'STN-20RE', price: 12000, in_stock: true },
    { sku: 'PA080S', price: 100, in_stock: true },
    { sku: 'ESKI-1', price: 500, in_stock: true },
  ];
  const at = (sku, price) => ({ sku, source: 'at', price, in_stock: true });
  const matches = new Map([
    ['GM200F20', { row: at('GM200F20', 7000), by: 'kod' }],
    ['WB20', { row: at('WB20-atalar', 20000), by: 'kod' }],
    ['GM12DJ', { row: { sku: 'BATIGM12DJ', source: 'bati', price: 70000, in_stock: true }, by: 'kod' }],
  ]);
  const p = S.planSacar({ items, ours, matches, prevMatched: { 'GM2BP': 'GM2BP', 'GM200F20': 'GM200F20' } });
  assert.deepEqual(p.own.get('DLE170M'), { price: 85400, inStock: true }, '70.000 × 1,22');
  assert.deepEqual(p.own.get('STN-20RE'), { price: null, inStock: false }, 'fiyat okunamadı → yazılmaz, stok dışı');
  assert.equal(p.own.get('PA080S').pinned, true, 'şüpheli fiyat (100 → 6100) yazılmaz');
  // Fiyat korumaya takılsa da Saçar'da stok yoksa satıştan kalkar.
  const g = S.planSacar({ items: [{ code: 'PA080S', net: 5000, inStock: false }, { code: 'GM200F20', net: 1, inStock: false }], ours: [{ sku: 'PA080S', price: 100, in_stock: true }], matches: new Map([['GM200F20', { row: { sku: 'GM200F20', source: 'at', price: 7000, in_stock: true }, by: 'kod' }]]) });
  assert.deepEqual([g.own.get('PA080S').pinned, g.own.get('PA080S').inStock], [true, false]);
  assert.deepEqual(g.over.get('GM200F20'), { price: 7000, inStock: false, pinned: true });
  assert.equal(p.own.get('PA080S').price, 100);
  assert.deepEqual(p.own.get('ESKI-1'), { price: null, inStock: false }, 'listede yok → stok dışı (silinmez)');
  assert.deepEqual(p.over.get('GM200F20'), { price: 6551.94, inStock: true }, 'Atalar ürünü: fiyat/stok Saçar');
  assert.deepEqual(p.over.get('WB20-ATALAR'), { price: 21960, inStock: false });
  assert.equal(p.over.has('BATIGM12DJ'), false, 'batiteknoloji ürününe öncelik verilmez (yalnız eklenmez)');
  assert.deepEqual(p.over.get('GM2BP'), { price: null, inStock: false, lost: true }, 'önceden eşlenmiş, Saçar listesinden kalkmış → stok dışı');
  assert.deepEqual(p.matched, { GM200F20: 'GM200F20', 'WB20-ATALAR': 'WB20', GM2BP: 'GM2BP' });
  assert.equal(p.counts.overridden, 2);
  assert.ok(p.warnings.some((w) => /PA080S/.test(w)));
  // Kaldırılanlar dokunulmaz.
  const q = S.planSacar({ items, ours, matches, removed: new Set(['DLE170M', 'GM200F20']) });
  assert.equal(q.own.has('DLE170M'), false);
  assert.equal(q.over.has('GM200F20'), false);
  assert.equal(S.massClose(100, 21), true);
  assert.equal(S.massClose(100, 20), false);
  assert.equal(S.massClose(30, 20), false, 'en az 20 ürün');
});

// --- Kategori ve site yapısı ----------------------------------------------------------------------------------------------------
test('saçar: kategori yerleşimi tablosu — güç ürünleri, yeni Model Uçaklar grubu, spot ürünler başlıktan', async () => {
  assert.deepEqual(C.placeSacar(['goldmoto-benzinli-dizel-motor-modelleri-fiyatlari'], 'Benzinli Motor 6.5 Hp'), { group: 'guc-urunleri', by: 'goldmoto-benzinli-dizel-motor-modelleri-fiyatlari' });
  for (const c of ['benzinli-dizel-su-motoru-pompasi-modelleri-fiyatlari', 'jenerator-modelleri-benzinli-dizel-monofaze-trifaze-canta-portatif', 'cift-yatakli-kayis-kasnakli-alternatorler-1500-devir']) assert.equal(C.placeSacar([c], 'x').group, 'guc-urunleri', c);
  assert.equal(C.placeSacar(['model-ucaklar'], 'BENZİNLİ MOTOR 20cc 2.8hp').group, 'model-ucaklar', 'model uçak motoru güç ürünlerine düşmez');
  assert.equal(C.placeSacar(['spot-urunler', 'model-ucaklar'], 'x').group, 'model-ucaklar', 'tablo eşlemesi başlıktan önce');
  assert.equal(C.placeSacar(['model-ucaklar', 'goldmoto-benzinli-dizel-motor-modelleri-fiyatlari'], 'x').group, 'guc-urunleri', 'MAIN_CATEGORIES sırası');
  assert.deepEqual(C.placeSacar(['spot-urunler'], 'SİSLEME MAKİNESİ (SOĞUK) PALMERA'), { group: 'ilaclama', by: 'başlık' });
  assert.deepEqual(C.placeSacar(['spot-urunler'], 'Wisconsin WE400 Benzinli Motor 11Hp'), { group: 'guc-urunleri', by: 'başlık' });
  assert.deepEqual(C.placeSacar(['spot-urunler'], 'Bilinmeyen Ürün'), { group: 'guc-urunleri', by: 'varsayılan' });
  assert.equal(C.placeSacar(['spot-urunler'], 'GoldMoto Soket Piston Contası').group, 'guc-urunleri', 'yedek parça grubuna düşmez');
  assert.equal(C.placeSacar(['spot-urunler'], 'SİSLEME MAKİNESİ', new Set(['guc-urunleri'])).group, 'guc-urunleri', 'bilinmeyen grup → varsayılan');
  for (const c of S.MAIN_CATEGORIES) assert.ok(c.slug in C.CATEGORY_MAP, c.slug);
  const groups = (await import('../lib/sync/groups.js')).default;
  const g = groups.find((x) => x.slug === 'model-ucaklar');
  assert.equal(g.name, 'Model Uçaklar');
  assert.equal(g.pattern, null);
  assert.ok(groups.some((x) => x.slug === 'guc-urunleri') && groups.some((x) => x.slug === 'ilaclama'));
  const { DEPARTMENTS } = await import('../lib/departments.js');
  assert.deepEqual(DEPARTMENTS.find((d) => d.key === 'model'), { key: 'model', name: 'Model Uçak ve İHA', groups: ['model-ucaklar'] });
  assert.equal(DEPARTMENTS.filter((d) => d.groups.includes('model-ucaklar')).length, 1);
  const { subgroupFor } = await import('../lib/sync/subgroups.js');
  assert.equal(subgroupFor('model-ucaklar', 'Stinger Engines Benzinli Motor 20cc 2.8Hp STN-20RE'), 'motor');
  for (const [t, want] of [['DLE 60 Model Uçak Motoru', 'motor'], ['Benzinli Uçak Motoru 20cc', 'motor'], ['Jet Türbin Motoru 100N', 'motor'], ['Uçak Servosu 25kg', 'servo-elektronik'], ['Kanat Servo Motoru 20kg', 'servo-elektronik'], ['FPV Kamera Uçak İçin', 'servo-elektronik'], ['Model Uçak Lipo Batarya 6S', 'servo-elektronik'], ['Model Uçak Gövde Kiti', 'ucak'], ['HEEWING KANAT SERİSİ F01 - PNP', 'ucak']]) assert.equal(subgroupFor('model-ucaklar', t), want, t);
  assert.equal(subgroupFor('model-ucaklar', 'DLE170M Havacılık Motoru'), 'motor');
  assert.equal(subgroupFor('model-ucaklar', 'Servo Motor 48kg - 93gr - Alüminyum Kollu MU-Y-PW-48AH'), 'servo-elektronik');
  assert.equal(subgroupFor('model-ucaklar', 'RadioMaster Pocket Elrs Radio controller HW-002'), 'servo-elektronik');
  assert.equal(subgroupFor('model-ucaklar', "Ekstra NG Plus 67'' 1.7M Beyaz Gri Kırmızı - PNP"), 'ucak');
  // Gerçek Saçar başlıkları (test/fixtures ve 2026-12-22 liste sayfaları): FPV serisi PNP/VTOL uçaklar uçaklarda; servo, FPV ekranı,
  // kumanda, LiPo elektronikte; motorlar motorda.
  const model = {
    'HEEWING FPV SERİSİ T1 RANGER PNP': 'ucak',
    'HEEWING FPV SERİSİ T1 RANGER VTOL PNP': 'ucak',
    'HEEWING FPV SERİSİ T2 CRUZA VTOL PNP 45 - DENGELEYİCİ DAHİL': 'ucak',
    'HEEWING FPV SERİSİ T2 CRUZA VTOL PNP 45 FULL SET': 'ucak',
    'HEEWING KANAT SERİSİ F01 - PNP': 'ucak',
    "EKSTRA NG 91'' 2.3M GRİ SARI": 'ucak',
    'SERVO MOTOR 48kg - 93gr - ALÜMİNYUM KOLLU': 'servo-elektronik',
    'Hawkeye Little pilot 4 FPV monitor': 'servo-elektronik',
    'RadioMaster Pocket Elrs Radio controller': 'servo-elektronik',
    'LİPO PİL - BATARYA - 7800mah 23.1V 25C Li Hv 6S1P': 'servo-elektronik',
    'BENZİNLİ MOTOR 185cc 18.5hp MARŞLI VE ALTERNATÖRLÜ': 'motor',
    'DLE170M Havacılık Motoru': 'motor',
  };
  for (const [t, want] of Object.entries(model)) {
    assert.equal(subgroupFor('model-ucaklar', t), want, t);
    assert.equal(subgroupFor('model-ucaklar', S.displayName({ title: t, brand: 'HEEWING', code: 'X1' })), want, `ad düzeninden sonra: ${t}`);
  }
  assert.equal(subgroupFor('guc-urunleri', 'GoldMoto GM12DJ Dizel Jeneratör 10kVA Monofaze Marşlı'), 'dizel-jenerator');
  assert.equal(subgroupFor('guc-urunleri', "GM Power WP50 Benzinli Su Pompası 2''"), 'su-motoru');
  const { groupFromTitle } = await import('../lib/sync/title-groups.js');
  assert.notEqual(groupFromTitle('Model uçak benzinli motor', 'aksesuar'), 'model-ucaklar', 'başlık kuralları başka ürünü bu gruba almaz');
  const run = readFileSync(new URL('../lib/sync/run.js', import.meta.url), 'utf8');
  assert.match(run, /r\.source === 'marintek' \|\| r\.source === 'sacar' \? r\.group_slug/, 'Saçar ürünlerinin grubu başlıkla değişmez');
});

test('saçar: kaynak ürünü — gerçek stok kodu, marka, temiz açıklama (Saçar bağlantısı/fotoğrafı yok), yerel fotoğraf, kategori', async () => {
  const { cleanHtml } = await import('../lib/sync/sources.js');
  const { localUrl, isLocalSource } = await import('../lib/image-cache.js');
  const d = S.parseProduct(fx('product-gm200f20.html').replace('<ul', `<p><a href="${B}/urun/x">Saçar</a><img src="${B}/idea/bu/62/myassets/products/1/a.png"></p><ul`), `${B}/urun/${PRODUCT_OF.GM200F20}`);
  const it = { code: 'GM200F20', title: d.title, net: 5370.44, inStock: true, url: `${B}/urun/${PRODUCT_OF.GM200F20}`, image: d.images[0], cats: ['goldmoto-benzinli-dizel-motor-modelleri-fiyatlari'] };
  const x = S.toSacarItem(d, it, S.sacarPrice(it.net), { clean: cleanHtml, local: localUrl, place: C.placeSacar(it.cats, d.title) });
  assert.deepEqual([x.source, x.sku, x.brand, x.price, x.inStock, x.group, x.label], ['sacar', 'GM200F20', 'GoldMoto', 6551.94, true, 'guc-urunleri', 'havale fiyatı']);
  assert.equal(x.name, 'GoldMoto Benzinli Motor 6.5 Hp Krank Mili Frezeli GM200F20');
  assert.deepEqual(x.attrs, { Marka: ['GoldMoto'] });
  assert.deepEqual(x.subcategories, ['Motor Modelleri']);
  assert.match(x.desc, /TEKNİK ÖZELLİKLER/);
  assert.match(x.desc, /<table>/);
  assert.doesNotMatch(x.desc, /sacarmakina|style=/, 'Saçar bağlantısı, fotoğrafı ve satır içi stil yok');
  assert.ok(x.images.length === 6 && x.images.every((i) => /^\/img\/[a-f0-9]{24}\.(png|jpg)$/.test(i)), JSON.stringify(x.images));
  assert.ok(x.imageSources.every(isLocalSource));
  assert.equal(S.toSacarItem(d, { ...it, net: null }, null, { place: { group: 'guc-urunleri' } }).inStock, false, 'fiyatsız ürün satılmaz');
});

test('saçar: fotoğraflar gösterildikçe iner ve 30 sn kapısından geçer; toplu indirme yok', async () => {
  const ic = readFileSync(new URL('../lib/image-cache.js', import.meta.url), 'utf8');
  assert.match(ic, /export const LAZY_SQL = "url NOT LIKE 'https:\/\/marintek\.store\/%'" \+ " AND url NOT LIKE 'https:\/\/www\.sacarmakina\.com\.tr\/%'";/);
  assert.match(ic, /acquireGate\(new URL\(row\.url\)\.hostname, GATE_MS\)/);
  const { isLazySource } = await import('../lib/image-cache.js');
  const { isLocalSource } = await import('../lib/img-src.js');
  assert.equal(isLazySource(`${B}/idea/bu/62/myassets/products/933/a.png`), true);
  assert.equal(isLocalSource(`${B}/idea/bu/62/myassets/products/933/gm200f20-5.JPG`), true);
  assert.equal(isLocalSource(`${B}/uye-girisi`), false);
  assert.equal(isLocalSource(`http://www.sacarmakina.com.tr/idea/bu/62/myassets/products/933/a.png`), false);
});

test('saçar: kapak fotoğrafı inmemiş Saçar ürünü feed\'e, ana sayfaya ve vitrinlere girmez (ürün sayfası açık)', async () => {
  const { PHOTO_READY_SQL } = await import('../lib/photo-ready.js');
  assert.equal(PHOTO_READY_SQL('p.'), "(p.source <> 'sacar' OR p.thumb IS NULL OR p.thumb NOT LIKE '/img/%' OR EXISTS (SELECT 1 FROM sku_aliases sa WHERE sa.product_id = p.id AND sa.source = 'sacar') OR EXISTS (SELECT 1 FROM image_cache ic WHERE ic.id = substr(p.thumb, 6) AND (ic.fetched_at IS NOT NULL OR ic.url NOT LIKE 'https://www.sacarmakina.com.tr/%')))", "birincil anahtarla arar; yalnız Saçar'dan inecek kapak fotoğrafı bekletir; Atalar'dan geçen ürün etkilenmez");
  const { FEED_WHERE } = await import('../lib/merchant-feed.js');
  assert.ok(FEED_WHERE.includes(PHOTO_READY_SQL()));
  const cat = readFileSync(new URL('../lib/catalog.js', import.meta.url), 'utf8');
  assert.match(cat, /AND \$\{MARINE_PARTS_SQL\('\$4'\)\} AND \$\{PHOTO_READY_SQL\(\)\}/, 'ana sayfa havuzu');
  assert.match(cat, /\$\{t\}thumb IS NOT NULL AND \$\{PHOTO_READY_SQL\(t\)\}/, 'vitrinler');
  assert.match(cat, /export const productBySlug = \(slug\) => one\('SELECT \* FROM products WHERE slug = \$1 AND NOT pending'/, 'ürün sayfası koşulsuz');
  const sync = readFileSync(new URL('../scripts/sync.mjs', import.meta.url), 'utf8');
  assert.match(sync, /await sacarThumbs\(\{ log: scLog \}\);/);
  // Kapı: getImage kapıyı aldıktan sonra slot() kuyruğunda beklemez; downloadImage yönlendirmenin her adımını kapıdan geçirir.
  const ic = readFileSync(new URL('../lib/image-cache.js', import.meta.url), 'utf8');
  assert.match(ic, /enqueueGated\(row\);\n      return null;\n    \}\n    inflight\.set\(\n      id,\n      fetchOne\(row, false, \{ gateHop: 'try' \}\)/);
  assert.match(ic, /\} else await dbGate\(new URL\(current\)\.hostname, GATE_MS\)\(\);/, 'arka plan yolu yönlendirmede kapıyı bekler');
});

test('saçar: bellek kapısı istekleri en az 30 sn aralıklar; oturum yönlendirmeyi de kapıdan geçirir, başka alan adına gitmez', async () => {
  let clock = 1_000_000;
  const waits = [];
  const gate = S.memoryGate(30_000, async (ms) => {
    waits.push(ms);
    clock += ms;
  }, () => clock);
  await gate();
  clock += 5_000;
  await gate();
  await gate();
  assert.deepEqual(waits, [25_000, 30_000]);
  let n = 0;
  const s = S.makeSession({ fetchImpl: async (u) => ({ status: 302, headers: { get: (k) => (k === 'location' ? 'https://evil.example/x' : null), getSetCookie: () => [] }, body: { cancel: async () => {} }, text: async () => '' }), gate: async () => n++ });
  await assert.rejects(s.get(`${B}/kategori/x`), /başka adrese yönlendi/);
  assert.equal(n, 1);
});

test('saçar: takvim — Pzt/Çar/Cum 15:00 İstanbul; sync.mjs ayrı kilit ve tik', async () => {
  const { sacarDue, sacarSchedule } = await import('../lib/sync/sacar-schedule.js');
  assert.deepEqual(sacarSchedule(''), { days: [1, 3, 5], hour: 15, minute: 0 });
  assert.deepEqual(sacarSchedule('2,4@09:30'), { days: [2, 4], hour: 9, minute: 30 });
  const mon = new Date('2026-12-21T12:00:30Z'); // Pazartesi 15:00:30 İstanbul
  assert.equal(sacarDue(mon, []).due, true);
  assert.equal(sacarDue(new Date('2026-12-21T11:59:00Z'), []).due, false, 'Pazartesi 14:59: kaçırılan Cuma dilimi telafi edilmez, sonraki dilim çok yakın');
  assert.equal(sacarDue(mon, [{ started_at: '2026-12-21T12:00:10Z', status: 'done' }]).due, false);
  assert.equal(sacarDue(new Date('2026-12-22T12:00:00Z'), [{ started_at: '2026-12-21T12:00:10Z', status: 'done' }]).due, false, 'Salı dilim yok');
  const store = readFileSync(new URL('../lib/sync/sacar-store.js', import.meta.url), 'utf8');
  assert.match(store, /export const SCAN_LOCK = 772003;/, 'marintek (772002) ve eşitleme (772001) kilitlerinden ayrı');
  const sync = readFileSync(new URL('../scripts/sync.mjs', import.meta.url), 'utf8');
  assert.match(sync, /const d = await sacarScanDue\(\);/);
  assert.match(sync, /setInterval\(scTick, 60_000\);/);
  assert.match(sync, /setInterval\(mtTick, 60_000\);/, 'marintek tiki ayrı kalır');
});

// --- Gerçek veritabanıyla tarama + eşitleme ------------------------------------------------------------------------------------
const dbUrl = process.env.TEST_DATABASE_URL;
test('saçar: tarama + eşitleme (gerçek PostgreSQL)', { skip: !dbUrl && 'TEST_DATABASE_URL yok' }, async () => {
  const env = { DATABASE_URL: dbUrl, SOLARDEPO: '0', DALLE: '0', SUCA: '0', KBK: '0', MARINTEK: '0', BATI_FEED: '', SU_FEED: '', NUTMEC_API: 'https://nutmec.test/api', AT_FEED: 'https://at.test/feed', KADMEC_FEED: 'https://kadmec.test/feed', SACAR_EPOSTA: 'bayi@example.com', SACAR_SIFRE: 'dogru' };
  const saved = Object.fromEntries([...Object.keys(env), 'SACAR'].map((k) => [k, process.env[k]]));
  Object.assign(process.env, env);
  delete process.env.SACAR;
  // Gerçek PostgreSQL denemesinde su motoru kategorisinde WB30XT de var (SACAR_REPLACE: HondaWB30-atalar yerine).
  const DB_SITE = { ...SITE, 'benzinli-dizel-su-motoru-pompasi-modelleri-fiyatlari': [['WP50', 'WB20', 'GM3DEYAP', 'WB30XT']] };
  let site = fakeSacar({ nets: { ...NET }, site: DB_SITE });
  const realFetch = globalThis.fetch;
  const fetched = [];
  globalThis.fetch = async (url, opts) => {
    const u = String(url);
    fetched.push(u);
    if (u.startsWith(`${B}/idea/`)) return new Response(Buffer.from('89504e470d0a1a0a', 'hex'), { status: 200, headers: { 'content-type': 'image/png' } });
    if (u.startsWith(B)) return site.fn(u, opts);
    const res = (body) => ({ ok: true, status: 200, url: u, headers: { get: () => null }, text: async () => body, json: async () => JSON.parse(body) });
    if (u.startsWith(env.NUTMEC_API)) return res(JSON.stringify([{ sku: 'NUT-1', categories: [] }]));
    if (u === env.AT_FEED) return res(atFeed);
    if (u === env.KADMEC_FEED) return res('<rss></rss>');
    throw new Error(`ağ kapalı: ${u}`);
  };
  // Atalar listesi: aynı ürünler farklı fiyat ve stokla (Saçar önceliğinde Atalar fiyat/stok yazamamalı).
  const urun = (sku, name, fiyat, stok) =>
    `<urun><stok_kodu>${sku}</stok_kodu><marka>Goldmoto</marka><isim>${name}</isim><durum>1</durum><fiyat>${fiyat}</fiyat><pb>TL</pb><kdv>20</kdv><stok>${stok}</stok><kategori_tree>Güç Ürünleri &gt; Motorlar</kategori_tree><aciklama>&lt;p&gt;atalar&lt;/p&gt;</aciklama><url>https://magaza.atalarmakina.com/x</url></urun>`;
  let atFeed = `<?xml version="1.0"?><urunler>${urun('GM200F20', 'GoldMoto 6.5 Hp Krank Mili Frezeli Benzinli Motor GM200F20', '9.000,00', 0)}${urun('WB20-atalar', 'Goldmoto Honda WB20 2inç Benzinli Su Motoru', '15.000,00', 7)}</urunler>`;
  const { syncAll, seedCategories } = await import('../lib/sync/run.js');
  const { runSacarScan, resumeDetails } = await import('../lib/sync/sacar-store.js');
  const { query, many, one, pool } = await import('../lib/db.js');
  const { migrate } = await import('../scripts/migrate.mjs');
  const row = async (sku) => (await many('SELECT price::float AS price, in_stock, source, name, brand, group_slug, subgroup, pending, images, slug, description_html FROM products WHERE sku = $1', [sku]))[0];
  const scan = (opts = {}) => runSacarScan({ gate: async () => {}, sleep: async () => {}, ...opts });
  const TEST = "source IN ('sacar', 'replaced') OR sku IN ('GM200F20', 'WB20-atalar', 'WB20', 'BATIGM12DJ', 'ATALARDLE170M', 'COLL-AT', 'HondaWB30-atalar', 'WB30XT')";
  const ins = (sku, source, name, price, group = 'guc-urunleri') =>
    query(`INSERT INTO products (sku, slug, source, name, brand, group_slug, price, in_stock, description_html, images, thumb) VALUES ($1, $2, $3, $4, 'Goldmoto', $5, $6, true, '<p>atalar</p>', '["https://magaza.atalarmakina.com/a.jpg"]', 'https://magaza.atalarmakina.com/a.jpg') RETURNING id`, [sku, `t-${sku.toLowerCase()}`, source, name, group, price]);
  try {
    await migrate();
    await seedCategories();
    await query(`DELETE FROM products WHERE ${TEST}`);
    for (const t of ['sacar_items', 'sacar_details', 'sacar_scans', 'source_gates']) await query(`DELETE FROM ${t}`);
    await query(`DELETE FROM image_cache WHERE url LIKE '${B}/%'`);
    await query("DELETE FROM slug_redirects WHERE old_slug LIKE 't-%'");
    await query("DELETE FROM sync_runs WHERE stats ? 'sacarMatched'");
    await ins('GM200F20', 'at', 'GoldMoto 6.5 Hp Krank Mili Frezeli Benzinli Motor GM200F20', 7000);
    const wbId = (await ins('WB20-atalar', 'at', 'Goldmoto Honda WB20 2inç Benzinli Su Motoru', 20000)).rows[0].id;
    // SACAR_REPLACE: eski Atalar ürünü (kaldırılıp Saçar'dan yeniden eklenecek), favorisi olan bir üye.
    const oldWb30 = (await ins('HondaWB30-atalar', 'at', 'GoldMoto Honda WB30 Benzinli Su Pompası 3 Parmak', 30000)).rows[0].id;
    await query("DELETE FROM users WHERE email_bidx = 'sacar-test'");
    const uid = (await one("INSERT INTO users (email_enc, email_bidx, password_hash) VALUES ('x', 'sacar-test', 'x') RETURNING id")).id;
    await query('INSERT INTO favorites (user_id, product_id) VALUES ($1, $2)', [uid, oldWb30]);
    await query("INSERT INTO product_questions (product_id, display_name, question, status) VALUES ($1, 'x', 'Soru?', 'yayinda')", [oldWb30]).catch((e) => assert.fail(`soru eklenemedi: ${e.message}`));
    await ins('BATIGM12DJ', 'bati', 'GoldMoto GM12DJ 10kVA Monofaze Marşlı Dizel Jeneratör', 70000);
    // 1. tur: henüz tarama yok → dokunulmaz.
    const l0 = [];
    await syncAll((m) => l0.push(m));
    assert.ok(l0.some((l) => /saçar: henüz tamamlanmış tarama yok/.test(l)), l0.join('\n'));
    assert.ok(l0.some((l) => /^at: 2 ürün işlendi/.test(l)), l0.join('\n'));
    // Henüz Saçar yok: Atalar fiyatı (9.000 × 1,20 × 0,97 havale) ve stoğu yazılır.
    assert.deepEqual(await row('GM200F20').then((r) => [r.price, r.in_stock]), [10476, false]);
    const wbImagesBefore = (await row('WB20-atalar')).images;
    // Giriş başarısız tarama: geçersiz, hiçbir şey yazılmaz.
    process.env.SACAR_SIFRE = 'yanlis';
    const bad = await scan();
    assert.equal(bad.status, 'invalid');
    assert.match(bad.note, /bayi girişi yapılamadı/);
    assert.equal((await one('SELECT count(*)::int AS n FROM sacar_items')).n, 0);
    assert.doesNotMatch((await one('SELECT note FROM sacar_scans WHERE id = $1', [bad.id])).note, /yanlis|bayi@example/);
    process.env.SACAR_SIFRE = 'dogru';
    // Geçerli tarama: liste aktarılır, onListed çağrılır, yeni ürünlerin sayfaları okunur (yedek parça ve eşleşenler okunmaz).
    let listed = 0;
    const s1 = await scan({ onListed: async () => listed++ });
    assert.equal(s1.status, 'done', JSON.stringify(s1));
    assert.equal(listed, 1);
    assert.equal((await one('SELECT count(*)::int AS n FROM sacar_items WHERE scan_id = $1', [s1.id])).n, 11);
    assert.equal((await row('HondaWB30-atalar')).source, 'at', 'yeni Saçar ürünü eklenmeden eski ürün kaldırılmaz');
    const detailCodes = (await many('SELECT code FROM sacar_details ORDER BY code')).map((r) => r.code);
    assert.deepEqual(detailCodes, ['DLE170M', 'GM12DJ', 'GM200F20', 'GM3DEYAP', 'PA080S', 'STN-20RE', 'WB20', 'WB30XT', 'WP50'], 'yalnız eklenecek ürünlerin ve kodu eşleşen (marka doğrulanacak) ürünlerin sayfası okunur; yedek parçalar okunmaz');
    // 2. tur: uygulanır.
    const l1 = [];
    const st = await syncAll((m) => l1.push(m));
    const line = l1.find((l) => /^saçar: tarama #/.test(l));
    assert.ok(line, l1.join('\n'));
    if (process.env.SACAR_TEST_LOG) console.log(l1.join('\n'));
    assert.ok(l1.some((l) => /^at: 2 ürün işlendi/.test(l)), 'Atalar listesi bu turda da okundu');
    // Kesin eşleşen Atalar ürünleri Saçar'a geçti: kod Saçar kodu, kaynak 'sacar'; kimlik, adres, açıklama, fotoğraf aynı; fiyat/stok Saçar.
    assert.deepEqual(await row('GM200F20').then((r) => [r.price, r.in_stock, r.source, r.slug, r.description_html]), [6551.94, true, 'sacar', 't-gm200f20', '<p>atalar</p>'], 'Atalar stok 0 dese de stokta (Saçar)');
    assert.equal(await row('WB20-atalar'), undefined, 'eski kod kalmadı');
    // SACAR_REPLACE: Saçar ürünü sıfırdan eklendi, eski ürün kaldırıldı (gizli; silinmedi: sipariş geçmişi bozulmaz), adresi yönlenir.
    const nw = await one("SELECT id, slug, source, price::float AS price, in_stock, pending, name FROM products WHERE sku = 'WB30XT'");
    assert.deepEqual([nw.source, nw.price, nw.in_stock, nw.pending], ['sacar', 30500, true, false]);
    assert.notEqual(nw.id, oldWb30, 'yeni ürün');
    const old = await one('SELECT source, pending, in_stock, slug FROM products WHERE id = $1', [oldWb30]);
    assert.deepEqual([old.source, old.pending, old.in_stock], ['replaced', true, false]);
    const CAT = await import('../lib/catalog.js');
    assert.equal(await CAT.productBySlug(old.slug), null, 'eski ürün sayfası listelenmez');
    assert.equal(await CAT.slugRedirect(old.slug), nw.slug, 'eski adres yeni ürüne yönlenir');
    assert.deepEqual((await many('SELECT product_id FROM favorites WHERE user_id = $1', [uid])).map((r) => r.product_id), [nw.id], 'favori yeni ürüne taşındı');
    assert.deepEqual((await many('SELECT product_id FROM product_questions WHERE question = $1', ['Soru?'])).map((r) => r.product_id), [nw.id], 'soru yeni ürüne taşındı');
    assert.deepEqual(st.sacar.replaced.map((x) => [x.from, x.to]), [['HondaWB30-atalar', 'WB30XT']]);
    const qr = await (await import('../lib/shop.js')).quote([{ sku: 'HondaWB30-atalar', qty: 1 }]);
    assert.deepEqual([qr.lines[0]?.productId, qr.renamed], [nw.id, [{ from: 'HondaWB30-atalar', to: 'WB30XT' }]], 'eski kodlu sepet yeni ürüne çözülür');
    const { FEED_WHERE } = await import('../lib/merchant-feed.js');
    assert.equal((await many(`SELECT 1 FROM products WHERE id = $1 AND ${FEED_WHERE}`, [oldWb30])).length, 0, 'feed dışı');
    // Sepette eski + yeni kod aynı ürüne çözülür: tek satır (adet 3), kargo bir kez; sipariş de tek satırla açılır.
    const SHOP = await import('../lib/shop.js');
    await query('UPDATE products SET price = 1000 WHERE id = $1', [nw.id]); // kargo kuralı görünsün (1.500 TL altı satır başı 300 TL)
    const both = [{ sku: 'HondaWB30-atalar', qty: 2 }, { sku: 'WB30XT', qty: 1 }];
    const q3 = await SHOP.quote(both);
    assert.deepEqual([q3.lines.length, q3.lines[0].sku, q3.lines[0].qty, q3.shipping, q3.total, q3.renamed], [1, 'WB30XT', 3, 300, 3000, [{ from: 'HondaWB30-atalar', to: 'WB30XT' }]]);
    const qcap = await SHOP.quote([{ sku: 'HondaWB30-atalar', qty: 8 }, { sku: 'WB30XT', qty: 8 }]);
    assert.equal(qcap.lines[0].qty, 10, 'en çok 10 adet');
    const savedKeys = [process.env.DATA_KEYS, process.env.INDEX_KEY];
    process.env.DATA_KEYS = `t1:${Buffer.alloc(32, 7).toString('base64')}`;
    process.env.INDEX_KEY = Buffer.alloc(32, 9).toString('base64');
    try {
      const customer = { name: 'Deneme Alıcı', email: 'deneme@example.com', phone: '05550000000', address: 'Adres 1', city: 'İzmir', district: 'Bornova' };
      const docs = SHOP.orderLegalDocs({ customer, lines: q3.lines, subtotal: q3.total, discount: 0, coupon: null, shipping: q3.shipping, total: q3.total + q3.shipping });
      const ord = await SHOP.createOrder({ items: both, customer, expectedTotal: q3.total + q3.shipping, legalHash: docs.hash });
      assert.ok(ord.id, JSON.stringify(ord));
      const oi = await many('SELECT product_id, sku, quantity FROM order_items WHERE order_id = $1', [ord.id]);
      assert.deepEqual(oi.map((r) => [r.product_id, r.sku, r.quantity]), [[nw.id, 'WB30XT', 3]], 'tek sipariş satırı');
      assert.equal(Number((await one('SELECT shipping FROM orders WHERE id = $1', [ord.id])).shipping), 300, 'kargo bir kez');
      // Yorum: eski ürünü içeren teslim edilmiş sipariş yeni ürünü değerlendirir (yorum oraya taşındı); gizli eski ürüne yorum yazılmaz.
      await query("INSERT INTO order_items (order_id, product_id, sku, name, unit_price, quantity) VALUES ($1, $2, 'HondaWB30-atalar', 'Eski ad', 1000, 1)", [ord.id, oldWb30]);
      await query("UPDATE orders SET status = 'teslim-edildi' WHERE id = $1", [ord.id]);
      const RV = await import('../lib/reviews.js');
      assert.deepEqual((await RV.reviewableItems(ord.id)).map((r) => r.product_id), [nw.id], 'eski ürün satırı yeni ürüne sayılır, tek satır');
      const order = { id: ord.id, status: 'teslim-edildi', defaultName: 'D. A.' };
      const v = { rating: 5, title: 'İyi', body: 'Pompa sorunsuz çalışıyor, teşekkürler.', name: '' };
      assert.equal((await RV.saveReview(order, { ...v, productId: oldWb30 })).status, 403, 'gizli eski ürüne yorum yazılmaz');
      assert.equal((await RV.saveReview(order, { ...v, productId: nw.id })).ok, true, 'yeni ürüne yazılır');
      assert.equal((await RV.reviewableItems(ord.id))[0].review_id > 0, true, 'sipariş sayfasında yorum görünür');
      await query('DELETE FROM product_reviews WHERE order_id = $1', [ord.id]);
      await query('DELETE FROM orders WHERE id = $1', [ord.id]);
    } finally {
      [process.env.DATA_KEYS, process.env.INDEX_KEY] = savedKeys;
      for (const [k, v] of [['DATA_KEYS', savedKeys[0]], ['INDEX_KEY', savedKeys[1]]]) if (v === undefined) delete process.env[k];
    }
    await query('UPDATE products SET price = 30500 WHERE id = $1', [nw.id]);
    // Misafir favorisi (eski kimlik) ve karşılaştırma (eski adres) yeni ürüne çözülür; yorum/soru/bildirim taşınır.
    const FAV = await import('../lib/favorites.js');
    assert.deepEqual((await FAV.favoriteProducts([oldWb30])).map((r) => r.id), [nw.id]);
    const fr = await FAV.favoriteProductsResolved([oldWb30, wbId]);
    assert.deepEqual([fr.products.map((r) => r.id), fr.renamed], [[nw.id, wbId], [{ from: oldWb30, to: nw.id }]], 'misafir favorisi için değişen kimlik döner');
    assert.deepEqual((await CAT.compareProducts([old.slug])).map((r) => r.slug), [nw.slug]);
    // Karşılaştırma ucu: eski adres eksik sayılmaz, renamed döner.
    const cr = await CAT.comparePayload([old.slug, 't-wb20-atalar']);
    assert.deepEqual([cr.products.map((p) => p.slug), cr.missing, cr.renamed], [[nw.slug, 't-wb20-atalar'], [], [{ from: old.slug, to: nw.slug }]]);
    assert.match(readFileSync(new URL('../app/api/shop/compare/route.js', import.meta.url), 'utf8'), /\.\.\.\(await comparePayload\(slugs\)\)/);
    // Site aramasında eski Atalar kodu Saçar koduna geçmiş ürünü bulur.
    const SR = await import('../lib/search.js');
    assert.ok((await SR.searchProducts('WB20-atalar')).some((r) => r.id === wbId), 'eski kodla arama');
    // Yönetici listesi ve sayılarında kaldırılan eski ürün yok.
    const AD = await import('../lib/admin-data.js');
    assert.ok(!(await AD.productSources()).some((r) => r.source === 'replaced'));
    assert.ok(!(await AD.adminProducts({ q: 'WB30' })).rows.some((r) => r.id === oldWb30));
    const wb = await one('SELECT id, sku, source, slug, mpn, feed_id, price::float AS price, in_stock, images, description_html FROM products WHERE sku = $1', ['WB20']);
    assert.deepEqual([wb.id, wb.source, wb.slug, wb.mpn, wb.feed_id, wb.price, wb.in_stock, wb.description_html], [wbId, 'sacar', 't-wb20-atalar', 'WB20', 'WB20-atalar', 21960, false, '<p>atalar</p>'], 'aynı ürün (kimlik/adres), kod WB20, mpn Saçar kodu, feed kimliği eski kod; Saçar stok yok → stok dışı');
    assert.deepEqual(wb.images, wbImagesBefore, "fotoğraflar (Saçar'a geçmeden önceki hâliyle) korunur");
    assert.deepEqual((await many("SELECT old_key, new_sku, code_key FROM sku_aliases WHERE source = 'sacar' ORDER BY old_key")).map((r) => [r.old_key, r.new_sku, r.code_key]), [['GM200F20', 'GM200F20', 'GM200F20'], ['WB20-ATALAR', 'WB20', 'WB20']]);
    assert.deepEqual(st.sacar.adopted.map((x) => [x.from, x.to, x.by]).sort(), [['GM200F20', 'GM200F20', 'kod'], ['WB20-atalar', 'WB20', 'kod']]);
    // Feed: g:id eski kod (Merchant geçmişi), g:mpn Saçar kodu.
    const MF = await import('../lib/merchant-feed.js');
    const feedRow = await one(`SELECT ${MF.FEED_COLS} FROM products WHERE sku = 'WB20'`);
    const fi = MF.feedItem({ ...feedRow, in_stock: true, images: ['https://magaza.atalarmakina.com/a.jpg'], thumb: 'https://magaza.atalarmakina.com/a.jpg' }, 'https://pesinkaca.com');
    assert.equal(fi.id, 'WB20-atalar');
    assert.equal(fi.mpn, 'WB20');
    // Eski kodla tutulan sepet aynı ürüne yönlenir; satır yeni kodla döner, renamed tarayıcıyı günceller.
    const { quote } = await import('../lib/shop.js');
    const q = await quote([{ sku: 'WB20-atalar', qty: 2 }]);
    assert.deepEqual([q.lines.length, q.lines[0]?.sku, q.lines[0]?.productId, q.missing, q.renamed], [1, 'WB20', wbId, [], [{ from: 'WB20-atalar', to: 'WB20' }]]);
    const { SKU_IS } = await import('../lib/sku-alias.js');
    assert.equal((await one(`SELECT id FROM products WHERE ${SKU_IS('$1')}`, ['wb20-ATALAR'])).id, wbId, 'data/descriptions.json, images.json, removed.json eski kodla bulur');
    // Kod çakışması: Saçar kodu başka bir üründe varsa değiştirilmez.
    const { adoptMatches } = await import('../lib/sync/sacar-apply.js');
    const collId = (await ins('COLL-AT', 'at', 'GoldMoto Çakışma Ürünü', 1000)).rows[0].id;
    const coll = await adoptMatches({ match: { matches: new Map([['BATIGM12DJ', { row: { id: collId, sku: 'COLL-AT', source: 'at', name: 'x' }, by: 'kod' }]]) }, items: [] });
    assert.deepEqual([coll.done.length, coll.collisions[0]?.other], [0, 'BATIGM12DJ']);
    assert.equal((await row('COLL-AT')).source, 'at', 'çakışmada ürün değişmez');
    await query("DELETE FROM products WHERE sku = 'COLL-AT'");
    assert.deepEqual(await row('BATIGM12DJ').then((r) => [r.price, r.source]), [70000, 'bati'], 'batiteknoloji ürününe dokunulmaz');
    assert.equal(await row('GM12DJ'), undefined, 'başka kaynakta olan ürün eklenmez');
    assert.equal(await row('STN-10SE-002'), undefined, 'yedek parça eklenmez');
    assert.equal(await row('SM-01121'), undefined, 'SM- yedek parça eklenmez');
    const dle = await row('DLE170M');
    assert.deepEqual([dle.source, dle.price, dle.in_stock, dle.group_slug, dle.subgroup, dle.brand, dle.pending], ['sacar', 85400, true, 'model-ucaklar', 'motor', 'DLE', false]);
    assert.ok(dle.images.length && dle.images.every((i) => i.startsWith('/img/')));
    const stn = await row('STN-20RE');
    assert.deepEqual([stn.name, stn.group_slug, stn.subgroup], ['Stinger Engines Benzinli Motor 20cc 2.8Hp STN-20RE', 'model-ucaklar', 'motor']);
    assert.deepEqual(await row('PA080S').then((r) => [r.group_slug, r.price, r.brand]), ['ilaclama', 6100, 'Palmera']);
    assert.deepEqual(await row('WP50').then((r) => [r.group_slug, r.subgroup, r.price, r.brand, r.name]), ['guc-urunleri', 'su-motoru', 6551.94, 'GM Power', "GM Power WP50 Benzinli Su Pompası 2''"]);
    assert.deepEqual(await row('GM3DEYAP').then((r) => [r.in_stock, r.price]), [false, 48800], 'stokta olmayan ürün stok dışı eklenir');
    assert.equal(st.sacar.matchCount, 1, 'Saçar\'a geçen iki ürün artık kendi ürünümüz; yalnız batiteknoloji eşleşmesi kaldı');
    assert.deepEqual(st.sacar.spare.map((x) => x.code).sort(), ['SM-01121', 'STN-10SE-002'], 'eklenmeyen yedek parçalar (kod + başlık) özette');
    assert.equal(st.sacar.spare.find((x) => x.code === 'SM-01121').title, 'GoldMoto Soket - 4 Pinli - 14 x 17mm SM-01121');
    assert.ok(l1.some((l) => /yedek parça olduğu için eklenmeyen 2 \(.*SM-01121 GoldMoto Soket/.test(l)), 'günlükte de listelenir');
    assert.deepEqual(st.sacarMatched, {});
    // Kapak fotoğrafı inene kadar Saçar ürünleri feed'e / ana sayfaya girmez (ürün sayfası açık).
    const inFeed = async () => (await many(`SELECT sku FROM products WHERE source = 'sacar' AND ${MF.FEED_WHERE} ORDER BY sku`)).map((r) => r.sku);
    assert.deepEqual(await inFeed(), []);
    const { productBySlug } = await import('../lib/catalog.js');
    assert.ok(await productBySlug(dle.slug), 'ürün sayfası açık');
    const imgs = await one(`SELECT count(*)::int AS n, count(*) FILTER (WHERE fetched_at IS NOT NULL)::int AS f FROM image_cache WHERE url LIKE '${B}/%'`);
    assert.ok(imgs.n >= 5 && imgs.f === 0, 'fotoğraflar kayıtlı ama indirilmedi');
    const { warmImages } = await import('../lib/image-cache.js');
    await warmImages({ delayMs: 0 });
    assert.equal(fetched.filter((u) => u.includes('/myassets/')).length, 0, 'toplu ön indirme yok');
    // İşçi yeni ürünlerin yalnız kapak fotoğraflarını kapıdan geçirerek indirir; sonra ürünler feed'e girer.
    const { prefetchThumbs } = await import('../lib/sync/sacar-store.js');
    let gates = 0;
    const pt = await prefetchThumbs({ gate: async () => gates++ });
    assert.deepEqual([pt.ok, pt.failed, gates], [6, 0, 6], 'altı yeni ürün, altı kapak fotoğrafı, her biri kapıdan');
    assert.equal(fetched.filter((u) => u.includes('/myassets/')).length, 6, 'yalnız kapak fotoğrafları indi');
    assert.deepEqual(await inFeed(), ['DLE170M', 'GM3DEYAP', 'PA080S', 'STN-20RE', 'WB30XT', 'WP50'], "Atalar'dan geçen ürünlerin (Saçar dışı) fotoğrafı yok: feed'e zaten girmez (fotoğrafsız)");
    assert.equal((await prefetchThumbs({ gate: async () => gates++ })).ok, 0, 'inmiş fotoğraf yeniden indirilmez');
    // Atalar listesine sonradan Saçar'da olan bir ürün (başka yazımla) gelirse yeni kayıt açılmaz.
    atFeed = atFeed.replace('</urunler>', `${urun('ATALARDLE170M', 'DLE170M Havacılık Motoru', '50.000,00', 3)}${urun('HondaWB30-atalar', 'GoldMoto Honda WB30 Benzinli Su Pompası 3 Parmak', '20.000,00', 5)}</urunler>`);
    const ld = [];
    await syncAll((m) => ld.push(m));
    assert.equal(await row('ATALARDLE170M'), undefined);
    assert.deepEqual(await one('SELECT source, pending, in_stock FROM products WHERE id = $1', [oldWb30]).then((r) => [r.source, r.pending, r.in_stock]), ['replaced', true, false], 'Atalar kaldırılan ürünü yeniden açmaz / yazmaz');
    const { applyRemovedProducts } = await import('../lib/removed.js');
    await query('UPDATE products SET pending = false WHERE id = $1', [oldWb30]);
    await applyRemovedProducts();
    assert.equal((await one('SELECT pending FROM products WHERE id = $1', [oldWb30])).pending, true, 'her turun sonunda yeniden gizlenir');
    assert.ok(ld.some((l) => /Saçar'da zaten bulunan 4 ürün yeniden eklenmedi/.test(l)), 'eski Atalar kodları (2) ve Saçar koduyla aynı yeni kod (1) eklenmez: ' + ld.join('\n'));
    assert.equal(await row('WB20-atalar'), undefined, 'Atalar eski kodla yeniden eklemedi');
    assert.equal((await one('SELECT price::float AS p FROM products WHERE sku = $1', ['WB20'])).p, 21960, 'Atalar eski koda yazamaz');
    // 3. tarama: fiyatlar değişir, DLE170M listeden kalkar, yeni ürün sayfası yok; 0 fiyat stok dışı.
    site = fakeSacar({ nets: { ...NET, GM200F20: '5.500,00 TL', 'STN-20RE': '0,00 TL' }, site: { ...SITE, 'model-ucaklar': [['STN-10SE-002', 'STN-20RE']] } });
    const s2 = await scan();
    assert.equal(s2.status, 'done');
    assert.equal(s2.details.want, 0);
    const l2 = [];
    await syncAll((m) => l2.push(m));
    assert.ok(l2.some((l) => /^at: 4 ürün işlendi/.test(l)));
    // Her turda güvenli: takma adlar ve yönlendirme çoğalmaz, ürün yeniden geçirilmez.
    assert.equal((await one('SELECT count(*)::int AS n FROM sku_aliases')).n, 3);
    assert.equal((await one("SELECT count(*)::int AS n FROM slug_redirects WHERE old_slug LIKE 't-%'")).n, 1);
    assert.ok(!l2.some((l) => /Saçar'a geçen|yerine Saçar ürünü eklenip kaldırılan/.test(l)), l2.join('\n'));
    assert.equal((await row('GM200F20')).price, 6710, '5.500 × 1,22; Atalar yazamadı');
    assert.equal((await row('DLE170M')).in_stock, false, 'listeden kalkan ürün stok dışı (silinmez)');
    assert.deepEqual(await row('STN-20RE').then((r) => [r.price, r.in_stock]), [12049.38, false], '0,00 TL → fiyat yazılmaz, stok dışı');
    // 4. giriş düşen tarama geçersiz: son geçerli tarama kullanılmaya devam eder, fiyatlar değişmez.
    site = fakeSacar({ nets: { ...NET, GM200F20: '1,00 TL' }, dropSession: true });
    const s3 = await scan();
    assert.equal(s3.status, 'invalid');
    await syncAll(() => {});
    assert.equal((await row('GM200F20')).price, 6710);
    // Ürün sayfası turu sürdürülebilir (bekleyen yoksa iş yok).
    assert.equal((await resumeDetails({ gate: async () => {} })).want, 0);
    // Kapalı (giriş bilgisi yok): dokunulmaz.
    delete process.env.SACAR_SIFRE;
    const l4 = [];
    await syncAll((m) => l4.push(m));
    assert.ok(l4.some((l) => /saçar: kapalı/.test(l)));
    assert.equal((await scan()).skipped !== undefined, true);
    // Web isteği (getImage): kapı alınır, ilk istek 302 ile aynı siteye yönlenir; yönlendirme adımı için kapı doluysa BEKLEMEZ, hemen
    // döner (404), fotoğraf başarısız sayılmaz ve arka plan kuyruğuna girer; kuyruk kapıyı bekleyerek indirir.
    const IC = await import('../lib/image-cache.js');
    const src = `${B}/idea/bu/62/myassets/products/1/yonlenen.png`;
    await IC.registerImages([src]);
    const id = IC.imageId(src);
    const hits = [];
    IC.setImageFetch(async (u) => {
      hits.push(String(u));
      if (String(u) === src) return new Response(null, { status: 302, headers: { location: `${B}/idea/bu/62/myassets/products/1/hedef.png` } });
      return new Response(Buffer.from('89504e470d0a1a0a', 'hex'), { status: 200, headers: { 'content-type': 'image/png' } });
    });
    await query('DELETE FROM source_gates');
    const t0 = Date.now();
    const got = await IC.getImage(id);
    assert.equal(got, null);
    assert.ok(Date.now() - t0 < 3000, `beklemeden döndü (${Date.now() - t0} ms)`);
    assert.deepEqual(hits, [src], 'yönlendirme adımı istenmedi (kapı dolu)');
    assert.deepEqual(IC.gatedQueueIds(), [id], 'kuyruğa girdi');
    assert.equal((await one('SELECT fail FROM image_cache WHERE id = $1', [id])).fail, 0, 'başarısız sayılmadı');
    // Kuyruk: kapı boşalınca indirir (bu kez yönlendirmesiz yanıt; bekleyen kapıyla).
    IC.setImageFetch(async () => new Response(Buffer.from('89504e470d0a1a0a', 'hex'), { status: 200, headers: { 'content-type': 'image/png' } }));
    await query("UPDATE source_gates SET last_at = 'epoch'");
    for (let i = 0; i < 100 && IC.gatedQueueIds().length + (await one('SELECT count(*)::int AS n FROM image_cache WHERE id = $1 AND fetched_at IS NULL', [id])).n > 0; i++) await new Promise((r) => setTimeout(r, 100));
    assert.ok((await one('SELECT fetched_at FROM image_cache WHERE id = $1', [id])).fetched_at, 'kuyruk indirdi');
    IC.setImageFetch(null);
  } finally {
    globalThis.fetch = realFetch;
    await query(`DELETE FROM products WHERE ${TEST}`).catch(() => {});
    for (const t of ['sacar_items', 'sacar_details', 'sacar_scans']) await query(`DELETE FROM ${t}`).catch(() => {});
    await query(`DELETE FROM image_cache WHERE url LIKE '${B}/%'`).catch(() => {});
    await query("DELETE FROM slug_redirects WHERE old_slug LIKE 't-%'").catch(() => {});
    await query("DELETE FROM users WHERE email_bidx = 'sacar-test'").catch(() => {});
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await pool().end();
  }
});
