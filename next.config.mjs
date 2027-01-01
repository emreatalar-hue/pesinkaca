/** @type {import('next').NextConfig} */
const securityHeaders = [
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
];

export default {
  poweredByHeader: false,
  reactStrictMode: true,
  // İçerik Güvenlik Politikası istek başına proxy.js içinde üretilir.
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      // public/ altındaki sabit görseller (varsayılan max-age=0): KBK fotoğrafları, banka / kargo logoları, site logosu ve simgeler bir
      // hafta önbellekte kalır. Ad değiştirmeden güncellenebildikleri için immutable değildir; en geç bir haftada tazelenir.
      { source: '/:dir(kbk|banka|kargo)/:path*', headers: [{ key: 'Cache-Control', value: 'public, max-age=604800' }] },
      { source: '/:file(logo\\.png|icon-192\\.png|icon-512\\.png|icon-maskable-512\\.png)', headers: [{ key: 'Cache-Control', value: 'public, max-age=604800' }] },
      { source: '/:section(admin|hesap|giris|kayit|sepet|odeme|siparis|bildirim)/:path*', headers: [{ key: 'Cache-Control', value: 'no-store' }] },
      // API yanıtları önbelleklenmez; yazarken öneri (/api/oneri) ve hesaplama araçlarının ürün listesi (/api/araclar/<araç>, herkese açık
      // vitrin bilgisi) kendi kısa önbellek başlığını verir (hata yanıtları no-store).
      { source: '/api/:path((?!oneri$|araclar/(?:su|jen|fidan|ilac|hasat)$).*)', headers: [{ key: 'Cache-Control', value: 'no-store' }] },
    ];
  },
  // Kalıcı yönlendirmeler (308). Otomotiv parçaları 2026-12-14'te Yedek Parça > Otomotiv alt kategorisinden kendi ana kategorisine
  // (Otomotiv Yedek Parça, "Yedek Parça ve Hırdavat" başlığı altında) taşındı; eski adres yeni kategoriye gider (sorgu dizesi korunur).
  async redirects() {
    return [
      // www.pesinkaca.com → pesinkaca.com (kalıcı): Google'da tek adres, oturum ve sepet tek alan adında kalır. Sorgu dizesi korunur.
      { source: '/:path*', has: [{ type: 'host', value: 'www.pesinkaca.com' }], destination: 'https://pesinkaca.com/:path*', permanent: true },
      // Eski arama adresi (Search Console 404): /arama?q=… → /ara?q=… (sorgu korunur).
      { source: '/arama', destination: '/ara', permanent: true },
      { source: '/kategori/yedek-parca/otomotiv', destination: '/kategori/otomotiv-yedek-parca', permanent: true },
    ];
  },
  // Kargo eşiği ve ücreti (lib/shipping.js) derleme anında hem sunucu hem tarayıcı paketine yazılır: ürün kartında,
  // sepette ve sunucudaki sipariş hesabında aynı değer kullanılır. Değiştirildiğinde yeniden derleme gerekir.
  env: { KARGO_ESIK: process.env.KARGO_ESIK || '', KARGO_UCRETI: process.env.KARGO_UCRETI || '', KARGO_UCRETI_OTOMOTIV: process.env.KARGO_UCRETI_OTOMOTIV || '' },
  serverExternalPackages: ['pg', 'sanitize-html', 'sharp'],
  // Düşük bellekli sunucuda derleme: tek işçi ve webpack bellek iyileştirmeleri.
  // Next.js 16 varsayılan olarak Turbopack ile derler; burada bilerek webpack kullanılır (`next build --webpack`, package.json):
  // webpack'in belleği Dockerfile'daki NODE_OPTIONS (--max-old-space-size) ile sınırlanır ve webpackMemoryOptimizations yalnız
  // webpack'te geçerlidir. Turbopack'in Rust tarafındaki belleği bu sınıra girmez ve çekirdek sayısıyla büyür; 2026-12-28 denemesinde
  // (2 çekirdek) en yüksek bellek webpack ~635 MB, Turbopack ~675 MB idi. 1024 MB'lık Easypanel servisinde öngörülebilir olan webpack seçildi.
  experimental: { webpackMemoryOptimizations: true, cpus: 1, workerThreads: false },
};
