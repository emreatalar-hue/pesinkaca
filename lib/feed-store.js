// Merchant feed'in oluşturulması ve süreç içi önbelleği (app/feed/google.xml ve app/feed/google.xml.gz ortak kullanır).
// Ürünler FEED_BATCH'lik parçalarla okunur, her parça hemen XML'e çevrilip gzip akışına yazılır; sıkıştırılmamış feed (~24 MB)
// bellekte hiç birikmez. Süreç içinde yalnız gzip'li hali (tek Buffer, V8 yığını dışında; ~6 MB) FEED_TTL boyunca saklanır;
// aynı anda gelen istekler tek hesaplamayı bekler (lib/memo.js).
import { many } from './db.js';
import { memoize } from './memo.js';
import { gzipChunks } from './feed-gzip.js';
import { FEED_WHERE, FEED_COLS, FEED_TAIL, baseUrl, feedHead, feedItem, itemXml } from './merchant-feed.js';

const FEED_TTL = 60 * 60_000; // 1 saat
const FEED_BATCH = 500;

async function buildFeed() {
  const base = baseUrl();
  let last = null;
  let count = 0;
  async function* parts() {
    yield feedHead(base);
    for (;;) {
      const rows = await many(
        `SELECT ${FEED_COLS} FROM products
          WHERE ${FEED_WHERE} AND ($1::uuid IS NULL OR id > $1::uuid)
          ORDER BY id LIMIT $2`,
        [last, FEED_BATCH]
      );
      if (!rows.length) break;
      let xml = '';
      for (const r of rows) {
        const it = feedItem(r, base);
        if (it) {
          xml += itemXml(it);
          count++;
        }
      }
      if (xml) yield xml;
      last = rows[rows.length - 1].id;
      if (rows.length < FEED_BATCH) break;
    }
    yield FEED_TAIL;
  }
  const { gz, rawLength } = await gzipChunks(parts());
  return { gz, rawLength, count, at: new Date() };
}

/** Önbellekteki feed: { gz, rawLength, count, at }. */
export const cachedFeed = memoize(buildFeed, { ttlMs: FEED_TTL, max: 1 });

