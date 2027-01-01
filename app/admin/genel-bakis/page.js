import { requireAdminPage, ADMIN_META } from '@/lib/admin-guard.js';
import AdminNav from '@/components/AdminNav.js';
import GenelBakis from '@/components/GenelBakis.js';
import { overview } from '@/lib/genel-bakis.js';

export const metadata = { title: 'Genel bakış · Yönetim', ...ADMIN_META };
export const dynamic = 'force-dynamic';

// Bu sitenin satış, yapılacak iş, ürün, eşitleme ve asistan özeti (Emre'nin isteği, 2027-01-01: "Her sitenin içinde ayrı olsun").
// Yalnız bu sitenin veritabanı okunur; başka siteye istek yapılmaz. Veri yönetici denetiminden sonra okunur.
export default async function AdminOverviewPage() {
  const st = await requireAdminPage();
  const data = await overview(new Date());
  return (
    <div className="pk-wrap">
      <h1>Genel bakış</h1>
      <AdminNav active="genel" admin={st.admin} />
      <GenelBakis data={data} />
    </div>
  );
}
