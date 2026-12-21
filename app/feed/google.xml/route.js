// Google Merchant Center ürün feed'i: https://pesinkaca.com/feed/google.xml (RSS 2.0 + g: ad alanı).
// Kurallar ve alanlar: lib/merchant-feed.js; Merchant Center'a kayıt: docs/merchant-center.md.
// Site haritasında yer almaz; robots.txt'te izinlidir (yalnız /admin, /api vb. kapalı).
//
// Bellek: feed bellekte yalnız gzip'li hâliyle tutulur (lib/feed-store.js) ve her istemciye akış hâlinde açılarak DÜZ XML verilir.
// Next.js route yanıtlarından Content-Encoding / Content-Length başlıklarını sildiği için gzip'li gövde burada verilmez
// (Merchant Center bozuk okurdu); aktarım sıkıştırmasını istemci isterse Next.js kendisi yapar. Sıkıştırılmış dosya ayrıca
// /feed/google.xml.gz adresinde (application/gzip) durur.
import { cachedFeed } from '@/lib/feed-store.js';
import { feedXmlResponse, feedError, feedXmlHeadResponse, feedErrorHead } from '@/lib/feed-gzip.js';

export const dynamic = 'force-dynamic'; // derleme anında veritabanı yok; önbellek süreç içinde tutulur

export async function GET() {
  let feed;
  try {
    feed = await cachedFeed();
  } catch (err) {
    console.error('[feed/google]', err.message);
    return feedError();
  }
  return feedXmlResponse(feed);
}

// Açık HEAD işleyicisi: GET'in başlıklarıyla 200, gövde üretilmez (Next.js Aralık 2026 güvenlik yaması; HEAD akış yolunu kullanmaz).
export async function HEAD() {
  let feed;
  try {
    feed = await cachedFeed();
  } catch (err) {
    console.error('[feed/google HEAD]', err.message);
    return feedErrorHead();
  }
  return feedXmlHeadResponse(feed);
}
