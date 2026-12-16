// Havale dekontu: yalnız tam yetkili yönetici açar (IP kuralı varsa izinli adres; ikinci adım yalnız ADMIN_IKI_ADIM açıksa). Görseller sayfada, PDF ve ?indir=1 dosya olarak iner.
// Yanıt önbelleğe alınmaz, tür koklanmaz ve kum havuzunda (sandbox) açılır; her açılış denetim kaydına yazılır.
import { NextResponse } from 'next/server';
import { adminState } from '@/lib/auth.js';
import { getReceipt, UUID_RE } from '@/lib/receipts.js';
import { receiptFileName } from '@/lib/pay-rules.js';
import { audit } from '@/lib/security.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request, { params }) {
  const st = await adminState();
  if (st.state === 'blocked') return new NextResponse('Not Found', { status: 404 });
  if (st.state !== 'ok') return new NextResponse('Önce giriş yapın.', { status: 401, headers: { 'cache-control': 'no-store' } });
  const { id } = await params;
  if (!UUID_RE.test(String(id || ''))) return new NextResponse('Bulunamadı', { status: 404 });
  let r;
  try {
    r = await getReceipt(id);
  } catch (err) {
    console.error('[dekont]', err.message);
    return new NextResponse('Dekont açılamadı.', { status: 500, headers: { 'cache-control': 'no-store' } });
  }
  if (!r) return new NextResponse('Bulunamadı', { status: 404, headers: { 'cache-control': 'no-store' } });
  const download = new URL(request.url).searchParams.has('indir') || r.type === 'application/pdf';
  audit('order_receipt_view', { kind: 'admin', id: st.admin.id, ip: st.ip, meta: { orderNo: r.orderNo, receipt: id, download } });
  return new Response(r.buf, {
    headers: {
      'Content-Type': r.type,
      'Content-Length': String(r.buf.length),
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${receiptFileName(r.orderNo, r.n, r.type)}"`,
      'Cache-Control': 'no-store, private',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Referrer-Policy': 'no-referrer',
    },
  });
}
