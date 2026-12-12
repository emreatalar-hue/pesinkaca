import { notFound, redirect } from 'next/navigation';
import { adminState } from '@/lib/auth.js';
import { orderLegalForViewer } from '@/lib/shop.js';
import { ORDER_NO_RE } from '@/lib/shop-rules.js';

export const metadata = { title: 'Onaylanan sözleşme metni', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';
const when = (d) => (d ? new Date(d).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'long', timeStyle: 'medium' }) : '-');

// Yönetim: müşterinin sipariş anında onayladığı, siparişe özel ön bilgilendirme formu ve mesafeli satış sözleşmesi (değiştirilemez kayıt).
export default async function AdminOrderLegal({ params }) {
  const st = await adminState();
  if (st.state === 'blocked') notFound();
  if (st.state !== 'ok') redirect('/admin/giris');
  const { no } = await params;
  if (!ORDER_NO_RE.test(no)) notFound();
  const d = await orderLegalForViewer(no, { admin: true });
  if (!d) notFound();
  return (
    <div className="pk-wrap pk-mid pk-legal">
      <p><a href="/admin">← Yönetim paneli</a></p>
      <h1>Sözleşme metni · {d.orderNo}</h1>
      <p className="pk-meta">Sipariş: {when(d.createdAt)} · Müşteri onayı: {when(d.consentAt)}</p>
      {d.preInfo && d.contract ? (
        <>
          <h2>Ön bilgilendirme formu</h2>
          <div dangerouslySetInnerHTML={{ __html: d.preInfo }} />
          <h2>Mesafeli satış sözleşmesi</h2>
          <div dangerouslySetInnerHTML={{ __html: d.contract }} />
        </>
      ) : (
        <p>Bu sipariş, siparişe özel sözleşme metni saklanmaya başlamadan önce verilmiştir.</p>
      )}
    </div>
  );
}
