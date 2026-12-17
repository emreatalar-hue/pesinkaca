import { currentCustomer } from '@/lib/auth.js';
import FavoritesView from '@/components/FavoritesView.js';

// Favoriler: misafirde liste tarayıcıda, üyede hesapta tutulur; ürün bilgisi (fiyat/stok) her açılışta güncel okunur.
export const metadata = { title: 'Favorilerim', robots: { index: false, follow: true }, alternates: { canonical: '/favoriler' } };
export const dynamic = 'force-dynamic';

export default async function FavoritesPage() {
  const me = await currentCustomer().catch(() => null);
  return (
    <div className="pk-wrap pk-fav-page">
      <h1>Favorilerim</h1>
      {!me && <p className="pk-meta">Favorileriniz bu tarayıcıda saklanır. <a href="/giris">Giriş yaparsanız</a> hesabınıza kaydedilir ve her cihazda görünür.</p>}
      <FavoritesView member={Boolean(me)} />
    </div>
  );
}
