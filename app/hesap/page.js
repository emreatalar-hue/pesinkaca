import { redirect } from 'next/navigation';
import { priceText } from '@/lib/ui-money.js';
import { currentCustomer } from '@/lib/auth.js';
import { LogoutButton, TwoFactorSettings } from '@/components/AccountForms.js';
import { customerOrders } from '@/lib/shop.js';
import { STATUS } from '@/lib/shop-rules.js';
import { AddressBook, InvoiceForm, GuestOrderLink } from '@/components/AccountSaved.js';
import { listAddresses, getInvoice, ADDRESS_MAX } from '@/lib/saved-info.js';
import { linkFeatureReady } from '@/lib/guest-orders.js';

export const metadata = { title: 'Hesabım', robots: { index: false } };

export default async function AccountPage() {
  const me = await currentCustomer();
  if (!me) redirect('/giris');
  const [orders, addresses, invoice] = await Promise.all([customerOrders(me.id), listAddresses(me.id).catch(() => []), getInvoice(me.id).catch(() => null)]);
  return (
    <div className="pk-wrap pk-narrow">
      <h1>Hesabım</h1>
      <p>{me.name} · {me.email} · <LogoutButton /></p>
      <h2>Siparişlerim</h2>
      {/* Misafir sipariş bağlama: yalnız e-posta gönderimi ayarlıysa; misafir sipariş olsun olmasın aynı metin (e-postası
          doğrulanmamış hesaba sipariş varlığı/sayısı gösterilmez). */}
      {linkFeatureReady() && <GuestOrderLink />}
      {orders.length ? (
        <table className="pk-specs">
          <tbody>
            {orders.map((o) => (
              <tr key={o.order_no}>
                <th scope="row"><a href={`/siparis/${o.order_no}`}>{o.order_no}</a></th>
                <td>{new Date(o.created_at).toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul' })} · {priceText(Number(o.total))}{Number(o.shipping) > 0 ? ` (${priceText(Number(o.shipping))} kargo dahil)` : ''} · {STATUS[o.status] || o.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>Henüz siparişiniz yok.</p>
      )}
      <h2 id="adreslerim">Adreslerim</h2>
      <AddressBook initial={addresses} max={ADDRESS_MAX} />
      <h2 id="fatura">Fatura bilgilerim</h2>
      <InvoiceForm initial={invoice} />
      <p className="pk-meta">Adres ve fatura bilgileriniz şifreli saklanır; ödeme sayfasında tek tıkla seçebilirsiniz.</p>
      <h2>Hesap güvenliği</h2>
      <TwoFactorSettings enabled={me.totpEnabled} />
    </div>
  );
}
