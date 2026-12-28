// www.solarpanelim.com taraması: veritabanı tarafı (solarpanelim_scans, source_gates; db/schema.sql).
// - runSolarpanelimScan: beş markanın liste sayfaları (~11 sayfa, 30 sn arayla ≈ 5–6 dk). Liste tamamen okunup doğrulanmadan hiçbir şey
//   yazılmaz; geçerliyse ürünler tek güncellemeyle taramaya yazılır ve 'done' olur (yarım tur yanlış fiyat yayınlamaz).
// - Kendi danışma kilidi vardır (SCAN_LOCK 772004; eşitleme 772001, marintek 772002, Saçar 772003 kilitlerinden ayrı).
// - İstek aralığı kapısı (lib/source-gate.js): www.solarpanelim.com'a giden tüm istekler (ayrı süreçlerde olsa da) en az 30 sn aralıklı.
// - Takvim: lib/sync/solarpanelim.js spDue; scripts/sync.mjs dakikada bir scanDue ile bakar.
import { pool, query, one, many } from '../db.js';
import { crawlBrands, makeReader, spDelay, spDue, SP_HOST } from './solarpanelim.js';
import { dbGate } from '../source-gate.js';

export const SCAN_LOCK = 772004;
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

/** Yarıda kalmış (süreç kapanmış) taramalar geçersiz sayılır (yalnız tarama kilidi alınabiliyorsa). */
export async function cleanupStaleScans() {
  const c = await pool().connect();
  try {
    if (!(await c.query('SELECT pg_try_advisory_lock($1) AS ok', [SCAN_LOCK])).rows[0].ok) return 0;
    try {
      return (await c.query("UPDATE solarpanelim_scans SET status='invalid', finished_at=coalesce(finished_at, now()), note='yarıda kaldı (süreç kapandı)' WHERE status='running'")).rowCount;
    } finally {
      await c.query('SELECT pg_advisory_unlock($1)', [SCAN_LOCK]).catch(() => {});
    }
  } finally {
    c.release();
  }
}

/** Takvime göre tarama zamanı geldi mi. */
export async function scanDue(now = new Date()) {
  return spDue(now, await many('SELECT started_at, status FROM solarpanelim_scans ORDER BY id DESC LIMIT 20'));
}

/** Son geçerli tarama: { id, finished_at, total, priced, pages, totals, items } ya da null. */
export const lastDoneScan = () => one("SELECT id, finished_at, total, priced, pages, totals, items FROM solarpanelim_scans WHERE status='done' ORDER BY id DESC LIMIT 1");

/** Tam tur. Dönüş: { id, status ('done' | 'invalid'), total, pages, note } ya da { skipped }. */
export async function runSolarpanelimScan({ fetchImpl = fetch, sleep = sleepMs, gate, brands, log = () => {} } = {}) {
  const c = await pool().connect();
  c.on('error', () => {});
  if (!(await c.query('SELECT pg_try_advisory_lock($1) AS ok', [SCAN_LOCK])).rows[0].ok) {
    c.release();
    return { skipped: 'Başka bir solarpanelim taraması sürüyor.' };
  }
  let scan = null;
  try {
    await query("UPDATE solarpanelim_scans SET status='invalid', finished_at=coalesce(finished_at, now()), note='yarıda kaldı (süreç kapandı)' WHERE status='running'");
    const prev = await one("SELECT total FROM solarpanelim_scans WHERE status='done' ORDER BY id DESC LIMIT 1");
    scan = await one('INSERT INTO solarpanelim_scans DEFAULT VALUES RETURNING id');
    log(`solarpanelim tarama #${scan.id} başladı.`);
    const read = makeReader({ fetchImpl, gate: gate || dbGate(SP_HOST, spDelay(), sleep) });
    let r;
    try {
      r = await crawlBrands({ read, ...(brands ? { brands } : {}), prevTotal: Number(prev?.total) || 0, sleep, log });
    } catch (err) {
      await query("UPDATE solarpanelim_scans SET finished_at=now(), status='invalid', note=$2 WHERE id=$1", [scan.id, String(err.message).slice(0, 500)]);
      log(`HATA solarpanelim tarama #${scan.id}: ${err.message}. Hiçbir fiyat yazılmadı.`);
      return { id: scan.id, status: 'invalid', note: err.message };
    }
    const priced = r.items.filter((i) => i.price > 0).length;
    const note = r.problems.length ? `fiyatı okunamayan ${r.problems.length}: ${r.problems.slice(0, 10).join('; ')}`.slice(0, 500) : '';
    await query("UPDATE solarpanelim_scans SET finished_at=now(), status='done', total=$2, priced=$3, pages=$4, totals=$5, items=$6, note=$7 WHERE id=$1", [
      scan.id,
      r.items.length,
      priced,
      r.pages,
      JSON.stringify(r.totals),
      JSON.stringify(r.items),
      note,
    ]);
    // Eski taramaların ürün listeleri silinir (son 10 geçerli tarama saklanır); satırlar kalır.
    await query("UPDATE solarpanelim_scans SET items=NULL WHERE items IS NOT NULL AND id NOT IN (SELECT id FROM solarpanelim_scans WHERE status='done' ORDER BY id DESC LIMIT 10)");
    log(`solarpanelim tarama #${scan.id} tamamlandı: ${r.items.length} ürün (${r.pages} liste sayfası), fiyatlı ${priced}${note ? `; ${note}` : ''}.`);
    return { id: scan.id, status: 'done', total: r.items.length, pages: r.pages, priced };
  } catch (err) {
    if (scan) await query("UPDATE solarpanelim_scans SET finished_at=now(), status='invalid', note=$2 WHERE id=$1 AND status='running'", [scan.id, String(err.message).slice(0, 500)]).catch(() => {});
    log(`HATA solarpanelim tarama${scan ? ` #${scan.id}` : ''}: ${err.message}. Ürünlere dokunulmadı.`);
    return { id: scan?.id ?? null, status: 'invalid', note: err.message };
  } finally {
    await c.query('SELECT pg_advisory_unlock($1)', [SCAN_LOCK]).catch(() => {});
    c.release();
  }
}
