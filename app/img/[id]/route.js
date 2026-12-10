// Kaynak sitelerden indirilip bizde saklanan ürün fotoğrafları (lib/image-cache.js).
// Kimlik kaynak adresine bağlıdır; kaynakta fotoğraf değişirse haftalık kontrolde güncellenir, bu yüzden önbellek süresi bir haftadır.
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
      'Cache-Control': 'public, max-age=604800',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
