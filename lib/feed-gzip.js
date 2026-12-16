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

/** Accept-Encoding başlığı gzip kabul ediyor mu (q=0 ise hayır; "*" de kabul sayılır). */
export function acceptsGzip(header) {
  const list = String(header || '')
    .toLowerCase()
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => {
      const [name, ...params] = x.split(';').map((y) => y.trim());
      const q = params.find((p) => p.startsWith('q='));
      return { name, q: q ? Number(q.slice(2)) : 1 };
    });
  const gz = list.find((x) => x.name === 'gzip' || x.name === 'x-gzip');
  if (gz) return gz.q > 0;
  const star = list.find((x) => x.name === '*');
  return Boolean(star && star.q > 0);
}

/**
 * feed = { gz, rawLength }. gzip kabul edilirse sıkıştırılmış tampon Content-Encoding: gzip ile; edilmezse akış hâlinde açılarak.
 * Her iki durumda Vary: Accept-Encoding (ara önbellekler iki hali karıştırmasın).
 */
export function feedResponse(feed, acceptEncoding, headers = {}) {
  const h = { ...headers, Vary: 'Accept-Encoding' };
  if (acceptsGzip(acceptEncoding)) {
    return new Response(feed.gz, { headers: { ...h, 'Content-Encoding': 'gzip', 'Content-Length': String(feed.gz.length) } });
  }
  const stream = Readable.from([feed.gz]).pipe(createGunzip({ finishFlush: constants.Z_SYNC_FLUSH }));
  return new Response(Readable.toWeb(stream), { headers: { ...h, 'Content-Length': String(feed.rawLength) } });
}
