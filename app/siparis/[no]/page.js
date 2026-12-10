import { notFound } from 'next/navigation';
import { orderForViewer } from '@/lib/shop.js';
import { ORDER_NO_RE, parseBankAccounts, PAY_DAYS } from '@/lib/shop-rules.js';
import { currentCustomer } from '@/lib/auth.js';
import { priceText } from '@/lib/format.js';
import { CopyButton } from '@/components/CopyButton.js';

export const metadata = { title: 'Siparişiniz', robots: { index: false, follow: false }, referrer: 'no-referrer' };
export const dynamic = 'force-dynamic';
const when = (d) => (d ? new Date(d).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'long', timeStyle: 'short' }) : '');

export default async function OrderPage({ params, searchParams }) {
  const { no } = await params;
  const { k } = await searchParams;
  if (!ORDER_NO_RE.test(no)) notFound();
  const me = await currentCustomer();
  const o = await orderForViewer(no, { key: typeof k === 'string' ? k : '', userId: me?.id });
  if (!o) notFound();
  const banks = parseBankAccounts();
  const waiting = o.status === 'odeme-bekleniyor';
  const c = o.customer || {};
  return (
    <div className="pk-wrap pk-mid">
      <h1>{waiting ? 'Siparişiniz alındı' : 'Sipariş durumu'}</h1>
      <p className="pk-meta">Sipariş no: <strong>{o.orderNo}</strong> · {when(o.createdAt)} · Durum: <strong>{o.statusLabel}</strong>{o.tracking ? ` · Kargo takip no: ${o.tracking}` : ''}</p>
      {k && <p className="pk-note"><strong>Bu sayfayı kaydedin.</strong> Sipariş numaranızı ({o.orderNo}) ve bu sayfanın adresini not alın; sipariş durumunu bu adresten takip edebilirsiniz. Adres siparişinize özeldir, başkasıyla paylaşmayın.</p>}

      {waiting && (
        <section className="pk-bank">
          <h2>Havale / EFT ile ödeme</h2>
          <p>Aşağıdaki hesaba <strong>{priceText(o.total)}</strong> gönderin ve açıklama alanına sipariş numaranızı (<strong>{o.orderNo}</strong>) yazın. Ödemeniz hesabımıza geçince siparişiniz hazırlanır ve kargoya verilir. {PAY_DAYS} gün içinde ödemesi yapılmayan siparişler iptal edilebilir.</p>
          {banks.length ? (
            <ul className="pk-banklist">
              {banks.map((b) => (
                <li key={b.iban}>
                  <span>{b.bank}</span>
                  <span className="pk-amount">Alıcı: <strong>{b.holder}</strong> <CopyButton text={b.holder} label="Alıcı adını kopyala" /></span>
                  <span className="pk-iban">{b.iban} <CopyButton text={b.iban.replace(/\s/g, '')} label="IBAN'ı kopyala" /></span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="pk-error">Banka hesap bilgileri henüz eklenmedi. Ödeme bilgileri için bizimle iletişime geçin.</p>
          )}
          <p className="pk-amount">Gönderilecek tutar: <strong>{priceText(o.total)}</strong> <CopyButton text={Number(o.total).toFixed(2).replace('.', ',')} label="Tutarı kopyala" /></p>
          <p className="pk-amount">Açıklamaya yazılacak sipariş numarası: <strong>{o.orderNo}</strong> <CopyButton text={o.orderNo} label="Sipariş numarasını kopyala" /></p>
        </section>
      )}

      <h2>Ürünler</h2>
      <ul className="pk-lines">
        {o.items.map((i) => (
          <li key={i.sku}>
            <div className="pk-line-main">
              {i.slug ? <a href={`/urun/${i.slug}`}>{i.name}</a> : <span>{i.name}</span>}
              <small>Kod: {i.sku} · {priceText(i.price)}</small>
            </div>
            <span className="pk-line-qty">{i.qty} adet</span>
            <strong className="pk-line-sum">{priceText(i.price * i.qty)}</strong>
          </li>
        ))}
      </ul>
      <div className="pk-total"><span>Toplam (kargo ve KDV dahil)</span><strong>{priceText(o.total)}</strong></div>

      <h2>Teslimat</h2>
      <p>{c.name} · {c.phone}<br />{c.address}<br />{c.district} / {c.city}</p>
      {c.invoice === 'kurumsal' && <p>Fatura: {c.company} · {c.taxOffice} · {c.taxNo}</p>}
      {c.note && <p>Not: {c.note}</p>}
    </div>
  );
}
