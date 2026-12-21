// Merchant feed'in gzip'li saklanması ve verilmesi (app/feed/google.xml/route.js). Testler doğrudan kullanır (test/speed.test.mjs).
import { createGzip, createGunzip, constants } from 'node:zlib';
import { Readable } from 'node:stream';

/**
 * Metin parçalarını (eşzamansız yineleyici) UTF-8 olarak gzip'ler; sıkıştırılmamış metin bellekte birikmez.
 * Dönüş: { gz: Buffer, rawLength: sıkıştırılmamış bayt sayısı }.
 */
export async function gzipChunks(parts, { level = 6 } = {}) {
  const gzip = createGzip({ level, memLevel: 8 });
  const out = [];
  let rawLength = 0;
  const done = new Promise((resolve, reject) => {
    gzip.on('data', (d) => out.push(d));
    gzip.on('end', resolve);
    gzip.on('error', reject);
  });
  try {
    for await (const part of parts) {
      if (!part) continue;
      const buf = Buffer.from(part, 'utf8');
      rawLength += buf.length;
      if (!gzip.write(buf)) await new Promise((r) => gzip.once('drain', r));
    }
  } catch (err) {
    gzip.destroy(err);
    throw err;
  }
  gzip.end();
  await done;
  return { gz: Buffer.concat(out), rawLength };
}

const COMMON = (feed) => ({
  'Cache-Control': 'public, max-age=3600',
  'Last-Modified': feed.at instanceof Date ? feed.at.toUTCString() : new Date().toUTCString(),
  'X-Feed-Items': String(feed.count ?? ''),
  // Feed bir arama sonucu sayfası değildir; Merchant Center'ın çekmesini etkilemez.
  'X-Robots-Tag': 'noindex',
});

/**
 * Düz XML yanıtı: gzip'li tampon akış hâlinde açılarak verilir (sıkıştırılmamış feed bellekte birikmez).
 * Content-Encoding / Content-Length verilmez: Next.js route yanıtlarında bu başlıkları siler; aktarım sıkıştırmasını
 * (istemci isterse) Next.js kendisi yapar.
 */
export function feedXmlResponse(feed) {
  // Pull tabanlı akış: istemci indirmeyi yarıda keserse Next'in yanıt hattında "Controller is already closed"
  // (yakalanmamış istisna) oluşmaz; cancel() açma akışını kapatır.
  const gunzip = Readable.from([feed.gz]).pipe(createGunzip({ finishFlush: constants.Z_SYNC_FLUSH }));
  const it = gunzip[Symbol.asyncIterator]();
  const body = new ReadableStream(
    {
      async pull(c) {
        try {
          const { value, done } = await it.next();
          if (done) c.close();
          else c.enqueue(value);
        } catch (e) {
          c.error(e);
        }
      },
      cancel() {
        gunzip.destroy();
      },
    },
    { highWaterMark: 0 },
  );
  return new Response(body, { headers: { 'Content-Type': 'application/xml; charset=utf-8', ...COMMON(feed) } });
}

/**
 * HEAD /feed/google.xml: GET ile aynı Content-Type ve önbellek başlıkları, gövde yok (akış açılmaz).
 * Next.js Aralık 2026 güvenlik yaması: akış yapan GET'e gelen HEAD isteği hizmet dışı bırakmaya yol açabiliyordu;
 * açık HEAD işleyicisi bu yolu hiç kullanmaz.
 */
export function feedXmlHeadResponse(feed) {
  return new Response(null, { status: 200, headers: { 'Content-Type': 'application/xml; charset=utf-8', ...COMMON(feed) } });
}

/** feedError'ın gövdesiz (HEAD) karşılığı. */
export const feedErrorHead = () =>
  new Response(null, {
    status: 503,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '600' },
  });

/** /feed/google.xml.gz: gzip dosyasının kendisi (Content-Type: application/gzip, Content-Encoding yok). */
export function feedGzResponse(feed) {
  return new Response(feed.gz, {
    headers: { 'Content-Type': 'application/gzip', 'Content-Disposition': 'inline; filename="google.xml.gz"', ...COMMON(feed) },
  });
}

export const feedError = () =>
  new Response('Feed geçici olarak oluşturulamadı.', {
    status: 503,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '600' },
  });
