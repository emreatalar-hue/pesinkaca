// Merchant feed'in gzip'li dosyası: https://pesinkaca.com/feed/google.xml.gz (Merchant Center .gz dosyası olarak alabilir).
// Gövde gzip dosyasının kendisidir (Content-Type: application/gzip); Content-Encoding verilmez, istemci dosyayı kendisi açar.
// İçerik /feed/google.xml ile aynı önbellekten gelir (lib/feed-store.js).
import { cachedFeed } from '@/lib/feed-store.js';
import { feedGzResponse, feedError } from '@/lib/feed-gzip.js';

export const dynamic = 'force-dynamic';

export async function GET() {
  let feed;
  try {
    feed = await cachedFeed();
  } catch (err) {
    console.error('[feed/google.gz]', err.message);
    return feedError();
  }
  return feedGzResponse(feed);
}
