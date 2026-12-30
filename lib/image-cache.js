// Kaynak sitelerin fotoğraflarını kendi sunucumuzdan sunar (hotlink yok).
// kadmec.com izni: fotoğraflar yalnızca bu sunucudan, XML'deki adreslerden indirilir ve bizde saklanır.
// - Her fotoğraf bir kez indirilir; sonraki turlarda yalnızca yeni adresler indirilir. Değişen fotoğraflar için
//   haftada bir koşullu istek (If-None-Match / If-Modified-Since) atılır; değişmediyse 304 döner, dosya yeniden inmez.
// - IMAGE_DIR tanımlıysa (ör. /app/storage/img; Easypanel'de /app/storage kalıcı birim olarak bağlanmalı) fotoğraflar dosya
//   olarak saklanır. Tanımlı değilse ya da yazılamıyorsa veritabanında (image_cache.bytes) tutulur; IMAGE_DIR sonradan
//   tanımlanınca veritabanındakiler kaynaktan yeniden indirilmeden dosyaya taşınır. Birim bağlanmadan dosyaya yazmak
//   her yeniden kurulumda dosyaları kaybettirip yeniden indirmeye yol açacağından varsayılan veritabanıdır.
// - İndirme eşitleme sırasında sırayla ve aralıklı yapılır; henüz inmemiş bir fotoğraf ilk istendiğinde tek seferlik indirilir.
// - irhaltarim.com.tr (Suca bayisi) fotoğrafları saklanmadan önce bize özgü biçimde yeniden düzenlenir (lib/photo-restyle.js:
//   1200×1200 açık zemin, WebP). image_cache.restyled: 0 = asıl fotoğraf, N = N. sürümle düzenlendi, -N = N. sürümde
//   düzenlenemedi (asıl fotoğraf saklı). Kimlik (/img/<kimlik>.<uzantı>) kaynak adresinden türediği için değişmez; uzantı .jpg
//   olsa da tür veritabanındaki content_type'tan (image/webp) sunulur. Koşullu kontrol 304 dönerse yeniden indirme / işleme yok;
//   kaynak fotoğraf değişirse yeni hâli indirilip yeniden düzenlenir.
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile, rename, access, unlink, constants } from 'node:fs/promises';
import path from 'node:path';
import { query, one, many } from './db.js';
import { acquireGate, dbGate } from './source-gate.js';
import { isLocalSource, WIDTHS, KARFO_PREFIXES, DEKA_PREFIXES } from './img-src.js';
import { variantHash } from './image-variants.js';
import { imageSize } from './image-size.js';
import { isRestyleSource, prepareForStore, RESTYLE_VERSION, RESTYLE_URL_SQL } from './photo-restyle.js';

export { isLocalSource };

/**
 * Yerel olarak saklanacak kaynaklar: kadmec.com fotoğrafları, Kadıoğlu / Kadmec / Nutmec ürünlerinin
 * magaza.atalarmakina.com fotoğrafları (platincdn.com, arena.platinmarket.com), Suca ürünlerinin irhaltarim.com.tr fotoğrafları
 * ve daha önce indirilmiş sucagarden.com.tr fotoğrafları (bkz. lib/img-src.js). Diğer adresler olduğu gibi kalır.
 */
const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
const ID_RE = /^[a-f0-9]{24}\.(jpg|png|webp|gif)$/;
const REVALIDATE_DAYS = 7;
// "Gösterildikçe indir" kaynakları (Emre'nin kararı, 2026-12-21): marintek.store fotoğrafları eşitlemede toplu indirilmez; ürün kartı /
// sayfası ilk istendiğinde (getImage) bir kez iner ve saklanır, küçültülmüş hâlleri /img/v varyantlarıdır. Adresleri içerik özetidir
// (/media/urun/<64 hex>-800.webp): değişmez, haftalık koşullu kontrol de yapılmaz.
// Saçar Makina (www.sacarmakina.com.tr) fotoğrafları da gösterildikçe iner; robots.txt Crawl-delay 30 nedeniyle bu sitedeki her indirme
// süreçler arası kapıdan (lib/source-gate.js; tarayıcıyla ortak) geçer: kapı doluysa istek bekletilmez (404, önbelleğe alınmaz),
// fotoğraf arka plan kuyruğunda 30 sn arayla iner ve sonraki gösterimde görünür.
// Teklif ürünlerinin (dıştan takma motorlar, lib/sync/teklif.js) distribütör fotoğrafları toplu indirilir (warmImages): ürün, en az bir
// fotoğrafı inene kadar gizli bekler (lib/sync/run.js releaseTeklifPhotos); bu yüzden "gösterildikçe indir" listesinde değildir.
// karfoshop.com ürün ve açıklama fotoğrafları (lib/img-src.js KARFO_PREFIXES) da gösterildikçe iner (disk dolmasın; yeni ürünlerin kapakları
// işçide önceden indirilir: lib/sync/karfo-store.js prefetchKarfoCovers). Kaynaklar CDN'dir; kapı kullanılmaz.
// dekamarine.com fotoğrafları (lib/img-src.js DEKA_PREFIXES; ~6.600 ürün) da gösterildikçe iner (Ticimax CDN; kapı kullanılmaz).
export const LAZY_SQL = "url NOT LIKE 'https://marintek.store/%'" + " AND url NOT LIKE 'https://www.sacarmakina.com.tr/%'" + [...KARFO_PREFIXES, ...DEKA_PREFIXES].map((p) => ` AND url NOT LIKE '${p}%'`).join('');
export const GATED_PREFIX = 'https://www.sacarmakina.com.tr/';
export const isLazySource = (url) => String(url || '').startsWith('https://marintek.store/') || String(url || '').startsWith(GATED_PREFIX) || [...KARFO_PREFIXES, ...DEKA_PREFIXES].some((p) => String(url || '').startsWith(p));
export const GATE_MS = 30_000; // Saçar robots.txt Crawl-delay 30 (değiştirilmez)
const GATE_QUEUE_MAX = 300;


/** Kaynak adresin yerel kimliği: adresin özetinden 24 hane + uzantı. */
export function imageId(url) {
  const ext = (String(url).toLowerCase().match(/\.(jpe?g|png|webp|gif)(?:\?|$)/)?.[1] || 'jpg').replace('jpeg', 'jpg');
  return `${createHash('sha256').update(String(url)).digest('hex').slice(0, 24)}.${ext}`;
}

/** Kaynak adresini sitede kullanılacak yerel adrese çevirir (izinli kaynak değilse adres olduğu gibi kalır). */
export const localUrl = (url) => (isLocalSource(url) ? `/img/${imageId(url)}` : url);

/**
 * Yalnız yerel saklanabilen fotoğraflar: { sources: kaynak adresleri (registerImages için), images: /img/... adresleri }.
 * Dış adres listeye girmez (hotlink yok).
 */
export function localPhotos(urls, max = 6) {
  const sources = [...new Set((urls || []).filter(isLocalSource))].slice(0, max);
  return { sources, images: sources.map(localUrl) };
}

// --- Dosya deposu ---------------------------------------------------------------------------
const DIR = process.env.IMAGE_DIR || '';
let dirOk = null; // null: henüz denenmedi
async function useFiles() {
  if (dirOk !== null) return dirOk;
  if (!DIR) return (dirOk = false);
  try {
    await mkdir(DIR, { recursive: true });
    await access(DIR, constants.W_OK);
    dirOk = true;
  } catch {
    dirOk = false;
  }
  return dirOk;
}
const fileOf = (id) => path.join(DIR, id); // id ID_RE'ye uyar; klasör dışına çıkamaz
async function writeImage(id, buf) {
  // Geçici ad süreçler (site + eşitleme işçisi) arasında çakışmaz; rename atomiktir, yarım dosya sunulmaz.
  const tmp = `${fileOf(id)}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    await writeFile(tmp, buf);
    await rename(tmp, fileOf(id));
  } catch (err) {
    await unlink(tmp).catch(() => {});
    throw err;
  }
}
const fileExists = (id) => access(fileOf(id)).then(() => true, () => false);
async function readImage(id) {
  try {
    return await readFile(fileOf(id));
  } catch {
    return null;
  }
}

/** Yerel adreslerin kaynaklarını kaydeder; indirme warmImages ya da ilk istekte yapılır. */
export async function registerImages(urls) {
  const list = [...new Set(urls.filter(isLocalSource))];
  for (let i = 0; i < list.length; i += 200) {
    const part = list.slice(i, i + 200);
    await query(`INSERT INTO image_cache (id, url) SELECT * FROM unnest($1::text[], $2::text[]) ON CONFLICT (id) DO NOTHING`, [part.map(imageId), part]);
  }
  return list.length;
}

const MAX_REDIRECTS = 3;

/**
 * Kaynaktan indirir. etag / lastModified verilirse koşullu istek atılır; değişmediyse { notModified: true } döner.
 * Yönlendirmeler elle izlenir (en çok 3 adım): her yeni adres yeniden izin listesinden geçer; iç ağa, http'ye ya da başka
 * bir alan adına giden yönlendirme reddedilir (SSRF önlemi). fetchImpl / allow: testler için.
 */
export async function downloadImage(url, { etag, lastModified } = {}, { fetchImpl = fetch, allow = isLocalSource, gateHop = 'wait' } = {}) {
  const headers = { 'user-agent': 'pesinkaca-sync/1.0 (+https://pesinkaca.com)', accept: 'image/*' };
  if (etag) headers['if-none-match'] = etag;
  if (lastModified) headers['if-modified-since'] = lastModified;
  let current = String(url);
  let res;
  for (let hop = 0; ; hop++) {
    if (!(await allow(current))) throw new Error('izin verilmeyen adres'); // allow eşzamanlı ya da Promise dönebilir
    // Kapılı kaynakta (Saçar, Crawl-delay 30) ilk isteğin kapısını çağıran alır; yönlendirmenin her adımı da kapıdan geçer.
    // gateHop 'wait' (arka plan kuyruğu, prefetchThumbs): kapı alınana kadar bekler. 'try' (web isteği, getImage): bir kez dener;
    // kapı doluysa beklemez, GATE_BUSY hatası atar (fotoğraf kuyruğa girer, başarısız sayılmaz).
    if (hop > 0 && current.startsWith(GATED_PREFIX)) {
      if (gateHop === 'try') {
        if ((await acquireGate(new URL(current).hostname, GATE_MS)) > 0) {
          const e = new Error('kapı dolu (yönlendirme)');
          e.code = 'GATE_BUSY';
          throw e;
        }
      } else await dbGate(new URL(current).hostname, GATE_MS)();
    }
    res = await fetchImpl(current, { headers, signal: AbortSignal.timeout(30_000), redirect: 'manual' });
    if (![301, 302, 303, 307, 308].includes(res.status)) break;
    const location = res.headers.get('location');
    await res.body?.cancel?.().catch(() => {});
    if (!location) throw new Error(`HTTP ${res.status} (adres yok)`);
    if (hop >= MAX_REDIRECTS) throw new Error('çok fazla yönlendirme');
    current = new URL(location, current).toString();
  }
  if (res.status === 304) return { notModified: true };
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!TYPES[type]) throw new Error(`beklenmeyen tür (${type || 'yok'})`);
  if (Number(res.headers.get('content-length')) > MAX_BYTES) throw new Error('dosya çok büyük');
  const buf = await readLimited(res, MAX_BYTES);
  if (!buf.length) throw new Error('dosya boş');
  return { type, buf, etag: res.headers.get('etag'), lastModified: res.headers.get('last-modified') };
}
// Testler indirme işlevini değiştirebilir (fetchImpl).
let downloadFetch = null;
export const setImageFetch = (fn) => {
  downloadFetch = fn;
};
const download = (url, opts, extra = {}) => downloadImage(url, opts, downloadFetch ? { ...extra, fetchImpl: downloadFetch } : extra);

/**
 * Yanıt gövdesini akış hâlinde okur; max baytı aşarsa okumayı keser (bağlantı iptal edilir) ve hata fırlatır.
 * Content-Length vermeyen ya da yanlış veren sunucuda da bellekte en çok max + bir parça tutulur.
 */
export async function readLimited(res, max = MAX_BYTES) {
  if (!res.body) return Buffer.alloc(0);
  const reader = res.body.getReader();
  const parts = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > max) {
        await reader.cancel().catch(() => {});
        throw new Error('dosya çok büyük');
      }
      parts.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      /* zaten bırakıldı */
    }
  }
  return Buffer.concat(parts, total);
}

/** Fotoğraf değişince eski küçültülmüş varyant dosyaları silinir (IMAGE_DIR/variants; bellek önbelleği 7 günde kendiliğinden yenilenir). */
async function dropVariants(id) {
  if (!DIR) return;
  const hash = variantHash(`l:${id}`);
  for (const w of WIDTHS) await unlink(path.join(DIR, 'variants', String(w), `${hash}.webp`)).catch(() => {});
}

/** Saklanacak fotoğrafı yazar (dosya ya da veritabanı) ve kaydı günceller; meta: kaynağın etag / lastModified bilgisi. */
async function store(row, img, meta) {
  let files = await useFiles();
  if (files) {
    try {
      await writeImage(row.id, img.buf);
    } catch (err) {
      // Disk dolu / izin yok: bu süreç boyunca veritabanına dönülür; indirme başarısız sayılmaz.
      console.error(`[image-cache] ${DIR} yazılamadı: ${err.message}; fotoğraflar veritabanında tutulacak.`);
      files = dirOk = false;
    }
  }
  await query(
    `UPDATE image_cache SET content_type=$2, bytes=$3, size=$4, etag=$5, last_modified=$6, in_file=$7, restyled=$8,
            fetched_at=now(), checked_at=now(), fail=0, last_error=NULL, width=$9, height=$10 WHERE id=$1`,
    [row.id, img.type, files ? null : img.buf, img.buf.length, meta.etag, meta.lastModified, files, img.restyled, imageSize(img.buf)?.width ?? null, imageSize(img.buf)?.height ?? null]
  );
  if (img.restyled) await dropVariants(row.id);
}

/** Bir kaydı indirip saklar (ya da koşullu istekle tazeler). Üç başarısızlıktan sonra o adres bir daha denenmez. */
async function fetchOne(row, conditional = false, { gateHop = 'wait' } = {}) {
  try {
    // Önceki sürümden kalan kayıtlarda etag / last_modified yoktur: indirme zamanı If-Modified-Since olarak gönderilir,
    // böylece eski fotoğrafların hepsi yeniden indirilmez.
    const lastModified = row.last_modified || (row.fetched_at ? new Date(row.fetched_at).toUTCString() : null);
    const r = await download(row.url, conditional ? { etag: row.etag, lastModified } : {}, { gateHop });
    if (r.notModified) {
      await query('UPDATE image_cache SET checked_at=now(), fail=0 WHERE id=$1', [row.id]);
      return 'same';
    }
    const img = await prepareForStore(row.url, r);
    await store(row, img, r);
    return { type: img.type, buf: img.buf };
  } catch (err) {
    if (err.code === 'GATE_BUSY') {
      enqueueGated(row); // başarısız sayılmaz; arka plan kuyruğu kapıyı bekleyerek indirir
      return null;
    }
    await query('UPDATE image_cache SET fail=fail+1, last_error=$2, checked_at=now() WHERE id=$1', [row.id, String(err.message).slice(0, 200)]);
    return null;
  }
}

/** Veritabanında tutulan fotoğrafları (klasör sonradan bağlandıysa) dosyaya taşır; kaynaktan yeniden indirmez. */
async function moveToFiles(log) {
  if (!(await useFiles())) return 0;
  let moved = 0;
  for (;;) {
    const rows = await many('SELECT id, bytes FROM image_cache WHERE bytes IS NOT NULL LIMIT 20');
    if (!rows.length) break;
    for (const r of rows) {
      try {
        await writeImage(r.id, r.bytes);
      } catch (err) {
        // Yazma hatasında döngü durur (aynı satırlar sonsuza dek seçilmesin); kalanlar veritabanında kalır.
        dirOk = false;
        log(`UYARI fotoğraflar: ${DIR} klasörüne yazılamadı (${err.message}); ${moved} fotoğraf taşındı, kalanlar veritabanında.`);
        return moved;
      }
      await query('UPDATE image_cache SET bytes=NULL, in_file=true WHERE id=$1', [r.id]);
      moved++;
    }
  }
  // Dosyası kaybolan kayıtlar (ör. birim bağlanmadan yazılmış dosyalar) yeniden indirilmek üzere işaretlenir.
  const lost = [];
  for (const r of await many('SELECT id FROM image_cache WHERE in_file')) if (!(await fileExists(r.id))) lost.push(r.id);
  if (lost.length) await query('UPDATE image_cache SET in_file=false, fetched_at=NULL WHERE id = ANY($1::text[])', [lost]);
  if (moved || lost.length) log(`fotoğraflar: ${moved} fotoğraf dosyaya taşındı${lost.length ? `, dosyası bulunamayan ${lost.length} fotoğraf yeniden indirilecek` : ''}.`);
  return moved;
}

/**
 * Eşitleme turunda çalışır: yeni fotoğrafları indirir, haftalık koşullu kontrol yapar. Hepsi sırayla ve aralıklıdır.
 * limit: bir turda en fazla yeni indirme; checkLimit: bir turda en fazla koşullu kontrol.
 */
export async function warmImages({ limit = 600, checkLimit = 150, restyleLimit = 40, delayMs = 400, log = () => {} } = {}) {
  await moveToFiles(log);
  if (DIR && !(await useFiles())) log(`UYARI fotoğraflar: ${DIR} klasörü yazılamıyor; fotoğraflar veritabanında tutuluyor.`);
  const pause = () => new Promise((r) => setTimeout(r, delayMs));
  const fresh = await many(`SELECT id, url FROM image_cache WHERE fetched_at IS NULL AND fail < 3 AND ${LAZY_SQL} ORDER BY created_at LIMIT $1`, [limit]);
  let ok = 0;
  // Veritabanındaki adres izin listesinden yeniden geçer (eski ya da elle eklenmiş kayıtlar indirilmez).
  const allowed = (row) => {
    if (isLocalSource(row.url)) return true;
    query('UPDATE image_cache SET fail=3, last_error=$2 WHERE id=$1', [row.id, 'izin verilmeyen adres']).catch(() => {});
    return false;
  };
  for (const row of fresh) {
    if (!allowed(row)) continue;
    if (await fetchOne(row)) ok++;
    await pause();
  }
  const restyled = await restyleStored({ limit: restyleLimit, log, pause });
  const stale = await many(
    `SELECT id, url, etag, last_modified, fetched_at FROM image_cache
      WHERE fetched_at IS NOT NULL AND fail < 3 AND ${LAZY_SQL} AND coalesce(checked_at, fetched_at) < now() - make_interval(days => $2)
      ORDER BY coalesce(checked_at, fetched_at) LIMIT $1`,
    [checkLimit, REVALIDATE_DAYS]
  );
  let changed = 0;
  for (const row of stale) {
    if (!allowed(row)) continue;
    const r = await fetchOne(row, true);
    if (r && r !== 'same') changed++;
    await pause();
  }
  if (restyled.total) log(`fotoğraflar: daha önce saklanmış ${restyled.total} irhaltarim fotoğrafından ${restyled.ok} tanesi yeniden düzenlendi.`);
  if (fresh.length || stale.length) log(`fotoğraflar: ${ok}/${fresh.length} yeni fotoğraf indirildi; ${stale.length} fotoğraf kontrol edildi, ${changed} tanesi değişmişti.`);
  return ok;
}

/**
 * Tek seferlik geçiş (sınırlı, tekrar çalıştırılabilir): düzenleme sürümü güncel olmayan irhaltarim fotoğrafları.
 * restyled = 0 (asıl fotoğraf saklı): saklı fotoğraf kaynağa gidilmeden düzenlenir. Eski bir sürümle düzenlenmiş ya da eski
 * sürümde düzenlenemeyenler kaynaktan yeniden indirilip düzenlenir (düzenlenmiş fotoğraf yeniden düzenlenmez).
 * -RESTYLE_VERSION (bu sürümde düzenlenemedi) yeniden denenmez; kaynak değişince haftalık kontrol yeniden dener.
 */
async function restyleStored({ limit = 40, log = () => {}, pause = async () => {} } = {}) {
  const rows = await many(
    `SELECT id, url, in_file, restyled FROM image_cache
      WHERE fetched_at IS NOT NULL AND fail < 3 AND url ~* $1 AND restyled <> $2 AND restyled <> -$2
      ORDER BY created_at LIMIT $3`,
    [RESTYLE_URL_SQL, RESTYLE_VERSION, limit]
  );
  let ok = 0;
  let total = 0;
  for (const row of rows) {
    if (!isRestyleSource(row.url) || !isLocalSource(row.url)) continue;
    total++;
    try {
      if (row.restyled === 0) {
        const cur = row.in_file ? await readImage(row.id) : (await one('SELECT bytes FROM image_cache WHERE id=$1', [row.id]))?.bytes;
        if (!cur) continue; // dosyası kayıp: moveToFiles yeniden indirmeye işaretler
        const img = await prepareForStore(row.url, { type: null, buf: cur });
        if (img.restyled === 0) break; // sharp yok: sonraki turda yeniden denenir
        if (img.restyled < 0) {
          await query('UPDATE image_cache SET restyled=$2 WHERE id=$1 AND restyled=0', [row.id, img.restyled]);
          continue;
        }
        let files = row.in_file && (await useFiles());
        if (files) {
          try {
            await writeImage(row.id, img.buf);
          } catch (err) {
            log(`UYARI fotoğraflar: ${DIR} klasörüne yazılamadı (${err.message}); yeniden düzenleme sonraki turda.`);
            break;
          }
        }
        await query(
          `UPDATE image_cache SET content_type=$2, bytes=$3, size=$4, in_file=$5, restyled=$6 WHERE id=$1 AND restyled=0`,
          [row.id, img.type, files ? null : img.buf, img.buf.length, Boolean(files), img.restyled]
        );
        await dropVariants(row.id);
        ok++;
      } else {
        const full = await one('SELECT id, url, etag, last_modified, fetched_at FROM image_cache WHERE id=$1', [row.id]);
        if (full && (await fetchOne(full))) ok++;
        await pause();
      }
    } catch (err) {
      log(`UYARI fotoğraflar: ${row.id} yeniden düzenlenemedi (${err.message}).`);
    }
  }
  return { ok, total };
}

// İlk istekte indirme: aynı anda en fazla 2 indirme, aynı fotoğraf için tek indirme.
let active = 0;
const waiting = [];
const inflight = new Map();
const slot = () => (active < 2 ? (active++, Promise.resolve()) : new Promise((r) => waiting.push(r)));
const release = () => (waiting.length ? waiting.shift()() : active--);

// Kapılı (Saçar) fotoğraf kuyruğu: sırayla, kapı alındıkça (en az 30 sn arayla) indirilir. Süreç kapanırsa sonraki gösterimde yeniden girer.
const gatedQueue = new Map();
let gatedRunning = false;
/** Kuyruktaki (kapı bekleyen) fotoğraf kimlikleri (testler için). */
export const gatedQueueIds = () => [...gatedQueue.keys()];
function enqueueGated(row) {
  if (gatedQueue.has(row.id) || gatedQueue.size >= GATE_QUEUE_MAX) return;
  gatedQueue.set(row.id, row);
  if (gatedRunning) return;
  gatedRunning = true;
  (async () => {
    try {
      while (gatedQueue.size) {
        // Sıradaki kayıt işlenene kadar kuyrukta kalır (aynı fotoğraf ikinci kez sıraya girmesin).
        const [qid, qrow] = gatedQueue.entries().next().value;
        try {
          await dbGate(new URL(qrow.url).hostname, GATE_MS)();
          const cur = await one('SELECT id, url, fetched_at, fail FROM image_cache WHERE id=$1', [qid]).catch(() => null);
          if (cur && !cur.fetched_at) await fetchOne(cur);
        } finally {
          gatedQueue.delete(qid);
        }
      }
    } catch {
      /* sonraki gösterimde yeniden denenir */
    } finally {
      gatedRunning = false;
    }
  })();
}

/**
 * Kayıtlı bir fotoğrafı şimdi indirir (kapı çağıranın sorumluluğunda; lib/sync/sacar-store.js prefetchThumbs). Zaten inmişse ya da
 * izinli kaynak değilse dokunmaz. Dönüş: true (indi) / false.
 */
export async function downloadStored(id) {
  if (!ID_RE.test(String(id))) return false;
  const row = await one('SELECT id, url, fetched_at, fail FROM image_cache WHERE id=$1', [id]);
  if (!row || row.fetched_at || !isLocalSource(row.url)) return false;
  const r = await fetchOne(row);
  return Boolean(r && r !== 'same');
}

/** Sitedeki /img/<kimlik> isteği için fotoğrafı döndürür: { type, buf } ya da null. */
export async function getImage(id) {
  if (!ID_RE.test(id)) return null;
  const row = await one('SELECT id, url, content_type, in_file, bytes, fetched_at, fail, checked_at FROM image_cache WHERE id=$1', [id]);
  if (!row) return null;
  if (row.fetched_at) {
    const buf = row.in_file ? await readImage(id) : row.bytes;
    if (buf) return { type: row.content_type, buf };
  }
  // Gösterildikçe inen (marintek) fotoğraf üç kez inemediyse günde bir yeniden denenir (kaynak geçici kapalıysa kalıcı bozulmasın).
  const retryLazy = isLazySource(row.url) && row.checked_at && Date.now() - new Date(row.checked_at).getTime() > 86_400_000;
  if ((row.fail >= 3 && !retryLazy) || !isLocalSource(row.url)) return null;
  if (String(row.url).startsWith(GATED_PREFIX) && !inflight.has(id)) {
    // Kapı şimdi alınamazsa beklemeden döner; fotoğraf kuyruğa girer. Alınırsa indirme hemen başlar (slot() kuyruğunda beklemez; kapı
    // alındıktan sonra bekleyip bir sonraki istekle 30 sn'den yakın düşmesin).
    if ((await acquireGate(new URL(row.url).hostname, GATE_MS).catch(() => GATE_MS)) > 0) {
      enqueueGated(row);
      return null;
    }
    inflight.set(
      id,
      fetchOne(row, false, { gateHop: 'try' })
        .then((r) => (r && r !== 'same' ? r : null))
        .finally(() => inflight.delete(id))
    );
  }
  if (!inflight.has(id)) {
    inflight.set(
      id,
      slot()
        .then(() => fetchOne(row))
        .then((r) => (r && r !== 'same' ? r : null))
        .finally(() => {
          release();
          inflight.delete(id);
        })
    );
  }
  return inflight.get(id);
}

/**
 * İnmiş fotoğrafların boyutu: Map(kimlik → { width, height, size }). Boyutu kayıtlı olmayanlar (eski kayıtlar) dosyadan / veritabanından
 * okunup yazılır (fill: false ise okunmaz ve yazılmaz, boyut null döner: salt okur rapor). Yalnız inmiş (fetched_at dolu) kayıtlar döner.
 */
export async function storedDims(ids, { fill = true } = {}) {
  const list = [...new Set((ids || []).filter((id) => ID_RE.test(String(id))))];
  const out = new Map();
  for (let i = 0; i < list.length; i += 500) {
    const rows = await many('SELECT id, size, width, height, in_file FROM image_cache WHERE id = ANY($1::text[]) AND fetched_at IS NOT NULL', [list.slice(i, i + 500)]);
    for (const r of rows) {
      let { width, height } = r;
      if ((width == null || height == null) && fill) {
        const buf = r.in_file ? await readImage(r.id) : (await one('SELECT bytes FROM image_cache WHERE id=$1', [r.id]))?.bytes;
        const d = buf ? imageSize(buf) : null;
        width = d?.width ?? 0;
        height = d?.height ?? 0;
        await query('UPDATE image_cache SET width=$2, height=$3 WHERE id=$1', [r.id, width, height]);
      }
      out.set(r.id, { width, height, size: Number(r.size) || 0 });
    }
  }
  return out;
}
