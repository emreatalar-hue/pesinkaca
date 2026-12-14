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
  // İçerik Güvenlik Politikası istek başına middleware.js içinde üretilir.
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      { source: '/:section(admin|api|hesap|giris|kayit|sepet|odeme|siparis|bildirim)/:path*', headers: [{ key: 'Cache-Control', value: 'no-store' }] },
    ];
  },
  // Kalıcı yönlendirmeler (308). Otomotiv parçaları 2026-12-14'te Yedek Parça > Otomotiv alt kategorisinden kendi ana kategorisine
  // (Otomotiv Yedek Parça, "Yedek Parça ve Hırdavat" başlığı altında) taşındı; eski adres yeni kategoriye gider (sorgu dizesi korunur).
  async redirects() {
    return [
      // www.pesinkaca.com → pesinkaca.com (kalıcı): Google'da tek adres, oturum ve sepet tek alan adında kalır. Sorgu dizesi korunur.
      { source: '/:path*', has: [{ type: 'host', value: 'www.pesinkaca.com' }], destination: 'https://pesinkaca.com/:path*', permanent: true },
      { source: '/kategori/yedek-parca/otomotiv', destination: '/kategori/otomotiv-yedek-parca', permanent: true },
    ];
  },
  // Kargo eşiği ve ücreti (lib/shipping.js) derleme anında hem sunucu hem tarayıcı paketine yazılır: ürün kartında,
  // sepette ve sunucudaki sipariş hesabında aynı değer kullanılır. Değiştirildiğinde yeniden derleme gerekir.
  env: { KARGO_ESIK: process.env.KARGO_ESIK || '', KARGO_UCRETI: process.env.KARGO_UCRETI || '', KARGO_UCRETI_OTOMOTIV: process.env.KARGO_UCRETI_OTOMOTIV || '' },
  serverExternalPackages: ['pg', 'sanitize-html', 'sharp'],
  // Düşük bellekli sunucuda derleme: tek işçi ve webpack bellek iyileştirmeleri.
  experimental: { webpackMemoryOptimizations: true, cpus: 1, workerThreads: false },
};
