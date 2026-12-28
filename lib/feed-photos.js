// Google feed'deki ürünlerin henüz inmemiş kapak fotoğrafları (Emre'nin kararı, 2026-12-28: "merchantta görsel kuralı değiştiyse fotoları
// buna göre düzenle"). marintek.store ve Saçar fotoğrafları "gösterildikçe indir" kuralıyla toplu indirilmez (lib/image-cache.js LAZY_SQL);
// feed'de olan ama kapağı hiç inmemiş ürünlerin boyutu bilinmediği için 500 × 500 px kuralı (lib/feed-image-rule.js) uygulanamaz. Bu iş
// eşitleme işçisinde (scripts/sync.mjs, 15 dakikada bir) o kapakları kaynak sitelere yük kurallarını koruyarak indirir:
// - marintek.store: istekler arası en az 1,2 sn (MARINTEK_DELAY_MS daha büyükse o); marintek tam taraması sürerken (danışma kilidi 772002
//   alınamıyorsa) ya da tarama dilimi gelmişse (scanDue) hiç indirmez, tur durur. Kilit yalnız tek indirme süresince tutulur (takvimdeki
//   taramayı bekletmez).
// - Saçar (www.sacarmakina.com.tr): her istek süreçler arası source_gates kapısından (en az 30 sn, sacarDelay) geçer.
// - Sınırlar: tur başına FEED_FOTO_TUR (300) indirme ve 15 dk; günde FEED_FOTO_GUNLUK (3.000) — günlük sayıma bu kaynaklardan o gün
//   (İstanbul günü) inen bütün fotoğraflar (site gösterimleri ve Saçar kapak turu dahil) girer. FEED_FOTO=0 kapatır.
// - Sıra: stoktaki ürünler önce, sonra eskiden yeniye. Üç kez inemeyen fotoğraf (fail ≥ 3) denenmez.
import { pool, many, one } from './db.js';
import { downloadStored, GATE_MS } from './image-cache.js';
import { dbGate } from './source-gate.js';
import { sacarDelay, SACAR_HOST } from './sync/sacar.js';
import { FEED_WHERE } from './merchant-feed.js';

export const MARINTEK_PREFIX = 'https://marintek.store/';
export const SACAR_PREFIX = `https://${SACAR_HOST}/`;
export const MARINTEK_SCAN_LOCK = 772002; // lib/sync/marintek-store.js SCAN_LOCK
const MARINTEK_MIN_DELAY = 1200;

const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : d);

/** Ayarlar (ortamdan). */
export function feedPhotoConfig(env = process.env) {
  return {
    enabled: env.FEED_FOTO !== '0',
    perRun: num(env.FEED_FOTO_TUR, 300),
    perDay: num(env.FEED_FOTO_GUNLUK, 3000),
    maxMinutes: num(env.FEED_FOTO_DAKIKA, 15),
    marintekDelay: Math.max(MARINTEK_MIN_DELAY, num(env.MARINTEK_DELAY_MS, MARINTEK_MIN_DELAY)),
    sacarDelay: Math.max(GATE_MS, sacarDelay(env)),
  };
}

const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

/** Feed'deki ürünlerin inmemiş kapakları: [{ id, url }] (stoktakiler önce). */
export async function pendingCovers(limit) {
  return many(
    `SELECT ic.id, ic.url
       FROM (SELECT coalesce(nullif(thumb, ''), images ->> 0) AS cover, in_stock, created_at FROM products WHERE ${FEED_WHERE}) p
       JOIN image_cache ic ON p.cover LIKE '/img/%' AND ic.id = substr(p.cover, 6)
      WHERE ic.fetched_at IS NULL AND ic.fail < 3 AND (ic.url LIKE $2 OR ic.url LIKE $3)
      GROUP BY ic.id, ic.url ORDER BY bool_or(p.in_stock) DESC, min(p.created_at) LIMIT $1`,
    [limit, `${MARINTEK_PREFIX}%`, `${SACAR_PREFIX}%`]
  );
}

/** Bu kaynaklardan bugün (İstanbul günü) inen fotoğraf sayısı. */
export async function downloadedToday() {
  const r = await one(
    `SELECT count(*)::int AS n FROM image_cache WHERE (url LIKE $1 OR url LIKE $2)
        AND fetched_at >= (date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul')`,
    [`${MARINTEK_PREFIX}%`, `${SACAR_PREFIX}%`]
  );
  return r?.n ?? 0;
}

/** marintek tarama kilidini almayı dener; alınırsa { release } döner, tarama sürüyorsa null. */
export async function tryMarintekLock() {
  const c = await pool().connect();
  c.on('error', () => {});
  let ok = false;
  try {
    ok = (await c.query('SELECT pg_try_advisory_lock($1) AS ok', [MARINTEK_SCAN_LOCK])).rows[0].ok;
  } catch {
    ok = false;
  }
  if (!ok) {
    c.release();
    return null;
  }
  return {
    release: async () => {
      await c.query('SELECT pg_advisory_unlock($1)', [MARINTEK_SCAN_LOCK]).catch(() => {});
      c.release();
    },
  };
}

/**
 * Bir tur. Dönüş: { ok, failed, left, skipped? }. Bağımlılıklar testler için değiştirilebilir:
 * select(limit), today(), lock() (→ { release } | null), due() (→ { due }), download(id), gate(host, ms) (→ bekleyen işlev), sleep(ms).
 */
export async function prefetchFeedCovers({
  cfg = feedPhotoConfig(),
  log = () => {},
  select = pendingCovers,
  today = downloadedToday,
  lock = tryMarintekLock,
  due = async () => (await import('./sync/marintek-store.js')).scanDue(),
  download = downloadStored,
  gate = dbGate,
  sleep = sleepMs,
  now = () => Date.now(),
} = {}) {
  if (!cfg.enabled) return { ok: 0, failed: 0, left: 0, skipped: 'kapalı' };
  const room = cfg.perDay - (await today());
  if (room <= 0) return { ok: 0, failed: 0, left: 0, skipped: 'günlük sınır doldu' };
  const rows = await select(Math.min(cfg.perRun, room));
  if (!rows.length) return { ok: 0, failed: 0, left: 0 };
  const until = now() + cfg.maxMinutes * 60_000;
  const sacarGate = gate(SACAR_HOST, cfg.sacarDelay);
  let ok = 0;
  let failed = 0;
  let stopped = null;
  let lastMarintek = 0;
  for (const r of rows) {
    if (now() >= until) break;
    const url = String(r.url);
    let held = null;
    if (url.startsWith(MARINTEK_PREFIX)) {
      // Tarama dilimi geldiyse ya da tarama sürüyorsa marintek'e istek atılmaz.
      if ((await due().catch(() => ({ due: true }))).due) {
        stopped = 'marintek tarama dilimi';
        break;
      }
      held = await lock();
      if (!held) {
        stopped = 'marintek taraması sürüyor';
        break;
      }
      const wait = lastMarintek + cfg.marintekDelay - now();
      if (lastMarintek && wait > 0) await sleep(wait);
    } else if (url.startsWith(SACAR_PREFIX)) {
      await sacarGate();
    } else continue;
    try {
      if (await download(r.id).catch(() => false)) ok++;
      else failed++;
    } finally {
      if (url.startsWith(MARINTEK_PREFIX)) lastMarintek = now();
      if (held) await held.release();
    }
  }
  const left = rows.length - ok - failed;
  if (ok || failed) log(`feed kapak fotoğrafları: ${ok} indirildi, ${failed} inemedi${left ? `, ${left} sonraki turda` : ''}${stopped ? ` (${stopped})` : ''}.`);
  return { ok, failed, left, ...(stopped ? { skipped: stopped } : {}) };
}
