import { NextResponse } from 'next/server';
import { quote, createOrder } from '@/lib/shop.js';
import { validateCustomer, ordersOpen } from '@/lib/shop-rules.js';
import { currentCustomer } from '@/lib/auth.js';
import { clientIp } from '@/lib/ip.js';
import { sameOrigin, readJson, rateLimit, audit } from '@/lib/security.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const fail = (status, error, extra = {}) => NextResponse.json({ ok: false, error, ...extra }, { status, headers: { 'cache-control': 'no-store' } });
const okJson = (data) => NextResponse.json({ ok: true, ...data }, { headers: { 'cache-control': 'no-store' } });

export async function POST(request, { params }) {
  const { action } = await params;
  if (action !== 'quote' && action !== 'order') return fail(404, 'Bulunamadı.');
  if (!sameOrigin(request)) return fail(403, 'Geçersiz istek kaynağı.');
  const ip = clientIp(request.headers);
  let body;
  try {
    body = await readJson(request);
  } catch {
    return fail(400, 'Geçersiz istek.');
  }

  if (action === 'quote') {
    if (!(await rateLimit(`quote:${ip}`, 120, 60))) return fail(429, 'Çok fazla istek. Lütfen biraz sonra tekrar deneyin.');
    const q = await quote(body.items);
    return okJson({ lines: q.lines.map(({ productId, ...l }) => l), total: q.total, missing: q.missing });
  }

  // Sipariş: adres başına saatte en fazla 10 sipariş denemesi.
  if (!(await rateLimit(`order:${ip}`, 10, 3600))) return fail(429, 'Çok fazla sipariş denemesi yapıldı. Lütfen daha sonra tekrar deneyin.');
  if (!ordersOpen()) return fail(503, 'Sipariş alımı şu an geçici olarak kapalı. Lütfen daha sonra tekrar deneyin.');
  const v = validateCustomer(body.customer || {});
  if (v.error) return fail(400, v.error);
  const me = await currentCustomer();
  try {
    const r = await createOrder({ items: body.items, customer: v.value, userId: me?.id, expectedTotal: Number(body.expectedTotal) });
    if (r.error) return fail(409, r.error, { refresh: Boolean(r.refresh) });
    audit('order_create', { kind: me ? 'customer' : null, id: me?.id || null, ip, meta: { orderNo: r.orderNo, total: r.total } });
    return okJson({ orderNo: r.orderNo, url: `/siparis/${r.orderNo}?k=${encodeURIComponent(r.key)}` });
  } catch (err) {
    console.error('[order]', err.message);
    return fail(500, 'Sipariş şu an oluşturulamadı. Lütfen biraz sonra tekrar deneyin.');
  }
}
