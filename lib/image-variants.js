// Ürün fotoğraflarının küçültülmüş WebP varyantları (/img/v/<genişlik>/<anahtar>, bkz. lib/img-src.js).
// - Kaynak: yerel fotoğraf (lib/image-cache.js getImage) ya da izinli tedarikçi adresi (ürün verisinde birebir bulunmalı).
// - Dönüştürme sharp ile, aynı anda tek iş (sharp.concurrency(1), libvips önbelleği kapalı, giriş piksel sınırı, zaman aşımı).
//   Kuyruk doluysa ya da sharp yüklenemezse asıl fotoğraf sunulur (yerel) ya da asıl adrese yönlendirilir (dış).
// - Dış fotoğrafın indirilen asıl hâli kısa süre (10 dk, bayt sınırlı) bellekte tutulur: aynı fotoğrafın farklı genişlikleri
//   (kart 240/400, galeri 800/1200) için kaynak bir kez indirilir.
// - Önbellek: IMAGE_DIR yazılabiliyorsa IMAGE_DIR/variants/<genişlik>/<özet>.webp (7 gün geçerli, 30 günden eski dosyalar
//   günde bir silinir); değilse bellekte bayt sınırlı LRU.
// Bu modül veritabanına / image-cache'e doğrudan bağlanmaz; bağımlılıklar createVariantService'e verilir (testlenebilir).
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile, rename, unlink, stat, readdir, access, constants } from 'node:fs/promises';
import path from 'node:path';
import { WIDTHS, parseVariantKey, isWidth } from './img-src.js';

export const VARIANT_TTL_MS = 7 * 24 * 3600 * 1000;
const PRUNE_AGE_MS = 30 * 24 * 3600 * 1000;
const FAIL_TTL_MS = 10 * 60 * 1000;
const MAX_INPUT_PIXELS = 40_000_000; // ~ 7300x5500; daha büyük fotoğraf dönüştürülmez (asıl fotoğraf sunulur)
const MAX_WAITING = 8; // dönüştürme kuyruğu; dolunca asıl fotoğrafa düşülür (bellekte girdi birikmez)

/** Varyant dosya adı özeti (IMAGE_DIR/variants/<genişlik>/<özet>.webp); yerel fotoğrafta ident = `l:<kimlik>`. */
export const variantHash = (ident) => createHash('sha256').update(ident).digest('hex').slice(0, 32);

/** Basit sıra: aynı anda en çok `n` iş; `maxWaiting` aşılırsa null döner. */
function limiter(n, maxWaiting = Infinity) {
  let active = 0;
  const waiting = [];
  const next = () => {
    if (active < n && waiting.length) {
      active++;
      waiting.shift()();
    }
  };
  return (fn) => {
    if (active >= n && waiting.length >= maxWaiting) return null;
    return new Promise((resolve) => {
      waiting.push(resolve);
      next();
    }).then(async () => {
      try {
        return await fn();
      } finally {
        active--;
        next();
      }
    });
  };
}

/** Bayt sınırlı LRU (Map ekleme sırası). */
export function byteLru(maxBytes, maxEntryBytes = 512 * 1024, ttlMs = VARIANT_TTL_MS) {
  const map = new Map();
  let bytes = 0;
  return {
    get(k) {
      const v = map.get(k);
      if (!v) return null;
      if (Date.now() - v.at > ttlMs) {
        map.delete(k);
        bytes -= v.buf.length;
        return null;
      }
      map.delete(k);
      map.set(k, v);
      return v.buf;
    },
    set(k, buf) {
      if (!maxBytes || buf.length > maxEntryBytes || buf.length > maxBytes) return;
      const old = map.get(k);
      if (old) {
        map.delete(k);
        bytes -= old.buf.length;
      }
      map.set(k, { buf, at: Date.now() });
      bytes += buf.length;
      for (const [key, v] of map) {
        if (bytes <= maxBytes) break;
        map.delete(key);
        bytes -= v.buf.length;
      }
    },
    get bytes() {
      return bytes;
    },
    get size() {
      return map.size;
    },
  };
}

/** sharp'ı bir kez yükler ve bellek dostu ayarlar; yüklenemezse false (asıl fotoğraf sunulur). */
let sharpP = null;
export function loadSharp() {
  if (!sharpP) {
    sharpP = import('sharp')
      .then((m) => {
        const s = m.default || m;
        s.concurrency(1);
        s.cache(false);
        return s;
      })
      .catch((err) => {
        console.error(`[image-variants] sharp yüklenemedi, asıl fotoğraflar sunulacak: ${err.message}`);
        return false;
      });
  }
  return sharpP;
}

/** Fotoğrafı `w` genişliğine (büyütmeden) WebP'ye çevirir. */
/** Dönüştürülen girdi biçimleri (sharp metadata().format); SVG, PDF, TIFF vb. işlenmez. */
export const INPUT_FORMATS = new Set(['jpeg', 'png', 'webp', 'gif', 'heif']); // heif: AVIF

export async function toWebp(sharp, buf, w) {
  const opts = { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error', sequentialRead: true };
  const meta = await sharp(buf, opts).metadata();
  if (!INPUT_FORMATS.has(meta.format)) throw new Error(`desteklenmeyen biçim (${meta.format || 'bilinmiyor'})`);
  return sharp(buf, opts)
    .rotate() // EXIF yönü
    .resize({ width: w, withoutEnlargement: true })
    .webp({ quality: w <= 400 ? 72 : 78, effort: 4 })
    .timeout({ seconds: 15 })
    .toBuffer();
}

/**
 * deps:
 *   getLocal(id) -> { type, buf } | null           (lib/image-cache.js getImage)
 *   isKnownRemote(url) -> bool                       (adres ürün verisinde birebir var mı)
 *   fetchRemote(url) -> { type, buf }                (lib/image-cache.js downloadImage, izin listesiyle)
 *   rejectRemote(url) -> bool                        (ör. isLocalSource: yerelde saklanması gereken adresler)
 *   sharp: () => Promise<sharp|false>
 *   dir: varyant klasörü ('' -> bellek), memBytes: bellek önbelleği sınırı
 */
export function createVariantService({ getLocal, isKnownRemote, fetchRemote, rejectRemote = () => false, sharp = loadSharp, dir = '', memBytes = 24 * 1024 * 1024, srcMemBytes = 16 * 1024 * 1024, log = console.error } = {}) {
  const mem = byteLru(memBytes);
  const srcMem = byteLru(srcMemBytes, 5 * 1024 * 1024, 10 * 60 * 1000); // dış adres -> indirilen asıl fotoğraf (kısa süre)
  const failed = new Map(); // anahtar -> bitiş zamanı (dönüştürülemeyen fotoğraflar her istekte yeniden denenmez)
  const known = new Map(); // doğrulanmış dış adresler (sınırlı)
  const unknown = new Map(); // ürün verisinde bulunmayan adresler (kısa süre)
  const inflight = new Map();
  const transform = limiter(1, MAX_WAITING);
  const downloads = limiter(2, 16);
  let dirOk = null;
  let lastPrune = 0;

  async function useDir() {
    if (dirOk !== null) return dirOk;
    if (!dir) return (dirOk = false);
    try {
      await mkdir(dir, { recursive: true });
      await access(dir, constants.W_OK);
      dirOk = true;
    } catch (err) {
      log(`[image-variants] ${dir} yazılamıyor (${err.message}); varyantlar bellekte tutulacak.`);
      dirOk = false;
    }
    return dirOk;
  }
  const fileOf = (w, hash) => path.join(dir, String(w), `${hash}.webp`); // w izinli sayı, hash onaltılık: klasör dışına çıkılamaz

  async function readCached(w, hash) {
    if (await useDir()) {
      try {
        const f = fileOf(w, hash);
        const st = await stat(f);
        if (Date.now() - st.mtimeMs > VARIANT_TTL_MS) return null;
        return await readFile(f);
      } catch {
        return null;
      }
    }
    return mem.get(`${w}/${hash}`);
  }

  async function writeCached(w, hash, buf) {
    if (await useDir()) {
      const f = fileOf(w, hash);
      const tmp = `${f}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
      try {
        await mkdir(path.dirname(f), { recursive: true });
        await writeFile(tmp, buf);
        await rename(tmp, f);
      } catch (err) {
        await unlink(tmp).catch(() => {});
        log(`[image-variants] varyant yazılamadı: ${err.message}`);
        mem.set(`${w}/${hash}`, buf);
      }
      maybePrune();
      return;
    }
    mem.set(`${w}/${hash}`, buf);
  }

  // Günde en çok bir kez: 30 günden eski varyant dosyaları silinir (disk sınırsız büyümez).
  function maybePrune() {
    if (Date.now() - lastPrune < 24 * 3600 * 1000) return;
    lastPrune = Date.now();
    (async () => {
      let removed = 0;
      for (const w of WIDTHS) {
        const d = path.join(dir, String(w));
        const names = await readdir(d).catch(() => []);
        for (const n of names) {
          const f = path.join(d, n);
          const st = await stat(f).catch(() => null);
          if (st && Date.now() - st.mtimeMs > PRUNE_AGE_MS && (await unlink(f).then(() => true, () => false))) removed++;
        }
      }
      if (removed) log(`[image-variants] ${removed} eski varyant silindi.`);
    })().catch(() => {});
  }

  const isFailed = (k) => {
    const t = failed.get(k);
    if (!t) return false;
    if (t > Date.now()) return true;
    failed.delete(k);
    return false;
  };
  const markFailed = (k) => {
    if (failed.size > 2000) failed.clear();
    failed.set(k, Date.now() + FAIL_TTL_MS);
  };

  async function verifyRemote(url) {
    const t = known.get(url);
    if (t && t > Date.now()) return true;
    const u = unknown.get(url);
    if (u && u > Date.now()) return false;
    let ok = false;
    try {
      ok = !rejectRemote(url) && (await isKnownRemote(url));
    } catch {
      ok = false;
    }
    if (ok) {
      if (known.size > 5000) known.clear();
      known.set(url, Date.now() + 3600 * 1000);
    } else {
      // Ürün verisinde olmayan adres 5 dk boyunca yeniden sorgulanmaz (veritabanına yük bindirilmez).
      if (unknown.size > 5000) unknown.clear();
      unknown.set(url, Date.now() + 5 * 60 * 1000);
    }
    return ok;
  }

  /**
   * Sonuç:
   *   { status: 200, type: 'image/webp', buf, cache: 'hit'|'miss' }   varyant
   *   { status: 200, type, buf, fallback: true }                       asıl yerel fotoğraf (dönüştürülemedi)
   *   { status: 302, location }                                       asıl dış adres (dönüştürülemedi; adres doğrulanmış)
   *   { status: 404 }
   */
  async function get(w, key) {
    if (!isWidth(w)) return { status: 404 };
    const width = Number(w);
    const src = parseVariantKey(key);
    if (!src) return { status: 404 };
    const ident = src.kind === 'local' ? `l:${src.id}` : `r:${src.url}`;
    const hash = variantHash(ident);

    // Dış adres: önbellekte olsa bile her seferinde (önbellekli) doğrulanır; üründen kalkan adres sunulmaz.
    if (src.kind === 'remote' && !(await verifyRemote(src.url))) return { status: 404 };

    const hit = await readCached(width, hash);
    if (hit) return { status: 200, type: 'image/webp', buf: hit, cache: 'hit' };

    const flightKey = `${width}/${hash}`;
    if (inflight.has(flightKey)) return inflight.get(flightKey);
    const p = (async () => {
      let source = null;
      if (src.kind === 'local') {
        source = await getLocal(src.id).catch(() => null);
        if (!source) return { status: 404 };
      }
      const fallback = (orig) =>
        src.kind === 'local' ? { status: 200, type: orig.type, buf: orig.buf, fallback: true } : { status: 302, location: src.url };
      if (isFailed(flightKey)) return fallback(source);
      const s = await sharp();
      if (!s) return fallback(source);
      if (src.kind === 'remote') {
        const cachedSrc = srcMem.get(src.url);
        if (cachedSrc) source = { buf: cachedSrc };
      }
      if (src.kind === 'remote' && !source) {
        // İndirilemeyen adres 10 dk boyunca hiçbir genişlik için yeniden indirilmez (kaynağa yük bindirilmez).
        if (isFailed(ident)) return fallback(null);
        const dl = downloads(() => fetchRemote(src.url));
        if (!dl) return fallback(null);
        source = await dl.catch((err) => {
          log(`[image-variants] indirilemedi: ${src.url} (${err.message})`);
          return null;
        });
        if (!source) {
          markFailed(ident);
          return fallback(null);
        }
        srcMem.set(src.url, source.buf);
      }
      const job = transform(() => toWebp(s, source.buf, width));
      if (!job) return fallback(source); // kuyruk dolu: hata sayılmaz
      let out;
      try {
        out = await job;
      } catch (err) {
        log(`[image-variants] dönüştürülemedi (${ident.slice(0, 120)}): ${err.message}`);
        markFailed(flightKey);
        return fallback(source);
      }
      await writeCached(width, hash, out);
      return { status: 200, type: 'image/webp', buf: out, cache: 'miss' };
    })().finally(() => inflight.delete(flightKey));
    inflight.set(flightKey, p);
    return p;
  }

  return { get, _mem: mem };
}
