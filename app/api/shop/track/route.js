// Sipariş takibi: sipariş no + siparişteki e-posta → sipariş sayfası bağlantısı (bkz. lib/order-track.js).
import { NextResponse } from 'next/server';
import { trackOrder, TRACK_FAILED } from '@/lib/order-track.js';
import { dbLockStore } from '@/lib/accounts.js';
import { clientIp } from '@/lib/ip.js';
import { sameOrigin, readJson, rateLimit, audit } from '@/lib/security.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' };
const fail = (status, error) => NextResponse.json({ ok: false, error }, { status, headers: NO_STORE });

export async function POST(request) {
  if (!sameOrigin(request)) return fail(403, 'Geçersiz istek kaynağı.');
  const ip = clientIp(request.headers);
  let body;
  try {
    body = await readJson(request, 2_000);
  } catch {
    return fail(400, 'Geçersiz istek.');
  }
  if (!(await rateLimit(`track:${ip}`, 10, 600)) || !(await rateLimit(`track-day:${ip}`, 40, 86400))) {
    return fail(429, 'Çok fazla deneme yapıldı. Lütfen bir süre sonra tekrar deneyin.');
  }
  const r = await trackOrder(body.orderNo, body.email, { locks: dbLockStore });
  if (r.error) {
    audit('order_track_failed', { ip });
    return fail(400, TRACK_FAILED);
  }
  if (r.contact) return fail(409, 'Bilgiler doğrulandı ancak bu sipariş için takip bağlantısı oluşturulamıyor. Lütfen bizimle iletişime geçin.');
  if (r.login) return NextResponse.json({ ok: true, next: '/giris' }, { headers: NO_STORE });
  return NextResponse.json({ ok: true, next: r.next }, { headers: NO_STORE });
}
