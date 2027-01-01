// Başlık sırası, og:url, konum yolu, kısa açıklamalı ürünün meta açıklaması ve tarayıcı sayımı.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const S = await import('../lib/seo.js');
const { productMetaDescription } = await import('../lib/meta.js');
const C = await import('../lib/crawlers.js');

test('başlık sırası: h1’den önceki menüde başlık etiketi yok; kategori, arama ve favorilerde ürün adı h2', () => {
  assert.doesNotMatch(read('components/MobileMenu.js') + read('components/DeptMenu.js') + read('app/layout.js') + read('components/SearchBox.js'), /<h[1-6]/);
  for (const f of ['components/CategoryView.js', 'app/ara/page.js', 'components/FavoritesView.js']) assert.match(read(f), /heading="h2"/, f);
  assert.match(read('components/Vitrin.js'), /heading: Heading = 'h3'/);
});

const INFO = ['hakkimizda', 'iletisim', 'kvkk', 'cerez-politikasi', 'iade-ve-cayma', 'on-bilgilendirme', 'mesafeli-satis-sozlesmesi'];
test('bilgi sayfaları: og:url, görünür konum yolu ve BreadcrumbList; meta açıklama ≤155', () => {
  for (const p of INFO) {
    const src = read(`app/${p}/page.js`);
    assert.ok(src.includes(`openGraph: pageOpenGraph('/${p}')`), p);
    const name = src.match(new RegExp(`<InfoCrumbs name="([^"]+)" path="/${p}" />\\s*<h1>`))?.[1];
    assert.ok(name && src.includes(`title: '${name}'`), `${p}: yol adı sayfa adıyla aynı`);
    const d = src.match(/description: '((?:[^'\\]|\\.)+)'/)[1].replace(/\\'/g, "'");
    assert.ok(d.length >= 70 && d.length <= 155, `${p}: ${d.length}`);
  }
  for (const p of ['app/kategori/[slug]/page.js', 'app/kategori/[slug]/[alt]/page.js']) {
    const src = read(p);
    assert.equal(src.match(/alternates: \{ canonical/g).length, src.match(/openGraph: pageOpenGraph\(/g).length, p);
  }
  const og = S.pageOpenGraph('/x');
  assert.equal(og.url, '/x');
  assert.equal(og.images.length, 1, 'paylaşım görseli düşmez');
  assert.deepEqual(S.infoCrumbLd('https://pesinkaca.com', 'İletişim', '/iletisim').itemListElement, [
    { '@type': 'ListItem', position: 1, name: 'Ana sayfa', item: 'https://pesinkaca.com/' },
    { '@type': 'ListItem', position: 2, name: 'İletişim', item: 'https://pesinkaca.com/iletisim' },
  ]);
});

test('kısa açıklamalı ürün: meta açıklama ürün bilgileriyle 90–155 karakter', () => {
  const facts = { category: 'Duş ve musluk', code: '1535891' };
  const p = { name: 'Nuova Rade duş yuvası, kapaklı', brand: 'Nuova Rade', price: '245.50', description_html: '<p>Nuova Rade duş yuvası, kapaklı.</p>' };
  assert.equal(productMetaDescription(p, undefined, facts), 'Nuova Rade duş yuvası, kapaklı. Marka: Nuova Rade. Kod: 1535891. Kategori: Duş ve musluk. KDV dahil peşin fiyatı 245,50 TL.');
  for (const over of [{}, { name: 'Halat' }, { name: 'Halat', brand: '' }, { description_html: '<p>Siyah, plastik.</p>' }, { description_html: '' }, { name: 'Uzun ürün adı '.repeat(6) }, { name: 'x'.repeat(300) }, { brand: 'B'.repeat(60) }]) {
    const d = productMetaDescription({ ...p, ...over }, undefined, facts);
    assert.ok(d.length <= 155, `${d.length}: ${d}`);
    if (!/[xX]{20}/.test(d)) assert.ok(d.length >= 90 && d.includes('245,50 TL'), `${d.length}: ${d}`);
    assert.doesNotMatch(d, /\.\.|undefined|null/, d);
  }
  const quote = productMetaDescription({ ...p, price: 0, quote_only: true }, undefined, facts);
  assert.match(quote, /Fiyat için teklif alın\./);
  assert.doesNotMatch(quote, /\d TL|havale/);
  assert.doesNotMatch(productMetaDescription({ ...p, price: 0 }, undefined, facts), /TL|teklif/);
  // Yeterince uzun açıklama değişmez.
  const long = 'Kompakt gövdesi ve yüksek torku sayesinde ahşap, metal ve plastik yüzeylerde rahatça çalışır.';
  assert.equal(productMetaDescription({ ...p, description_html: `<p>${long}</p>` }, undefined, facts), long);
});

test('tarayıcı sayımı: ad, sayfa türü, yalnız sayı', () => {
  const ua = {
    Googlebot: 'Mozilla/5.0 (Linux; Android 6.0.1) AppleWebKit/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    Bingbot: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
    'OAI-SearchBot': 'Mozilla/5.0 (compatible; OAI-SearchBot/1.3; +https://openai.com/searchbot)',
    'ChatGPT-User': 'Mozilla/5.0 AppleWebKit/537.36 (compatible; ChatGPT-User/1.0; +https://openai.com/bot)',
    GPTBot: 'Mozilla/5.0 (compatible; GPTBot/1.3; +https://openai.com/gptbot)',
    PerplexityBot: 'Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)',
    ClaudeBot: 'Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)',
    Applebot: 'Mozilla/5.0 (Macintosh) Version/17.4 Safari/605.1.15 (Applebot/0.1; +http://www.apple.com/go/applebot)',
    YandexBot: 'Mozilla/5.0 (compatible; YandexBot/3.0; +http://yandex.com/bots)',
  };
  assert.deepEqual(Object.keys(ua), [...C.CRAWLERS]);
  for (const [name, s] of Object.entries(ua)) assert.equal(C.crawlerName(s), name);
  for (const s of ['', null, 'Mozilla/5.0 Chrome/130 Safari/537.36', 'Other/1.0 (like Googlebot)']) assert.equal(C.crawlerName(s), '');
  const kinds = { '/': 'diger', '/urun/a-b': 'urun', '/kategori/tarim': 'kategori', '/kategori/tarim/x': 'kategori', '/rehber': 'rehber', '/rehber/a': 'rehber', '/kvkk': 'diger', '/robots.txt': 'diger', '/sitemap.xml': 'diger', '/img/v/240/x': '', '/logo.png': '', '/api/x': '', '/admin': '', '/_next/data/x': '' };
  for (const [p, k] of Object.entries(kinds)) assert.equal(C.pageKind(p), k, p);

  C.takeCrawls();
  const at = new Date('2026-12-31T22:30:00Z'); // İstanbul'da 1 Ocak
  C.countCrawl(ua.Googlebot, '/urun/a', 'GET', at);
  C.countCrawl(ua.Googlebot, '/urun/b', 'GET', at);
  C.countCrawl(ua.Googlebot, '/urun/b', 'POST', at);
  C.countCrawl('Mozilla/5.0 Chrome/130', '/urun/b', 'GET', at);
  const rows = C.takeCrawls();
  assert.deepEqual(rows, [{ day: '2027-01-01', bot: 'Googlebot', kind: 'urun', hits: 2 }]);
  assert.deepEqual(C.takeCrawls(), []);
  C.countCrawl(ua.Googlebot, '/urun/a', 'GET', at);
  C.returnCrawls([...rows, { day: '2026-09-01', bot: 'Bingbot', kind: 'urun', hits: 1 }], at);
  assert.deepEqual(C.takeCrawls(), [{ day: '2027-01-01', bot: 'Googlebot', kind: 'urun', hits: 3 }], 'yazılamayan sayı geri konur, eski gün atılır');
  assert.match(read('app/admin/tarayicilar/page.js'), /await requireAdminPage\(\)/);
  const table = read('db/schema.sql').match(/CREATE TABLE IF NOT EXISTS crawler_hits \(([\s\S]*?)\n\);/)[1];
  assert.doesNotMatch(table, /\bip\b|agent|path|url/i);
});
