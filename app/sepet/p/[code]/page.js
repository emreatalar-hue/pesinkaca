import { loadShare, pricedShare } from '@/lib/cart-share.js';
import { shownCode } from '@/lib/quote-only.js';
import { priceText } from '@/lib/ui-money.js';
import { validShareCode } from '@/lib/cart-share-rules.js';
import SafeImg from '@/components/SafeImg.js';
import SharedCart from '@/components/SharedCart.js';
import { notFound } from 'next/navigation';

export const metadata = { title: 'Paylaşılan sepet', robots: { index: false, follow: false }, referrer: 'no-referrer' };
export const dynamic = 'force-dynamic';

export default async function SharedCartPage({ params }) {
  const { code } = await params;
  const share = validShareCode(code) ? await loadShare(code) : null;
  // Geçersiz ya da süresi dolmuş kod: 404 (sitenin "sayfa bulunamadı" sayfası).
  if (!share) notFound();
  const { lines, missing, subtotal } = await pricedShare(share.items);
  const addable = lines.filter((l) => l.inStock).map((l) => ({ sku: l.sku, qty: l.qty }));
  const out = lines.filter((l) => !l.inStock && !l.quote).length;
  const quoted = lines.filter((l) => l.quote).length;
  return (
    <div className="pk-wrap pk-mid">
      <h1>Paylaşılan sepet</h1>
      <p className="pk-meta">Size bir sepet bağlantısı gönderildi. Fiyatlar şu anki güncel fiyatlardır (KDV dahil); kargo ücreti sepetinizde hesaplanır. Ödeme yalnızca havale / EFT ile alınır.</p>
      {lines.length > 0 && (
        <ul className="pk-lines">
          {lines.map((l) => (
            <li key={l.sku} className={l.inStock ? '' : 'is-out'}>
              <SafeImg src={l.thumb} alt="" width="72" height="54" widths={[240]} sizes="72px" decoding="async" />
              <div className="pk-line-main">
                <a href={`/urun/${l.slug}`}>{l.name}</a>
                <small>Kod: {shownCode(l)} · {l.quote ? <>Fiyatı teklifle verilir; <a href={`/urun/${l.slug}#teklif`}>fiyat teklifi alın</a></> : l.unpriced ? 'Fiyat bilgisi için bize ulaşın' : `${priceText(l.price)} · KDV dahil`}</small>
                {!l.inStock && !l.quote && <strong className="pk-warn">Bu ürün şu an stokta yok; sepete eklenmez.</strong>}
              </div>
              <span className="pk-line-qty">{l.qty} adet</span>
              {l.unpriced ? <span className="pk-line-sum">—</span> : <strong className="pk-line-sum">{priceText(l.price * l.qty)}</strong>}
            </li>
          ))}
        </ul>
      )}
      {missing > 0 && <p className="pk-meta">{missing} ürün artık satışta olmadığı için listede gösterilmiyor.</p>}
      {addable.length > 0 ? (
        <>
          <div className="pk-subtotal"><span>Stoktaki ürünlerin toplamı (KDV dahil, kargo hariç)</span><span>{priceText(subtotal)}</span></div>
          {out > 0 && <p className="pk-meta">Stokta olmayan {out} ürün sepete eklenmez.</p>}
          {quoted > 0 && <p className="pk-meta">Fiyatı teklifle verilen {quoted} ürün sepete eklenmez; fiyat teklifini ürün sayfasından alabilirsiniz.</p>}
          <SharedCart items={addable} />
        </>
      ) : (
        <p className="pk-error">Bu sepetteki ürünlerin hiçbiri şu an stokta değil.</p>
      )}
    </div>
  );
}
