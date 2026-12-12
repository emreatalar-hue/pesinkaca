import { redirect } from 'next/navigation';
import { currentCustomer } from '@/lib/auth.js';
import { LogoutButton, TwoFactorSettings } from '@/components/AccountForms.js';
import { customerOrders } from '@/lib/shop.js';
import { STATUS } from '@/lib/shop-rules.js';
import { priceText } from '@/lib/format.js';

export const metadata = { title: 'Hesabım', robots: { index: false } };

export default async function AccountPage() {
  const me = await currentCustomer();
  if (!me) redirect('/giris');
  const orders = await customerOrders(me.id);
  return (
    <div className="pk-wrap pk-narrow">
      <h1>Hesabım</h1>
      <p>{me.name} · {me.email} · <LogoutButton /></p>
      <h2>Siparişlerim</h2>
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
      <h2>Hesap güvenliği</h2>
      <TwoFactorSettings enabled={me.totpEnabled} />
    </div>
  );
}
