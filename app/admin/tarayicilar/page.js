import { requireAdminPage, ADMIN_META } from '@/lib/admin-guard.js';
import AdminNav from '@/components/AdminNav.js';
import { crawlRows } from '@/lib/crawler-store.js';
import { CRAWLERS, PAGE_KINDS, CRAWLER_KEEP_DAYS } from '@/lib/crawlers.js';

export const metadata = { title: 'Tarayıcılar · Yönetim', ...ADMIN_META };
export const dynamic = 'force-dynamic';

const RANGES = [7, 30, CRAWLER_KEEP_DAYS];
const num = (n) => Number(n || 0).toLocaleString('tr-TR');
const dayText = (d) => d.split('-').reverse().join('.');

// Arama motoru ve yapay zekâ tarayıcılarının ziyaretleri (salt okunur): tarayıcı × sayfa türü toplamı ve gün gün döküm.
export default async function AdminCrawlersPage({ searchParams }) {
  const st = await requireAdminPage();
  const sp = await searchParams;
  const days = RANGES.find((d) => String(d) === sp?.gun) || 30;
  const rows = await crawlRows(days);
  const sum = new Map();
  const add = (key, n) => sum.set(key, (sum.get(key) || 0) + n);
  for (const r of rows) {
    add(`${r.bot}|${r.kind}`, r.hits);
    add(r.bot, r.hits);
    add(`${r.day}|${r.bot}`, r.hits);
    add(r.day, r.hits);
  }
  const dayList = [...new Set(rows.map((r) => r.day))];
  return (
    <div className="pk-wrap">
      <h1>Tarayıcılar</h1>
      <AdminNav active="tarayicilar" admin={st.admin} />
      <p className="pk-meta">Arama motoru ve yapay zekâ tarayıcılarının siteden kaç sayfa istediği. Yalnız sayı tutulur; IP adresi ve kişisel veri kaydedilmez. Sayılar dakikada bir yazılır ve {CRAWLER_KEEP_DAYS} gün saklanır.</p>
      <p className="pk-meta">Tarayıcılar yalnız kendilerini tanıttıkları ada (user-agent) göre sayılır; kimlikleri doğrulanmaz, bu adı kullanan başka yazılımlar da sayıya girer. &quot;Diğer&quot;: ana sayfa, bilgi sayfaları, arama, site haritası, robots.txt, ürün beslemesi ve bulunamayan adresler. Görsel ve betik istekleri sayılmaz.</p>
      <nav className="pk-chips" aria-label="Dönem">
        {RANGES.map((d) => <a key={d} className={`pk-chip ${days === d ? 'is-on' : ''}`} aria-current={days === d ? 'page' : undefined} href={`/admin/tarayicilar?gun=${d}`}>Son {d} gün</a>)}
      </nav>
      <h2>Tarayıcı ve sayfa türü</h2>
      <div className="pk-table-wrap">
        <table className="pk-specs pk-crawl-table">
          <thead><tr><th scope="col">Tarayıcı</th>{PAGE_KINDS.map(([k, t]) => <th key={k} scope="col">{t}</th>)}<th scope="col">Toplam</th></tr></thead>
          <tbody>
            {CRAWLERS.map((b) => (
              <tr key={b}><th scope="row">{b}</th>{PAGE_KINDS.map(([k]) => <td key={k}>{num(sum.get(`${b}|${k}`))}</td>)}<td><strong>{num(sum.get(b))}</strong></td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2>Gün gün</h2>
      {dayList.length === 0 ? <p>Bu dönemde kayıt yok.</p> : (
        <div className="pk-table-wrap">
          <table className="pk-specs pk-crawl-table">
            <thead><tr><th scope="col">Gün</th>{CRAWLERS.map((b) => <th key={b} scope="col">{b}</th>)}<th scope="col">Toplam</th></tr></thead>
            <tbody>
              {dayList.map((d) => (
                <tr key={d}><th scope="row">{dayText(d)}</th>{CRAWLERS.map((b) => <td key={b}>{num(sum.get(`${d}|${b}`))}</td>)}<td><strong>{num(sum.get(d))}</strong></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
