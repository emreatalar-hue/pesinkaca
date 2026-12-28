// irhaltarim fotoğraf düzenleme (lib/photo-restyle.js) testleri. Çalıştırma: node --test test/photo-restyle.test.mjs
// sharp yüklü değilse (ör. node_modules yok) görüntü testleri atlanır; adres testleri her zaman çalışır.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { crc32 } from 'node:zlib';

const { isRestyleSource, restyleImage, prepareForStore, contentBox, RESTYLE_VERSION, RESTYLE_SIZE } = await import('../lib/photo-restyle.js');

async function findSharp() {
  for (const from of [import.meta.url, '/opt/npm-tools/node_modules/']) {
    try {
      const s = createRequire(from)('sharp');
      s.concurrency(1);
      s.cache(false);
      return s;
    } catch {
      /* sıradaki */
    }
  }
  return null;
}
const sharp = await findSharp();
const needSharp = { skip: sharp ? false : 'sharp bulunamadı' };
const IRHAL = 'https://www.irhaltarim.com.tr/Images/Urun/20102026212444.webp';
const S = RESTYLE_SIZE;
const PAD = Math.round(S * 0.08);

/** Ürün: beyaz zeminde kırmızı dikdörtgen (x, y, w, h). */
async function whiteProduct(W, H, r, fmt = 'jpeg') {
  const rect = await sharp({ create: { width: r.w, height: r.h, channels: 3, background: { r: 200, g: 30, b: 30 } } }).png().toBuffer();
  const img = sharp({ create: { width: W, height: H, channels: 3, background: '#ffffff' } }).composite([{ input: rect, left: r.x, top: r.y }]);
  return fmt === 'png' ? img.png().toBuffer() : img.jpeg({ quality: 95 }).toBuffer();
}

/** Çıktıda zeminden belirgin ayrılan (koyu) piksellerin kutusu. */
async function darkBox(buf) {
  const { data, info } = await sharp(buf).raw().toBuffer({ resolveWithObject: true });
  return contentBox(data, info.width, info.height, info.channels, [247, 247, 245], 60);
}

async function checkOut(buf) {
  const m = await sharp(buf).metadata();
  assert.equal(m.format, 'webp');
  assert.equal(m.width, S);
  assert.equal(m.height, S);
  assert.equal(m.exif, undefined, 'EXIF kalmamalı');
  assert.equal(m.icc, undefined, 'ICC kalmamalı');
  assert.equal(m.xmp, undefined, 'XMP kalmamalı');
  return m;
}
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} ~ ${b}`);

test('restyle: yalnız irhaltarim /Images/Urun/ adresleri işlenir', () => {
  assert.equal(isRestyleSource(IRHAL), true);
  assert.equal(isRestyleSource('https://www.irhaltarim.com.tr/images/urun/a_b-1.JPG'), true);
  for (const u of [
    'http://www.irhaltarim.com.tr/Images/Urun/a.webp',
    'https://irhaltarim.com.tr/Images/Urun/a.webp',
    'https://www.irhaltarim.com.tr/Images/Firma/logo.webp',
    'https://www.kadmec.com/wp-content/uploads/2024/01/a.jpg',
    'https://www.platincdn.com/x/a.jpg',
    'https://sucagarden.com.tr/wp-content/uploads/a.jpg',
    'https://www.irhaltarim.com.tr.evil.com/Images/Urun/a.webp',
    'bozuk adres',
  ])
    assert.equal(isRestyleSource(u), false, u);
});

test('restyle: beyaz zeminli ürün 1200×1200 WebP, %8 boşluk içinde, kırpılmadan, EXIF yok', needSharp, async () => {
  const src = await whiteProduct(1600, 1000, { x: 300, y: 200, w: 400, h: 600 });
  const withExif = await sharp(src).withExif({ IFD0: { Copyright: 'bayi', Artist: 'bayi' } }).jpeg().toBuffer();
  assert.ok((await sharp(withExif).metadata()).exif, 'girdi EXIF taşımalı');
  const r = await restyleImage(sharp, withExif);
  await checkOut(r.buf);
  assert.equal(r.type, 'image/webp');
  assert.equal(r.whiteBg, true);
  const b = await darkBox(r.buf);
  assert.ok(b, 'ürün görünmeli');
  // Uzun kenar iç kutuyu doldurur (1200 - 2×96 = 1008), oran korunur (400:600), ortalanır.
  assert.equal(r.box.height, S - 2 * PAD);
  near(r.box.width, Math.round((S - 2 * PAD) * (400 / 600)), 2, 'genişlik');
  near(b.height, S - 2 * PAD, 10, 'görünen yükseklik');
  near(b.width / b.height, 400 / 600, 0.02, 'oran');
  assert.ok(b.top >= PAD - 3 && b.top + b.height <= S - PAD + 3, 'dikey boşluk');
  assert.ok(b.left >= PAD && b.left + b.width <= S - PAD, 'yatay boşluk');
  near(b.left + b.width / 2, S / 2, 3, 'yatay orta');
  // Zemin bizim açık zeminimiz (saf beyaz değil, kutu izi yok): ürünün hemen yanı ile köşe benzer.
  const { data } = await sharp(r.buf).raw().toBuffer({ resolveWithObject: true });
  const px = (x, y) => [...data.subarray((y * S + x) * 3, (y * S + x) * 3 + 3)];
  for (const [x, y] of [[S / 2, 10], [b.left - 20, S / 2], [b.left + b.width + 20, S / 2]]) {
    const p = px(Math.round(x), Math.round(y));
    assert.ok(p.every((v) => v >= 236 && v <= 252), `zemin açık nötr: ${p}`);
  }
});

test('restyle: saydam PNG beyaz zemine alınır (siyah olmaz)', needSharp, async () => {
  const circle = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><circle cx="400" cy="300" r="250" fill="#1565c0"/></svg>');
  const png = await sharp(circle).png().toBuffer();
  assert.equal((await sharp(png).metadata()).hasAlpha, true);
  const r = await restyleImage(sharp, png);
  await checkOut(r.buf);
  assert.equal(r.whiteBg, true);
  const b = await darkBox(r.buf);
  near(b.width, S - 2 * PAD, 10, 'daire genişliği');
  near(b.height, S - 2 * PAD, 10, 'daire yüksekliği');
  const { data } = await sharp(r.buf).raw().toBuffer({ resolveWithObject: true });
  assert.ok(data[0] > 230 && data[1] > 230, 'köşe açık renk');
});

test('restyle: zaten kare ve kenara dayalı ürün küçülüp boşluk kazanır', needSharp, async () => {
  const src = await sharp({ create: { width: 1200, height: 1200, channels: 3, background: { r: 40, g: 90, b: 40 } } }).jpeg().toBuffer();
  const r = await restyleImage(sharp, src);
  await checkOut(r.buf);
  const b = await darkBox(r.buf);
  near(b.left, PAD, 2, 'sol boşluk');
  near(b.width, S - 2 * PAD, 2, 'genişlik');
});

test('restyle: çok küçük fotoğraf en çok 2,5 kat büyütülür, çıktı yine 1200×1200', needSharp, async () => {
  const src = await whiteProduct(40, 30, { x: 10, y: 5, w: 20, h: 20 }, 'png');
  const r = await restyleImage(sharp, src);
  await checkOut(r.buf);
  assert.equal(r.box.width, 50);
  assert.equal(r.box.height, 50);
});

test('restyle: tek renk (beyaz olmayan) kenar boşluğu kırpılır', needSharp, async () => {
  const inner = await sharp({ create: { width: 600, height: 400, channels: 3, background: { r: 250, g: 200, b: 0 } } }).png().toBuffer();
  const src = await sharp({ create: { width: 900, height: 900, channels: 3, background: { r: 30, g: 30, b: 60 } } })
    .composite([{ input: inner, left: 100, top: 300 }])
    .png()
    .toBuffer();
  const r = await restyleImage(sharp, src);
  await checkOut(r.buf);
  assert.equal(r.whiteBg, false);
  assert.equal(r.box.width, S - 2 * PAD);
  near(r.box.height, Math.round((S - 2 * PAD) * (200 / 300)), 2, 'yükseklik');
});

test('restyle: beyaz zeminli olmayan fotoğraf kırpılmadan ortalanır', needSharp, async () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600"><defs><linearGradient id="g"><stop offset="0" stop-color="#335"/><stop offset="1" stop-color="#9a7"/></linearGradient></defs><rect width="900" height="600" fill="url(#g)"/></svg>');
  const src = await sharp(svg).jpeg().toBuffer();
  const r = await restyleImage(sharp, src);
  await checkOut(r.buf);
  assert.equal(r.whiteBg, false);
  near(r.box.width, S - 2 * PAD, 1, 'genişlik');
  near(r.box.height, Math.round((S - 2 * PAD) * (600 / 900)), 2, 'yükseklik');
});

test('restyle: EXIF yönü uygulanır', needSharp, async () => {
  const src = await whiteProduct(600, 300, { x: 50, y: 50, w: 400, h: 100 });
  const rotated = await sharp(src).withMetadata({ orientation: 6 }).jpeg().toBuffer();
  const r = await restyleImage(sharp, rotated);
  await checkOut(r.buf);
  const b = await darkBox(r.buf);
  assert.ok(b.height > b.width * 3, `dikey olmalı: ${b.width}×${b.height}`);
});

test('restyle: aynı girdi aynı çıktıyı verir (deterministik)', needSharp, async () => {
  const src = await whiteProduct(800, 800, { x: 100, y: 300, w: 500, h: 200 });
  const a = await restyleImage(sharp, src);
  const b = await restyleImage(sharp, src);
  assert.ok(a.buf.equals(b.buf));
});

/** Başlığında devasa boyut yazan PNG (piksel verisi küçük): sharp sınırı aşmalı, bellek ayrılmamalı. */
async function hugeHeaderPng() {
  const png = Buffer.from(await sharp({ create: { width: 8, height: 8, channels: 3, background: '#fff' } }).png().toBuffer());
  png.writeUInt32BE(20000, 16); // IHDR genişlik
  png.writeUInt32BE(20000, 20); // IHDR yükseklik (400 Mpx)
  png.writeUInt32BE(crc32(png.subarray(12, 29)) >>> 0, 29);
  return png;
}

test('restyle: devasa boyutlu girdi reddedilir; prepareForStore asıl fotoğrafı saklar', needSharp, async () => {
  const png = await hugeHeaderPng();
  await assert.rejects(() => restyleImage(sharp, png));
  const out = await prepareForStore(IRHAL, { type: 'image/png', buf: png }, { sharp: async () => sharp });
  assert.equal(out.restyled, -RESTYLE_VERSION);
  assert.equal(out.type, 'image/png');
  assert.ok(out.buf.equals(png));
});

test('prepareForStore: bozuk girdide hata fırlatmaz, asıl fotoğraf döner', needSharp, async () => {
  const junk = Buffer.from('bu bir fotoğraf değil');
  const out = await prepareForStore(IRHAL, { type: 'image/webp', buf: junk }, { sharp: async () => sharp });
  assert.deepEqual([out.type, out.restyled], ['image/webp', -RESTYLE_VERSION]);
  assert.ok(out.buf.equals(junk));
  const trunc = (await whiteProduct(400, 400, { x: 10, y: 10, w: 100, h: 100 })).subarray(0, 300);
  const out2 = await prepareForStore(IRHAL, { type: 'image/jpeg', buf: trunc }, { sharp: async () => sharp });
  assert.equal(out2.restyled, -RESTYLE_VERSION);
});

test('prepareForStore: irhaltarim fotoğrafı düzenlenir, diğer kaynaklar olduğu gibi kalır', needSharp, async () => {
  const src = await whiteProduct(1000, 800, { x: 100, y: 100, w: 300, h: 300 });
  const out = await prepareForStore(IRHAL, { type: 'image/jpeg', buf: src }, { sharp: async () => sharp });
  assert.equal(out.restyled, RESTYLE_VERSION);
  assert.equal(out.type, 'image/webp');
  await checkOut(out.buf);
  for (const u of ['https://www.kadmec.com/wp-content/uploads/2024/01/a.jpg', 'https://sucagarden.com.tr/wp-content/uploads/a.jpg']) {
    const same = await prepareForStore(u, { type: 'image/jpeg', buf: src }, { sharp: async () => sharp });
    assert.equal(same.restyled, 0);
    assert.equal(same.buf, src);
  }
});

test('prepareForStore: sharp yüklenemezse asıl fotoğraf, restyled 0 (sonra yeniden denenir)', async () => {
  const buf = Buffer.from('x');
  for (const loader of [async () => false, async () => { throw new Error('yok'); }]) {
    const out = await prepareForStore(IRHAL, { type: 'image/webp', buf }, { sharp: loader });
    assert.deepEqual([out.type, out.restyled], ['image/webp', 0]);
    assert.equal(out.buf, buf);
  }
});

test('restyle: kirli beyaz zemin bizim zeminle iz bırakmadan birleşir', needSharp, async () => {
  // Daire: kutusunun köşeleri zemindir; kutunun hemen içi ve hemen dışı aynı tonda olmalı (kutu izi yok).
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000"><rect width="1000" height="1000" fill="rgb(252,248,240)"/><circle cx="500" cy="500" r="420" fill="#1478c8"/></svg>');
  const r = await restyleImage(sharp, await sharp(svg).png().toBuffer());
  assert.equal(r.whiteBg, true);
  const { data } = await sharp(r.buf).raw().toBuffer({ resolveWithObject: true });
  const px = (x, y) => [...data.subarray((y * S + x) * 3, (y * S + x) * 3 + 3)];
  const { left, top } = r.box;
  const inn = px(left + 10, top + 10);
  const out = px(left - 10, top + 10);
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(out[k] - inn[k]) <= 3, `kutu izi: ${out} / ${inn}`);
  assert.ok(inn.every((v) => v >= 236), `zemin açık: ${inn}`);
});

// --- Google feed'ine özel kare sürüm (lib/feed-image-rule.js; Emre'nin kararı, 2026-12-28) -----------------------------------
const { feedCanvasImage } = await import('../lib/photo-restyle.js');
const { feedImageRule } = await import('../lib/feed-image-rule.js');
const FRULE = feedImageRule({});

test('feed sürümü: 300×300 → 600×600 WebP, ürün en çok 2× büyür', needSharp, async () => {
  const src = await whiteProduct(300, 300, { x: 0, y: 0, w: 300, h: 300 });
  const r = await feedCanvasImage(sharp, src, FRULE);
  const m = await sharp(r.buf).metadata();
  assert.equal(m.format, 'webp');
  assert.equal(m.width, 600);
  assert.equal(m.height, 600);
  assert.ok(r.box.width <= 600 && r.box.height <= 600, `ürün ≤ 2×: ${r.box.width}×${r.box.height}`);
  assert.ok(r.box.left >= Math.round(600 * 0.08) - 1, '%8 boşluk');
});

test('feed sürümü: kenar boşluğu kırpılan küçük üründe de büyütme ≤ 2×', needSharp, async () => {
  const src = await whiteProduct(300, 300, { x: 120, y: 120, w: 60, h: 60 }, 'png');
  const r = await feedCanvasImage(sharp, src, FRULE);
  const m = await sharp(r.buf).metadata();
  assert.equal(m.width, 600);
  assert.ok(r.box.width <= 120 && r.box.height <= 120, `kırpılan ürün en çok 2×: ${r.box.width}`);
});

test('feed sürümü: 1200×400 → en az 500 px kare (1200×1200)', needSharp, async () => {
  const src = await whiteProduct(1200, 400, { x: 100, y: 50, w: 1000, h: 300 });
  const r = await feedCanvasImage(sharp, src, FRULE);
  const m = await sharp(r.buf).metadata();
  assert.equal(m.width, m.height);
  assert.ok(m.width >= 500);
  assert.equal(m.width, 1200);
});

test('feed sürümü: 200×200 ve 800×800 için sürüm üretilmez', needSharp, async () => {
  await assert.rejects(feedCanvasImage(sharp, await whiteProduct(200, 200, { x: 50, y: 50, w: 100, h: 100 }), FRULE), /gerekmiyor ya da yapılamıyor/);
  await assert.rejects(feedCanvasImage(sharp, await whiteProduct(800, 800, { x: 50, y: 50, w: 100, h: 100 }), FRULE), /gerekmiyor ya da yapılamıyor/);
});

test('feed sürümü irhaltarim düzenlemesini değiştirmez (varsayılan 2,5× ve 1200 px)', needSharp, async () => {
  const src = await whiteProduct(40, 30, { x: 10, y: 5, w: 20, h: 20 }, 'png');
  const r = await restyleImage(sharp, src);
  assert.equal(r.width, RESTYLE_SIZE);
  assert.equal(r.box.width, 50);
  assert.equal(RESTYLE_VERSION, 1);
});
