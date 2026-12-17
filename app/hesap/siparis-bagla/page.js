import { currentCustomer } from '@/lib/auth.js';
import { ConfirmOrderLink } from '@/components/AccountSaved.js';
import { linkTokenInfo, linkFeatureReady, guestOrderCount, LINK_BAD_TEXT, LINK_WRONG_ACCOUNT_TEXT } from '@/lib/guest-orders.js';

// Misafir siparişleri hesaba bağlama bağlantısı. Belirteç adres satırında olduğundan sayfa Referer göndermez ve dizinlenmez.
// Sayfa açılması belirteci tüketmez; onay düğmesi, bağlantıyı isteyen hesapla giriş yapılmış tarayıcıda çalışır.
export const metadata = { title: 'Siparişleri hesaba bağla', robots: { index: false, follow: false }, referrer: 'no-referrer' };
export const dynamic = 'force-dynamic';

export default async function OrderLinkPage({ searchParams }) {
  const { t } = await searchParams;
  const token = typeof t === 'string' ? t : '';
  const [me, info] = await Promise.all([currentCustomer().catch(() => null), linkFeatureReady() ? linkTokenInfo(token).catch(() => ({ usable: false })) : { usable: false }]);
  let body;
  if (!info.usable) body = <p className="pk-error" role="alert">{LINK_BAD_TEXT} <a href="/hesap">Hesabım</a></p>;
  else if (!me) body = <p>Siparişleri bağlamak için önce bağlantıyı istediğiniz hesapla <a href="/giris">giriş yapın</a>, sonra e-postadaki bağlantıyı yeniden açın.</p>;
  else if (me.id !== info.userId) body = <p className="pk-error" role="alert">{LINK_WRONG_ACCOUNT_TEXT}</p>;
  // Bağlantıyı açan kişi e-postanın sahibi olduğunu kanıtlamıştır: sayı burada gösterilebilir.
  else body = <ConfirmOrderLink token={token} count={await guestOrderCount(me.email).catch(() => null)} />;
  return (
    <div className="pk-wrap pk-narrow">
      <h1>Siparişleri hesaba bağla</h1>
      {body}
    </div>
  );
}
