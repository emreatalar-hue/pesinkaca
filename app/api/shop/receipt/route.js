// Havale dekontu yükleme (sipariş sayfasından). Erişim: sipariş erişim anahtarı (k) ya da giriş yapmış sipariş sahibi.
// Dosya türü ilk baytlarından belirlenir (JPEG/PNG/WebP/PDF), en çok 5 MB; gövde belleğe alınırken boyut sınırı uygulanır.
// JavaScript'siz form gönderiminde (Accept: text/html) sonuç sipariş sayfasına yönlendirilerek gösterilir.
import { NextResponse, after } from 'next/server';
import { ORDER_NO_RE } from '@/lib/shop-rules.js';
import { RECEIPT_MAX_BYTES, sniffReceipt } from '@/lib/pay-rules.js';
import { orderAccess, saveReceipt, notifyReceipt } from '@/lib/receipts.js';
import { currentCustomer } from '@/lib/auth.js';
import { clientIp } from '@/lib/ip.js';
import { sameOrigin, rateLimit, audit } from '@/lib/security.js';
import { acceptsReceipt } from '@/lib/order-status.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY = RECEIPT_MAX_BYTES + 64 * 1024; // çok parçalı gövdenin başlık payı

const MESSAGES = {
  origin: 'Geçersiz istek kaynağı.',
  rate: 'Çok fazla deneme yapıldı. Lütfen bir süre sonra tekrar deneyin.',
  size: 'Dosya en çok 5 MB olabilir.',
  bad: 'Geçersiz istek.',
  order: 'Sipariş bulunamadı ya da bu sayfadan dekont yükleme izniniz yok.',
  closed: 'Bu sipariş için ödeme bekleme süreci kapandı; dekont yüklenemez. Sorunuz varsa WhatsApp/telefonla yazın.',
  empty: 'Bir dosya seçin.',
  type: 'Yalnız JPG, PNG, WebP görsel ya da PDF dekont yüklenebilir.',
  limit: 'Bu siparişe yüklenebilecek en çok dekont sayısına ulaşıldı. Sorun varsa WhatsApp/telefonla yazın.',
  duplicate: 'Bu dekont bu siparişe zaten yüklenmiş.',
  server: 'Dekont şu an kaydedilemedi. Lütfen biraz sonra tekrar deneyin ya da WhatsApp ile gönderin.',
};

async function readCapped(request, max) {
  const reader = request.body?.getReader();
  const chunks = [];
  let size = 0;
  if (!reader) return Buffer.alloc(0);
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

export async function POST(request) {
  const wantsHtml = /text\/html/.test(request.headers.get('accept') || '') && request.headers.get('x-pk-fetch') !== '1';
  let back = null; // { orderNo, key } JS'siz gönderimde dönüş adresi için
  const reply = (status, code, extra = {}) => {
    if (wantsHtml && back) {
      const q = new URLSearchParams();
      if (back.key) q.set('k', back.key);
      q.set('dekont', code === 'ok' ? 'ok' : code);
      return NextResponse.redirect(new URL(`/siparis/${back.orderNo}?${q}#dekont`, request.url), 303);
    }
    return NextResponse.json(code === 'ok' ? { ok: true, ...extra } : { ok: false, code, error: MESSAGES[code] || MESSAGES.bad }, { status, headers: { 'cache-control': 'no-store' } });
  };

  if (!sameOrigin(request)) return reply(403, 'origin');
  const ip = clientIp(request.headers);
  // Gövde okunmadan önce adres başına sınır: saatte en çok 10 deneme.
  if (!(await rateLimit(`receipt:${ip}`, 10, 3600))) return reply(429, 'rate');
  const ct = request.headers.get('content-type') || '';
  if (!/^multipart\/form-data;\s*boundary=/i.test(ct)) return reply(400, 'bad');
  if (Number(request.headers.get('content-length') || 0) > MAX_BODY) return reply(413, 'size');
  const raw = await readCapped(request, MAX_BODY);
  if (!raw) return reply(413, 'size');
  let form;
  try {
    form = await new Response(raw, { headers: { 'content-type': ct } }).formData();
  } catch {
    return reply(400, 'bad');
  }
  const orderNo = String(form.get('orderNo') || '');
  const key = typeof form.get('k') === 'string' ? String(form.get('k')).slice(0, 64) : '';
  if (!ORDER_NO_RE.test(orderNo)) return reply(400, 'bad');
  const me = await currentCustomer();
  const order = await orderAccess(orderNo, { key, userId: me?.id });
  if (!order) return reply(404, 'order');
  back = { orderNo, key: key || '' };
  if (!acceptsReceipt(order.status) || order.payment_status === 'odendi') return reply(409, 'closed');
  // Sipariş başına ayrıca saatte en çok 5 deneme (anahtarı bilen biri farklı adreslerden doldurmasın).
  if (!(await rateLimit(`receipt-order:${order.id}`, 5, 3600))) return reply(429, 'rate');

  const file = form.get('file');
  if (!file || typeof file === 'string' || !file.size) return reply(400, 'empty');
  if (file.size > RECEIPT_MAX_BYTES) return reply(413, 'size');
  const buf = Buffer.from(await file.arrayBuffer());
  const kind = sniffReceipt(buf);
  if (!kind) return reply(415, 'type');

  try {
    const r = await saveReceipt(order, buf, kind.type, ip);
    if (r.error) return reply(409, r.error);
    audit('order_receipt', { kind: me ? 'customer' : null, id: me?.id || null, ip, meta: { orderNo, n: r.n, type: kind.type, size: buf.length } });
    after(() => notifyReceipt(order, r, { type: kind.type, size: buf.length }));
    return reply(200, 'ok', { count: r.n });
  } catch (err) {
    console.error('[dekont]', err.message);
    return reply(500, 'server');
  }
}
