// Google feed'ine özel görsel sürümü: /img/g/<kimlik> (lib/feed-image.js, kural lib/feed-image-rule.js). Yalnız feed kullanır; sitedeki
// /img ve /img/v adresleri değişmez. Kenarı 500 px altındaki inmiş fotoğrafın kare, en az 500 px'lik sürümü; gerekmiyorsa asıl adrese
// yönlenir, uygun değilse 404.
import path from 'node:path';
import { getImage, storedDims } from '@/lib/image-cache.js';
import { createFeedImageService } from '@/lib/feed-image.js';

export const dynamic = 'force-dynamic';

const g = globalThis;
function service() {
  if (!g.__pkFeedImages) {
    g.__pkFeedImages = createFeedImageService({
      getDims: async (id) => (await storedDims([id])).get(id) ?? null,
      getLocal: getImage,
      dir: process.env.IMAGE_DIR ? path.join(process.env.IMAGE_DIR, 'feed') : '',
      memBytes: Math.max(0, Number(process.env.FEED_IMG_MEM_MB ?? 8)) * 1024 * 1024,
    });
  }
  return g.__pkFeedImages;
}

export async function GET(_req, { params }) {
  const { id } = await params;
  let r;
  try {
    r = await service().get(String(id || ''));
  } catch (err) {
    console.error(`[feed-image] ${err.message}`);
    r = { status: 503 };
  }
  if (r.status === 302) return new Response(null, { status: 302, headers: { Location: r.location, 'Cache-Control': 'public, max-age=3600' } });
  if (r.status === 503) return new Response('Daha sonra yeniden deneyin', { status: 503, headers: { 'Retry-After': '120', 'Cache-Control': 'no-store' } });
  if (r.status !== 200) return new Response('Bulunamadı', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  return new Response(r.buf, {
    headers: {
      'Content-Type': r.type,
      'Content-Length': String(r.buf.length),
      'Cache-Control': 'public, max-age=604800',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
