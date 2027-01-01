import { NextResponse } from 'next/server';
import { clientIp, inAllowlist, parseList } from './lib/ip.js';
import { countCrawl } from './lib/crawlers.js';
import { analyticsConfig, googleCspSources } from './lib/analytics.js';

// 1) Yönetici yolları: ADMIN_IP_ALLOWLIST tanımlıysa liste dışındaki adreslere 404 döner (panelin varlığı bile görünmez).
//    Panelden girilen kurallar ayrıca sunucu tarafında denetlenir (lib/auth.js).
// 2) Her sayfa için tek kullanımlık değerli (nonce) İçerik Güvenlik Politikası: sayfaya dışarıdan betik eklenemez.
// Next.js 16: eski adı middleware.js; proxy her zaman Node.js çalışma ortamında çalışır.
export function proxy(request) {
  const { pathname } = request.nextUrl;
  if (pathname.startsWith('/admin') || pathname.startsWith('/api/admin')) {
    const rules = parseList(process.env.ADMIN_IP_ALLOWLIST);
    if (rules.length) {
      const ip = clientIp(request.headers);
      if (!ip || !inAllowlist(ip, rules)) return new NextResponse('Not Found', { status: 404 });
    }
  }

  // Arama ve yapay zekâ tarayıcılarının sayısı: yalnız bellekteki sayaç artar (veritabanına dakikada bir yazılır, lib/crawlers.js).
  countCrawl(request.headers.get('user-agent'), pathname, request.method);

  const nonce = btoa(crypto.randomUUID());
  const dev = process.env.NODE_ENV !== 'production';
  // GA4 / Google Ads tanımlıysa yalnız gerekli Google alanları eklenir (lib/analytics.js); tanımlı değilse politika aynen kalır.
  const g = googleCspSources(analyticsConfig({ GA4_ID: process.env.GA4_ID, GOOGLE_ADS_ID: process.env.GOOGLE_ADS_ID }));
  const add = (list) => (list.length ? ` ${list.join(' ')}` : '');
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${add(g.script)}${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https:",
    "font-src 'self'",
    `connect-src 'self'${add(g.connect)}`,
    g.frame.length ? `frame-src${add(g.frame)}` : "frame-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    dev ? '' : 'upgrade-insecure-requests',
  ].filter(Boolean).join('; ');

  const headers = new Headers(request.headers);
  headers.set('x-nonce', nonce);
  headers.set('content-security-policy', csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('content-security-policy', csp);
  return response;
}

export const config = {
  matcher: [{ source: '/((?!_next/static|_next/image|favicon.ico).*)' }],
};
