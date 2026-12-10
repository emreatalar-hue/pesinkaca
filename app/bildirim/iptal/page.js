import { validToken } from '@/lib/engage-rules.js';
import { UnsubscribeButton } from '@/components/ProductForms.js';

export const metadata = { title: 'Bildirim kaydını sil', robots: { index: false, follow: false }, referrer: 'no-referrer' };
export const dynamic = 'force-dynamic';

export default async function UnsubscribePage({ searchParams }) {
  const { t } = await searchParams;
  const ok = validToken(t);
  return (
    <div className="pk-wrap pk-mid">
      <h1>Stok / fiyat bildirimi</h1>
      {ok ? (
        <>
          <p>Bu ürün için stok ya da fiyat bildirimi almak istemiyorsanız aşağıdaki düğmeyle kaydınızı silebilirsiniz. E-posta adresiniz de kayıtlarımızdan silinir.</p>
          <UnsubscribeButton token={t} />
        </>
      ) : (
        <p className="pk-error">Bağlantı geçersiz. E-postadaki bağlantının tamamını tarayıcınıza kopyaladığınızdan emin olun.</p>
      )}
    </div>
  );
}
