import { requireAdminPage, ADMIN_META } from '@/lib/admin-guard.js';
import AdminNav from '@/components/AdminNav.js';
import AdminOrders from '@/components/AdminOrders.js';
import { adminOrders, orderCounts } from '@/lib/shop.js';
import { STATUS_GROUPS, groupStatuses, isStatus, isGroup, adminLabel, groupOf, PAY_WAIT_FILTER, RECEIPT_STATUSES, statusListText } from '@/lib/order-status.js';
import { receiptsForOrders, pendingWithReceipt } from '@/lib/receipts.js';

export const metadata = { title: 'Siparişler · Yönetim', ...ADMIN_META };

export default async function AdminOrdersPage({ searchParams }) {
  const st = await requireAdminPage();
  const { durum, no, grup } = await searchParams;
  const raw = typeof no === 'string' ? no.trim().slice(0, 20) : '';
  const search = /^[A-Z0-9-]{3,20}$/.test(raw.toUpperCase()) ? raw : '';
  const badSearch = raw && !search;
  // Süzgeç: ?grup=bekleyen|tamamlanan|iptal (grubun bütün durumları) ya da ?durum=<kod>; varsayılan bugünkü gibi Ödeme Bekleniyor.
  const group = !isStatus(durum) && (isGroup(grup) || grup === PAY_WAIT_FILTER.id) ? grup : '';
  const filter = isStatus(durum) ? durum : group || durum === 'tumu' ? '' : 'odeme-bekleniyor';
  const orderRows = await adminOrders(filter || null, search, group || null);
  // Havale dekontları (yalnız özet bilgi; dosya /api/admin/dekont/<id> adresinden açılır).
  const receiptMap = await receiptsForOrders(orderRows.map((o) => o.id)).catch(() => ({}));
  const orders = orderRows.map((o) => ({ ...o, receipts: receiptMap[o.id] || [] }));
  const withReceipt = await pendingWithReceipt().catch(() => 0);
  const oc = Object.fromEntries((await orderCounts()).map((r) => [r.status, r.n]));
  return (
    <div className="pk-wrap">
      <h1>Siparişler</h1>
      <AdminNav active="siparisler" admin={st.admin} />
      <form className="pk-form pk-inline" method="get" action="/admin/siparisler" role="search">
        <label>Sipariş no<input name="no" defaultValue={search} placeholder="PK-261215-00012" maxLength={20} /></label>
        <button>Ara</button>
      </form>
      {!search && (
        <nav className="pk-order-filter" aria-label="Sipariş durumu">
          {STATUS_GROUPS.map((g) => {
            const codes = groupStatuses(g.id);
            const sum = codes.reduce((n, k) => n + (oc[k] || 0), 0);
            return (
              <div key={g.id} className="pk-order-group">
                <a className={`pk-chip is-group ${group === g.id ? 'is-on' : ''}`} href={`/admin/siparisler?grup=${g.id}`} aria-current={group === g.id ? 'page' : undefined}>{g.label} ({sum})</a>
                <div className="pk-chips">
                  {codes.map((k) => (
                    <a key={k} className={`pk-chip ${filter === k ? 'is-on' : ''}`} href={`/admin/siparisler?durum=${k}`} aria-current={filter === k ? 'page' : undefined}>{adminLabel(k)} ({oc[k] || 0})</a>
                  ))}
                </div>
              </div>
            );
          })}
          <a className={`pk-chip ${durum === 'tumu' && !group ? 'is-on' : ''}`} href="/admin/siparisler?durum=tumu">Tümü</a>
        </nav>
      )}
      {!search && (filter || group) && <p className="pk-meta">Gösterilen: {filter ? `${adminLabel(filter)} (${STATUS_GROUPS.find((g) => g.id === groupOf(filter))?.label})` : (group === PAY_WAIT_FILTER.id ? `${PAY_WAIT_FILTER.label} (${statusListText(RECEIPT_STATUSES)}; ödemesi alınmamış)` : STATUS_GROUPS.find((g) => g.id === group)?.label)}</p>}
      {badSearch && <p className="pk-error" role="status">Sipariş numarası en az 3 karakter olmalı ve yalnız harf, rakam ve tire içermeli.</p>}
      {search && <p><a href="/admin/siparisler">Aramayı temizle</a> · &quot;{search}&quot; ile başlayan siparişler</p>}
      {withReceipt > 0 && <p className="pk-note" role="status"><strong>Dekont yüklenmiş, ödemesi bekleyen {withReceipt} sipariş var.</strong> Banka hesabında ödemeyi doğrulayıp siparişi &quot;Sipariş Hazırlanıyor&quot; (ya da &quot;Onaylandı&quot;) durumuna alın. <a href={`/admin/siparisler?grup=${PAY_WAIT_FILTER.id}`}>Ödemesi beklenenleri göster</a></p>}
      <AdminOrders orders={JSON.parse(JSON.stringify(orders))} />
    </div>
  );
}
