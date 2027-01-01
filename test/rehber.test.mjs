import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const G = await import('../lib/guides.js');
const S = await import('../lib/seo.js');
const { SUBGROUPS, hasTwinName } = await import('../lib/sync/subgroups.js');
const { isMarineGroup } = await import('../lib/sync/marintek-cats.js');
const groups = (await import('../lib/sync/groups.js')).default;
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const label = Object.fromEntries(groups.map((g) => [g.slug, g.name]));

const sample = (over = {}) => ({
  slug: 'ornek-rehber', title: 'Örnek rehber', seoTitle: 'Örnek rehber', description: 'x'.repeat(130), topic: 'Örnek', published: '2026-12-01', updated: '2026-12-02',
  answer: 'Kısa cevap.', sections: [{ h2: 'Şarj süresi', html: '<p>Bkz. <a href="/kategori/bilgisayar/dizustu">dizüstü</a></p>' }, { h2: 'Şarj süresi', html: '<table><thead><tr><th>A</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>' }],
  faq: [{ q: 'Soru?', a: 'Cevap.' }], related: [{ group: 'bilgisayar', sub: 'dizustu', label: 'Dizüstü' }], ...over,
});

test('rehber dosyaları: data/guides altındaki her dosya kusursuz', () => {
  const { issues } = G.loadGuides(fileURLToPath(new URL('../data/guides', import.meta.url)));
  assert.deepEqual(issues, []);
});

test('rehber: bozuk dosya atlanır, diğerleri açılır; klasör yoksa boş liste', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rehber-'));
  try {
    writeFileSync(join(dir, 'ornek-rehber.json'), JSON.stringify(sample()));
    writeFileSync(join(dir, 'bozuk.json'), '{ "slug": ');
    writeFileSync(join(dir, 'baska-ad.json'), JSON.stringify(sample()));
    writeFileSync(join(dir, 'bos.json'), 'null');
    const { guides, issues } = G.loadGuides(dir);
    assert.deepEqual(guides.map((g) => g.slug), ['ornek-rehber']);
    assert.deepEqual(issues.map((i) => i.file), ['baska-ad.json', 'bos.json', 'bozuk.json']);
    assert.deepEqual(guides[0].sections.map((s) => s.id), ['sarj-suresi', 'sarj-suresi-2']);
    assert.match(guides[0].sections[1].html, /^<div class="pk-guide-table"[^>]*><table><thead><tr><th scope="col">/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  assert.deepEqual(G.loadGuides('/yok/boyle/klasor'), { guides: [], issues: [] });
});

test('rehber: denetim hataları ve uyarıları', () => {
  assert.deepEqual(G.checkGuide(sample()), { errors: [], warnings: [] });
  for (const over of [{ answer: '' }, { sections: [] }, { sections: [null] }, { faq: null }, { published: '2026-02-30' }, { slug: '../x' }, { related: [{ group: 'bilgisayar' }] }, { sources: 'x' }]) {
    assert.ok(G.checkGuide(sample(over)).errors.length, JSON.stringify(over));
  }
  const html = (h) => ({ sections: [{ h2: 'A', html: h }] });
  for (const over of [{ seoTitle: 'x'.repeat(49) }, { description: 'kısa' }, { updated: '2026-11-01' }, { related: [{ group: 'yok', label: 'Y' }] }, { related: [{ group: 'bilgisayar', sub: 'yok', label: 'Y' }] }, { answer: '<b>x</b>' }, { sources: [{ title: 'x', url: 'javascript:alert(1)' }] },
    html('<script>x</script>'), html('<p class="x">a</p>'), html('<a href="https://x.com">x</a>'), html('<a href="//x.com">x</a>'), html('<a href="/kategori/yok">x</a>')]) {
    const r = G.checkGuide(sample(over));
    assert.deepEqual(r.errors, [], JSON.stringify(over));
    assert.ok(r.warnings.length, JSON.stringify(over));
  }
});

test('rehber: 2027’den sonra yayınlanan rehberde 40–60 kelimelik kısa cevap ve en az bir kaynak', () => {
  for (const g of G.loadGuides(new URL('../data/guides', import.meta.url).pathname).guides.filter((x) => x.published > '2027-01-01')) {
    const words = g.answer.trim().split(/\s+/).length;
    assert.ok(words >= 40 && words <= 60, `${g.slug}: kısa cevap ${words} kelime`);
    assert.ok(g.sources.length >= 1, `${g.slug}: kaynak yok`);
  }
});

test('rehber: HTML temizliği', () => {
  assert.equal(G.guideHtml('<p onclick="x()">a<script>alert(1)</script><img src=x onerror=y> <em>b</em></p>'), '<p>a <em>b</em></p>'.replace(/<\/?em>/g, ''));
  for (const href of ['https://x.com', '//x.com', '/\\x.com', 'javascript:alert(1)']) assert.equal(G.guideHtml(`<a href="${href}">x</a>`), '<a>x</a>', href);
  assert.equal(G.guideHtml('<a href="/rehber" target="_blank">x</a>'), '<a href="/rehber">x</a>');
});

test('rehber: gelecek tarihli rehber görünmez; kategori eşlemesi ve yapılandırılmış veri', () => {
  const a = { slug: 'a', published: '2026-12-01', related: [{ group: 'bilgisayar', sub: 'dizustu' }] };
  const b = { slug: 'b', published: '2027-01-05', related: [{ group: 'bilgisayar', sub: null }] };
  assert.deepEqual(G.publishedOnly([a, b], '2027-01-04').map((g) => g.slug), ['a']);
  assert.deepEqual(G.publishedOnly([a, b], '2027-01-05').map((g) => g.slug), ['a', 'b']);
  const f = (...x) => G.guidesFor([a, b], ...x).map((g) => g.slug);
  assert.deepEqual(f('bilgisayar', 'dizustu'), ['a', 'b']);
  assert.deepEqual(f('bilgisayar', 'tablet'), ['b'], 'başka alt kategorinin rehberi gösterilmez');
  assert.deepEqual(f('bilgisayar'), ['b', 'a']);
  assert.deepEqual(f('tarim'), []);
  const base = 'https://pesinkaca.com';
  const [art, crumb] = G.guideLd(base, sample(), S.organizationLd({ title: 'X Ltd.' }, base));
  assert.equal(art['@type'], 'Article');
  assert.equal(art.headline, 'Örnek rehber');
  assert.equal(art.dateModified, '2026-12-02');
  assert.equal(art.mainEntityOfPage['@id'], `${base}/rehber/ornek-rehber`);
  assert.deepEqual([art.author.legalName, art.publisher.legalName, art.author['@context']], ['X Ltd.', 'X Ltd.', undefined]);
  assert.equal(crumb.itemListElement.length, 3);
  assert.doesNotMatch(read('app/rehber/[slug]/page.js') + read('lib/guides.js'), /FAQPage|'use client'/);
  assert.match(read('app/sitemap.js'), /\/rehber\/\$\{g\.slug\}/);
  assert.match(read('app/layout.js'), /hasGuides && <li><a href="\/rehber">Rehberler<\/a><\/li>/);
});

const subsAll = Object.entries(SUBGROUPS).flatMap(([g, list]) => [...list, { slug: 'diger', name: 'Diğer' }].map((s) => ({ g, slug: s.slug, name: s.name, group: label[g] })));

test('alt kategori başlığı: 65 karakter ve benzersiz', () => {
  assert.equal(S.subCategoryTitle('Halat', 'Yelken'), 'Halat fiyatları · Yelken');
  assert.equal(S.subCategoryTitle('Dizüstü bilgisayar ve aksesuar', 'Bilgisayar ve Bileşenler'), 'Dizüstü bilgisayar ve aksesuar fiyatları');
  const seen = new Map(groups.map((g) => [`${g.name} fiyatları | pesinkaca.com`.toLocaleLowerCase('tr-TR'), g.slug]));
  for (const s of subsAll) {
    const t = S.subCategoryTitle(s.name, s.group, { twin: hasTwinName(s.g, s.slug) });
    const full = typeof t === 'string' ? t + S.TITLE_SUFFIX : t.absolute;
    assert.ok(full.length <= 65, `${full.length}: ${full}`);
    const key = full.toLocaleLowerCase('tr-TR');
    assert.ok(!seen.has(key), `aynı başlık: ${full}`);
    seen.set(key, s.slug);
  }
});

test('alt kategori meta açıklaması: 90–155 karakter, farklı, doğru', () => {
  const D = S.subCategoryDescription;
  const stats = { stock: 14, quote: 0, min: 244.1, brands: ['Attwood', 'Osculati', 'Lalizas'], brandCount: 5 };
  assert.equal(D({ name: 'Halat', group: 'Yelken', marine: true, stats }), "Halat (Yelken, tekne malzemeleri): stokta 14 ürün, 245 TL'den başlayan KDV dahil peşin fiyatlar. Öne çıkan markalar: Attwood, Osculati ve Lalizas.");
  assert.match(D({ name: 'A', group: 'B', stats: { stock: 1, min: 1250, brands: ['X'], brandCount: 1 } }), /stokta 1 ürün, KDV dahil peşin fiyatı 1\.250 TL\. Marka: X\./);
  assert.match(D({ name: 'A', group: 'B', stats: { stock: 3, quote: 3, min: null, brands: [], brandCount: 0 } }), /satışta 3 ürün, KDV dahil güncel peşin fiyatlar\./);
  assert.doesNotMatch(D({ name: 'A', group: 'B' }), /stokta \d|satışta|Marka|TL'den/);
  const variants = [null, stats, { stock: 1, min: 5 }, { stock: 1234, min: 123456, brands: ['Uzun Marka Adı Deneme A', 'Uzun Marka Adı Deneme B', 'Uzun Marka Adı Deneme C'], brandCount: 9 }, { stock: 2, min: 10, brands: ['Vetus'], brandCount: 1 }];
  for (const st of variants) {
    for (const page of [1, 2]) {
      const seen = new Set();
      for (const s of subsAll) {
        const d = D({ name: s.name, group: s.group, marine: isMarineGroup(s.g), stats: st, page });
        assert.ok(d.length >= 90 && d.length <= 155, `${d.length}: ${d}`);
        assert.doesNotMatch(d, /undefined|null|NaN/);
        if (page === 2) assert.match(d, /Sayfa 2\./);
        assert.ok(!seen.has(d), d);
        seen.add(d);
      }
    }
  }
});

test('yasal sayfaların kendi meta açıklaması var', () => {
  const own = ['app/on-bilgilendirme/page.js', 'app/mesafeli-satis-sozlesmesi/page.js'].map((f) => read(f).match(/description: '([^']+)'/)?.[1]);
  for (const d of own) assert.ok(d.length >= 90 && d.length <= 155, String(d.length));
  assert.notEqual(own[0], own[1]);
});
