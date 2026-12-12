import { notFound } from 'next/navigation';
import { orderForViewer, sellerInfo } from '@/lib/shop.js';
import { waHref } from '@/lib/contact.js';
import { ORDER_NO_RE, bankStatus, BANK_UNAVAILABLE_TEXT, PAY_DAYS } from '@/lib/shop-rules.js';
import { currentCustomer } from '@/lib/auth.js';
import { priceText } from '@/lib/format.js';
import { CopyButton } from '@/components/CopyButton.js';
import Carriers from '@/components/Carriers.js';
import { carrierLogos } from '@/lib/carrier-logos.js';
import { carrierName, trackingUrl, handlingSentence } from '@/lib/shipping.js';

export const metadata = { title: 'Siparişiniz', robots: { index: false, follow: false }, referrer: 'no-referrer' };
export const dynamic = 'force-dynamic';
// Son ödeme tarihi: sipariş tarihi + PAY_DAYS. Tarih okunamazsa boş döner (gün sayısı gösterilir).
const payByText = (d) => {
  const t = d ? new Date(d).getTime() + PAY_DAYS * 86400000 : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', year: 'numeric' }) : '';
};
const when = (d) => (d ? new Date(d).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'long', timeStyle: 'short' }) : '');

export default async function OrderPage({ params, searchParams }) {
  const { no } = await params;
  const { k } = await searchParams;
  if (!ORDER_NO_RE.test(no)) notFound();
  const me = await currentCustomer();
  const o = await orderForViewer(no, { key: typeof k === 'string' ? k : '', userId: me?.id });
  if (!o) notFound();
  const banks = bankStatus().accounts;
  const waiting = o.status === 'odeme-bekleniyor';
  const payBy = waiting ? payByText(o.createdAt) : '';
  const c = o.customer || {};
  return (
    <div className="pk-wrap pk-mid">
      <h1>{waiting ? 'Siparişiniz alındı' : 'Sipariş durumu'}</h1>
      <p className="pk-meta">
        Sipariş no: <strong>{o.orderNo}</strong> · {when(o.createdAt)} · Durum: <strong>{o.statusLabel}</strong>
        {o.carrier && carrierName(o.carrier) ? ` · Kargo: ${carrierName(o.carrier)}` : ''}
        {o.tracking ? <> · Kargo takip no: {trackingUrl(o.carrier, o.tracking) ? <a href={trackingUrl(o.carrier, o.tracking)} target="_blank" rel="noopener noreferrer">{o.tracking}</a> : o.tracking}</> : ''}
      </p>
      {o.hasLegal && (
        <p className="pk-meta">
          <a href={`/siparis/${encodeURIComponent(o.orderNo)}/sozlesme${typeof k === 'string' && k ? `?k=${encodeURIComponent(k)}` : ''}`}>Sözleşme metniniz</a> (onayladığınız ön bilgilendirme formu ve mesafeli satış sözleşmesi)
        </p>
      )}
      {k && <p className="pk-note"><strong>Bu sayfayı kaydedin.</strong> Sipariş numaranızı ({o.orderNo}) ve bu sayfanın adresini not alın; sipariş durumunu bu adresten takip edebilirsiniz. Adres siparişinize özeldir, başkasıyla paylaşmayın.</p>}

      {waiting && (
        <section className="pk-bank">
          <h2>Havale / EFT ile ödeme</h2>
          <p>Aşağıdaki hesaba <strong>{priceText(o.total)}</strong>{o.shipping > 0 ? ` (${priceText(o.shipping)} kargo ücreti dahil)` : ''} gönderin ve açıklama alanına sipariş numaranızı (<strong>{o.orderNo}</strong>) yazın. Ödemeniz hesabımıza geçince siparişiniz hazırlanır. {handlingSentence()} {payBy ? <>Ödemenizi <strong>{payBy}</strong> tarihine kadar yapmanızı rica ederiz; bu tarihe kadar ödemesi yapılmayan siparişler iptal edilebilir.</> : `${PAY_DAYS} gün içinde ödemesi yapılmayan siparişler iptal edilebilir.`}</p>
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
            <p className="pk-error" role="alert">{BANK_UNAVAILABLE_TEXT}</p>
          )}
          <p className="pk-amount">Gönderilecek tutar: <strong>{priceText(o.total)}</strong> <CopyButton text={Number(o.total).toFixed(2).replace('.', ',')} label="Tutarı kopyala" /></p>
          <p className="pk-amount">Açıklamaya yazılacak sipariş numarası: <strong>{o.orderNo}</strong> <CopyButton text={o.orderNo} label="Sipariş numarasını kopyala" /></p>
          {sellerInfo().mobile && (
            <div className="pk-wa-notify">
              <p><strong>Havaleyi yaptınız mı?</strong> Bize WhatsApp'tan haber verin; sipariş numaranız mesaja otomatik eklenir, dekontu da aynı mesaja ekleyebilirsiniz.</p>
              <a
                className="pk-btn pk-btn-wa"
                href={waHref(sellerInfo().mobile, `Merhaba, ${o.orderNo} numaralı siparişimin havalesini yaptım. Tutar: ${priceText(o.total)}${o.shipping > 0 ? ` (${priceText(o.shipping)} kargo dahil)` : ''}.`)}
                target="_blank"
                rel="noopener noreferrer"
              >
                Havale yaptığımı WhatsApp'tan bildir
              </a>
            </div>
          )}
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
      {(o.discount > 0 || o.shipping > 0) && <div className="pk-subtotal"><span>Ara toplam (ürünler, KDV dahil)</span><span>{priceText(o.subtotal)}</span></div>}
      {o.discount > 0 && <div className="pk-subtotal pk-discount"><span>Kupon indirimi{o.couponCode ? ` (${o.couponCode})` : ''}</span><span>-{priceText(o.discount)}</span></div>}
      {o.shipping > 0 && <div className="pk-subtotal pk-shipline"><span>Kargo</span><span>{priceText(o.shipping)}</span></div>}
      {/* Eski siparişlerde (shipping 0) kargo fiyatlara dahildi; yeni siparişlerde 0 ise tüm ürünler kargo ücretsizdir. */}
      <div className="pk-total"><span>{o.shipping > 0 ? 'Toplam (KDV ve kargo dahil)' : 'Toplam (kargo ve KDV dahil)'}</span><strong>{priceText(o.total)}</strong></div>
      <Carriers logos={carrierLogos()} />

      <h2>Teslimat</h2>
      <p>{c.name} · {c.phone}<br />{c.address}<br />{c.district} / {c.city}</p>
      {c.invoice === 'kurumsal' && <p>Fatura: {c.company} · {c.taxOffice} · {c.taxNo}</p>}
      {c.note && <p>Not: {c.note}</p>}
    </div>
  );
}
