import { NextResponse } from 'next/server';
import { quote, createOrder, legalPreview } from '@/lib/shop.js';
import { priceWithCoupon } from '@/lib/coupons.js';
import { grandTotal } from '@/lib/shipping.js';
import { validateCustomer, ordersOpen } from '@/lib/shop-rules.js';
import { currentCustomer } from '@/lib/auth.js';
import { clientIp } from '@/lib/ip.js';
import { sameOrigin, readJson, rateLimit, audit } from '@/lib/security.js';
import { clearReminderForOrder } from '@/lib/cart-remind.js';
import { saveAddress, saveInvoice } from '@/lib/saved-info.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const fail = (status, error, extra = {}) => NextResponse.json({ ok: false, error, ...extra }, { status, headers: { 'cache-control': 'no-store' } });
const okJson = (data) => NextResponse.json({ ok: true, ...data }, { headers: { 'cache-control': 'no-store' } });

export async function POST(request, { params }) {
  const { action } = await params;
  if (action !== 'quote' && action !== 'order' && action !== 'legal') return fail(404, 'Bulunamadı.');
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
    // Kupon: kod denemesi ayrıca sınırlanır (adres başına 10 dakikada 20 deneme); indirim sunucuda hesaplanır.
    const hasCoupon = typeof body.coupon === 'string' && body.coupon.trim() !== '';
    const p = !hasCoupon
      ? await priceWithCoupon(q.total)
      : (await rateLimit(`coupon:${ip}`, 20, 600))
        ? await priceWithCoupon(q.total, body.coupon.slice(0, 60))
        : { ...(await priceWithCoupon(q.total)), couponError: 'Çok fazla kupon denemesi yapıldı. Lütfen biraz sonra tekrar deneyin.' };
    // Kargo indirimden etkilenmez: toplam = ara toplam − indirim + kargo (sipariş oluştururken de aynı hesap yapılır).
    return okJson({ lines: q.lines.map(({ productId, ...l }) => l), subtotal: p.subtotal, discount: p.discount, shipping: q.shipping, shippingAuto: q.shippingAuto, total: grandTotal(p.subtotal, p.discount, q.shipping), coupon: p.coupon, couponError: p.couponError, missing: q.missing, renamed: q.renamed || [] });
  }

  // Ödeme adımı: siparişe özel doldurulmuş ön bilgilendirme formu ve mesafeli satış sözleşmesi (önizleme).
  // Müşteri yalnız kendi yazdığı bilgileri geri alır; hiçbir şey kaydedilmez.
  if (action === 'legal') {
    if (!(await rateLimit(`legal:${ip}`, 120, 60))) return fail(429, 'Çok fazla istek. Lütfen biraz sonra tekrar deneyin.');
    const coupon = typeof body.coupon === 'string' && body.coupon.trim() ? body.coupon.slice(0, 60) : undefined;
    const r = await legalPreview({ items: body.items, coupon, customer: body.customer && typeof body.customer === 'object' ? body.customer : {} });
    if (r.error) return fail(409, r.error);
    return okJson(r);
  }

  // Sipariş: adres başına saatte en fazla 10 sipariş denemesi.
  if (!(await rateLimit(`order:${ip}`, 10, 3600))) return fail(429, 'Çok fazla sipariş denemesi yapıldı. Lütfen daha sonra tekrar deneyin.');
  if (!ordersOpen()) return fail(503, 'Sipariş alımı şu an geçici olarak kapalı. Lütfen daha sonra tekrar deneyin.');
  const v = validateCustomer(body.customer || {});
  if (v.error) return fail(400, v.error);
  const me = await currentCustomer();
  try {
    const coupon = typeof body.coupon === 'string' && body.coupon.trim() ? body.coupon.slice(0, 60) : undefined;
    const r = await createOrder({ items: body.items, customer: v.value, userId: me?.id, expectedTotal: Number(body.expectedTotal), coupon, legalHash: typeof body.legalHash === 'string' ? body.legalHash.slice(0, 128) : '' });
    if (r.error) return fail(409, r.error, { refresh: Boolean(r.refresh), coupon: Boolean(r.coupon), legal: Boolean(r.legal) });
    // Sipariş oluştu: bu e-postanın bekleyen sepet hatırlatması silinir (hata siparişi etkilemez; işçi ayrıca denetler).
    await clearReminderForOrder(v.value.email).catch((err) => console.error('[order remind]', err.message));
    audit('order_create', { kind: me ? 'customer' : null, id: me?.id || null, ip, meta: { orderNo: r.orderNo, total: r.total, shipping: r.shipping || undefined, coupon: r.coupon || undefined } });
    // Üye "Bu adresi kaydet" / "Bu fatura bilgisini kaydet" dediyse (varsayılan kapalı): sipariş oluştuktan sonra hesaba yazılır.
    // Hata ya da 5 adres sınırı siparişi etkilemez.
    if (me && body.saveAddress === true) await saveAddress(me.id, v.value).catch((err) => console.error('[order save address]', err.message));
    if (me && body.saveInvoice === true && v.value.invoice === 'kurumsal') await saveInvoice(me.id, v.value).catch((err) => console.error('[order save invoice]', err.message));
    return okJson({ orderNo: r.orderNo, url: `/siparis/${r.orderNo}?k=${encodeURIComponent(r.key)}` });
  } catch (err) {
    console.error('[order]', err.message);
    return fail(500, 'Sipariş şu an oluşturulamadı. Lütfen biraz sonra tekrar deneyin.');
  }
}
