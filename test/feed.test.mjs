import test from 'node:test';
import assert from 'node:assert/strict';

const F = await import('../lib/merchant-feed.js');
const CFG = { threshold: 1500, fee: 300 };
const BASE = 'https://pesinkaca.com';

const prod = (o = {}) => ({
  id: '00000000-0000-0000-0000-000000000001',
  sku: 'KD-100',
  slug: 'ceviz-soyma-makinesi-kd-100',
  name: 'Ceviz Soyma Makinesi &amp; Kazan',
  brand: 'Kadmec',
  group_slug: 'ceviz-soyma',
  subgroup: 'diger',
  description_html: '<p>Güçlü <strong>motor</strong>.</p><ul><li>220&nbsp;V</li><li>3&#8211;5 kW</li></ul>',
  short_html: '',
  images: ['/img/abc123', 'https://cdn.example.com/a.jpg', '/img/abc123'],
  thumb: '/img/abc123',
  price: '1499.5',
  in_stock: true,
  attrs: {},
  ...o,
});

test('feed: temel ürün alanları', () => {
  const it = F.feedItem(prod(), BASE, CFG);
  assert.equal(it.id, 'KD-100');
  assert.equal(it.title, 'Ceviz Soyma Makinesi & Kazan');
  assert.equal(it.link, 'https://pesinkaca.com/urun/ceviz-soyma-makinesi-kd-100');
  assert.equal(it.image, 'https://pesinkaca.com/img/abc123');
  assert.deepEqual(it.extraImages, ['https://cdn.example.com/a.jpg'], 'tekrar eden fotoğraf atılır');
  assert.equal(it.availability, 'in_stock');
  assert.equal(it.price, '1499.50 TRY');
  assert.equal(it.shipping, '300.00 TRY');
  assert.equal(it.brand, 'Kadmec');
  assert.equal(it.gtin, null);
  assert.equal(it.description, 'Güçlü motor.\n220 V\n3–5 kW');
  assert.equal(it.productType, 'Ceviz Soyma Makineleri');
});

test('feed: kargo lib/shipping.js kuralına uyar (eşik dahil ücretsiz)', () => {
  assert.equal(F.feedItem(prod({ price: 1500 }), BASE, CFG).shipping, '0.00 TRY');
  assert.equal(F.feedItem(prod({ price: 1499.99 }), BASE, CFG).shipping, '300.00 TRY');
  assert.equal(F.feedItem(prod({ price: 250000 }), BASE, CFG).shipping, '0.00 TRY');
  assert.equal(F.feedItem(prod({ price: 100 }), BASE, { threshold: 2000, fee: 0 }).shipping, '0.00 TRY');
  assert.equal(F.feedItem(prod({ price: 100 }), BASE, { threshold: 2000, fee: 150 }).shipping, '150.00 TRY');
});

test('feed: stokta olmayan ürün out_of_stock olarak girer', () => {
  assert.equal(F.feedItem(prod({ in_stock: false }), BASE, CFG).availability, 'out_of_stock');
});

test('feed: görünmeyen/eksik ürünler atlanır', () => {
  assert.equal(F.feedItem(prod({ price: 0 }), BASE, CFG), null);
  assert.equal(F.feedItem(prod({ price: null }), BASE, CFG), null);
  assert.equal(F.feedItem(prod({ pending: true }), BASE, CFG), null);
  assert.equal(F.feedItem(prod({ slug: '' }), BASE, CFG), null);
  assert.equal(F.feedItem(prod({ slug: 'Bad Slug' }), BASE, CFG), null);
  assert.equal(F.feedItem(prod({ images: [], thumb: null }), BASE, CFG), null);
  assert.equal(F.feedItem(prod({ images: ['javascript:alert(1)'], thumb: null }), BASE, CFG), null);
  assert.equal(F.feedItem(prod({ sku: 'X'.repeat(51) }), BASE, CFG), null);
  assert.equal(F.feedItem(prod({ name: '<b></b>' }), BASE, CFG), null);
  assert.ok(F.feedItem(prod({ images: [], thumb: '/img/t1' }), BASE, CFG), 'images boşsa thumb kullanılır');
});

test('feed: fotoğraflar mutlak, en çok 1 + 10', () => {
  assert.equal(F.absoluteImage('//cdn.x.com/a b.jpg', BASE), null);
  assert.equal(F.absoluteImage('//cdn.x.com/a.jpg', BASE), 'https://cdn.x.com/a.jpg');
  assert.equal(F.absoluteImage('img/rel.jpg', BASE), null);
  assert.equal(F.absoluteImage({ url: '/img/z' }, BASE), 'https://pesinkaca.com/img/z');
  const many = Array.from({ length: 20 }, (_, i) => `/img/p${i}`);
  const it = F.feedItem(prod({ images: many }), BASE, CFG);
  assert.equal(it.image, 'https://pesinkaca.com/img/p0');
  assert.equal(it.extraImages.length, 10);
  assert.equal(it.extraImages[9], 'https://pesinkaca.com/img/p10');
});

test('feed: başlık 150, açıklama 5000 karakteri aşmaz; açıklama yedekleri', () => {
  const long = Array.from({ length: 60 }, () => 'kelime').join(' ');
  const t = F.feedItem(prod({ name: long }), BASE, CFG).title;
  assert.ok(Array.from(t).length <= 150 && t.endsWith('…'));
  const d = F.feedItem(prod({ description_html: '<p>' + 'a '.repeat(4000) + '</p>' }), BASE, CFG).description;
  assert.ok(Array.from(d).length <= 5000);
  assert.equal(F.feedItem(prod({ description_html: '', short_html: '<p>Kısa &quot;metin&quot;</p>' }), BASE, CFG).description, 'Kısa "metin"');
  assert.equal(F.feedItem(prod({ description_html: '', short_html: '' }), BASE, CFG).description, 'Ceviz Soyma Makinesi & Kazan');
  assert.equal(F.htmlToText('<script>x()</script><style>.a{}</style>Metin<!-- yorum -->'), 'Metin');
  assert.equal(F.truncate('😀'.repeat(10), 5).length <= 10, true, 'vekil çiftleri bölünmez');
});

test('feed: XML kaçırma ve denetim karakterleri', () => {
  assert.equal(F.xmlEscape(`a&b<c>"d'`), 'a&amp;b&lt;c&gt;&quot;d&apos;');
  assert.equal(F.xmlEscape('x\u0000y\u0008z\u001F\u007F\u0085￾w'), 'xyzw');
  assert.equal(F.xmlEscape('ok\uD800bad'), 'okbad', 'eşlenmemiş vekil atılır');
  assert.equal(F.xmlEscape('tab\tnl\n😀ş'), 'tab\tnl\n😀ş');
  assert.equal(F.decodeEntities('&#x1F600;&#0;&#55296;&bilinmez;&Uuml;'), '😀&bilinmez;Ü');
});

test('feed: GTIN yalnız geçerli denetim basamağıyla', () => {
  assert.equal(F.validGtin('4006381333931'), '4006381333931');
  assert.equal(F.validGtin('4006381333932'), null);
  assert.equal(F.validGtin('96385074'), '96385074');
  assert.equal(F.validGtin('0000000000000'), null);
  assert.equal(F.findGtin({ Barkod: '4006381333931' }), '4006381333931');
  assert.equal(F.findGtin({ Renk: '4006381333931' }), null);
  assert.equal(F.findGtin([]), null);
  const it = F.feedItem(prod({ attrs: { EAN: ['x', '4006381333931'] } }), BASE, CFG);
  assert.equal(it.gtin, '4006381333931');
  assert.match(F.itemXml(it), /<g:gtin>4006381333931<\/g:gtin>/);
  assert.doesNotMatch(F.itemXml(it), /identifier_exists/);
});

test('feed: kategori yolu ve taban adres', () => {
  assert.equal(F.productType('ceviz-soyma', 'diger'), 'Ceviz Soyma Makineleri');
  assert.equal(F.productType('bilgisayar', 'tablet'), 'Bilgisayar > Tablet'.replace('Bilgisayar', F.productType('bilgisayar', 'diger')));
  assert.equal(F.productType('yok-boyle', 'x'), '');
  assert.equal(F.baseUrl(undefined), 'https://pesinkaca.com');
  assert.equal(F.baseUrl('https://test.example.com/'), 'https://test.example.com');
});

test('feed: tam belge yapısı', () => {
  const xml = F.buildFeed([prod({ name: 'A <b>&</b> "B"', brand: '' }), prod({ price: 0, sku: 'GIZLI' }), prod({ sku: 'KD-2', in_stock: false })], BASE, CFG);
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">'));
  assert.ok(xml.endsWith('</channel>\n</rss>\n'));
  assert.equal((xml.match(/<item>/g) || []).length, 2);
  assert.doesNotMatch(xml, /GIZLI/);
  assert.match(xml, /<g:title>A &amp; &quot;B&quot;<\/g:title>/);
  assert.match(xml, /<g:condition>new<\/g:condition>/);
  assert.match(xml, /<g:identifier_exists>no<\/g:identifier_exists>/);
  assert.match(xml, /<g:shipping><g:country>TR<\/g:country><g:service>Standart<\/g:service><g:price>300.00 TRY<\/g:price><\/g:shipping>/);
  assert.match(xml, /<g:availability>out_of_stock<\/g:availability>/);
  assert.equal((xml.match(/<g:brand>/g) || []).length, 1, 'boş marka yazılmaz');
  // Kaçırılmamış "&" ya da "<" kalmamalı (etiketler dışında).
  const text = xml.replace(/<\/?[a-zA-Z:?][^>]*>/g, '');
  assert.doesNotMatch(text, /<|&(?!(amp|lt|gt|quot|apos);)/);
});

test('feed: SQL koşulu site kurallarını içerir', () => {
  for (const s of ['NOT pending', 'price > 0', "slug <> ''", 'jsonb_array_length(images) > 0', 'thumb']) assert.ok(F.FEED_WHERE.includes(s), s);
});

// --- Google 500 × 500 px görsel kuralı (Emre'nin kararı, 2026-12-28; lib/feed-image-rule.js) ---------------------------------
const R = await import('../lib/feed-image-rule.js');
const RULE = R.feedImageRule({});
const ID = (n) => `${String(n).padStart(24, '0')}.jpg`;
const dimsOf = (o) => new Map(Object.entries(o).map(([k, [width, height]]) => [ID(k), { width, height }]));

test('görsel kuralı: varsayılan eşikler ve ortamdan ayar', () => {
  assert.deepEqual(RULE, { min: 500, maxUpscale: 2, maxCanvas: 1200, minLong: 250, pad: 0.08 });
  const r = R.feedImageRule({ FEED_IMG_MIN: '600', FEED_IMG_MAX_UPSCALE: '1.5', FEED_IMG_MAX_CANVAS: '1000' });
  assert.equal(r.min, 600);
  assert.equal(r.minLong, 400);
  assert.equal(r.maxCanvas, 1000);
  assert.deepEqual(R.feedImageRule({ FEED_IMG_MIN: 'x', FEED_IMG_MAX_UPSCALE: '0' }), RULE, 'geçersiz değer varsayılana düşer');
});

test('görsel kuralı: sınıflar ve tuval boyutu (ürün en çok 2×, tuval ≥ 500)', () => {
  assert.equal(R.imageClass({ width: 800, height: 800 }, RULE), 'ok');
  assert.equal(R.imageClass({ width: 500, height: 500 }, RULE), 'ok');
  assert.equal(R.imageClass({ width: 300, height: 300 }, RULE), 'small');
  assert.equal(R.imageClass({ width: 1200, height: 400 }, RULE), 'small');
  assert.equal(R.imageClass({ width: 250, height: 100 }, RULE), 'small');
  assert.equal(R.imageClass({ width: 249, height: 249 }, RULE), 'tiny');
  assert.equal(R.imageClass({ width: 200, height: 200 }, RULE), 'tiny');
  assert.equal(R.imageClass({ width: 0, height: 0 }, RULE), 'unknown');
  assert.equal(R.imageClass(null, RULE), 'unknown');
  assert.equal(R.feedCanvasSize(300, 300, RULE), 600);
  assert.equal(R.feedCanvasSize(1200, 400, RULE), 1200);
  assert.equal(R.feedCanvasSize(250, 120, RULE), 500);
  assert.equal(R.feedCanvasSize(499, 499, RULE), 998);
  assert.equal(R.feedCanvasSize(200, 200, RULE), null, 'uzun kenarı 250 altı büyütülmez');
  assert.equal(R.feedCanvasSize(800, 800, RULE), null, 'yeterli görsele sürüm gerekmez');
  // Matematik: her "small" boyutta tuval ≥ 500 ve ürünün uzun kenarı (0,84 × tuval) ≤ 2 × uzun kenar.
  for (let L = 250; L <= 2400; L += 7) {
    for (const S of [1, 120, 249, 499]) {
      if (S > L) continue;
      const C = R.feedCanvasSize(L, S, RULE);
      assert.ok(C >= 500 && C <= 1200, `${L}×${S} → ${C}`);
      assert.ok(Math.round(C * 0.84) <= 2 * L, `${L}×${S}: ürün ≤ 2×`);
    }
  }
});

test('görsel kuralı: ana görsel seçimi ve ek görseller', () => {
  const d = dimsOf({ 1: [800, 800], 2: [300, 300], 3: [200, 200], 4: [1200, 400], 5: [600, 900] });
  const u = (n) => `/img/${ID(n)}`;
  // 800×800 değişmez; ek görsellerde 500 altı atılır (300×300 ve 200×200), bilinmeyen kalır.
  assert.deepEqual(R.pickFeedImages([u(1), u(2), u(3), u(5), 'https://x.test/a.jpg', u(9)], d, RULE), { main: u(1), extras: [u(5), 'https://x.test/a.jpg', u(9)], scaled: false, swapped: false });
  // Küçük ana görsel + 500+ ek görsel → ek görsel ana olur.
  assert.deepEqual(R.pickFeedImages([u(2), u(5), u(3)], d, RULE), { main: u(5), extras: [], scaled: false, swapped: true });
  // Yalnız küçük görseller → beslemeye özel sürüm.
  assert.deepEqual(R.pickFeedImages([u(2), u(3)], d, RULE), { main: `/img/g/${ID(2)}`, extras: [], scaled: true, swapped: false });
  assert.equal(R.pickFeedImages([u(4)], d, RULE).main, `/img/g/${ID(4)}`);
  // Hiçbiri olmuyor → null.
  assert.equal(R.pickFeedImages([u(3)], d, RULE), null);
  // Boyutu bilinmeyen (inmemiş / dış) ana görsel olduğu gibi kalır; dims verilmezse eski davranış.
  assert.equal(R.pickFeedImages([u(9), u(1)], d, RULE).main, u(9));
  assert.deepEqual(R.pickFeedImages([u(3), u(2)], undefined, RULE), { main: u(3), extras: [u(2)], scaled: false, swapped: false });
  assert.equal(R.pickFeedImages([u(3), 'https://x.test/b.jpg'], d, RULE).main, 'https://x.test/b.jpg', 'küçük ana görsel yerine bilinmeyen ek görsel');
});

test('feed: 500 px kuralı feedItem\'da (800 değişmez, 300 → özel sürüm, 200 → null ve sayılır)', () => {
  const p = (imgs) => prod({ images: imgs.map((n) => `/img/${ID(n)}`), thumb: `/img/${ID(imgs[0])}` });
  const d = dimsOf({ 1: [800, 800], 2: [300, 300], 3: [200, 200], 5: [600, 900] });
  const stats = {};
  const a = F.feedItem(p([1, 2, 3, 5]), BASE, CFG, { dims: d, stats });
  assert.equal(a.image, `${BASE}/img/${ID(1)}`);
  assert.deepEqual(a.extraImages, [`${BASE}/img/${ID(5)}`], 'ek görsellerde 500 altı atılır');
  const b = F.feedItem(p([2]), BASE, CFG, { dims: d, stats });
  assert.equal(b.image, `${BASE}/img/g/${ID(2)}`);
  assert.equal(F.feedItem(p([3]), BASE, CFG, { dims: d, stats }), null);
  const c = F.feedItem(p([2, 5]), BASE, CFG, { dims: d, stats });
  assert.equal(c.image, `${BASE}/img/${ID(5)}`);
  assert.deepEqual(stats, { scaled: 1, imageExcluded: 1, swapped: 1 });
  // Başka nedenle düşen ürün görsel sayacına girmez.
  F.feedItem({ ...p([3]), price: 0 }, BASE, CFG, { dims: d, stats });
  assert.equal(stats.imageExcluded, 1);
  // dims yoksa eski davranış (site/test akışları değişmez).
  assert.equal(F.feedItem(p([3]), BASE, CFG).image, `${BASE}/img/${ID(3)}`);
  const xml = F.buildFeed([p([2, 3])], BASE, CFG, { dims: d });
  assert.match(xml, new RegExp(`<g:image_link>${BASE}/img/g/${ID(2)}</g:image_link>`));
  assert.doesNotMatch(xml, /additional_image_link/);
});

test('feed görsel raporu: gruplar ve sonuç', async () => {
  const { emptyReport, addToReport } = await import('../lib/feed-image-report.js');
  const d = new Map([...dimsOf({ 1: [800, 800], 2: [300, 300], 3: [200, 200] }), [ID(4), { width: null, height: null }]]);
  const rows = [
    prod({ sku: 'A', images: [`/img/${ID(1)}`] }),
    prod({ sku: 'B', images: [`/img/${ID(2)}`] }),
    prod({ sku: 'C', images: [`/img/${ID(3)}`] }),
    prod({ sku: 'D', images: [`/img/${ID(9)}`], source: 'marintek' }),
    prod({ sku: 'E', images: ['https://cdn.example.com/x.jpg'] }),
    prod({ sku: 'F', images: ['/teklif-foto/X/1.webp'] }),
    prod({ sku: 'G', images: [`/img/${ID(4)}`] }),
  ];
  const rep = addToReport(emptyReport(RULE), rows, d, { base: BASE, rule: RULE });
  assert.equal(rep.urun, 7);
  assert.deepEqual(rep.anaGorsel, { ge500: 1, b250_499: 1, lt250: 1, inmemis: 1, olculmemis: 1, dis: 1, public: 1 });
  assert.deepEqual(rep.sonuc, { oldugu_gibi: 5, ek_gorsel: 0, ozel_surum: 1, feed_disi: 1, baska_nedenle_disi: 0 });
  assert.equal(rep.kaynak.marintek.inmemis, 1);
});

test('beslemeye özel görsel servisi: yalnız küçük inmiş görsel; yeterliyse 302, değilse 404; kuyruk dolunca 503', async () => {
  const { createFeedImageService } = await import('../lib/feed-image.js');
  const d = dimsOf({ 1: [800, 800], 2: [300, 300], 3: [200, 200] });
  let calls = 0;
  const svc = createFeedImageService({
    getDims: async (id) => d.get(id) ?? null,
    getLocal: async (id) => ({ type: 'image/jpeg', buf: Buffer.from(`asıl-${id}`) }),
    sharp: async () => ({}),
    transform: async (_s, buf, rule) => {
      calls++;
      return { buf: Buffer.from(`sürüm-${buf}-${rule.min}`) };
    },
    rule: RULE,
    log: () => {},
  });
  assert.deepEqual(await svc.get(ID(1)), { status: 302, location: `/img/${ID(1)}` });
  assert.equal((await svc.get(ID(3))).status, 404);
  assert.equal((await svc.get(ID(9))).status, 404, 'inmemiş / bilinmeyen');
  assert.equal((await svc.get('../etc/passwd')).status, 404);
  const a = await svc.get(ID(2));
  assert.equal(a.status, 200);
  assert.equal(a.type, 'image/webp');
  assert.equal(a.cache, 'miss');
  assert.equal((await svc.get(ID(2))).cache, 'hit');
  assert.equal(calls, 1, 'önbellekten verilir');
  // Kuyruk: aynı anda tek iş, en çok 0 bekleyen → ikinci farklı istek 503.
  let release;
  const slow = createFeedImageService({
    getDims: async () => ({ width: 300, height: 300 }),
    getLocal: async (id) => ({ type: 'image/jpeg', buf: Buffer.from(id) }),
    sharp: async () => ({}),
    transform: () => new Promise((r) => (release = () => r({ buf: Buffer.from('x') }))),
    maxWaiting: 0,
    log: () => {},
  });
  const p1 = slow.get(ID(5));
  await new Promise((r) => setTimeout(r, 10));
  assert.equal((await slow.get(ID(6))).status, 503);
  release();
  assert.equal((await p1).status, 200);
});

// --- Feed kapak fotoğrafları (lib/feed-photos.js): yük kuralları ---------------------------------------------------------------
const FP = await import('../lib/feed-photos.js');
const MT = (n) => ({ id: ID(n), url: `https://marintek.store/media/urun/${n}-800.webp` });
const SC = (n) => ({ id: ID(n), url: `https://www.sacarmakina.com.tr/idea/${n}.jpg` });
const fpBase = (o = {}) => {
  let t = 0;
  const log = { downloads: [], sleeps: [], gates: [] };
  return {
    log,
    opts: {
      cfg: FP.feedPhotoConfig({}),
      select: async (limit) => o.rows.slice(0, limit),
      today: async () => o.today ?? 0,
      lock: async () => (o.locked ? null : { release: async () => {} }),
      due: async () => ({ due: Boolean(o.due) }),
      download: async (id) => {
        log.downloads.push(id);
        t += 300;
        return true;
      },
      gate: (host, ms) => {
        log.gates.push([host, ms]);
        return async () => {
          log.gates.push('kapı');
        };
      },
      sleep: async (ms) => {
        log.sleeps.push(ms);
        t += ms;
      },
      now: () => t,
      ...o.opts,
    },
  };
};

test('feed kapakları: varsayılan sınırlar (günde 3.000, marintek ≥ 1,2 sn, Saçar kapısı 30 sn değişmez)', async () => {
  const c = FP.feedPhotoConfig({});
  assert.equal(c.perDay, 3000);
  assert.equal(c.marintekDelay, 1200);
  assert.equal(c.sacarDelay, 30_000);
  assert.equal(FP.feedPhotoConfig({ MARINTEK_DELAY_MS: '200', SACAR_DELAY_MS: '1000' }).marintekDelay, 1200, 'marintek aralığı 1,2 sn altına inmez');
  assert.equal(FP.feedPhotoConfig({ SACAR_DELAY_MS: '1000' }).sacarDelay, 30_000, 'Saçar kapısı 30 sn altına inmez');
  assert.equal(FP.feedPhotoConfig({ FEED_FOTO_GUNLUK: '500' }).perDay, 500);
  const { GATE_MS } = await import('../lib/image-cache.js');
  assert.equal(GATE_MS, 30_000);
});

test('feed kapakları: marintek istekleri arası ≥ 1,2 sn, Saçar her istekte 30 sn kapısından', async () => {
  const { log, opts } = fpBase({ rows: [MT(1), MT(2), SC(3), MT(4)] });
  const r = await FP.prefetchFeedCovers(opts);
  assert.deepEqual(r, { ok: 4, failed: 0, left: 0 });
  assert.deepEqual(log.gates.filter((g) => g !== 'kapı'), [['www.sacarmakina.com.tr', 30_000]]);
  assert.equal(log.gates.filter((g) => g === 'kapı').length, 1, 'Saçar indirmesi kapıdan geçer');
  assert.ok(log.sleeps.length >= 2 && log.sleeps.every((ms) => ms > 0 && ms <= 1200), `bekleme: ${log.sleeps}`);
});

test('feed kapakları: marintek tarama kilidi alınmışken / tarama dilimindeyken hiç indirmez', async () => {
  const a = fpBase({ rows: [MT(1), MT(2)], locked: true });
  const r = await FP.prefetchFeedCovers(a.opts);
  assert.equal(a.log.downloads.length, 0);
  assert.equal(r.skipped, 'marintek taraması sürüyor');
  const b = fpBase({ rows: [MT(1)], due: true });
  assert.equal((await FP.prefetchFeedCovers(b.opts)).skipped, 'marintek tarama dilimi');
  assert.equal(b.log.downloads.length, 0);
});

test('feed kapakları: günlük ve tur sınırı', async () => {
  const rows = Array.from({ length: 50 }, (_, i) => MT(i + 1));
  const a = fpBase({ rows, today: 2990 });
  assert.equal((await FP.prefetchFeedCovers(a.opts)).ok, 10, 'günde en çok 3.000');
  const b = fpBase({ rows, today: 3000 });
  assert.equal((await FP.prefetchFeedCovers(b.opts)).skipped, 'günlük sınır doldu');
  const c = fpBase({ rows, opts: { cfg: { ...FP.feedPhotoConfig({ FEED_FOTO_TUR: '7' }) } } });
  assert.equal((await FP.prefetchFeedCovers(c.opts)).ok, 7);
  const d = fpBase({ rows, opts: { cfg: FP.feedPhotoConfig({ FEED_FOTO: '0' }) } });
  assert.equal((await FP.prefetchFeedCovers(d.opts)).skipped, 'kapalı');
});

// --- Gerçek PostgreSQL: yönetim sayacı SQL'i JS kuralıyla aynı; kapak kuyruğu; tarama kilidi ---------------------------------
const fdb = process.env.TEST_DATABASE_URL;
test('veritabanı: 500 px sayacı, rapor ve kapak kuyruğu (gerçek PostgreSQL)', { skip: !fdb && 'TEST_DATABASE_URL yok' }, async () => {
  process.env.DATABASE_URL = fdb;
  const { query, many, pool } = await import('../lib/db.js');
  const { storedDims } = await import('../lib/image-cache.js');
  const pre = 'feedimgtest-';
  await query("INSERT INTO categories (slug, name) VALUES ('feedimgtest', 'Deneme') ON CONFLICT DO NOTHING");
  await query("DELETE FROM products WHERE sku LIKE $1", [`${pre}%`]);
  await query("DELETE FROM image_cache WHERE url LIKE 'https://marintek.store/media/urun/fit%' OR url LIKE 'https://kadmec.com/wp-content/uploads/fit%'");
  const ic = async (n, url, w, h, fetched = true) =>
    query('INSERT INTO image_cache (id, url, fetched_at, width, height, size, bytes) VALUES ($1, $2, $3, $4, $5, 10, $6)', [ID(n), url, fetched ? new Date() : null, w, h, fetched ? Buffer.from('x') : null]);
  await ic(901, 'https://kadmec.com/wp-content/uploads/fit901.jpg', 800, 800);
  await ic(902, 'https://kadmec.com/wp-content/uploads/fit902.jpg', 300, 300);
  await ic(903, 'https://kadmec.com/wp-content/uploads/fit903.jpg', 200, 200);
  await ic(904, 'https://marintek.store/media/urun/fit904-800.webp', null, null, false);
  await ic(905, 'https://marintek.store/media/urun/fit905-800.webp', null, null, false);
  const add = (sku, imgs, o = {}) =>
    query(`INSERT INTO products (sku, slug, source, name, brand, group_slug, images, thumb, price, in_stock, pending) VALUES ($1, $2, $3, $1, 'X', 'feedimgtest', $4::jsonb, $5, 100, $6, false)`, [
      `${pre}${sku}`, `${pre}${sku}`.toLowerCase(), o.source || 'kadmec', JSON.stringify(imgs.map((n) => (typeof n === 'number' ? `/img/${ID(n)}` : n))), typeof imgs[0] === 'number' ? `/img/${ID(imgs[0])}` : imgs[0], o.stock ?? true,
    ]);
  await add('ok', [901]);
  await add('kucuk', [902]);
  await add('cok-kucuk', [903]);
  await add('cok-kucuk-ek', [903, 901]);
  await add('cok-kucuk-dis', [903, 'https://cdn.example.com/a.jpg']);
  await add('inmemis', [904], { source: 'marintek', stock: false });
  await add('inmemis2', [905], { source: 'marintek' });
  const { FEED_WHERE, FEED_COLS, feedItem } = await import('../lib/merchant-feed.js');
  const { feedImageExcludedSql } = await import('../lib/feed-image-rule.js');
  const sqlIds = (await many(`SELECT sku FROM products WHERE sku LIKE $1 AND ${FEED_WHERE} AND ${feedImageExcludedSql('products.')} ORDER BY sku`, [`${pre}%`])).map((r) => r.sku);
  assert.deepEqual(sqlIds, [`${pre}cok-kucuk`]);
  // JS kuralıyla aynı karar.
  const rows = await many(`SELECT ${FEED_COLS} FROM products WHERE sku LIKE $1 AND ${FEED_WHERE}`, [`${pre}%`]);
  const dims = await storedDims(rows.flatMap((r) => r.images.map((u) => u.slice(5))));
  const jsOut = rows.filter((r) => !feedItem(r, 'https://pesinkaca.com', undefined, { dims })).map((r) => r.sku).sort();
  assert.deepEqual(jsOut, sqlIds);
  // Yönetim sayfasının sorgusu geçerli SQL (aynı parçalar).
  await many(`SELECT count(*) FILTER (WHERE ${FEED_WHERE} AND ${feedImageExcludedSql('products.')})::int AS n FROM products WHERE source <> 'replaced'`);
  // Kapak kuyruğu: yalnız feed'deki inmemiş marintek kapakları, stoktaki önce.
  const covers = (await FP.pendingCovers(10)).filter((r) => r.url.includes('/fit'));
  assert.deepEqual(covers.map((r) => r.id), [ID(905), ID(904)]);
  assert.ok((await FP.downloadedToday()) >= 0);
  // Tarama kilidi başka bağlantıda tutulurken kuyruk çalışmaz.
  const holder = await pool().connect();
  await holder.query('SELECT pg_advisory_lock(772002)');
  try {
    assert.equal(await FP.tryMarintekLock(), null);
    const dl = [];
    const r = await FP.prefetchFeedCovers({ cfg: FP.feedPhotoConfig({}), due: async () => ({ due: false }), download: async (id) => dl.push(id), sleep: async () => {} });
    assert.equal(r.skipped, 'marintek taraması sürüyor');
    assert.equal(dl.length, 0);
  } finally {
    await holder.query('SELECT pg_advisory_unlock(772002)');
    holder.release();
  }
  const l = await FP.tryMarintekLock();
  assert.ok(l, 'kilit boşken alınır');
  await l.release();
  await query("DELETE FROM products WHERE sku LIKE $1", [`${pre}%`]);
  await query("DELETE FROM image_cache WHERE url LIKE 'https://marintek.store/media/urun/fit%' OR url LIKE 'https://kadmec.com/wp-content/uploads/fit%'");
});
