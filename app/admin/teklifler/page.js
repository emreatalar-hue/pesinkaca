import { requireAdminPage, ADMIN_META } from '@/lib/admin-guard.js';
import AdminNav from '@/components/AdminNav.js';
import AdminQuotes from '@/components/AdminQuotes.js';
import { adminQuotes, quoteCounts } from '@/lib/engage.js';
import { QUOTE_STATUSES, validQuoteStatus } from '@/lib/engage-rules.js';

export const metadata = { title: 'Teklif talepleri · Yönetim', ...ADMIN_META };
export const dynamic = 'force-dynamic';

// Teklif talepleri: fiyatı gösterilmeyen ürünlerin "Fiyat teklifi al" formu ve kurumsal / toplu alım formu (/teklif). Durum: yeni / arandı /
// kapandı. Kişisel veriler (ad, telefon, e-posta, mesaj) veritabanında şifrelidir; yalnız bu sayfada, yönetici oturumunda çözülür.
export default async function AdminQuotesPage({ searchParams }) {
  const st = await requireAdminPage();
  const sp = await searchParams;
  const durum = validQuoteStatus(sp?.durum) ? sp.durum : '';
  const no = /^\d{1,12}$/.test(String(sp?.no || '')) ? Number(sp.no) : null;
  const [requests, counts] = await Promise.all([adminQuotes({ status: durum }), quoteCounts()]);
  const tabs = [['', 'Tümü', counts.yeni + counts.arandi + counts.kapandi], ...Object.entries(QUOTE_STATUSES).map(([k, t]) => [k, t, counts[k] || 0])];
  return (
    <div className="pk-wrap">
      <h1>Teklif talepleri</h1>
      <AdminNav active="teklifler" admin={st.admin} />
      <p className="pk-meta">Fiyatı gösterilmeyen ürünlerin "Fiyat teklifi al" formu ve kurumsal / toplu alım talepleri. Müşteriyi aradıktan sonra durumu "Arandı", iş bitince "Kapandı" yapın. Bildirim e-postasında kişisel bilgi yer almaz; bilgiler yalnız bu sayfada görünür.</p>
      <nav className="pk-chips" aria-label="Duruma göre">
        {tabs.map(([k, t, n]) => (
          <a key={k || 'tumu'} className={`pk-chip ${durum === k ? 'is-on' : ''}`} aria-current={durum === k ? 'page' : undefined} href={k ? `/admin/teklifler?durum=${k}` : '/admin/teklifler'}>{t} ({n})</a>
        ))}
      </nav>
      <AdminQuotes requests={JSON.parse(JSON.stringify(requests))} openId={no} />
    </div>
  );
}
