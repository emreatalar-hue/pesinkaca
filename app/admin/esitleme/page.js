import { requireAdminPage, ADMIN_META, when } from '@/lib/admin-guard.js';
import AdminNav from '@/components/AdminNav.js';
import { AdminSyncButton } from '@/components/AccountForms.js';
import { many, one } from '@/lib/db.js';

export const metadata = { title: 'Eşitleme · Yönetim', ...ADMIN_META };

export default async function AdminSyncPage() {
  const st = await requireAdminPage();
  const runs = await many('SELECT id, started_at, finished_at, ok, log FROM sync_runs ORDER BY id DESC LIMIT 10');
  const waiting = await one('SELECT count(*)::int AS n FROM sync_requests WHERE taken_at IS NULL');
  return (
    <div className="pk-wrap">
      <h1>Eşitleme</h1>
      <AdminNav active="esitleme" admin={st.admin} />
      <p>Ürün listeleri her gün {String(process.env.SYNC_TIMES || '06:00,12:00,21:00').split(',').join(', ')} saatlerinde (İstanbul) kendiliğinden okunur. Elle girilen fiyat, stok ve gizleme kararları eşitlemede korunur.</p>
      {waiting.n > 0 && <p className="pk-note" role="status">Bekleyen elle eşitleme isteği var; işçi süreci bir dakika içinde başlatır.</p>}
      <AdminSyncButton />
      <h2>Son 10 çalışma</h2>
      {runs.length === 0 && <p>Henüz yapılmadı.</p>}
      {runs.map((r, i) => (
        <details key={r.id} className="pk-order" open={i === 0}>
          <summary>{when(r.started_at)} → {when(r.finished_at)} · <span className={`pk-st ${r.ok ? 'pk-st-odeme-alindi' : r.finished_at ? 'pk-st-iptal' : ''}`}>{r.ok ? 'başarılı' : r.finished_at ? 'hatalı' : 'sürüyor'}</span></summary>
          {r.log ? <pre className="pk-codes">{r.log}</pre> : <p>Kayıt yok.</p>}
        </details>
      ))}
    </div>
  );
}
