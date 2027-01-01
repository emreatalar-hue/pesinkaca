// Tarayıcı sayılarının veritabanı tarafı (lib/crawlers.js): dakikada bir toplu yazım, 90 günden eskinin silinmesi, yönetim özeti.
import { many, query } from './db.js';
import { takeCrawls, returnCrawls, crawlDay, CRAWLER_KEEP_DAYS } from './crawlers.js';

let purgedOn = '';

/** Bellekteki sayıları tek sorguyla ekler. Yazılamazsa sayılar bellekte kalır. Dönüş: yazılan satır sayısı. */
export async function flushCrawls() {
  const rows = takeCrawls();
  if (rows.length) {
    try {
      await query(
        `INSERT INTO crawler_hits (day, bot, kind, hits)
         SELECT * FROM unnest($1::date[], $2::text[], $3::text[], $4::int[])
         ON CONFLICT (day, bot, kind) DO UPDATE SET hits = crawler_hits.hits + excluded.hits`,
        [rows.map((r) => r.day), rows.map((r) => r.bot), rows.map((r) => r.kind), rows.map((r) => r.hits)]
      );
    } catch (err) {
      returnCrawls(rows);
      throw err;
    }
  }
  const today = crawlDay();
  if (purgedOn !== today) {
    await query('DELETE FROM crawler_hits WHERE day < $1::date - $2::int', [today, CRAWLER_KEEP_DAYS - 1]);
    purgedOn = today;
  }
  return rows.length;
}

/** Sunucu açılışında bir kez (instrumentation.js): dakikada bir yazar; hata yalnız günlüğe düşer. */
export function startCrawlFlush(ms = 60_000) {
  if (globalThis.__pkCrawlTimer) return;
  let busy = false;
  globalThis.__pkCrawlTimer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await flushCrawls();
    } catch (err) {
      console.error(`[tarayıcı] ${err.message}`);
    } finally {
      busy = false;
    }
  }, ms);
  globalThis.__pkCrawlTimer.unref?.();
}

/** Yönetim: son `days` günün satırları [{ day: 'YYYY-MM-DD', bot, kind, hits }], yeni gün önce. */
export const crawlRows = (days) =>
  many("SELECT to_char(day, 'YYYY-MM-DD') AS day, bot, kind, hits FROM crawler_hits WHERE day > $1::date - $2::int ORDER BY crawler_hits.day DESC, bot, kind", [crawlDay(), days]);
