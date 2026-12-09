// Eşitleme işçisi. "--once": tek sefer çalışır. Aksi halde SYNC_INTERVAL_MIN (varsayılan 60) dakikada bir tekrarlar.
import { pool } from '../lib/db.js';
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
  setInterval(run, minutes * 60_000);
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
