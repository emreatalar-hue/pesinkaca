// dekamarine.com taraması: veritabanı tarafı (deka_scans, deka_items, deka_details, source_gates; db/schema.sql). marintek gibi ayrı iş
// (scripts/sync.mjs); eşitleme (lib/sync/deka-apply.js) yalnız son geçerli taramayı uygular, sayfa okumaz.
// - runDekaScan: tüm katalog listesi (Ticimax liste uç noktası, 100'lük ≈ 67 istek, DEKA_DELAY_MS (4 sn) arayla ≈ 5 dk). Liste tamamen
//   okunup doğrulanmadan (lib/sync/ticimax.js validateListing) hiçbir satır yazılmaz; geçerliyse tek işlemde deka_items'a aktarılır.
//   Zaman: en sık DEKA_INTERVAL_HOURS (2) saatte bir, saatin DEKA_SCAN_MINUTE (23). dakikasından sonra (atalarmarine.com da aynı siteyi
//   okuyor: tam saatlerden kaçınılır, iki sitenin taraması aynı anda başlamasın).
// - runDekaDetails: ürün sayfaları (yalnız yeni ürünler — stoktakiler önce — ve DEKA_DETAIL_DAYS (14) günden eski sayfalar; kalınan yerden
//   sürer). İşçi saatte bir en çok DEKA_DETAIL_MINUTES (45) dk çalıştırır; ilk yükleme ~6.600 sayfa ≈ 8–9 saat, ürünler her turdan sonra
//   eşitlemeyle eklenir (kademeli görünür).
// - prefetchDekaCovers: yeni deka ürünlerinin kapak fotoğrafını sunucuya indirir (diğer fotoğraflar gösterildikçe iner).
// - Kendi danışma kilidi (SCAN_LOCK 772006): eşitleme (772001), marintek (772002), Saçar (772003), solarpanelim (772004), karfo (772005) ayrı.
import { pool, query, one, many } from '../db.js';
import { crawlListing, parseDetail, makeSession, dekaDelay, DEKA_HOST } from './deka.js';
import { planDetails } from './karfo-store.js';
import { dbGate } from '../source-gate.js';
import { downloadStored } from '../image-cache.js';

export const SCAN_LOCK = 772006;
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
export { planDetails };

/** Süreçler arası kapılı oturum (liste + ürün sayfaları aynı kapıdan; en az DEKA_DELAY_MS). */
export const dekaSession = ({ fetchImpl = fetch, gate, sleep = sleepMs, env = process.env } = {}) =>
  makeSession({ fetchImpl, gate: gate || dbGate(DEKA_HOST, dekaDelay(env), sleep), sleep });

/** Son geçerli tarama: { id, finished_at, total (Ticimax'ın bildirdiği), listed (okunan), priced, in_stock } ya da null. */
export const lastDoneScan = () => one("SELECT id, finished_at, total, listed, priced, in_stock FROM deka_scans WHERE status='done' ORDER BY id DESC LIMIT 1");

const istanbulMinute = (t) => Number(new Date(t).toLocaleTimeString('en-GB', { timeZone: 'Europe/Istanbul', minute: '2-digit' }));

/**
 * Liste taraması zamanı geldi mi (saf): son taramadan (geçerli ya da geçersiz) bu yana en az DEKA_INTERVAL_HOURS − 15 dk geçti VE
 * İstanbul saatiyle dakika ≥ DEKA_SCAN_MINUTE (varsayılan 23; tam saatlerden kaçınmak için). Hiç tarama yoksa hemen.
 */
export function scanDueAt(lastStartedAt, now = Date.now(), env = process.env) {
  if (!lastStartedAt) return true;
  const hours = num(env.DEKA_INTERVAL_HOURS, 2);
  const minute = Math.min(59, Math.max(0, Math.floor(Number(env.DEKA_SCAN_MINUTE ?? 23)) || 0));
  return now - new Date(lastStartedAt).getTime() >= (hours - 0.25) * 3600_000 && istanbulMinute(now) >= minute;
}
export async function scanDue(now = Date.now(), env = process.env) {
  const last = await one('SELECT started_at FROM deka_scans ORDER BY id DESC LIMIT 1');
  return scanDueAt(last?.started_at, now, env);
}

/** Yarıda kalmış ('running') taramalar geçersiz sayılır (süreç kapandı). Dönüş: sayı. */
export async function cleanupStaleScans() {
  const r = await query("UPDATE deka_scans SET status='invalid', finished_at=coalesce(finished_at, now()), note='yarıda kaldı (süreç kapandı)' WHERE status='running' AND started_at < now() - interval '2 hours'");
  return r.rowCount;
}

/** Taramanın ürünleri (yalnız o taramada görülenler). */
export async function loadDekaItems(scanId) {
  return (await many('SELECT data FROM deka_items WHERE scan_id = $1', [scanId])).map((r) => r.data);
}

/** Okunmuş ürün sayfaları: Map(dekamarine ürün kimliği → ayrıştırılmış sayfa) (yalnız status 'ok'). */
export async function dekaDetails() {
  return new Map((await many("SELECT id, data FROM deka_details WHERE status = 'ok'")).map((r) => [Number(r.id), r.data]));
}

/** Liste taraması. Dönüş: { id, status ('done' | 'invalid'), total, note } ya da { skipped }. Geçersiz tarama son geçerli durumu bozmaz. */
export async function runDekaScan({ fetchImpl = fetch, sleep = sleepMs, gate, log = () => {}, env = process.env } = {}) {
  const c = await pool().connect();
  c.on('error', () => {});
  if (!(await c.query('SELECT pg_try_advisory_lock($1) AS ok', [SCAN_LOCK])).rows[0].ok) {
    c.release();
    return { skipped: 'Başka bir dekamarine taraması sürüyor.' };
  }
  try {
    await query("UPDATE deka_scans SET status='invalid', finished_at=coalesce(finished_at, now()), note='yarıda kaldı (süreç kapandı)' WHERE status='running'");
    const prev = await one("SELECT total FROM deka_scans WHERE status='done' ORDER BY id DESC LIMIT 1");
    const scan = await one('INSERT INTO deka_scans DEFAULT VALUES RETURNING id');
    const t0 = Date.now();
    let r;
    try {
      r = await crawlListing({ session: dekaSession({ fetchImpl, gate, sleep, env }), prevTotal: Number(prev?.total) || 0, log });
    } catch (err) {
      await query("UPDATE deka_scans SET finished_at=now(), status='invalid', note=$2 WHERE id=$1", [scan.id, String(err.message).slice(0, 500)]);
      log(`HATA deka tarama #${scan.id}: ${err.message}. Fiyat/stok son geçerli taramadaki gibi kaldı.`);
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
          `INSERT INTO deka_items (id, scan_id, data, seen_at) SELECT u.id, $3, u.d, now() FROM unnest($1::bigint[], $2::jsonb[]) AS u(id, d)
           ON CONFLICT (id) DO UPDATE SET scan_id = EXCLUDED.scan_id, data = EXCLUDED.data, seen_at = now()`,
          [part.map((x) => x.id), part.map((x) => JSON.stringify(x)), scan.id]
        );
      }
      // total: Ticimax'ın bildirdiği ürün sayısı; listed: okunan tekil ürün (±%2 eksik okunabilir; eksikse kayıp ürünlere dokunulmaz).
      await tx.query("UPDATE deka_scans SET finished_at=now(), status='done', total=$2, priced=$3, in_stock=$4, pages=$5, listed=$6 WHERE id=$1", [scan.id, r.total, priced, inStock, r.pages, r.items.length]);
      await tx.query('COMMIT');
    } catch (err) {
      await tx.query('ROLLBACK').catch(() => {});
      await query("UPDATE deka_scans SET finished_at=now(), status='invalid', note=$2 WHERE id=$1", [scan.id, `aktarım: ${String(err.message).slice(0, 480)}`]);
      throw err;
    } finally {
      tx.release();
    }
    log(`deka tarama #${scan.id}: ${r.items.length} ürün (${priced} fiyatlı, ${inStock} stokta), ${r.pages} istek, ${Math.round((Date.now() - t0) / 1000)} sn.`);
    return { id: scan.id, status: 'done', total: r.items.length };
  } finally {
    await c.query('SELECT pg_advisory_unlock($1)', [SCAN_LOCK]).catch(() => {});
    c.release();
  }
}

/** Okunacak ürün sayfaları (lib/sync/karfo-store.js planDetails ile aynı kural; eski sayfa DEKA_DETAIL_DAYS (14) gün). */
export async function detailWanted(scanId, env = process.env) {
  const rows = await many(
    `SELECT i.id, i.data->>'url' AS url, (i.data->>'inStock')::boolean AS in_stock, d.status, d.fail, d.tried_at
       FROM deka_items i LEFT JOIN deka_details d ON d.id = i.id WHERE i.scan_id = $1 AND i.data->>'url' IS NOT NULL`,
    [scanId]
  );
  return planDetails(rows, { days: num(env.DEKA_DETAIL_DAYS, 14) });
}

const writeDetail = async ({ id, url, status, data }) =>
  query(
    `INSERT INTO deka_details (id, url, status, data, fail, tried_at) VALUES ($1, $2, $3, $4, CASE WHEN $3 = 'failed' THEN 1 ELSE 0 END, now())
     ON CONFLICT (id) DO UPDATE SET url = EXCLUDED.url, status = EXCLUDED.status, tried_at = now(),
       data = CASE WHEN EXCLUDED.status = 'ok' THEN EXCLUDED.data ELSE deka_details.data END,
       fail = CASE WHEN EXCLUDED.status = 'failed' THEN deka_details.fail + 1 ELSE 0 END`,
    [id, url, status, status === 'ok' ? JSON.stringify(data) : null]
  );

// Saklanan sayfa verisi: yalnız kullanılan alanlar (açıklama HTML'i yeniden yazım kaynağı için; en çok 60 KB).
const compact = (d) => ({ ...d, descHtml: String(d.descHtml || '').slice(0, 60_000) });

/**
 * Ürün sayfaları turu. Dönüş: { ok, fresh (ilk kez okunan), gone, failed, want, stopped }. Okunamayan sayfa ürünü etkilemez (sonraki turda
 * yeniden denenir; önceki okunmuş verisi korunur); 404/410 'gone'. Art arda 10 hata olursa tur bırakılır (site sorunu). shouldStop: dışarıdan
 * durdurma (ör. liste taraması zamanı geldi).
 */
export async function runDekaDetails({ fetchImpl = fetch, sleep = sleepMs, gate, maxMinutes, log = () => {}, env = process.env, shouldStop = () => false } = {}) {
  const scan = await lastDoneScan();
  if (!scan) return { ok: 0, fresh: 0, gone: 0, failed: 0, want: 0 };
  const { fresh, stale } = await detailWanted(scan.id, env);
  const want = [...fresh.map((x) => ({ ...x, first: true })), ...stale];
  if (!want.length) return { ok: 0, fresh: 0, gone: 0, failed: 0, want: 0 };
  const deadline = Date.now() + num(maxMinutes ?? env.DEKA_DETAIL_MINUTES, 45) * 60_000;
  const session = dekaSession({ fetchImpl, gate, sleep, env });
  const out = { ok: 0, fresh: 0, gone: 0, failed: 0, want: want.length, stopped: false };
  if (fresh.length) log(`deka: ${fresh.length} yeni ürünün sayfası okunacak (~${Math.ceil((fresh.length * (dekaDelay(env) + 1000)) / 60000)} dk)${stale.length ? `, ${stale.length} eski sayfa tazelenecek` : ''}.`);
  let streak = 0;
  for (const w of want) {
    if (Date.now() > deadline || (await shouldStop())) {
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
      await writeDetail({ id: w.id, url: w.url, status: 'ok', data: compact(d) });
      out.ok++;
      if (w.first) out.fresh++;
      streak = 0;
    } catch (err) {
      await writeDetail({ id: w.id, url: w.url, status: 'failed' }).catch(() => {});
      out.failed++;
      if (++streak >= 10) {
        log(`UYARI deka: art arda 10 ürün sayfası okunamadı (son hata: ${err.message}); tur bırakıldı.`);
        out.stopped = true;
        break;
      }
    }
  }
  log(`deka ürün sayfaları: ${out.ok} okundu (${out.fresh} yeni), ${out.gone} kaldırılmış, ${out.failed} okunamadı${out.stopped ? '; kalanlar sonraki turda' : ''}.`);
  return out;
}

/** Yeni deka ürünlerinin inmemiş kapak fotoğrafları (en çok `max`, istekler arası `delayMs`). Dönüş: inen sayısı. */
export async function prefetchDekaCovers({ max = 150, delayMs = 1000, log = () => {} } = {}) {
  const rows = await many(
    `SELECT ic.id FROM products p JOIN image_cache ic ON p.thumb LIKE '/img/%' AND ic.id = substr(p.thumb, 6)
      WHERE p.source = 'deka' AND ic.fetched_at IS NULL AND ic.fail < 3 ORDER BY p.in_stock DESC, p.created_at LIMIT $1`,
    [max]
  );
  let ok = 0;
  for (const r of rows) {
    if (await downloadStored(r.id).catch(() => false)) ok++;
    await sleepMs(delayMs);
  }
  if (rows.length) log(`deka: ${ok}/${rows.length} kapak fotoğrafı indirildi.`);
  return ok;
}
