// Google feed'ine özel görsel sürümü: /img/g/<kimlik> (lib/feed-image-rule.js kuralı; Emre'nin kararı, 2026-12-28).
// Sitedeki /img/<kimlik> ve /img/v/... adresleri ve görselleri değişmez; bu adres yalnız feed'de (g:image_link) kullanılır.
// - Yalnız inmiş, ölçülmüş ve kuralda "small" sınıfındaki (kenarı < 500, uzun kenarı ≥ 250) yerel fotoğraf için üretilir; iki kenarı
//   zaten yeterliyse asıl adrese (302) yönlenir, diğer her durumda 404 (açık dönüştürücü değildir).
// - Üretim lib/photo-restyle.js feedCanvasImage ile; aynı anda tek iş (irhaltarim düzenlemesiyle ortak sıra), en çok 8 bekleyen; dolunca
//   503 (Google sonra yeniden dener).
// - Önbellek: IMAGE_DIR yazılabiliyorsa IMAGE_DIR/feed/<özet>.webp (özet = kural + asıl fotoğrafın içerik özeti: fotoğraf ya da kural
//   değişirse yeni dosya; 30 günden eski dosyalar günde bir silinir). Yoksa bellekte bayt sınırlı LRU (FEED_IMG_MEM_MB, varsayılan 8).
//   Bir sürüm ~20–60 KB'tır (açık zemin iyi sıkışır).
// Bağımlılıklar dışarıdan verilir (testlenebilir); veritabanına doğrudan bağlanmaz.
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile, rename, unlink, stat, readdir, access, constants } from 'node:fs/promises';
import path from 'node:path';
import { byteLru, loadSharp } from './image-variants.js';
import { feedCanvasImage } from './photo-restyle.js';
import { feedImageRule, imageClass } from './feed-image-rule.js';

const ID_RE = /^[a-f0-9]{24}\.(jpg|png|webp|gif)$/;
const PRUNE_AGE_MS = 30 * 24 * 3600 * 1000;
const FAIL_TTL_MS = 10 * 60 * 1000;
export const FEED_IMG_VERSION = 1;

/** Basit sıra: aynı anda n iş; maxWaiting aşılırsa null. */
function limiter(n, maxWaiting) {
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

/**
 * deps:
 *   getDims(id) -> { width, height } | null      inmiş fotoğrafın boyutu (lib/image-cache.js storedDims)
 *   getLocal(id) -> { type, buf } | null          saklı asıl fotoğraf (lib/image-cache.js getImage)
 *   sharp, dir ('' → bellek), memBytes, rule, maxWaiting, transform (test için)
 * get(id) → { status: 200, type, buf, cache } | { status: 302, location } | { status: 404 } | { status: 503 }
 */
export function createFeedImageService({ getDims, getLocal, sharp = loadSharp, dir = '', memBytes = 8 * 1024 * 1024, rule = feedImageRule(), maxWaiting = 8, transform = feedCanvasImage, log = console.error } = {}) {
  const mem = byteLru(memBytes, 1024 * 1024, PRUNE_AGE_MS);
  const queue = limiter(1, maxWaiting);
  const failed = new Map();
  const inflight = new Map();
  let dirOk = null;
  let lastPrune = 0;
  const ruleKey = `${FEED_IMG_VERSION}:${rule.min}:${rule.maxUpscale}:${rule.maxCanvas}`;

  async function useDir() {
    if (dirOk !== null) return dirOk;
    if (!dir) return (dirOk = false);
    try {
      await mkdir(dir, { recursive: true });
      await access(dir, constants.W_OK);
      dirOk = true;
    } catch (err) {
      log(`[feed-image] ${dir} yazılamıyor (${err.message}); sürümler bellekte tutulacak.`);
      dirOk = false;
    }
    return dirOk;
  }
  const fileOf = (hash) => path.join(dir, `${hash}.webp`); // hash onaltılık: klasör dışına çıkılamaz

  async function readCached(hash) {
    if (await useDir()) return readFile(fileOf(hash)).catch(() => null);
    return mem.get(hash);
  }
  async function writeCached(hash, buf) {
    if (await useDir()) {
      const f = fileOf(hash);
      const tmp = `${f}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
      try {
        await writeFile(tmp, buf);
        await rename(tmp, f);
      } catch (err) {
        await unlink(tmp).catch(() => {});
        log(`[feed-image] sürüm yazılamadı: ${err.message}`);
        mem.set(hash, buf);
      }
      prune();
      return;
    }
    mem.set(hash, buf);
  }
  // Günde en çok bir kez: 30 günden eski sürüm dosyaları silinir (Google'ın son 30 günde istemediği sürümler; istenirse yeniden üretilir).
  function prune() {
    if (Date.now() - lastPrune < 24 * 3600 * 1000) return;
    lastPrune = Date.now();
    (async () => {
      let removed = 0;
      for (const n of await readdir(dir).catch(() => [])) {
        const f = path.join(dir, n);
        const st = await stat(f).catch(() => null);
        if (st && Date.now() - st.mtimeMs > PRUNE_AGE_MS && (await unlink(f).then(() => true, () => false))) removed++;
      }
      if (removed) log(`[feed-image] ${removed} eski sürüm silindi.`);
    })().catch(() => {});
  }

  async function get(id) {
    id = String(id || '');
    if (!ID_RE.test(id)) return { status: 404 };
    const d = await getDims(id);
    const c = d ? imageClass(d, rule) : 'unknown';
    if (c === 'ok') return { status: 302, location: `/img/${id}` };
    if (c !== 'small') return { status: 404 };
    if (inflight.has(id)) return inflight.get(id);
    const p = (async () => {
      const src = await getLocal(id).catch(() => null);
      if (!src?.buf) return { status: 404 };
      const hash = createHash('sha256').update(ruleKey).update('\0').update(src.buf).digest('hex').slice(0, 32);
      const hit = await readCached(hash);
      if (hit) return { status: 200, type: 'image/webp', buf: hit, cache: 'hit' };
      const t = failed.get(hash);
      if (t && t > Date.now()) return { status: 404 };
      const s = await sharp();
      if (!s) return { status: 503 };
      const job = queue(() => transform(s, src.buf, rule));
      if (!job) return { status: 503 };
      let out;
      try {
        out = await job;
      } catch (err) {
        log(`[feed-image] ${id} sürümü üretilemedi: ${err.message}`);
        if (failed.size > 2000) failed.clear();
        failed.set(hash, Date.now() + FAIL_TTL_MS);
        return { status: 404 };
      }
      await writeCached(hash, out.buf);
      return { status: 200, type: 'image/webp', buf: out.buf, cache: 'miss' };
    })().finally(() => inflight.delete(id));
    inflight.set(id, p);
    return p;
  }

  return { get, _mem: mem };
}
