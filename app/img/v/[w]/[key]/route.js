// Küçültülmüş WebP fotoğraf varyantları: /img/v/<genişlik>/<anahtar> (bkz. lib/img-src.js, lib/image-variants.js).
// Açık vekil değildir: genişlik izin listesinden; anahtar ya kayıtlı yerel fotoğraf kimliği ya da ürün verisinde birebir bulunan,
// genel IP'ye çözülen bir alan adındaki adres (Kadıoğlu / irhaltarim alan adları hariç, bkz. lib/img-src.js). Dış fotoğraf ilk
// istekte bir kez indirilip küçültülür ve IMAGE_DIR/variants altında saklanır (hotlink yok). Dönüştürülemezse asıl fotoğraf
// sunulur / asıl adrese yönlendirilir.
import path from 'node:path';
import { getImage, downloadImage } from '@/lib/image-cache.js';
import { resolvesPublic } from '@/lib/public-host.js';
import { one } from '@/lib/db.js';
import { isProxyableRemote } from '@/lib/img-src.js';
import { createVariantService } from '@/lib/image-variants.js';

export const dynamic = 'force-dynamic';

const g = globalThis;
function service() {
  if (!g.__pkVariants) {
    const dir = process.env.IMAGE_DIR ? path.join(process.env.IMAGE_DIR, 'variants') : '';
    g.__pkVariants = createVariantService({
      getLocal: getImage,
      // Adres ürünlerin fotoğraf listesinde ya da kapak fotoğrafında birebir bulunmalı.
      // İki ayrı EXISTS: thumb hash indeksini, images GIN indeksini kullanır (OR tek sorguda tam taramaya düşebilir).
      isKnownRemote: async (url) =>
        Boolean((await one('SELECT EXISTS (SELECT 1 FROM products WHERE thumb = $1) OR EXISTS (SELECT 1 FROM products WHERE images ? $1) AS ok', [url]))?.ok),
      // Her adım (yönlendirmeler dahil) aynı kuraldan geçer: biçim (isProxyableRemote) + alan adı yalnız genel IP'lere çözülür.
      fetchRemote: (url) => downloadImage(url, {}, { allow: async (u) => isProxyableRemote(u) && (await resolvesPublic(new URL(u).hostname)) }),
      dir,
      memBytes: Math.max(0, Number(process.env.VARIANT_MEM_MB ?? 16)) * 1024 * 1024,
    });
  }
  return g.__pkVariants;
}

const NOT_FOUND = () => new Response('Bulunamadı', { status: 404, headers: { 'Cache-Control': 'no-store' } });

export async function GET(_req, { params }) {
  const { w, key } = await params;
  let r;
  try {
    r = await service().get(String(w || ''), String(key || ''));
  } catch (err) {
    console.error(`[image-variants] ${err.message}`);
    return NOT_FOUND();
  }
  if (r.status === 302) {
    // Yalnız doğrulanmış tedarikçi adresine; kısa önbellek (dönüştürme sonra başarabilir).
    return new Response(null, { status: 302, headers: { Location: r.location, 'Cache-Control': 'public, max-age=300' } });
  }
  if (r.status !== 200) return NOT_FOUND();
  return new Response(r.buf, {
    headers: {
      'Content-Type': r.type,
      'Content-Length': String(r.buf.length),
      // Varyant bir hafta önbellekte kalır (kaynak fotoğraflar haftalık tazelenir); asıl fotoğrafa düşüldüyse kısa süre.
      'Cache-Control': r.fallback ? 'public, max-age=300' : 'public, max-age=604800, stale-while-revalidate=86400',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
