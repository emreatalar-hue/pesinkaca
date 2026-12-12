import { notFound } from 'next/navigation';
import { orderLegalForViewer } from '@/lib/shop.js';
import { ORDER_NO_RE } from '@/lib/shop-rules.js';
import { currentCustomer } from '@/lib/auth.js';

export const metadata = { title: 'Sözleşme metniniz', robots: { index: false, follow: false }, referrer: 'no-referrer' };
export const dynamic = 'force-dynamic';
const when = (d) => (d ? new Date(d).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'long', timeStyle: 'short' }) : '');

// Müşterinin sipariş anında onayladığı, siparişe özel ön bilgilendirme formu ve mesafeli satış sözleşmesi.
// Erişim: sipariş sayfasıyla aynı (erişim anahtarı ?k= ya da siparişin sahibi olan üye).
export default async function OrderLegal({ params, searchParams }) {
  const { no } = await params;
  const { k } = await searchParams;
  if (!ORDER_NO_RE.test(no)) notFound();
  const me = await currentCustomer();
  const d = await orderLegalForViewer(no, { key: typeof k === 'string' ? k : '', userId: me?.id });
  if (!d || !d.preInfo || !d.contract) notFound();
  const back = `/siparis/${encodeURIComponent(d.orderNo)}${typeof k === 'string' && k ? `?k=${encodeURIComponent(k)}` : ''}`;
  return (
    <div className="pk-wrap pk-mid pk-legal">
      <p><a href={back}>← Sipariş sayfası</a></p>
      <h1>Sözleşme metniniz</h1>
      <p className="pk-meta">Sipariş no: <strong>{d.orderNo}</strong> · Onay zamanı: {when(d.consentAt)}. Bu metinler siparişinizi verirken onayladığınız hâliyle saklanır ve sonradan değiştirilmez.</p>
      <h2>Ön bilgilendirme formu</h2>
      <div dangerouslySetInnerHTML={{ __html: d.preInfo }} />
      <h2>Mesafeli satış sözleşmesi</h2>
      <div dangerouslySetInnerHTML={{ __html: d.contract }} />
    </div>
  );
}
