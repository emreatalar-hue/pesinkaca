import { requireAdminPage, ADMIN_META, when } from '@/lib/admin-guard.js';
import AdminNav from '@/components/AdminNav.js';
import AdminPager from '@/components/AdminPager.js';
import { adminCustomers } from '@/lib/admin-data.js';
import { priceText } from '@/lib/format.js';

export const metadata = { title: 'Müşteriler · Yönetim', ...ADMIN_META };

export default async function AdminCustomersPage({ searchParams }) {
  const st = await requireAdminPage();
  const sp = await searchParams;
  const email = typeof sp.eposta === 'string' ? sp.eposta.trim().slice(0, 254) : '';
  const list = await adminCustomers({ email, page: sp.sayfa });
  return (
    <div className="pk-wrap">
      <h1>Müşteriler</h1>
      <AdminNav active="musteriler" admin={st.admin} />
      <form className="pk-form pk-inline" method="get" action="/admin/musteriler" role="search">
        <label>E-posta (tam adres)<input name="eposta" type="email" defaultValue={email} maxLength={254} /></label>
        <button>Ara</button>
        {email && <a href="/admin/musteriler">Aramayı temizle</a>}
      </form>
      <p><strong>{list.total}</strong> kayıtlı müşteri. E-postalar şifreli saklandığı için arama yalnız tam adresle yapılır. Üye olmadan verilen siparişler burada sayılmaz; onlar <a href="/admin/siparisler?durum=tumu">siparişlerde</a> görünür.</p>
      {list.rows.length === 0 ? <p>{email ? 'Bu adresle kayıtlı müşteri yok.' : 'Henüz kayıtlı müşteri yok.'}</p> : (
        <div className="pk-table-wrap">
          <table className="pk-specs pk-admin-table">
            <thead><tr><th scope="col">Müşteri</th><th scope="col">Kayıt</th><th scope="col">2FA</th><th scope="col">Sipariş</th><th scope="col">Toplam</th><th scope="col">Son sipariş</th></tr></thead>
            <tbody>
              {list.rows.map((c) => (
                <tr key={c.id}>
                  <td>{c.name || '-'}<br /><span className="pk-meta">{c.email}</span></td>
                  <td>{when(c.createdAt)}</td>
                  <td>{c.totp ? 'Açık' : 'Kapalı'}</td>
                  <td>{c.orders}</td>
                  <td>{priceText(c.spent)}</td>
                  <td>{c.lastOrder ? when(c.lastOrder) : '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <AdminPager base="/admin/musteriler" params={{ eposta: email }} page={list.page} pages={list.pages} />
    </div>
  );
}
