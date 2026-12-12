// Google Merchant Center ürün feed'i: https://pesinkaca.com/feed/google.xml (RSS 2.0 + g: ad alanı).
// Kurallar ve alanlar: lib/merchant-feed.js; Merchant Center'a kayıt: docs/merchant-center.md.
// Site haritasında yer almaz; robots.txt'te izinlidir (yalnız /admin, /api vb. kapalı).
//
// Bellek: ürünler FEED_BATCH'lik parçalarla (id sırasıyla) okunur, her parça hemen XML'e çevrilip Buffer olarak saklanır;
// tüm ürün satırları aynı anda bellekte tutulmaz. Sonuç (tek Buffer, V8 yığını dışında; ~3.500 ürün için birkaç MB)
// süreç içinde FEED_TTL boyunca saklanır; aynı anda gelen istekler tek hesaplamayı bekler (lib/memo.js).
import { many } from '@/lib/db.js';
import { memoize } from '@/lib/memo.js';
import { FEED_WHERE, FEED_COLS, FEED_TAIL, baseUrl, feedHead, feedItem, itemXml } from '@/lib/merchant-feed.js';

export const dynamic = 'force-dynamic'; // derleme anında veritabanı yok; önbellek aşağıda süreç içinde tutulur

const FEED_TTL = 60 * 60_000; // 1 saat
const FEED_BATCH = 500;

async function buildFeed() {
  const base = baseUrl();
  const chunks = [Buffer.from(feedHead(base), 'utf8')];
  let last = null;
  let count = 0;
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
    if (xml) chunks.push(Buffer.from(xml, 'utf8'));
    last = rows[rows.length - 1].id;
    if (rows.length < FEED_BATCH) break;
  }
  chunks.push(Buffer.from(FEED_TAIL, 'utf8'));
  return { buf: Buffer.concat(chunks), count, at: new Date() };
}

const cachedFeed = memoize(buildFeed, { ttlMs: FEED_TTL, max: 1 });

export async function GET() {
  let feed;
  try {
    feed = await cachedFeed();
  } catch (err) {
    console.error('[feed/google]', err.message);
    return new Response('Feed geçici olarak oluşturulamadı.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '600' },
    });
  }
  return new Response(feed.buf, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Content-Length': String(feed.buf.length),
      'Cache-Control': 'public, max-age=3600',
      'Last-Modified': feed.at.toUTCString(),
      'X-Feed-Items': String(feed.count),
      // Feed bir arama sonucu sayfası değildir; Merchant Center'ın çekmesini etkilemez.
      'X-Robots-Tag': 'noindex',
    },
  });
}
