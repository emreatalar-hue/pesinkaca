// Saçar Makina taraması: veritabanı tarafı (sacar_scans, sacar_items, sacar_details, source_gates; db/schema.sql).
// - runSacarScan: bayi girişi + ana kategorilerin liste sayfaları (~30 sayfa, 30 sn arayla ≈ 15 dk). Liste tamamen okunup doğrulanmadan
//   hiçbir satır yazılmaz; geçerliyse tek işlemde sacar_items'a aktarılır (yarım tur yanlış fiyat yayınlamaz). Ardından onListed
//   çağrılır (eşitleme fiyat/stoğu hemen uygular) ve yeni ürünlerin ürün sayfaları okunur (her biri bir kez; kalınan yerden sürer).
// - Kendi danışma kilidi vardır (SCAN_LOCK; eşitleme 772001 ve marintek 772002 kilitlerinden ayrı): marintek taramasıyla aynı anda
//   çalışabilir, birbirini beklemez.
// - İstek aralığı kapısı (dbGate / tryGate): sacarmakina.com.tr'ye giden tüm istekler (tarayıcı + gösterildikçe inen fotoğraflar, ayrı
//   süreçlerde olsa da) en az 30 sn aralıklıdır.
// - Takvim: lib/sync/sacar-schedule.js; scripts/sync.mjs dakikada bir sacarDue ile bakar.
import { pool, query, one, many } from '../db.js';
import { crawlListings, crawlDetails, makeSession, sacarCredentials, sacarDelay, SACAR_HOST } from './sacar.js';
import { sacarDue } from './sacar-schedule.js';
import { dbGate as gateFor } from '../source-gate.js';
import { downloadStored } from '../image-cache.js';

export const SCAN_LOCK = 772003;
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

/** Süreçler arası bekleyen kapı (tarayıcı): kapı alınana kadar bekler (lib/source-gate.js). */
export const dbGate = (ms = sacarDelay(), sleep = sleepMs, host = SACAR_HOST) => gateFor(host, ms, sleep);

/** Yarıda kalmış (süreç kapanmış) taramalar geçersiz sayılır (yalnız tarama kilidi alınabiliyorsa). */
export async function cleanupStaleScans() {
  const c = await pool().connect();
  try {
    if (!(await c.query('SELECT pg_try_advisory_lock($1) AS ok', [SCAN_LOCK])).rows[0].ok) return 0;
    try {
      return (await c.query("UPDATE sacar_scans SET status='invalid', finished_at=coalesce(finished_at, now()), note='yarıda kaldı (süreç kapandı)' WHERE status='running'")).rowCount;
    } finally {
      await c.query('SELECT pg_advisory_unlock($1)', [SCAN_LOCK]).catch(() => {});
    }
  } finally {
    c.release();
  }
}

/** Takvime göre tarama zamanı geldi mi. */
export async function scanDue(now = new Date()) {
  return sacarDue(now, await many('SELECT started_at, status FROM sacar_scans ORDER BY id DESC LIMIT 20'));
}

/** Son geçerli tarama: { id, finished_at, applied_at, total, priced, in_stock } ya da null. */
export const lastDoneScan = () => one("SELECT id, finished_at, applied_at, total, priced, in_stock FROM sacar_scans WHERE status='done' ORDER BY id DESC LIMIT 1");

/** Taramanın ürünleri (yalnız o taramada görülenler): [{ code, slug, url, title, net, inStock, image, cats }]. */
export async function loadSacarItems(scanId) {
  return (await many('SELECT data FROM sacar_items WHERE scan_id = $1', [scanId])).map((r) => r.data);
}

/** Okunmuş ürün sayfaları: Map(KOD → ürün) (yalnız status 'ok'). codes verilmezse hepsi. */
export async function detailData(codes = null) {
  const rows = codes
    ? await many("SELECT code, data FROM sacar_details WHERE status = 'ok' AND code = ANY($1::text[])", [codes])
    : await many("SELECT code, data FROM sacar_details WHERE status = 'ok'");
  return new Map(rows.map((r) => [r.code, r.data]));
}

const writeDetail = async ({ code, url, status, product }) => {
  await query(
    `INSERT INTO sacar_details (code, url, status, data, fail, tried_at) VALUES ($1, $2, $3, $4, CASE WHEN $3 = 'failed' THEN 1 ELSE 0 END, now())
     ON CONFLICT (code) DO UPDATE SET url = EXCLUDED.url, status = EXCLUDED.status, tried_at = now(),
       data = CASE WHEN EXCLUDED.status = 'ok' THEN EXCLUDED.data ELSE sacar_details.data END,
       fail = CASE WHEN EXCLUDED.status = 'failed' THEN sacar_details.fail + 1 ELSE 0 END`,
    [code, url, status, status === 'ok' ? JSON.stringify(product) : null]
  );
};

/** Ürün sayfası okunacak kodlar (lib/sync/sacar-apply.js detailWanted; sırayla, stoktakiler önce). */
async function wanted(scanId) {
  const { detailWanted } = await import('./sacar-apply.js');
  return detailWanted(scanId);
}

/**
 * Ürün sayfaları turu (yeni ürünler; girişsiz okunur, fiyat okunmaz). session verilmezse yeni oturum. Dönüş: { ok, gone, failed, want }.
 */
export async function runDetails({ session, scanId, fetchImpl = fetch, gate, sleep = sleepMs, maxHours = Number(process.env.SACAR_DETAIL_HOURS) > 0 ? Number(process.env.SACAR_DETAIL_HOURS) : 8, log = () => {} } = {}) {
  const want = await wanted(scanId);
  if (!want.length) return { ok: 0, gone: 0, failed: 0, want: 0 };
  const s = session || makeSession({ fetchImpl, gate: gate || dbGate(sacarDelay(), sleep) });
  log(`saçar: ${want.length} yeni ürünün sayfası okunacak (~${Math.ceil((want.length * sacarDelay()) / 60000)} dk).`);
  const r = await crawlDetails({ session: s, want, onDetail: writeDetail, deadline: Date.now() + maxHours * 3600_000, log });
  log(`saçar ürün sayfaları: ${r.ok} okundu, ${r.gone} kaldırılmış, ${r.failed} okunamadı${r.stopped ? '; süre doldu, kalanlar sonraki turda' : ''}.`);
  return { ...r, want: want.length };
}

/**
 * Tam tur. Dönüş: { id, status ('done' | 'invalid'), total, pages, note, details } ya da { skipped }.
 * onListed: liste geçerli aktarıldıktan sonra (ürün sayfaları okunmadan önce) çağrılır.
 */
export async function runSacarScan({ fetchImpl = fetch, sleep = sleepMs, gate, log = () => {}, onListed = async () => {}, details = true, env = process.env } = {}) {
  const creds = sacarCredentials(env);
  if (!creds) return { skipped: 'Saçar kapalı (SACAR_EPOSTA / SACAR_SIFRE tanımlı değil).' };
  const c = await pool().connect();
  c.on('error', () => {});
  if (!(await c.query('SELECT pg_try_advisory_lock($1) AS ok', [SCAN_LOCK])).rows[0].ok) {
    c.release();
    return { skipped: 'Başka bir Saçar taraması sürüyor.' };
  }
  let scan = null;
  try {
    await query("UPDATE sacar_scans SET status='invalid', finished_at=coalesce(finished_at, now()), note='yarıda kaldı (süreç kapandı)' WHERE status='running'");
    const prev = await one("SELECT total FROM sacar_scans WHERE status='done' ORDER BY id DESC LIMIT 1");
    scan = await one('INSERT INTO sacar_scans DEFAULT VALUES RETURNING id');
    log(`saçar tarama #${scan.id} başladı.`);
    const session = makeSession({ fetchImpl, gate: gate || dbGate(sacarDelay(), sleep) });
    let r;
    try {
      r = await crawlListings({ session, creds, prevTotal: Number(prev?.total) || 0, sleep, log });
    } catch (err) {
      // Mesajlarda giriş bilgisi yoktur (lib/sync/sacar.js login).
      await query("UPDATE sacar_scans SET finished_at=now(), status='invalid', note=$2 WHERE id=$1", [scan.id, String(err.message).slice(0, 500)]);
      log(`HATA saçar tarama #${scan.id}: ${err.message}. Hiçbir fiyat yazılmadı.`);
      return { id: scan.id, status: 'invalid', note: err.message };
    }
    const priced = r.items.filter((i) => i.net > 0).length;
    const inStock = r.items.filter((i) => i.inStock).length;
    // Tek işlemde aktarım: tarama ya tamamen geçerli olur ya hiç.
    const tx = await pool().connect();
    try {
      await tx.query('BEGIN');
      for (let i = 0; i < r.items.length; i += 500) {
        const part = r.items.slice(i, i + 500);
        await tx.query(
          `INSERT INTO sacar_items (code, scan_id, data, seen_at) SELECT u.c, $3, u.d, now() FROM unnest($1::text[], $2::jsonb[]) AS u(c, d)
           ON CONFLICT (code) DO UPDATE SET scan_id = EXCLUDED.scan_id, data = EXCLUDED.data, seen_at = now()`,
          [part.map((x) => x.code), part.map((x) => JSON.stringify(x)), scan.id]
        );
      }
      await tx.query("UPDATE sacar_scans SET finished_at=now(), status='done', total=$2, priced=$3, in_stock=$4, pages=$5 WHERE id=$1", [scan.id, r.items.length, priced, inStock, r.pages]);
      await tx.query('COMMIT');
    } catch (err) {
      await tx.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      tx.release();
    }
    log(`saçar tarama #${scan.id} tamamlandı: ${r.items.length} ürün (${r.pages} liste sayfası), fiyatlı ${priced}, stokta ${inStock}.`);
    await onListed({ id: scan.id });
    let d = null;
    if (details) {
      try {
        d = await runDetails({ session, scanId: scan.id, log });
      } catch (err) {
        log(`HATA saçar ürün sayfaları: ${err.message}. Okunanlar saklandı, kalanlar sonraki turda.`);
      }
    }
    return { id: scan.id, status: 'done', total: r.items.length, pages: r.pages, priced, inStock, details: d };
  } catch (err) {
    if (scan) await query("UPDATE sacar_scans SET finished_at=now(), status='invalid', note=$2 WHERE id=$1 AND status='running'", [scan.id, String(err.message).slice(0, 500)]).catch(() => {});
    log(`HATA saçar tarama${scan ? ` #${scan.id}` : ''}: ${err.message}. Ürünlere dokunulmadı.`);
    return { id: scan?.id ?? null, status: 'invalid', note: err.message };
  } finally {
    await c.query('SELECT pg_advisory_unlock($1)', [SCAN_LOCK]).catch(() => {});
    c.release();
  }
}

/** Yarım kalmış ürün sayfası turu (tarama dilimi dışında, en sık saatte bir): bekleyen yeni ürün varsa sürdürür. */
export async function resumeDetails({ log = () => {}, env = process.env, ...opts } = {}) {
  if (!sacarCredentials(env)) return { skipped: 'kapalı' };
  const scan = await lastDoneScan();
  if (!scan) return { skipped: 'tarama yok' };
  const c = await pool().connect();
  c.on('error', () => {});
  if (!(await c.query('SELECT pg_try_advisory_lock($1) AS ok', [SCAN_LOCK])).rows[0].ok) {
    c.release();
    return { skipped: 'Başka bir Saçar taraması sürüyor.' };
  }
  try {
    return await runDetails({ scanId: scan.id, log, ...opts });
  } finally {
    await c.query('SELECT pg_advisory_unlock($1)', [SCAN_LOCK]).catch(() => {});
    c.release();
  }
}

/**
 * Yeni Saçar ürünlerinin kapak fotoğrafları (thumb) kapıdan geçerek (en az 30 sn arayla) sunucuya indirilir: ürün kartı ve Google feed
 * saatlerce boş kalmasın. Kapak fotoğrafı inene kadar ürün feed'e, ana sayfaya ve vitrinlere girmez (lib/photo-ready.js); ürün sayfası
 * ve kategoride görünür. Süre sınırlı (maxMinutes); kalanlar sonraki turda ya da ilk gösterimde. Dönüş: { ok, failed, left }.
 */
export async function prefetchThumbs({ gate, sleep = sleepMs, maxMinutes = 60, limit = 500, log = () => {}, download = downloadStored } = {}) {
  const rows = await many(
    `SELECT ic.id, bool_or(p.in_stock) AS st, min(p.created_at) AS at FROM products p JOIN image_cache ic ON p.thumb = '/img/' || ic.id
      WHERE p.source = 'sacar' AND ic.fetched_at IS NULL AND ic.fail < 3 AND NOT p.pending AND ic.url LIKE 'https://www.sacarmakina.com.tr/%'
      GROUP BY ic.id ORDER BY st DESC, at LIMIT $1`,
    [limit]
  );
  const g = gate || dbGate(sacarDelay(), sleep);
  const until = Date.now() + maxMinutes * 60_000;
  let ok = 0;
  let failed = 0;
  for (const r of rows) {
    if (Date.now() >= until) break;
    await g();
    if (await download(r.id).catch(() => false)) ok++;
    else failed++;
  }
  const left = rows.length - ok - failed;
  if (rows.length) log(`saçar kapak fotoğrafları: ${ok} indirildi, ${failed} inemedi${left ? `, ${left} sonraki turda` : ''}.`);
  return { ok, failed, left };
}
