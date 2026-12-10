// Eşitleme işçisi. "--once": tek sefer çalışır. Aksi halde SYNC_INTERVAL_MIN (varsayılan 60) dakikada bir tekrarlar.
import { pool, query } from '../lib/db.js';
import { syncAll } from '../lib/sync/run.js';
import { applyManualDescriptions, rewriteBatch } from '../lib/rewrite.js';

const once = process.argv.includes('--once');
const minutes = Math.max(5, Number(process.env.SYNC_INTERVAL_MIN || 60));
const stamp = () => new Date().toISOString();

async function run() {
  try {
    const r = await syncAll((m) => console.log(`[sync ${stamp()}] ${m}`));
    if (r?.skipped) console.log(`[sync ${stamp()}] ${r.skipped}`);
  } catch (err) {
    console.error(`[sync ${stamp()}] ${err.message}`);
  }
  // Eşitleme başarısız olsa da elle yazılmış açıklamalar uygulanır.
  try {
    await applyManualDescriptions((m) => console.log(`[sync ${stamp()}] ${m}`));
  } catch (err) {
    console.error(`[sync ${stamp()}] ${err.message}`);
  }
}

await run();
if (once) {
  await pool().end();
} else {
  let running = false;
  const guarded = async () => {
    if (running) return;
    running = true;
    try {
      await run();
    } finally {
      running = false;
    }
  };
  setInterval(guarded, minutes * 60_000);
  // Yönetici panelinden istenen elle eşitleme: dakikada bir bekleyen istek var mı bakılır.
  setInterval(async () => {
    if (running) return;
    try {
      const r = await query('UPDATE sync_requests SET taken_at = now() WHERE taken_at IS NULL RETURNING id');
      if (r.rowCount) await guarded();
    } catch (err) {
      console.error(`[sync ${stamp()}] ${err.message}`);
    }
  }, 60_000);
  // Özgün açıklamalar: API anahtarı tanımlıysa 5 dakikada bir küçük gruplar hâlinde yazılır.
  let busy = false;
  setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await rewriteBatch(undefined, (m) => console.log(`[yazım ${stamp()}] ${m}`));
    } catch (err) {
      console.error(`[yazım ${stamp()}] ${err.message}`);
    } finally {
      busy = false;
    }
  }, 5 * 60_000);
}
