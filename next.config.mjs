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
  serverExternalPackages: ['pg', 'sanitize-html'],
  // Düşük bellekli sunucuda derleme: tek işçi ve webpack bellek iyileştirmeleri.
  experimental: { webpackMemoryOptimizations: true, cpus: 1, workerThreads: false },
};
