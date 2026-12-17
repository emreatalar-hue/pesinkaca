import { carrierLogos } from '@/lib/carrier-logos.js';
import { CheckoutForm } from '@/components/Cart.js';
import { currentCustomer } from '@/lib/auth.js';
import { ordersOpen } from '@/lib/shop-rules.js';
import { sellerInfo } from '@/lib/shop.js';
import { remindOn } from '@/lib/cart-remind.js';
import { listAddresses, getInvoice } from '@/lib/saved-info.js';

export const metadata = { title: 'Siparişi tamamla', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default async function CheckoutPage() {
  const me = await currentCustomer();
  // Üyenin kayıtlı adresleri ve fatura bilgisi (yalnız kendisinin; okunamazsa form boş açılır).
  const saved = me ? { addresses: await listAddresses(me.id).catch(() => []), invoice: await getInvoice(me.id).catch(() => null) } : null;
  return (
    <div className="pk-wrap pk-mid">
      <h1>Siparişi tamamla</h1>
      {!me && <p className="pk-meta">Üye olmadan sipariş verebilirsiniz. <a href="/giris">Giriş yaparsanız</a> siparişleriniz Hesabım sayfasında listelenir.</p>}
      <CheckoutForm logos={carrierLogos()} open={ordersOpen()} me={me ? { name: me.name, email: me.email } : null} seller={{ title: sellerInfo().title, phone: sellerInfo().phone }} saved={saved} remind={remindOn()} />
    </div>
  );
}
