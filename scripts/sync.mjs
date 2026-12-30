// Eşitleme işçisi. "--once": tek sefer çalışır ("--marintek" ile önce marintek.store tam taraması, "--sacar" ile önce Saçar Makina
// taraması, "--solarpanelim" ile önce solarpanelim.com fiyat taraması, "--karfo" ile önce karfoshop.com listesi ve ürün sayfaları;
// "--no-details" ürün sayfalarını atlar). Aksi halde SYNC_TIMES saatlerinde
// (İstanbul saati, varsayılan 06:00, 12:00, 21:00) tüm listeler kontrol edilir; yeni ürünler kurallara göre eklenir, fiyat ve stok
// güncellenir. marintek.store tam taraması Pzt/Çar/Cum 15:00'te (MARINTEK_SCHEDULE; kaçırılan dilim açılışta bir kez) ayrı çalışır,
// bitince eşitleme sonucu ürünlere uygular (lib/sync/marintek-store.js, lib/sync/marintek-schedule.js). karfoshop.com listesi eşitlemede,
// ürün sayfaları saatte bir okunur (lib/sync/karfo-store.js). dekamarine.com listesi en sık 2 saatte bir (saatin 23. dakikasından sonra),
// ürün sayfaları saatte bir ayrı iş olarak okunur ("--deka" ile elle; lib/sync/deka-store.js).
import { pool, query } from '../lib/db.js';
import { syncAll, releaseTeklifPhotos } from '../lib/sync/run.js';
import { probeNutmec } from '../lib/sync/sources.js';
import { nutmecRetry } from '../lib/sync/nutmec.js';
import { applyManualDescriptions, applyManualImages, rewriteBatch } from '../lib/rewrite.js';
import { warmImages } from '../lib/image-cache.js';
import { applyRemovedProducts } from '../lib/removed.js';
import { processOrderTasks } from '../lib/order-tasks.js';
import { processEngageTasks } from '../lib/engage-tasks.js';
import { processGuestOrderTasks } from '../lib/guest-orders.js';
import { processPekaTasks } from '../lib/peka-tasks.js';
import { runMarintekScan, scanDue, cleanupStaleScans } from '../lib/sync/marintek-store.js';
import { runSacarScan, scanDue as sacarScanDue, cleanupStaleScans as sacarCleanup, resumeDetails as sacarResume, prefetchThumbs as sacarThumbs } from '../lib/sync/sacar-store.js';
import { sacarCredentials } from '../lib/sync/sacar.js';
import { prefetchFeedCovers } from '../lib/feed-photos.js';
import { runSolarpanelimScan, scanDue as spScanDue, cleanupStaleScans as spCleanup } from '../lib/sync/solarpanelim-store.js';
import { runKarfoDetails, prefetchKarfoCovers } from '../lib/sync/karfo-store.js';
import { runDekaScan, runDekaDetails, prefetchDekaCovers, scanDue as dekaScanDue, cleanupStaleScans as dekaCleanup } from '../lib/sync/deka-store.js';

const once = process.argv.includes('--once');
const TIMES = String(process.env.SYNC_TIMES || '06:00,12:00,21:00').split(',').map((s) => s.trim()).filter((s) => /^\d{2}:\d{2}$/.test(s));
const istanbulHHMM = () => new Date().toLocaleTimeString('en-GB', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit', hour12: false });
const istanbulDay = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });
const stamp = () => new Date().toISOString();

let running = false;
const nutmec = nutmecRetry({ probe: probeNutmec, sync: () => syncSoon(), isRunning: () => running, log: (m) => console.log(`[nutmec ${stamp()}] ${m}`) });

async function run() {
  try {
    const r = await syncAll((m) => console.log(`[sync ${stamp()}] ${m}`));
    nutmec.note(r);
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
  // Teklif ürünleri (dıştan takma motorlar): fotoğrafı yeni inen ürün hemen açılır (bir sonraki eşitlemeyi beklemez).
  try {
    const g = await releaseTeklifPhotos();
    if (g.shown || g.hidden) console.log(`[sync ${stamp()}] teklif: fotoğrafı inen ${g.shown} ürün açıldı; fotoğraf bekleyen ${g.waiting} ürün${g.lowQuality.length ? ` (düşük kaliteli fotoğraf nedeniyle ${g.lowQuality.length})` : ''}.`);
  } catch (err) {
    console.error(`[sync ${stamp()}] teklif fotoğraf kapısı: ${err.message}`);
  }
}

// Aynı süreçte tek eşitleme: sürüyorsa guarded atlar, syncSoon bitmesini bekler.
const guarded = async () => {
  if (running) return;
  running = true;
  try {
    await run();
  } finally {
    running = false;
  }
};
const syncSoon = async () => {
  while (running) await new Promise((ok) => setTimeout(ok, 30_000));
  await guarded();
};

// marintek.store tam taraması (~90 dk, sırayla ve aralıklı); eşitlemeden bağımsız kendi kilidiyle çalışır, bitince eşitleme çağrılır.
const mtLog = (m) => console.log(`[marintek ${stamp()}] ${m}`);
async function marintekScan() {
  const r = await runMarintekScan({ log: mtLog });
  if (r.skipped) mtLog(r.skipped);
  return r;
}

// Saçar Makina taraması (giriş + ~30 liste sayfası, 30 sn arayla ≈ 15 dk; ardından yeni ürünlerin sayfaları). Kendi kilidiyle çalışır;
// marintek taramasını beklemez. SACAR_EPOSTA / SACAR_SIFRE yoksa kapalıdır.
const scLog = (m) => console.log(`[saçar ${stamp()}] ${m}`);
const sacarOn = () => process.env.SACAR !== '0' && Boolean(sacarCredentials());

if (once && process.argv.includes('--marintek') && process.env.MARINTEK !== '0') await marintekScan();
if (once && process.argv.includes('--sacar') && sacarOn()) {
  const r = await runSacarScan({ log: scLog, details: !process.argv.includes('--no-details') });
  if (r.skipped) scLog(r.skipped);
}
// solarpanelim.com fiyat taraması (Lexron/Soleron/Pantec/Chisage/Deye marka liste sayfaları, ~11 sayfa 30 sn arayla ≈ 6 dk). Kendi kilidiyle
// çalışır; SOLARPANELIM=0 kapatır.
const spLog = (m) => console.log(`[solarpanelim ${stamp()}] ${m}`);
const spOn = () => process.env.SOLARPANELIM !== '0';
if (once && process.argv.includes('--solarpanelim') && spOn()) {
  const r = await runSolarpanelimScan({ log: spLog });
  if (r.skipped) spLog(r.skipped);
}
// Elle: "--once --karfo" önce karfoshop listesini (eşitleme içinde) ve ürün sayfalarını okur, sonra eşitler (yeni ürünler eklenir).
if (once && process.argv.includes('--karfo') && process.env.KARFO !== '0') {
  const kfOnce = (m) => console.log(`[karfo ${stamp()}] ${m}`);
  await run();
  await runKarfoDetails({ log: kfOnce, maxMinutes: Number(process.env.KARFO_DETAIL_MINUTES) || 60 });
}
// dekamarine.com: "--once --deka" önce liste taramasını ve ürün sayfalarını (en çok DEKA_DETAIL_MINUTES, elle varsayılan 60 dk) okur, sonra
// eşitler (fiyat/stok yazılır, sayfası okunan yeni ürünler eklenir). DEKA=0 kapatır.
const dkLog = (m) => console.log(`[deka ${stamp()}] ${m}`);
const dkOn = () => process.env.DEKA !== '0';
if (once && process.argv.includes('--deka') && dkOn()) {
  const r = await runDekaScan({ log: dkLog });
  if (r.skipped) dkLog(r.skipped);
  if (!process.argv.includes('--no-details')) await runDekaDetails({ log: dkLog, maxMinutes: Number(process.env.DEKA_DETAIL_MINUTES) || 60 });
}
await run();
if (once) {
  await pool().end();
} else {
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
  // nutmec.com listesi okunamadıysa NUTMEC_RETRY_HOURS (3) saat sonra tek isteklik yoklama; yanıt gelirse tam eşitleme çalışır.
  setInterval(() => nutmec.tick(), 60_000);
  // marintek.store taraması: dakikada bir takvime bakılır (Pzt/Çar/Cum 15:00 İstanbul; kaçırılan dilim açılışta bir kez). Tarama
  // bitince sonucu ürünlere uygulamak için eşitleme çalışır (başka eşitleme sürüyorsa bitmesi beklenir).
  let mtBusy = false;
  const mtTick = async () => {
    if (mtBusy || process.env.MARINTEK === '0') return;
    mtBusy = true;
    try {
      const d = await scanDue();
      if (!d.due) return;
      mtLog(`tarama başlıyor (${d.reason}; dilim ${d.slot.toISOString()}).`);
      const r = await marintekScan();
      if (r.status === 'done') {
        while (running) await new Promise((ok) => setTimeout(ok, 30_000));
        await guarded();
      }
    } catch (err) {
      console.error(`[marintek ${stamp()}] ${err.message}`);
    } finally {
      mtBusy = false;
    }
  };
  if (process.env.MARINTEK !== '0') {
    await cleanupStaleScans().then((n) => n && mtLog(`yarıda kalmış ${n} tarama geçersiz sayıldı.`)).catch((err) => console.error(`[marintek ${stamp()}] ${err.message}`));
    mtTick();
  }
  setInterval(mtTick, 60_000);
  // Saçar Makina: dakikada bir takvime bakılır (Pzt/Çar/Cum 15:00; kaçırılan dilim bir kez). Liste aktarılınca eşitleme hemen çalışır
  // (fiyat/stok), yeni ürün sayfaları okunduktan sonra bir kez daha (yeni ürünler). Dilim dışında yarım kalmış ürün sayfası turu en sık
  // saatte bir sürdürülür.
  let scBusy = false;
  let scResumeAt = 0;
  const scTick = async () => {
    if (scBusy || !sacarOn()) return;
    scBusy = true;
    try {
      const d = await sacarScanDue();
      if (d.due) {
        scLog(`tarama başlıyor (${d.reason}; dilim ${d.slot.toISOString()}).`);
        let listed = null;
        const r = await runSacarScan({ log: scLog, onListed: () => {
            listed = syncSoon().catch((err) => console.error(`[saçar ${stamp()}] ${err.message}`));
          },
        });
        if (r.skipped) scLog(r.skipped);
        if (listed) await listed;
        if (r.details?.ok) await syncSoon();
        await sacarThumbs({ log: scLog });
        scResumeAt = Date.now() + 3600_000;
      } else if (Date.now() >= scResumeAt) {
        scResumeAt = Date.now() + 3600_000;
        const r = await sacarResume({ log: scLog });
        if (r.ok) await syncSoon();
        // Yeni ürünlerin kapak fotoğrafları (30 sn kapısıyla, saatte en çok 20 dk; takvimdeki taramayı geciktirmesin).
        await sacarThumbs({ log: scLog, maxMinutes: 20 });
      }
    } catch (err) {
      console.error(`[saçar ${stamp()}] ${err.message}`);
    } finally {
      scBusy = false;
    }
  };
  if (sacarOn()) {
    await sacarCleanup().then((n) => n && scLog(`yarıda kalmış ${n} tarama geçersiz sayıldı.`)).catch((err) => console.error(`[saçar ${stamp()}] ${err.message}`));
    scResumeAt = Date.now() + 10 * 60_000; // açılışta önce takvim; yarım kalan ürün sayfaları 10 dk sonra
    scTick();
  }
  setInterval(scTick, 60_000);
  // solarpanelim.com: dakikada bir takvime bakılır (her gün 05:40, SOLARPANELIM_SCHEDULE; kaçırılan dilim bir kez). Geçerli tarama bitince
  // eşitleme hemen çalışır (fiyatlar uygulanır).
  let spBusy = false;
  const spTick = async () => {
    if (spBusy || !spOn()) return;
    spBusy = true;
    try {
      const d = await spScanDue();
      if (!d.due) return;
      spLog(`tarama başlıyor (${d.reason}; dilim ${d.slot.toISOString()}).`);
      const r = await runSolarpanelimScan({ log: spLog });
      if (r.skipped) spLog(r.skipped);
      if (r.status === 'done') await syncSoon();
    } catch (err) {
      console.error(`[solarpanelim ${stamp()}] ${err.message}`);
    } finally {
      spBusy = false;
    }
  };
  if (spOn()) {
    await spCleanup().then((n) => n && spLog(`yarıda kalmış ${n} tarama geçersiz sayıldı.`)).catch((err) => console.error(`[solarpanelim ${stamp()}] ${err.message}`));
    spTick();
  }
  setInterval(spTick, 60_000);
  // karfoshop.com ürün sayfaları (lib/sync/karfo-store.js): saatte bir (açılıştan 5 dk sonra), yeni ürünler ve 7 günden eski sayfalar, en çok
  // KARFO_DETAIL_MINUTES (30) dk; yeni sayfa okunduysa eşitleme çalışır (ürünler eklenir), ardından yeni ürünlerin kapak fotoğrafları iner.
  // Fiyat/stok listesi eşitlemenin içinde taranır (lib/sync/karfo-apply.js).
  let kfBusy = false;
  let kfNextAt = Date.now() + 5 * 60_000;
  const kfLog = (m) => console.log(`[karfo ${stamp()}] ${m}`);
  const kfTick = async () => {
    if (kfBusy || process.env.KARFO === '0' || Date.now() < kfNextAt) return;
    kfBusy = true;
    kfNextAt = Date.now() + 3600_000;
    try {
      const r = await runKarfoDetails({ log: kfLog });
      if (r.fresh > 0) await syncSoon();
      await prefetchKarfoCovers({ log: kfLog });
    } catch (err) {
      console.error(`[karfo ${stamp()}] ${err.message}`);
    } finally {
      kfBusy = false;
    }
  };
  setInterval(kfTick, 60_000);
  // dekamarine.com (lib/sync/deka-store.js; marintek gibi ayrı iş): dakikada bir bakılır. Liste taraması (~67 istek, ≥ 4 sn arayla ≈ 5 dk)
  // en sık DEKA_INTERVAL_HOURS (2) saatte bir, saatin DEKA_SCAN_MINUTE (23). dakikasından sonra; geçerli tarama bitince eşitleme çalışır
  // (fiyat/stok). Ürün sayfaları (yeni ürünler, stoktakiler önce; DEKA_DETAIL_DAYS günden eskiler) saatte bir en çok DEKA_DETAIL_MINUTES (45)
  // dk; liste taramasının zamanı gelirse sayfa turu durur. Yeni sayfa okunduysa eşitleme çalışır (ürünler kademeli eklenir), ardından yeni
  // ürünlerin kapak fotoğrafları iner.
  let dkBusy = false;
  let dkDetailAt = Date.now() + 7 * 60_000;
  const dkTick = async () => {
    if (dkBusy || !dkOn()) return;
    dkBusy = true;
    try {
      if (await dekaScanDue()) {
        dkLog('liste taraması başlıyor.');
        const r = await runDekaScan({ log: dkLog });
        if (r.skipped) dkLog(r.skipped);
        if (r.status === 'done') await syncSoon();
      }
      if (Date.now() >= dkDetailAt) {
        dkDetailAt = Date.now() + 3600_000;
        const r = await runDekaDetails({ log: dkLog, shouldStop: () => dekaScanDue() });
        // Liste taraması için durduysa sayfa turu taramadan hemen sonra (sonraki dakika) sürer.
        if (r.stopped && (await dekaScanDue())) dkDetailAt = Date.now();
        if (r.fresh > 0) await syncSoon();
        await prefetchDekaCovers({ log: dkLog });
      }
    } catch (err) {
      console.error(`[deka ${stamp()}] ${err.message}`);
    } finally {
      dkBusy = false;
    }
  };
  if (dkOn()) await dekaCleanup().then((n) => n && dkLog(`yarıda kalmış ${n} tarama geçersiz sayıldı.`)).catch((err) => console.error(`[deka ${stamp()}] ${err.message}`));
  setInterval(dkTick, 60_000);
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
  // PEKA yapay zekâ asistanı: destek talebi bildirimi, saklama süresi temizliği (saatte bir), 09:00 günlük özet. Dakikada bir.
  let pekaBusy = false;
  const pekaTick = async () => {
    if (pekaBusy) return;
    pekaBusy = true;
    try {
      await processPekaTasks((m) => console.log(`[peka ${stamp()}] ${m}`));
    } catch (err) {
      console.error(`[peka ${stamp()}] ${err.message}`);
    } finally {
      pekaBusy = false;
    }
  };
  setInterval(pekaTick, 60_000);
  pekaTick();
  // Google feed'deki ürünlerin inmemiş kapak fotoğrafları (500 × 500 px kuralı için boyutları gerekir; lib/feed-photos.js): 15 dakikada
  // bir küçük tur; marintek taraması sürerken indirmez, marintek'e 1,2 sn, Saçar'a 30 sn arayla; günde en çok FEED_FOTO_GUNLUK (3.000).
  let coverBusy = false;
  const coverTick = async () => {
    if (coverBusy) return;
    coverBusy = true;
    try {
      await prefetchFeedCovers({ log: (m) => console.log(`[feed ${stamp()}] ${m}`) });
    } catch (err) {
      console.error(`[feed ${stamp()}] ${err.message}`);
    } finally {
      coverBusy = false;
    }
  };
  setInterval(coverTick, 15 * 60_000);
  setTimeout(coverTick, 5 * 60_000); // açılışta önce takvim (marintek / Saçar taraması) çalışsın
}
