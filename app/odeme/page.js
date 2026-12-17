import { carrierLogos } from '@/lib/carrier-logos.js';
import { CheckoutForm } from '@/components/Cart.js';
import { currentCustomer } from '@/lib/auth.js';
import { ordersOpen } from '@/lib/shop-rules.js';
import { sellerInfo } from '@/lib/shop.js';
import { remindOn } from '@/lib/cart-remind.js';

export const metadata = { title: 'Siparişi tamamla', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default async function CheckoutPage() {
  const me = await currentCustomer();
  return (
    <div className="pk-wrap pk-mid">
      <h1>Siparişi tamamla</h1>
      {!me && <p className="pk-meta">Üye olmadan sipariş verebilirsiniz. <a href="/giris">Giriş yaparsanız</a> siparişleriniz Hesabım sayfasında listelenir.</p>}
      <CheckoutForm logos={carrierLogos()} open={ordersOpen()} me={me ? { name: me.name, email: me.email } : null} seller={{ title: sellerInfo().title, phone: sellerInfo().phone }} remind={remindOn()} />
    </div>
  );
}
