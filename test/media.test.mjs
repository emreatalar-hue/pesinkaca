// Fotoğraf varyantları (lib/img-src.js, lib/image-variants.js) testleri. Çalıştırma: node --test test/media.test.mjs
// sharp yüklü değilse (ör. node_modules yok) dönüştürme testleri atlanır; adres / güvenlik testleri her zaman çalışır.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const { WIDTHS, variantKey, parseVariantKey, variantSrc, responsive, isProxyableRemote, isWidth } = await import('../lib/img-src.js');
const { createVariantService, byteLru } = await import('../lib/image-variants.js');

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

const LOCAL_ID = '0123456789abcdef01234567.jpg';
const REMOTE = 'https://www.sualtiscooter.com/wp-content/uploads/2024/05/seabob-f5.jpg';

async function jpeg(w, h) {
  return sharp({ create: { width: w, height: h, channels: 3, background: { r: 200, g: 120, b: 40 } } }).jpeg().toBuffer();
}

test('varyant adresleri: yerel kimlik, dış adres (genel alan adı), diğerleri olduğu gibi', () => {
  assert.equal(variantKey(`/img/${LOCAL_ID}`), LOCAL_ID);
  assert.equal(variantSrc(`/img/${LOCAL_ID}`, 400), `/img/v/400/${LOCAL_ID}`);
  assert.equal(variantSrc(`/img/${LOCAL_ID}`, 333), null, 'izin listesi dışı genişlik');
  const k = variantKey(REMOTE);
  assert.match(k, /^u[A-Za-z0-9_-]+$/);
  assert.deepEqual(parseVariantKey(k), { kind: 'remote', url: REMOTE });
  assert.deepEqual(parseVariantKey(LOCAL_ID), { kind: 'local', id: LOCAL_ID });
  // Türkçe karakterli adres gidiş-dönüş
  const tr = 'https://batiteknoloji.com/urun/görsel-şık.jpg';
  assert.deepEqual(parseVariantKey(variantKey(tr)), { kind: 'remote', url: tr });
  // Varyantı olmayanlar
  for (const u of ['http://www.sualtiscooter.com/a.jpg', 'https://localhost/a.jpg', 'https://intranet/a.jpg', 'https://nas.local/a.jpg', 'https://www.irhaltarim.com.tr/Images/Urun/1.webp', 'https://nutmec.com/wp-content/uploads/a.jpg', 'https://www.sualtiscooter.com:8443/a.jpg', 'https://u:p@sualtiscooter.com/a.jpg', 'https://127.0.0.1/a.jpg', 'https://[::1]/a.jpg', 'https://kadmec.com/wp-content/uploads/a.jpg', 'https://www.kadmec.com/wp-content/uploads/a.jpg', '/img/../etc/passwd', '/opengraph-image.png', '', null]) {
    assert.equal(variantKey(u), null, String(u));
  }
  assert.ok(isProxyableRemote('https://cdn.sualtiscooter.com/x.png'), 'alt alan adı');
  assert.equal(isProxyableRemote(`https://sualtiscooter.com/${'a'.repeat(1100)}`), false, 'çok uzun adres');
});

test('varyant anahtarı: kurcalanmış / izinsiz anahtarlar reddedilir', () => {
  const ev = (s) => 'u' + Buffer.from(s).toString('base64url');
  assert.equal(parseVariantKey(ev('https://169.254.169.254/latest/meta-data')), null);
  assert.equal(parseVariantKey(ev('https://localhost/a.jpg')), null);
  assert.equal(parseVariantKey(ev('file:///etc/passwd')), null);
  assert.equal(parseVariantKey(variantKey(REMOTE) + '='), null, 'dolgu karakteri: tek adres tek anahtar');
  assert.equal(parseVariantKey('x' + variantKey(REMOTE).slice(1)), null);
  assert.equal(parseVariantKey('../../etc/passwd'), null);
  assert.equal(parseVariantKey('0123456789abcdef01234567.svg'), null);
  assert.equal(isWidth('400'), true);
  assert.equal(isWidth('0400'), false);
  assert.equal(isWidth('401'), false);
  assert.equal(isWidth('400.0'), false);
});

test('srcset üretimi', () => {
  const r = responsive(`/img/${LOCAL_ID}`, [240, 400, 800]);
  assert.equal(r.src, `/img/v/400/${LOCAL_ID}`);
  assert.equal(r.srcSet, `/img/v/240/${LOCAL_ID} 240w, /img/v/400/${LOCAL_ID} 400w, /img/v/800/${LOCAL_ID} 800w`);
  const one = responsive(`/img/${LOCAL_ID}`, [240]);
  assert.equal(one.src, `/img/v/240/${LOCAL_ID}`);
  const ext = responsive('http://example.com/a.jpg', WIDTHS);
  assert.deepEqual(ext, { src: 'http://example.com/a.jpg', srcSet: undefined }, 'https olmayan adres olduğu gibi');
  assert.deepEqual(responsive(`/img/${LOCAL_ID}`, [333]), { src: `/img/${LOCAL_ID}`, srcSet: undefined });
});

test('bellek önbelleği: bayt sınırı ve LRU', () => {
  const c = byteLru(100, 60);
  c.set('a', Buffer.alloc(40));
  c.set('b', Buffer.alloc(40));
  c.get('a'); // a en yeni
  c.set('c', Buffer.alloc(40)); // b atılır
  assert.ok(c.get('a'));
  assert.equal(c.get('b'), null);
  assert.ok(c.get('c'));
  c.set('big', Buffer.alloc(70)); // tek kayıt sınırını aşar: alınmaz
  assert.equal(c.get('big'), null);
  assert.ok(c.bytes <= 100);
});

function svc(over = {}) {
  const calls = { local: 0, remote: 0, known: 0 };
  const s = createVariantService({
    getLocal: async (id) => (calls.local++, over.local?.[id] ?? null),
    isKnownRemote: async (url) => (calls.known++, (over.known || []).includes(url)),
    fetchRemote: async (url) => {
      calls.remote++;
      if (over.remoteFail) throw new Error('HTTP 403');
      return over.remote?.[url];
    },
    rejectRemote: over.rejectRemote,
    sharp: async () => (over.noSharp ? false : sharp),
    dir: over.dir || '',
    memBytes: 4 * 1024 * 1024,
    log: () => {},
  });
  return { s, calls };
}

test('varyant: genişlik ve kimlik denetimi (dönüştürmeye gelmeden 404)', async () => {
  const { s, calls } = svc();
  assert.equal((await s.get('333', LOCAL_ID)).status, 404);
  assert.equal((await s.get('400', 'deneme')).status, 404);
  assert.equal((await s.get('400', LOCAL_ID)).status, 404, 'kayıtlı olmayan yerel kimlik');
  assert.equal(calls.local, 1);
  // Ürün verisinde olmayan dış adres: indirilmez
  assert.equal((await s.get('400', variantKey(REMOTE))).status, 404);
  assert.equal(calls.remote, 0);
});

test('varyant: yerel fotoğraf WebP\'ye küçültülür ve önbellekten sunulur', needSharp, async () => {
  const src = await jpeg(1600, 1200);
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pk-var-'));
  try {
    const { s, calls } = svc({ local: { [LOCAL_ID]: { type: 'image/jpeg', buf: src } }, dir });
    const a = await s.get('400', LOCAL_ID);
    assert.equal(a.status, 200);
    assert.equal(a.type, 'image/webp');
    assert.equal(a.cache, 'miss');
    const meta = await sharp(a.buf).metadata();
    assert.equal(meta.format, 'webp');
    assert.equal(meta.width, 400);
    assert.equal(meta.height, 300);
    assert.ok(a.buf.length < src.length);
    const b = await s.get('400', LOCAL_ID);
    assert.equal(b.cache, 'hit');
    assert.equal(calls.local, 1, 'kaynak ikinci kez okunmaz');
    const files = await readdir(path.join(dir, '400'));
    assert.equal(files.length, 1);
    assert.match(files[0], /^[a-f0-9]{32}\.webp$/, 'geçici dosya kalmaz');
    // Aynı anda gelen istekler tek dönüştürme yapar
    const [x, y] = await Promise.all([s.get('800', LOCAL_ID), s.get('800', LOCAL_ID)]);
    assert.equal(x.buf, y.buf);
    assert.equal(calls.local, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('varyant: küçük fotoğraf büyütülmez; klasör yoksa bellekte önbelleklenir', needSharp, async () => {
  const { s, calls } = svc({ local: { [LOCAL_ID]: { type: 'image/jpeg', buf: await jpeg(300, 200) } } });
  const a = await s.get('1200', LOCAL_ID);
  assert.equal((await sharp(a.buf).metadata()).width, 300);
  assert.equal((await s.get('1200', LOCAL_ID)).cache, 'hit');
  assert.equal(calls.local, 1);
});

test('varyant: izinli ve ürün verisinde bulunan dış adres', needSharp, async () => {
  const { s, calls } = svc({ known: [REMOTE], remote: { [REMOTE]: { type: 'image/jpeg', buf: await jpeg(1000, 1000) } } });
  const r = await s.get('240', variantKey(REMOTE));
  assert.equal(r.status, 200);
  assert.equal((await sharp(r.buf).metadata()).width, 240);
  assert.equal(calls.remote, 1);
  assert.equal((await s.get('240', variantKey(REMOTE))).cache, 'hit');
  assert.equal(calls.remote, 1);
});

test('varyant: yerelde saklanması gereken adres dış yoldan indirilmez', async () => {
  const { s, calls } = svc({ known: [REMOTE], rejectRemote: (u) => u === REMOTE });
  assert.equal((await s.get('400', variantKey(REMOTE))).status, 404);
  assert.equal(calls.remote, 0);
});

test('varyant: sharp yoksa asıl fotoğraf / asıl adres (şeffaf geri dönüş)', async () => {
  const buf = Buffer.from('jpeg-baytlari');
  const { s } = svc({ noSharp: true, known: [REMOTE], local: { [LOCAL_ID]: { type: 'image/jpeg', buf } } });
  const a = await s.get('400', LOCAL_ID);
  assert.deepEqual({ status: a.status, type: a.type, fallback: a.fallback }, { status: 200, type: 'image/jpeg', fallback: true });
  assert.equal(a.buf, buf);
  assert.deepEqual(await s.get('400', variantKey(REMOTE)), { status: 302, location: REMOTE });
});

test('varyant: bozuk ya da çok büyük fotoğraf asıl haline düşer, kısa süre yeniden denenmez', needSharp, async () => {
  const bad = Buffer.from('bu bir jpeg degil');
  const huge = await sharp({ create: { width: 8000, height: 6000, channels: 3, background: '#fff' } }).png({ compressionLevel: 1 }).toBuffer();
  const HUGE_ID = 'ffffffffffffffffffffffff.png';
  const { s, calls } = svc({ local: { [LOCAL_ID]: { type: 'image/jpeg', buf: bad }, [HUGE_ID]: { type: 'image/png', buf: huge } } });
  const a = await s.get('400', LOCAL_ID);
  assert.equal(a.fallback, true);
  assert.equal(a.buf, bad);
  const b = await s.get('400', LOCAL_ID);
  assert.equal(b.fallback, true);
  assert.equal(calls.local, 2);
  const h = await s.get('400', HUGE_ID);
  assert.equal(h.fallback, true, 'limitInputPixels');
});

test('varyant: dış adres indirilemezse asıl adrese yönlendirilir', needSharp, async () => {
  const { s } = svc({ known: [REMOTE], remoteFail: true });
  assert.deepEqual(await s.get('400', variantKey(REMOTE)), { status: 302, location: REMOTE });
});

test('sharp yüklenemezse loadSharp hata fırlatmaz', async () => {
  const { loadSharp } = await import('../lib/image-variants.js');
  const s = await loadSharp();
  assert.ok(s === false || typeof s === 'function');
});

test('sahibin mağazaları (platincdn/atalarmakina) ve üçüncü taraf adresler küçültülür; Kadıoğlu/irhaltarim küçültülmez', async () => {
  const { variantKey } = await import('../lib/img-src.js');
  for (const u of ['https://platincdn.com/4528/pictures/A.jpg', 'https://magaza.atalarmakina.com/img/A.jpg', 'https://arena.platinmarket.com/img/A.jpg', 'https://www.solardepo.com/x/A.jpg',
    'https://cdn.pcbayi.com/content/products/main/-', 'https://cdn.cimri.io/image/1000x1000/x.jpg', 'https://cdn11.bigcommerce.com/s-1/images/a.png', 'https://cdn.shopify.com/s/files/1/a.jpg']) {
    assert.ok(variantKey(u), u);
  }
  for (const u of ['https://kadmec.com/wp-content/uploads/a.jpg', 'https://www.irhaltarim.com.tr/Images/Urun/a.webp', 'https://www.sucagarden.com.tr/wp-content/uploads/a.jpg']) {
    assert.equal(variantKey(u), null, u);
  }
});
