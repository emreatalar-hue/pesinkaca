// Ürün sayfası güven öğeleri, kargoya veriliş tarihi, vitrin başlığı, marka/SEO ve mobil ilk ekran (w-urun).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('garanti satırı: Kadıoğlu/Kadmec/Nutmec ve KBK üretici, diğerleri resmi dağıtıcı', async () => {
  const { isMakerWarranty, warrantyLine } = await import('../lib/warranty.js');
  assert.equal(isMakerWarranty({ source: 'kadmec', brand: null }), true);
  assert.equal(isMakerWarranty({ source: 'kbk', brand: 'KBK' }), true);
  assert.equal(isMakerWarranty({ source: 'atalar', brand: 'KADIOĞLU' }), true);
  assert.equal(isMakerWarranty({ source: 'bati', brand: 'Nutmec' }), true);
  assert.equal(isMakerWarranty({ source: 'su', brand: 'Kadmec Makina' }), true);
  assert.equal(isMakerWarranty({ source: 'su', brand: 'Sublue' }), false);
  assert.equal(isMakerWarranty({ source: 'bati', brand: '' }), false);
  assert.equal(isMakerWarranty(null), false);
  assert.deepEqual(warrantyLine({ source: 'kbk' }), { strong: 'Üretici', rest: 'garantili ürünler.' });
  assert.deepEqual(warrantyLine({ source: 'bati', brand: 'HP' }), { strong: 'Resmi dağıtıcı', rest: 'garantili ürünler.' });
  assert.deepEqual(warrantyLine({ source: 'marintek', brand: 'Hella Marine' }), { strong: 'Türkiye distribütörü', rest: 'garantili ürünler.' });
  assert.deepEqual(warrantyLine({ source: 'marintek', brand: 'X-Cape' }), { strong: 'Türkiye distribütörü', rest: 'garantili ürünler.' }, 'X-Cape (marintek) dahil');
  assert.deepEqual(warrantyLine({ source: 'su', brand: 'X-Cape' }), { strong: 'Türkiye distribütörü', rest: 'garantili ürünler.' }, 'X-Cape her kaynakta');
  assert.deepEqual(warrantyLine({ source: 'su', brand: 'Sublue' }), { strong: 'Resmi dağıtıcı', rest: 'garantili ürünler.' });
  const page = read('app/urun/[slug]/page.js');
  assert.match(page, /<strong>\{warranty\.strong\}<\/strong> \{warranty\.rest\}/);
  assert.doesNotMatch(page, /<strong>Resmi dağıtıcı<\/strong>/, 'metin tek yerden (lib/warranty.js)');
  assert.match(read('CLAUDE.md'), /Üretici garantili ürünler/);
});

test('çok satanlar: gerçek satış yetmeyip tamamlanırsa başlık "Öne çıkanlar"', async () => {
  const { bestsellerTitle, topRailsFor, RAIL_MIN, pickRails, bestsellerPool, CATEGORY_RAILS } = await import('../lib/rails.js');
  assert.equal(bestsellerTitle(RAIL_MIN), 'Çok satanlar');
  assert.equal(bestsellerTitle(RAIL_MIN + 5), 'Çok satanlar');
  assert.equal(bestsellerTitle(RAIL_MIN - 1), 'Öne çıkanlar');
  assert.equal(bestsellerTitle(0), 'Öne çıkanlar');
  const P = (id) => ({ id });
  const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => P(a + i));
  const railTitle = (sold, popular) => pickRails([...topRailsFor(sold.length), ...CATEGORY_RAILS], { 'cok-satan': bestsellerPool(sold, popular) }).find((r) => r.key === 'cok-satan')?.title;
  assert.equal(railTitle(range(1, RAIL_MIN), range(50, 60)), 'Çok satanlar');
  assert.equal(railTitle([P(1)], range(50, 60)), 'Öne çıkanlar');
  assert.equal(railTitle([], range(50, 60)), 'Öne çıkanlar');
  assert.equal(topRailsFor(0).find((d) => d.key === 'yeni').title, 'Yeni eklenenler', 'diğer vitrin değişmez');
  assert.match(read('lib/catalog.js'), /pickRails\(\[\.\.\.topRailsFor\(sold\.length\), \.\.\.CATEGORY_RAILS\], pools\)/);
});

test('kargoya veriliş tarihi: 3 iş günü, hafta sonu ve resmi tatiller atlanır (Europe/Istanbul)', async () => {
  const { shipByDate, shipDateText, shipBySentence, isBusinessDay, istanbulDay } = await import('../lib/ship-date.js');
  const at = (s) => new Date(s);
  const day = (s, n = 3) => { const d = shipByDate(at(s), n); return d && d.toISOString().slice(0, 10); };
  // Çarşamba → Perşembe, Cuma, Pazartesi
  assert.equal(day('2026-12-16T10:00:00+03:00'), '2026-12-21');
  assert.equal(shipDateText(shipByDate(at('2026-12-16T10:00:00+03:00'), 3)), '21 Aralık, Pazartesi');
  // Cumartesi → Pazartesi, Salı, Çarşamba
  assert.equal(day('2026-12-19T12:00:00+03:00'), '2026-12-23');
  // İstanbul saatiyle gün dönümü: UTC 21:30 = İstanbul 00:30 (ertesi gün)
  assert.equal(istanbulDay(at('2026-12-17T21:30:00Z')).toISOString().slice(0, 10), '2026-12-18');
  assert.equal(day('2026-12-17T21:30:00Z'), '2026-12-23'); // Cuma → Pzt, Salı, Çarşamba
  // Yılbaşı: 30 Aralık Çarşamba → 31 Per, (1 Ocak tatil), 4 Pzt, 5 Salı
  assert.equal(day('2026-12-30T09:00:00+03:00'), '2027-01-05');
  // 2027 Ramazan Bayramı: 8 Mart arife (yarım gün) ve 9–11 Mart atlanır. 5 Mart Cuma → 12 Cuma, 15 Pzt, 16 Salı
  assert.equal(day('2027-03-05T09:00:00+03:00'), '2027-03-16');
  // 2027 Kurban Bayramı 16–19 Mayıs (15 Mayıs arife, Cumartesi). 14 Mayıs Cuma → 20 Per, 21 Cuma, 24 Pzt
  assert.equal(day('2027-05-14T09:00:00+03:00'), '2027-05-24');
  // 2027 sabit tatiller: 23 Nisan Cuma, 1 Mayıs Cumartesi, 19 Mayıs; 15 Temmuz Per; 28 Ekim yarım + 29 Ekim
  assert.equal(isBusinessDay(new Date(Date.UTC(2027, 3, 23))), false);
  assert.equal(isBusinessDay(new Date(Date.UTC(2027, 6, 15))), false);
  assert.equal(isBusinessDay(new Date(Date.UTC(2027, 9, 28))), false);
  assert.equal(isBusinessDay(new Date(Date.UTC(2027, 9, 29))), false);
  assert.equal(isBusinessDay(new Date(Date.UTC(2027, 9, 27))), true);
  // 2026 bayramları
  assert.equal(isBusinessDay(new Date(Date.UTC(2026, 4, 27))), false);
  assert.equal(isBusinessDay(new Date(Date.UTC(2026, 2, 19))), false);
  // Tatil tablosunda olmayan yıla taşan tarih vaat edilmez
  assert.equal(shipByDate(at('2027-12-29T09:00:00+03:00'), 3), null);
  assert.equal(shipBySentence(at('2027-12-29T09:00:00+03:00'), 3), null);
  assert.deepEqual(shipBySentence(at('2026-12-16T10:00:00+03:00'), 3), { lead: 'Bugün havale ederseniz en geç', date: '21 Aralık, Pazartesi', tail: 'kargoda.' });
  // Ürün sayfası: yalnız stoktaki, fiyatlı ürünlerde; teslim tarihi vaat edilmez.
  const page = read('app/urun/[slug]/page.js');
  assert.match(page, /const shipBy = p\.in_stock && priced \? shipBySentence\(\) : null;/);
  assert.doesNotMatch(read('lib/ship-date.js'), /teslim edilir|kapınızda/);
});

test('güvenli havale kutusu: ortak bileşen, unvan seller-config/sellerInfo\'dan, üç sayfada', () => {
  const c = read('components/SafePay.js');
  assert.match(c, /import \{ SELLER \} from '@\/lib\/seller-config\.js';/);
  assert.doesNotMatch(c, /Zentra|TR\d{2}/, 'unvan / IBAN sabit yazılmaz');
  assert.match(c, /adına kayıtlı şirket hesaplarımıza/);
  assert.match(c, /farklı bir IBAN iletmeyiz/);
  assert.match(c, /telHref\(t\.phone\)/);
  assert.doesNotMatch(c, /'use client'|useState|useEffect/, 'durumsuz, sunucu ve istemcide kullanılır');
  assert.match(read('app/urun/[slug]/page.js'), /<SafePay seller=\{seller\} compact \/>/);
  assert.match(read('components/Cart.js'), /<h2>Ödeme<\/h2>[\s\S]{0,400}<SafePay seller=\{seller \|\| undefined\} \/>/);
  assert.match(read('app/odeme/page.js'), /seller=\{\{ title: sellerInfo\(\)\.title, phone: sellerInfo\(\)\.phone \}\}/);
  assert.match(read('app/siparis/[no]/page.js'), /<BankAccounts accounts=\{banks\} \/>[\s\S]{0,200}<SafePay seller=\{sellerInfo\(\)\} \/>/);
});

test('marka adı ve ana sayfa SEO: tek biçim, uzunluk sınırları, WebSite + SearchAction', async () => {
  const { SITE_NAME, SITE_ALT_NAMES, HOME_TITLE, HOME_DESCRIPTION, websiteJsonLd } = await import('../lib/brand.js');
  assert.equal(SITE_NAME, 'peşin kaça?');
  assert.ok(HOME_TITLE.length <= 60, `başlık ${HOME_TITLE.length} karakter`);
  assert.ok(HOME_DESCRIPTION.length <= 155, `açıklama ${HOME_DESCRIPTION.length} karakter`);
  for (const w of ['Bilgisayar', 'Tarım', 'Enerji', 'Deniz']) assert.ok(HOME_TITLE.includes(w), w);
  for (const w of ['yazıcı', 'tarım', 'gıda işleme', 'enerji', 'deniz', 'KDV dahil peşin fiyat', 'havale/EFT']) assert.ok(HOME_DESCRIPTION.includes(w), w);
  assert.doesNotMatch(HOME_TITLE + HOME_DESCRIPTION, /200\.000 altı|kart/i);
  const ld = websiteJsonLd('https://pesinkaca.com/');
  assert.equal(ld['@type'], 'WebSite');
  assert.equal(ld.url, 'https://pesinkaca.com/');
  assert.deepEqual(ld.alternateName, ['Peşin Kaça', 'pesinkaca.com']);
  assert.deepEqual(SITE_ALT_NAMES, ['Peşin Kaça', 'pesinkaca.com']);
  assert.equal(ld.potentialAction.target.urlTemplate, 'https://pesinkaca.com/ara?q={search_term_string}');
  assert.equal(ld.potentialAction['query-input'], 'required name=search_term_string');
  const layout = read('app/layout.js');
  assert.doesNotMatch(layout, /peşinkaça\?'|'Peşin Kaça\?/, 'tutarsız marka yazımı kalmadı');
  assert.match(layout, /siteName: SITE_NAME/);
  assert.match(layout, /organizationLd\(seller, base\)/);
  assert.match(read('lib/seo.js'), /name: SITE_NAME,\n\s+alternateName: \[\.\.\.SITE_ALT_NAMES\]/);
  const home = read('app/page.js');
  assert.match(home, /title: \{ absolute: HOME_TITLE \}/);
  assert.match(home, /<script type="application\/ld\+json" nonce=\{nonce\} dangerouslySetInnerHTML=\{\{ __html: JSON\.stringify\(siteLd\)\.replace\(\/<\/g, '\\\\u003c'\) \}\} \/>/);
  assert.match(read('app/ara/page.js'), /q/);
});

test('mobil ilk ekran: kısa açılış, ince istatistik şeridi, kategori kısayolları; kategori yazısı JS\'siz "Devamını oku"', () => {
  const home = read('app/page.js');
  assert.match(home, /className="pk-hero-short"/);
  assert.match(home, /className="pk-hero-long"/);
  assert.match(home, /toDepartments\(menu\)\.flatMap\(\(d\) => d\.items\)/);
  assert.match(home, /className="pk-wrap pk-homecats" aria-label="Kategori kısayolları"/);
  assert.match(home, /href=\{`\/kategori\/\$\{c\.slug\}`\}/);
  const css = read('app/globals.css');
  const block = css.slice(css.indexOf('/* === w-urun:'), css.indexOf('/* === w-urun sonu === */'));
  assert.ok(block.length > 100, 'yorumlu CSS bloğu dosya sonunda');
  assert.match(block, /\.pk-hero-short,\.pk-homecats,\.pk-readmore-cb,\.pk-readmore-btn\{display:none\}/, 'masaüstünde gizli');
  const mobile = block.slice(block.indexOf('@media (max-width:760px){'));
  assert.match(mobile, /\.pk-homecats\{display:block/);
  assert.match(mobile, /\.pk-readmore-text\{max-height:3\.3em;overflow:hidden\}/);
  const cv = read('components/CategoryView.js');
  assert.match(cv, /<input type="checkbox" id=\{id\} className="pk-readmore-cb" \/>/);
  assert.match(cv, /Devamını oku/);
  assert.doesNotMatch(cv, /'use client'/);
  assert.match(cv, /dangerouslySetInnerHTML=\{\{ __html: nbspTL\(category\.description_html\) \}\}/, 'metin HTML\'de tam (tutarlarda bölünmez boşluk)');
});
