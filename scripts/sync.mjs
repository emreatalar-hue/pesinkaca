// Eşitleme işçisi. "--once": tek sefer çalışır. Aksi halde SYNC_TIMES saatlerinde (İstanbul saati, varsayılan 06:00, 12:00, 21:00)
// tüm listeler kontrol edilir; yeni ürünler kurallara göre eklenir, fiyat ve stok güncellenir.
import { pool, query } from '../lib/db.js';
import { syncAll } from '../lib/sync/run.js';
import { applyManualDescriptions, applyManualImages, rewriteBatch } from '../lib/rewrite.js';
import { warmImages } from '../lib/image-cache.js';
import { applyRemovedProducts } from '../lib/removed.js';
import { processOrderTasks } from '../lib/order-tasks.js';
import { processEngageTasks } from '../lib/engage-tasks.js';
import { processGuestOrderTasks } from '../lib/guest-orders.js';

const once = process.argv.includes('--once');
const TIMES = String(process.env.SYNC_TIMES || '06:00,12:00,21:00').split(',').map((s) => s.trim()).filter((s) => /^\d{2}:\d{2}$/.test(s));
const istanbulHHMM = () => new Date().toLocaleTimeString('en-GB', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit', hour12: false });
const istanbulDay = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });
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
  try {
    await applyManualImages((m) => console.log(`[sync ${stamp()}] ${m}`));
  } catch (err) {
    console.error(`[sync ${stamp()}] ${err.message}`);
  }
  // Mükerrer / kaldırılan ürünler (data/removed.json) en son gizlenir: önceki adımlar onları yeniden açamaz.
  try {
    await applyRemovedProducts((m) => console.log(`[sync ${stamp()}] ${m}`));
  } catch (err) {
    console.error(`[sync ${stamp()}] ${err.message}`);
  }
  // kadmec.com fotoğrafları bizde saklanır: yeni gelenler sırayla, aralıklı indirilir (karşı sunucu zorlanmaz).
  try {
    await warmImages({ limit: Number(process.env.IMAGE_WARM_LIMIT) || 600, log: (m) => console.log(`[sync ${stamp()}] ${m}`) });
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
  // Dakikada bir saat kontrol edilir; her zaman dilimi günde bir kez çalışır.
  const done = new Set();
  setInterval(() => {
    const hhmm = istanbulHHMM();
    const slot = `${istanbulDay()} ${hhmm}`;
    // Başka bir eşitleme sürüyorsa bu zaman dilimi 30 sn sonra yeniden denenir (aynı dakika içinde).
    if (TIMES.includes(hhmm) && !done.has(slot) && !running) {
      done.add(slot);
      if (done.size > 50) done.delete(done.values().next().value);
      guarded();
    }
  }, 30_000);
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
  // Sipariş bildirimi (e-posta) ve Bizimhesap aktarımı: dakikada bir.
  let orderBusy = false;
  const orderTick = async () => {
    if (orderBusy) return;
    orderBusy = true;
    try {
      await processOrderTasks((m) => console.log(`[sipariş ${stamp()}] ${m}`));
    } catch (err) {
      console.error(`[sipariş ${stamp()}] ${err.message}`);
    } finally {
      orderBusy = false;
    }
  };
  setInterval(orderTick, 60_000);
  orderTick();
  // Ürün soruları, stok/fiyat bildirimleri ve teklif talepleri: dakikada bir.
  let engageBusy = false;
  const engageTick = async () => {
    if (engageBusy) return;
    engageBusy = true;
    try {
      await processEngageTasks((m) => console.log(`[bildirim ${stamp()}] ${m}`));
    } catch (err) {
      console.error(`[bildirim ${stamp()}] ${err.message}`);
    } finally {
      engageBusy = false;
    }
  };
  setInterval(engageTick, 60_000);
  engageTick();
  // Misafir siparişlerin e-posta özeti (eski siparişler, partiler hâlinde) ve bekleyen sipariş bağlama istekleri: dakikada bir.
  let guestBusy = false;
  const guestTick = async () => {
    if (guestBusy) return;
    guestBusy = true;
    try {
      await processGuestOrderTasks((m) => console.log(`[hesap ${stamp()}] ${m}`));
    } finally {
      guestBusy = false;
    }
  };
  setInterval(guestTick, 60_000);
  guestTick();
}
