// karfoshop.com taraması: veritabanı tarafı (karfo_scans, karfo_items, karfo_details, source_gates; db/schema.sql).
// - runKarfoScan: tüm katalog listesi (Ticimax liste uç noktası, 100'lük ≈ 6 istek, ≥ 3 sn arayla ≈ 30 sn). Liste tamamen okunup
//   doğrulanmadan (lib/sync/karfo.js validateListing) hiçbir satır yazılmaz; geçerliyse tek işlemde karfo_items'a aktarılır. Eşitleme
//   (lib/sync/karfo-apply.js) her turda çağırır; en sık KARFO_INTERVAL_HOURS (2) saatte bir tarar.
// - runKarfoDetails: ürün sayfaları (yalnız yeni ürünler ve KARFO_DETAIL_DAYS (7) günden eski okunmuş sayfalar; kalınan yerden sürer).
//   scripts/sync.mjs saatte bir, en çok KARFO_DETAIL_MINUTES (30) dakika çalıştırır.
// - prefetchKarfoCovers: yeni karfo ürünlerinin kapak fotoğrafını sunucuya indirir (diğer fotoğraflar gösterildikçe iner).
// - Kendi danışma kilidi (SCAN_LOCK 772005): eşitleme (772001), marintek (772002), Saçar (772003) ve solarpanelim (772004) kilitlerinden ayrı.
import { pool, query, one, many } from '../db.js';
import { crawlListing, parseDetail, makeSession, karfoDelay, KARFO_HOST } from './karfo.js';
import { dbGate } from '../source-gate.js';
import { downloadStored } from '../image-cache.js';

export const SCAN_LOCK = 772005;
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);

/** Süreçler arası kapılı oturum (tarama + ürün sayfaları aynı kapıdan; en az KARFO_DELAY_MS). */
export const karfoSession = ({ fetchImpl = fetch, gate, sleep = sleepMs, env = process.env } = {}) =>
  makeSession({ fetchImpl, gate: gate || dbGate(KARFO_HOST, karfoDelay(env), sleep), sleep });

/** Son geçerli tarama: { id, finished_at, total, priced, in_stock } ya da null. */
export const lastDoneScan = () => one("SELECT id, finished_at, total, priced, in_stock FROM karfo_scans WHERE status='done' ORDER BY id DESC LIMIT 1");

/** Liste taraması zamanı geldi mi: son KARFO_INTERVAL_HOURS (2) saat içinde (geçerli ya da geçersiz) başlamış tarama yoksa. */
export async function scanDue(now = Date.now(), env = process.env) {
  const hours = num(env.KARFO_INTERVAL_HOURS, 2);
  const last = await one('SELECT started_at FROM karfo_scans ORDER BY id DESC LIMIT 1');
  return !last || now - new Date(last.started_at).getTime() >= (hours - 0.25) * 3600_000;
}

/** Taramanın ürünleri (yalnız o taramada görülenler). */
export async function loadKarfoItems(scanId) {
  return (await many('SELECT data FROM karfo_items WHERE scan_id = $1', [scanId])).map((r) => r.data);
}

/** Okunmuş ürün sayfaları: Map(karfoshop ürün kimliği → ayrıştırılmış sayfa) (yalnız status 'ok'). */
export async function karfoDetails() {
  return new Map((await many("SELECT id, data FROM karfo_details WHERE status = 'ok'")).map((r) => [Number(r.id), r.data]));
}

/** Liste taraması. Dönüş: { id, status ('done' | 'invalid'), total, note } ya da { skipped }. Geçersiz tarama son geçerli durumu bozmaz. */
export async function runKarfoScan({ fetchImpl = fetch, sleep = sleepMs, gate, log = () => {}, env = process.env } = {}) {
  const c = await pool().connect();
  c.on('error', () => {});
  if (!(await c.query('SELECT pg_try_advisory_lock($1) AS ok', [SCAN_LOCK])).rows[0].ok) {
    c.release();
    return { skipped: 'Başka bir karfo taraması sürüyor.' };
  }
  try {
    await query("UPDATE karfo_scans SET status='invalid', finished_at=coalesce(finished_at, now()), note='yarıda kaldı (süreç kapandı)' WHERE status='running'");
    const prev = await one("SELECT total FROM karfo_scans WHERE status='done' ORDER BY id DESC LIMIT 1");
    const scan = await one('INSERT INTO karfo_scans DEFAULT VALUES RETURNING id');
    const t0 = Date.now();
    let r;
    try {
      r = await crawlListing({ session: karfoSession({ fetchImpl, gate, sleep, env }), prevTotal: Number(prev?.total) || 0, log });
    } catch (err) {
      await query("UPDATE karfo_scans SET finished_at=now(), status='invalid', note=$2 WHERE id=$1", [scan.id, String(err.message).slice(0, 500)]);
      log(`HATA karfo tarama #${scan.id}: ${err.message}. Fiyat/stok son geçerli taramadaki gibi kaldı.`);
      return { id: scan.id, status: 'invalid', note: err.message };
    }
    const priced = r.items.filter((i) => i.price > 0).length;
    const inStock = r.items.filter((i) => i.inStock).length;
    // Tek işlemde aktarım: tarama ya tamamen geçerli olur ya hiç.
    const tx = await pool().connect();
    try {
      await tx.query('BEGIN');
      for (let i = 0; i < r.items.length; i += 500) {
        const part = r.items.slice(i, i + 500);
        await tx.query(
          `INSERT INTO karfo_items (id, scan_id, data, seen_at) SELECT u.id, $3, u.d, now() FROM unnest($1::bigint[], $2::jsonb[]) AS u(id, d)
           ON CONFLICT (id) DO UPDATE SET scan_id = EXCLUDED.scan_id, data = EXCLUDED.data, seen_at = now()`,
          [part.map((x) => x.id), part.map((x) => JSON.stringify(x)), scan.id]
        );
      }
      await tx.query("UPDATE karfo_scans SET finished_at=now(), status='done', total=$2, priced=$3, in_stock=$4, pages=$5 WHERE id=$1", [scan.id, r.items.length, priced, inStock, r.pages]);
      await tx.query('COMMIT');
    } catch (err) {
      await tx.query('ROLLBACK').catch(() => {});
      await query("UPDATE karfo_scans SET finished_at=now(), status='invalid', note=$2 WHERE id=$1", [scan.id, `aktarım: ${String(err.message).slice(0, 480)}`]);
      throw err;
    } finally {
      tx.release();
    }
    log(`karfo tarama #${scan.id}: ${r.items.length} ürün (${priced} fiyatlı, ${inStock} stokta), ${r.pages} istek, ${Math.round((Date.now() - t0) / 1000)} sn.`);
    return { id: scan.id, status: 'done', total: r.items.length };
  } finally {
    await c.query('SELECT pg_advisory_unlock($1)', [SCAN_LOCK]).catch(() => {});
    c.release();
  }
}

/**
 * Okunacak ürün sayfaları: fresh = son taramada olup sayfası hiç okunmamış (ya da 5 kezden az okunamamış; kaldırılmış görünenler 7 günde
 * bir) ürünler, stoktakiler önce; stale = KARFO_DETAIL_DAYS (7) günden eski okunmuş sayfalar (en eskiden). [{ id, url }]
 */
export async function detailWanted(scanId, env = process.env) {
  const days = num(env.KARFO_DETAIL_DAYS, 7);
  const rows = await many(
    `SELECT i.id, i.data->>'url' AS url, (i.data->>'inStock')::boolean AS in_stock, d.status, d.fail, d.tried_at
       FROM karfo_items i LEFT JOIN karfo_details d ON d.id = i.id WHERE i.scan_id = $1 AND i.data->>'url' IS NOT NULL`,
    [scanId]
  );
  return planDetails(rows, { days });
}

/** detailWanted'ın saf kısmı (testler için). */
export function planDetails(rows, { days = 7, now = Date.now() } = {}) {
  const age = (r) => now - new Date(r.tried_at).getTime();
  const fresh = rows.filter((r) => !r.status || (r.status === 'failed' && r.fail < 5) || (r.status === 'gone' && age(r) > 7 * 86400_000));
  fresh.sort((a, b) => Number(Boolean(b.in_stock)) - Number(Boolean(a.in_stock)));
  const stale = rows.filter((r) => r.status === 'ok' && age(r) > days * 86400_000).sort((a, b) => new Date(a.tried_at) - new Date(b.tried_at));
  return { fresh: fresh.map((r) => ({ id: Number(r.id), url: r.url })), stale: stale.map((r) => ({ id: Number(r.id), url: r.url })) };
}

const writeDetail = async ({ id, url, status, data }) =>
  query(
    `INSERT INTO karfo_details (id, url, status, data, fail, tried_at) VALUES ($1, $2, $3, $4, CASE WHEN $3 = 'failed' THEN 1 ELSE 0 END, now())
     ON CONFLICT (id) DO UPDATE SET url = EXCLUDED.url, status = EXCLUDED.status, tried_at = now(),
       data = CASE WHEN EXCLUDED.status = 'ok' THEN EXCLUDED.data ELSE karfo_details.data END,
       fail = CASE WHEN EXCLUDED.status = 'failed' THEN karfo_details.fail + 1 ELSE 0 END`,
    [id, url, status, status === 'ok' ? JSON.stringify(data) : null]
  );

/**
 * Ürün sayfaları turu. Dönüş: { ok, fresh (ilk kez okunan), gone, failed, want, stopped }. Okunamayan sayfa ürünü etkilemez (sonraki turda
 * yeniden denenir; önceki okunmuş verisi korunur); 404/410 'gone'. Art arda 10 hata olursa tur bırakılır (site sorunu).
 */
export async function runKarfoDetails({ fetchImpl = fetch, sleep = sleepMs, gate, maxMinutes, log = () => {}, env = process.env } = {}) {
  const scan = await lastDoneScan();
  if (!scan) return { ok: 0, fresh: 0, gone: 0, failed: 0, want: 0 };
  const { fresh, stale } = await detailWanted(scan.id, env);
  const want = [...fresh.map((x) => ({ ...x, first: true })), ...stale];
  if (!want.length) return { ok: 0, fresh: 0, gone: 0, failed: 0, want: 0 };
  const deadline = Date.now() + num(maxMinutes ?? env.KARFO_DETAIL_MINUTES, 30) * 60_000;
  const session = karfoSession({ fetchImpl, gate, sleep, env });
  const out = { ok: 0, fresh: 0, gone: 0, failed: 0, want: want.length, stopped: false };
  if (fresh.length) log(`karfo: ${fresh.length} yeni ürünün sayfası okunacak (~${Math.ceil((fresh.length * (karfoDelay(env) + 1000)) / 60000)} dk)${stale.length ? `, ${stale.length} eski sayfa tazelenecek` : ''}.`);
  let streak = 0;
  for (const w of want) {
    if (Date.now() > deadline) {
      out.stopped = true;
      break;
    }
    try {
      const r = await session.getHtml(w.url);
      if (r.status === 404 || r.status === 410) {
        await writeDetail({ id: w.id, url: w.url, status: 'gone' });
        out.gone++;
        streak = 0;
        continue;
      }
      const d = r.status === 200 ? parseDetail(r.body) : null;
      if (!d || d.id !== w.id) throw new Error(r.status === 200 ? 'ürün sayfası tanınmadı' : `HTTP ${r.status}`);
      await writeDetail({ id: w.id, url: w.url, status: 'ok', data: d });
      out.ok++;
      if (w.first) out.fresh++;
      streak = 0;
    } catch (err) {
      await writeDetail({ id: w.id, url: w.url, status: 'failed' }).catch(() => {});
      out.failed++;
      if (++streak >= 10) {
        log(`UYARI karfo: art arda 10 ürün sayfası okunamadı (son hata: ${err.message}); tur bırakıldı.`);
        out.stopped = true;
        break;
      }
    }
  }
  log(`karfo ürün sayfaları: ${out.ok} okundu (${out.fresh} yeni), ${out.gone} kaldırılmış, ${out.failed} okunamadı${out.stopped ? '; kalanlar sonraki turda' : ''}.`);
  return out;
}

/** Yeni karfo ürünlerinin inmemiş kapak fotoğrafları (en çok `max`, istekler arası `delayMs`). Dönüş: inen sayısı. */
export async function prefetchKarfoCovers({ max = 100, delayMs = 1000, log = () => {} } = {}) {
  const rows = await many(
    `SELECT ic.id FROM products p JOIN image_cache ic ON p.thumb LIKE '/img/%' AND ic.id = substr(p.thumb, 6)
      WHERE p.source = 'karfo' AND ic.fetched_at IS NULL AND ic.fail < 3 ORDER BY p.in_stock DESC, p.created_at LIMIT $1`,
    [max]
  );
  let ok = 0;
  for (const r of rows) {
    if (await downloadStored(r.id).catch(() => false)) ok++;
    await sleepMs(delayMs);
  }
  if (rows.length) log(`karfo: ${ok}/${rows.length} kapak fotoğrafı indirildi.`);
  return ok;
}
