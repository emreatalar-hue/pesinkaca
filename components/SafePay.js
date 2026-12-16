// "Güvenli havale" güvencesi: ürün sayfası (kısa), ödeme sayfası ve sipariş sayfası (havale kutusu) ortak bileşeni.
// Satıcı unvanı ve telefon lib/seller-config.js'ten (sunucu sayfalarında ortamla birleşmiş sellerInfo() verilebilir) okunur;
// IBAN ya da hesap bilgisi burada yazılmaz. Durumsuz bileşen: hem sunucu hem istemci bileşenlerinin içinde kullanılabilir.
import { SELLER } from '@/lib/seller-config.js';
import { telHref } from '@/lib/contact.js';

const SHIELD = 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6zM9 12l2 2 4-4';

/** Bileşenin metinleri (testlerde de kullanılır). */
export function safePayText(seller = SELLER) {
  const title = String(seller?.title || '').trim();
  const phone = String(seller?.phone || seller?.mobile || '').trim();
  return {
    heading: 'Güvenli havale',
    account: title ? `Ödemeniz yalnız ${title} adına kayıtlı şirket hesaplarımıza yapılır.` : 'Ödemeniz yalnız şirketimiz adına kayıtlı hesaplarımıza yapılır.',
    iban: 'IBAN bilgilerimiz değişmez; telefon, WhatsApp ya da e-postayla size farklı bir IBAN iletmeyiz.',
    doubt: 'Bir şüpheniz olursa ödeme yapmadan önce bizi arayın:',
    doubtShort: 'Şüpheniz olursa bizi arayın:',
    phone,
  };
}

export default function SafePay({ seller = SELLER, compact = false, className = '' }) {
  const t = safePayText(seller);
  const icon = (
    <svg className="pk-safepay-ico" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={SHIELD} />
    </svg>
  );
  if (compact) {
    const call = t.phone ? <> {t.doubtShort} <a href={telHref(t.phone)}>{t.phone}</a>.</> : null;
    return (
      <p className={`pk-safepay is-compact ${className}`.trim()}>
        {icon}
        <span><strong>{t.heading}:</strong> {t.account} {t.iban}{call}</span>
      </p>
    );
  }
  return (
    <aside className={`pk-safepay ${className}`.trim()} aria-label={t.heading}>
      {icon}
      <div>
        <p className="pk-safepay-h"><strong>{t.heading}</strong></p>
        <ul>
          <li>{t.account}</li>
          <li>{t.iban}</li>
          {t.phone && <li>{t.doubt} <a href={telHref(t.phone)}>{t.phone}</a>.</li>}
        </ul>
      </div>
    </aside>
  );
}
