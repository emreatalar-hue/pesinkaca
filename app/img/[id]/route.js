// Kaynak sitelerden indirilip bizde saklanan ürün fotoğrafları (lib/image-cache.js). Kimlik içeriğe bağlı
// olduğundan dosya değişmez; tarayıcı ve ara önbellekler bir yıl saklayabilir.
import { getImage } from '@/lib/image-cache.js';

export const dynamic = 'force-dynamic';

export async function GET(_req, { params }) {
  const { id } = await params;
  const img = await getImage(String(id || '')).catch(() => null);
  if (!img) return new Response('Bulunamadı', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  return new Response(img.buf, {
    headers: {
      'Content-Type': img.type,
      'Content-Length': String(img.buf.length),
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
