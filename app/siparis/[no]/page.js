import { notFound } from 'next/navigation';
import { shownCode } from '@/lib/quote-only.js';
import { lineShipLabel, priceText } from '@/lib/ui-money.js';
import { orderForViewer, sellerInfo } from '@/lib/shop.js';
import { waHref } from '@/lib/contact.js';
import { ORDER_NO_RE, bankStatus, BANK_UNAVAILABLE_TEXT, PAY_DAYS } from '@/lib/shop-rules.js';
import { currentCustomer } from '@/lib/auth.js';
import { CopyButton } from '@/components/CopyButton.js';
import BankAccounts from '@/components/BankAccounts.js';
import SafePay from '@/components/SafePay.js';
import ReceiptUpload from '@/components/ReceiptUpload.js';
import { receiptSummary } from '@/lib/receipts.js';
import { fastLimit, overFastLimit, RECEIPT_MAX_PER_ORDER } from '@/lib/pay-rules.js';
import Carriers from '@/components/Carriers.js';
import { GaEvent } from '@/components/Analytics.js';
import { gaItem, purchaseKey, isFreshOrder } from '@/lib/analytics.js';
import { carrierLogos } from '@/lib/carrier-logos.js';
import { orderSteps } from '@/lib/order-steps.js';
import { acceptsReceipt, isDelivered, cleanTrackingUrl, statusDef } from '@/lib/order-status.js';
import { ReviewForm } from '@/components/Reviews.js';
import { reviewableItems } from '@/lib/reviews.js';
import { defaultDisplayName } from '@/lib/review-rules.js';
import { carrierName, trackingUrl, handlingSentence, shippingSplit, AUTO_SHIP_LABEL } from '@/lib/shipping.js';

export const metadata = { title: 'Siparişiniz', robots: { index: false, follow: false }, referrer: 'no-referrer' };
export const dynamic = 'force-dynamic';
// Son ödeme tarihi: sipariş tarihi + PAY_DAYS. Tarih okunamazsa boş döner (gün sayısı gösterilir).
const payByText = (d) => {
  const t = d ? new Date(d).getTime() + PAY_DAYS * 86400000 : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', year: 'numeric' }) : '';
};
// JavaScript'siz dekont gönderiminden dönüşte gösterilen sonuç (?dekont=ok|kod). Kodlar app/api/shop/receipt/route.js ile aynıdır.
const RECEIPT_FLASH = {
  ok: 'Dekontunuz yüklendi. Ödemeniz hesabımızda görününce siparişiniz hazırlanır.',
  size: 'Dosya en çok 5 MB olabilir.',
  type: 'Yalnız JPG, PNG, WebP görsel ya da PDF dekont yüklenebilir.',
  empty: 'Bir dosya seçin.',
  rate: 'Çok fazla deneme yapıldı. Lütfen bir süre sonra tekrar deneyin.',
  limit: 'Bu siparişe yüklenebilecek en çok dekont sayısına ulaşıldı.',
  duplicate: 'Bu dekont bu siparişe zaten yüklenmiş.',
  closed: 'Bu sipariş için dekont yüklenemez.',
  server: 'Dekont şu an kaydedilemedi. Lütfen tekrar deneyin ya da WhatsApp ile gönderin.',
};
const when = (d) => (d ? new Date(d).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'long', timeStyle: 'short' }) : '');

// Adım çizelgesi: Sipariş alındı → Ödeme alındı → Kargoda (mağazadan teslimde "Teslime hazır") → Teslim edildi
// (iptalde yalnız "İptal edildi", iadede "İade edildi" kutusu). Durumların tek kaynağı lib/order-status.js.
function OrderSteps({ status, paid }) {
  const { cancelled, refunded, steps } = orderSteps(status, { paid });
  if (cancelled) return <p className="pk-steps-cancel" role="status"><strong>İptal edildi</strong></p>;
  if (refunded) return <p className="pk-steps-cancel pk-steps-refund" role="status"><strong>İade edildi.</strong> Siparişiniz kapatıldı. Geri ödemeyle ilgili sorunuz varsa bizimle iletişime geçin.</p>;
  return (
    <ol className="pk-track-steps" aria-label="Sipariş adımları">
      {steps.map((st) => (
        <li key={st.label} className={`is-${st.state}`} aria-current={st.state === 'current' ? 'step' : undefined}>
          <span className="pk-step-dot" aria-hidden="true">{st.state === 'done' ? '✓' : ''}</span>
          <span className="pk-step-lbl">{st.label}<span className="pk-sr">{st.state === 'done' ? ' (tamamlandı)' : st.state === 'current' ? ' (şu anki adım)' : ' (bekleniyor)'}</span></span>
        </li>
      ))}
    </ol>
  );
}

export default async function OrderPage({ params, searchParams }) {
  const { no } = await params;
  const { k, dekont } = await searchParams;
  if (!ORDER_NO_RE.test(no)) notFound();
  const me = await currentCustomer();
  const o = await orderForViewer(no, { key: typeof k === 'string' ? k : '', userId: me?.id });
  if (!o) notFound();
  const banks = bankStatus().accounts;
  // Ödeme bilgileri ve dekont yükleme: ödemesi alınmamış, ödeme ya da onay bekleyen siparişte.
  const waiting = acceptsReceipt(o.status) && o.paymentStatus !== 'odendi';
  const payBy = waiting ? payByText(o.createdAt) : '';
  const c = o.customer || {};
  // Kargo dökümü: otomotiv parçalarının tek seferlik ücreti ayrı satırda (kayıtlı tutarla uyuşmazsa tek "Kargo" satırı).
  const split = o.shipping > 0 ? shippingSplit(o.items, o.shipping) : null;
  const receipts = await receiptSummary(o.id).catch(() => ({ count: 0, lastAt: null }));
  const fast = fastLimit();
  const overFast = overFastLimit(o.total, fast);
  // Ölçüm (yalnız çerez onayıyla): yeni siparişin sayfası ilk açıldığında bir kez "purchase" (sipariş no + toplam, TRY).
  // Havale siparişi oluşturmak henüz ödenmiş satış değildir; "ödeme alındı" ölçümü için README'deki nota bakın.
  const gaPurchase = o.status === 'odeme-bekleniyor' && isFreshOrder(o.createdAt)
    ? { items: o.items.map((i) => gaItem({ sku: i.sku, name: i.name, price: i.price, qty: i.qty })), params: { transaction_id: o.orderNo, value: Number(o.total), currency: 'TRY', shipping: Number(o.shipping || 0) } }
    : null;
  // Doğrulanmış alıcı yorumu: yalnız teslim edilmiş siparişte, siparişteki her ürün için (yazma API'si aynı denetimi yapar).
  const reviewItems = isDelivered(o.status) ? await reviewableItems(o.id).catch(() => []) : [];
  // Takip bağlantısı: firmanın adresi takip numarasından üretilir; lojistik firmasında yöneticinin yazdığı https bağlantısı.
  const trackUrl = trackingUrl(o.carrier, o.tracking) || (o.carrier === 'lojistik' ? cleanTrackingUrl(o.trackingUrl) || '' : '');
  const flash = typeof dekont === 'string' && RECEIPT_FLASH[dekont] ? { ok: dekont === 'ok', text: RECEIPT_FLASH[dekont] } : null;
  return (
    <div className="pk-wrap pk-mid">
      <h1>{o.status === 'odeme-bekleniyor' ? 'Siparişiniz alındı' : 'Sipariş durumu'}</h1>
      <OrderSteps status={o.status} paid={o.paymentStatus === 'odendi'} />
      {gaPurchase && <GaEvent name="purchase" items={gaPurchase.items} params={gaPurchase.params} once={purchaseKey(o.orderNo)} />}
      <p className="pk-meta">
        Sipariş no: <strong>{o.orderNo}</strong> · {when(o.createdAt)} · Durum: <strong>{o.statusLabel}</strong>
        {o.carrier && carrierName(o.carrier) ? ` · Kargo: ${carrierName(o.carrier)}` : ''}
        {o.tracking ? <> · Kargo takip no: {trackUrl ? <a href={trackUrl} target="_blank" rel="noopener noreferrer">{o.tracking}</a> : o.tracking}</> : ''}
        {!o.tracking && trackUrl ? <> · <a href={trackUrl} target="_blank" rel="noopener noreferrer">Gönderi takibi</a></> : ''}
      </p>
      {o.hasLegal && (
        <p className="pk-meta">
          <a href={`/siparis/${encodeURIComponent(o.orderNo)}/sozlesme${typeof k === 'string' && k ? `?k=${encodeURIComponent(k)}` : ''}`}>Sözleşme metniniz</a> (onayladığınız ön bilgilendirme formu ve mesafeli satış sözleşmesi)
        </p>
      )}
      {k && <p className="pk-note"><strong>Bu sayfayı kaydedin.</strong> Sipariş numaranızı ({o.orderNo}) ve bu sayfanın adresini not alın; sipariş durumunu bu adresten takip edebilirsiniz. Adres siparişinize özeldir, başkasıyla paylaşmayın.</p>}

      {waiting && (
        <section className="pk-bank" aria-labelledby="pk-pay-title">
          <h2 id="pk-pay-title">Havale / EFT ile ödeme</h2>
          <p>Aşağıdaki hesaba <strong>{priceText(o.total)}</strong>{o.shipping > 0 ? ` (${priceText(o.shipping)} kargo ücreti dahil)` : ''} gönderin. Ödemeniz hesabımıza geçince siparişiniz hazırlanır. {handlingSentence()} {payBy ? <>Ödemenizi <strong>{payBy}</strong> tarihine kadar yapmanızı rica ederiz; bu tarihe kadar ödemesi yapılmayan siparişler iptal edilebilir.</> : `${PAY_DAYS} gün içinde ödemesi yapılmayan siparişler iptal edilebilir.`}</p>
          <div className="pk-orderno-callout">
            <p><strong>Açıklamaya sipariş numaranızı yazın:</strong> <span className="pk-orderno" translate="no">{o.orderNo}</span></p>
            <CopyButton text={o.orderNo} label="Sipariş numarasını kopyala" done="Sipariş no kopyalandı" />
          </div>
          {banks.length ? <BankAccounts accounts={banks} /> : <p className="pk-error" role="alert">{BANK_UNAVAILABLE_TEXT}</p>}
          {banks.length > 0 && <SafePay seller={sellerInfo()} />}
          <p className="pk-amount">Gönderilecek tutar: <strong>{priceText(o.total)}</strong> <CopyButton text={Number(o.total).toFixed(2).replace('.', ',')} label="Tutarı kopyala" done="Tutar kopyalandı" /></p>
          <ul className="pk-paynotes" aria-label="Havale süreleri">
            <li><strong>Aynı bankadan:</strong> anında hesabımıza geçer.</li>
            <li>
              <strong>Başka bankadan FAST ile:</strong> 7/24 anında ({fast ? `FAST limiti olan ${priceText(fast)} ve altındaki tutarlarda` : 'FAST işlem limitinin altındaki tutarlarda'}); limitin üstündeki tutarlar EFT ile mesai saatlerinde gönderilir.
              {overFast && <> <strong>Sipariş tutarınız FAST limitinin üzerinde olduğundan ödemeniz EFT ile mesai saatlerinde hesabımıza geçer.</strong></>}
            </li>
          </ul>

          <section id="dekont" className="pk-receipt" aria-labelledby="pk-receipt-title">
            <h3 id="pk-receipt-title">Dekontu yükleyin</h3>
            {receipts.count > 0 ? (
              <p className="pk-receipt-done" role="status"><strong>Dekont yüklendi</strong>{receipts.lastAt ? ` (${when(receipts.lastAt)})` : ''}{receipts.count > 1 ? ` · ${receipts.count} dosya` : ''}. Ödemeniz hesabımızda görününce siparişiniz hazırlanır.</p>
            ) : (
              <p>Havaleyi yaptıktan sonra dekontu (ekran görüntüsü ya da PDF) buradan yükleyebilirsiniz; ödemenizi daha hızlı eşleştiririz.</p>
            )}
            {flash && <p className={flash.ok ? 'pk-ok' : 'pk-error'} role={flash.ok ? 'status' : 'alert'}>{flash.text}</p>}
            {receipts.count < RECEIPT_MAX_PER_ORDER && <ReceiptUpload orderNo={o.orderNo} orderKey={typeof k === 'string' ? k : ''} count={receipts.count} />}
          </section>

          {sellerInfo().mobile && (
            <div className="pk-wa-notify">
              <p><strong>Havaleyi yaptınız mı?</strong> Dilerseniz WhatsApp&apos;tan da haber verin; sipariş numaranız mesaja otomatik eklenir, dekontu da aynı mesaja ekleyebilirsiniz.</p>
              <a
                className="pk-btn pk-btn-wa"
                href={waHref(sellerInfo().mobile, `Merhaba Peşinkaça! ${o.orderNo} numaralı siparişimin havalesini yaptım. Tutar: ${priceText(o.total)}${o.shipping > 0 ? ` (${priceText(o.shipping)} kargo dahil)` : ''}.`)}
                target="_blank"
                rel="noopener noreferrer"
              >
                Havale yaptığımı WhatsApp&apos;tan bildir<span className="pk-sr"> (yeni sekmede açılır)</span>
              </a>
            </div>
          )}
        </section>
      )}
      {!waiting && receipts.count > 0 && <p className="pk-note">Dekont yüklendi{receipts.lastAt ? ` (${when(receipts.lastAt)})` : ''}.</p>}

      <h2>Ürünler</h2>
      <ul className="pk-lines">
        {o.items.map((i) => (
          <li key={i.sku}>
            <div className="pk-line-main">
              {i.slug ? <a href={`/urun/${i.slug}`}>{i.name}</a> : <span>{i.name}</span>}
              <small>Kod: {shownCode(i)} · {priceText(i.price)}{split?.autoFee && i.auto ? ' · otomotiv parçası (sepete tek kargo)' : ''}</small>
            </div>
            <span className="pk-line-qty">{i.qty} adet</span>
            <strong className="pk-line-sum">{priceText(i.price * i.qty)}</strong>
          </li>
        ))}
      </ul>
      {(o.discount > 0 || o.shipping > 0) && <div className="pk-subtotal"><span>Ara toplam (ürünler, KDV dahil)</span><span>{priceText(o.subtotal)}</span></div>}
      {o.discount > 0 && <div className="pk-subtotal pk-discount"><span>Kupon indirimi{o.couponCode ? ` (${o.couponCode})` : ''}</span><span>-{priceText(o.discount)}</span></div>}
      {o.shipping > 0 && (split?.autoFee
        ? <>
            {split.lineFees > 0 && <div className="pk-subtotal pk-shipline"><span>{lineShipLabel()}</span><span>{priceText(split.lineFees)}</span></div>}
            <div className="pk-subtotal pk-shipline"><span>{AUTO_SHIP_LABEL}</span><span>{priceText(split.autoFee)}</span></div>
          </>
        : <div className="pk-subtotal pk-shipline"><span>Kargo</span><span>{priceText(o.shipping)}</span></div>)}
      {/* Eski siparişlerde (shipping 0) kargo fiyatlara dahildi; yeni siparişlerde 0 ise tüm ürünler kargo ücretsizdir. */}
      <div className="pk-total"><span>{o.shipping > 0 ? 'Toplam (KDV ve kargo\u00a0dahil)' : 'Toplam (kargo ve KDV\u00a0dahil)'}</span><strong>{priceText(o.total)}</strong></div>
      {/* Mağazadan (elden) teslimde kargo firmaları kutusu gösterilmez. */}
      {!statusDef(o.status)?.pickup && <Carriers logos={carrierLogos()} />}

      {reviewItems.length > 0 && (
        <section id="degerlendir" className="pk-rv-order" aria-labelledby="pk-rv-title">
          <h2 id="pk-rv-title">Ürünleri değerlendirin</h2>
          <p className="pk-meta">Değerlendirmeniz diğer alıcılara yol gösterir. Yorumlar onaylandıktan sonra ürün sayfasında “Doğrulanmış alıcı” etiketiyle yayınlanır.</p>
          {reviewItems.map((it) => (
            <ReviewForm key={it.product_id} item={JSON.parse(JSON.stringify(it))} orderNo={o.orderNo} orderKey={typeof k === 'string' ? k : ''} defaultName={defaultDisplayName(c.name)} />
          ))}
        </section>
      )}

      <h2>Teslimat</h2>
      <p>{c.name} · {c.phone}<br />{c.address}<br />{c.district} / {c.city}</p>
      {c.invoice === 'kurumsal' && <p>Fatura: {c.company} · {c.taxOffice} · {c.taxNo}</p>}
      {c.note && <p>Not: {c.note}</p>}
    </div>
  );
}
