import { requireAdminPage, ADMIN_META } from '@/lib/admin-guard.js';
import AdminNav from '@/components/AdminNav.js';
import AdminProducts from '@/components/AdminProducts.js';
import AdminPager from '@/components/AdminPager.js';
import { adminProducts, productSources, categoryCounts, PRODUCT_FILTERS } from '@/lib/admin-data.js';

export const metadata = { title: 'Ürünler · Yönetim', ...ADMIN_META };

const STOK_LABEL = { stokta: 'Stokta', tukendi: 'Tükendi' };
const DURUM_LABEL = { yayinda: 'Sitede görünen', bekleyen: 'Açıklama bekleyen', gizli: 'Gizlenen', elle: 'Elle düzenlenen' };
const str = (v, n = 80) => (typeof v === 'string' ? v.trim().slice(0, n) : '');

export default async function AdminProductsPage({ searchParams }) {
  const st = await requireAdminPage();
  const sp = await searchParams;
  const f = { q: str(sp.q), kaynak: str(sp.kaynak, 30), kategori: str(sp.kategori), stok: PRODUCT_FILTERS.stok[sp.stok] ? sp.stok : '', durum: PRODUCT_FILTERS.durum[sp.durum] ? sp.durum : '' };
  const [list, sources, cats] = await Promise.all([
    adminProducts({ q: f.q, source: f.kaynak, group: f.kategori, stok: f.stok, durum: f.durum, page: sp.sayfa }),
    productSources(),
    categoryCounts(),
  ]);
  return (
    <div className="pk-wrap">
      <h1>Ürünler</h1>
      <AdminNav active="urunler" admin={st.admin} />
      <form className="pk-form pk-inline" method="get" action="/admin/urunler" role="search">
        <label>Ad ya da ürün kodu<input name="q" defaultValue={f.q} maxLength={80} /></label>
        <label>Kaynak<select name="kaynak" defaultValue={f.kaynak}><option value="">Tümü</option>{sources.map((s) => <option key={s.source} value={s.source}>{s.source} ({s.n})</option>)}</select></label>
        <label>Kategori<select name="kategori" defaultValue={f.kategori}><option value="">Tümü</option>{cats.map((c) => <option key={c.slug} value={c.slug}>{c.name} ({c.total})</option>)}</select></label>
        <label>Stok<select name="stok" defaultValue={f.stok}><option value="">Tümü</option>{Object.entries(STOK_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label>Durum<select name="durum" defaultValue={f.durum}><option value="">Tümü</option>{Object.entries(DURUM_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <button>Listele</button>
      </form>
      <p><strong>{list.total}</strong> ürün{list.total > 0 ? ` · ${(list.page - 1) * 50 + 1}–${Math.min(list.page * 50, list.total)} arası` : ''}. Son elle düzenlenenler üstte.</p>
      <AdminProducts products={JSON.parse(JSON.stringify(list.rows))} />
      <AdminPager base="/admin/urunler" params={f} page={list.page} pages={list.pages} />
      <h2>Kategoriler</h2>
      <table className="pk-specs">
        <thead><tr><th scope="col">Kategori</th><th scope="col">Ürün · sitede satışta · gizli</th></tr></thead>
        <tbody>
          {cats.map((c) => (
            <tr key={c.slug}><th scope="row"><a href={`/admin/urunler?kategori=${encodeURIComponent(c.slug)}`}>{c.name}</a></th><td>{c.total} · {c.live} · {c.hidden}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
