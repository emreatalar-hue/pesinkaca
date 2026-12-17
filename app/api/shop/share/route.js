import { NextResponse } from 'next/server';
import { createShare } from '@/lib/cart-share.js';
import { sharePath } from '@/lib/cart-share-rules.js';
import { clientIp } from '@/lib/ip.js';
import { sameOrigin, readJson, rateLimit } from '@/lib/security.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const fail = (status, error) => NextResponse.json({ ok: false, error }, { status, headers: { 'cache-control': 'no-store' } });

// Sepeti paylaş: { items: [{ sku, qty }] } → { path: "/sepet/p/<kod>" }. Kişisel veri alınmaz ve saklanmaz.
export async function POST(request) {
  if (!sameOrigin(request)) return fail(403, 'Geçersiz istek kaynağı.');
  const ip = clientIp(request.headers);
  let body;
  try {
    body = await readJson(request, 10_000);
  } catch {
    return fail(400, 'Geçersiz istek.');
  }
  if (!(await rateLimit(`share:${ip}`, 30, 600))) return fail(429, 'Çok fazla istek. Lütfen biraz sonra tekrar deneyin.');
  try {
    const r = await createShare(body.items);
    if (r.error) return fail(r.busy ? 503 : 400, r.error);
    return NextResponse.json({ ok: true, path: sharePath(r.code) }, { headers: { 'cache-control': 'no-store' } });
  } catch (err) {
    console.error('[share]', err.message);
    return fail(500, 'Paylaşım bağlantısı şu an oluşturulamadı. Lütfen biraz sonra tekrar deneyin.');
  }
}
