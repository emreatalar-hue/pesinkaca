import { requireAdminPage, ADMIN_META } from '@/lib/admin-guard.js';
import AdminNav from '@/components/AdminNav.js';
import AdminOrders from '@/components/AdminOrders.js';
import { adminOrders, orderCounts } from '@/lib/shop.js';
import { STATUS } from '@/lib/shop-rules.js';
import { receiptsForOrders, pendingWithReceipt } from '@/lib/receipts.js';

export const metadata = { title: 'Siparişler · Yönetim', ...ADMIN_META };

export default async function AdminOrdersPage({ searchParams }) {
  const st = await requireAdminPage();
  const { durum, no } = await searchParams;
  const raw = typeof no === 'string' ? no.trim().slice(0, 20) : '';
  const search = /^[A-Z0-9-]{3,20}$/.test(raw.toUpperCase()) ? raw : '';
  const badSearch = raw && !search;
  const filter = STATUS[durum] ? durum : 'odeme-bekleniyor';
  const orderRows = await adminOrders(durum === 'tumu' ? null : filter, search);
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
        <nav className="pk-chips" aria-label="Sipariş durumu">
          {Object.entries(STATUS).map(([k, label]) => (
            <a key={k} className={`pk-chip ${durum !== 'tumu' && filter === k ? 'is-on' : ''}`} href={`/admin/siparisler?durum=${k}`}>{label} ({oc[k] || 0})</a>
          ))}
          <a className={`pk-chip ${durum === 'tumu' ? 'is-on' : ''}`} href="/admin/siparisler?durum=tumu">Tümü</a>
        </nav>
      )}
      {badSearch && <p className="pk-error" role="status">Sipariş numarası en az 3 karakter olmalı ve yalnız harf, rakam ve tire içermeli.</p>}
      {search && <p><a href="/admin/siparisler">Aramayı temizle</a> · &quot;{search}&quot; ile başlayan siparişler</p>}
      {withReceipt > 0 && <p className="pk-note" role="status"><strong>Dekont yüklenmiş, ödemesi bekleyen {withReceipt} sipariş var.</strong> Banka hesabında ödemeyi doğrulayıp siparişi &quot;Ödeme alındı&quot; olarak işaretleyin.</p>}
      <AdminOrders orders={JSON.parse(JSON.stringify(orders))} />
    </div>
  );
}
