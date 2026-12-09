import { NextResponse } from 'next/server';
import { clientIp, inAllowlist, parseList } from './lib/ip.js';

// 1) Yönetici yolları: ADMIN_IP_ALLOWLIST tanımlıysa liste dışındaki adreslere 404 döner (panelin varlığı bile görünmez).
//    Panelden girilen kurallar ayrıca sunucu tarafında denetlenir (lib/auth.js).
// 2) Her sayfa için tek kullanımlık değerli (nonce) İçerik Güvenlik Politikası: sayfaya dışarıdan betik eklenemez.
export function middleware(request) {
  const { pathname } = request.nextUrl;
  if (pathname.startsWith('/admin') || pathname.startsWith('/api/admin')) {
    const rules = parseList(process.env.ADMIN_IP_ALLOWLIST);
    if (rules.length) {
      const ip = clientIp(request.headers);
      if (!ip || !inAllowlist(ip, rules)) return new NextResponse('Not Found', { status: 404 });
    }
  }

  const nonce = btoa(crypto.randomUUID());
  const dev = process.env.NODE_ENV !== 'production';
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https:",
    "font-src 'self'",
    "connect-src 'self'",
    'frame-src https://www.paytr.com',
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
