import { notFound, redirect } from 'next/navigation';
import { adminState } from '@/lib/auth.js';
import { many, one } from '@/lib/db.js';
import { parseList } from '@/lib/ip.js';
import { AdminTools, LogoutButton } from '@/components/AccountForms.js';

export const metadata = { title: 'Yönetim paneli', robots: { index: false, follow: false } };
const when = (d) => (d ? new Date(d).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' }) : '-');

export default async function AdminPage() {
  const st = await adminState();
  if (st.state === 'blocked') notFound();
  if (st.state !== 'ok') redirect('/admin/giris');
  const counts = await one(`SELECT count(*)::int AS total, count(*) FILTER (WHERE in_stock)::int AS stock,
      count(*) FILTER (WHERE in_stock AND price < 200000 AND group_slug <> 'yedek-parca')::int AS home,
      count(*) FILTER (WHERE rewritten)::int AS rewritten FROM products`);
  const sync = await one('SELECT started_at, finished_at, ok, log FROM sync_runs ORDER BY id DESC LIMIT 1');
  const rules = await many('SELECT id, rule, note FROM admin_ip_allowlist ORDER BY id');
  const log = await many('SELECT at, actor_kind, action, ip FROM audit_log ORDER BY id DESC LIMIT 25');
  return (
    <div className="pk-wrap">
      <h1>Yönetim paneli</h1>
      <p>{st.admin.username} · <LogoutButton kind="admin" /></p>
      <p><strong>{counts.total}</strong> ürün · <strong>{counts.stock}</strong> stokta · <strong>{counts.home}</strong> ana sayfada</p>
      <p>Özgün açıklama: <strong>{counts.rewritten}</strong> ürün yazıldı, <strong>{counts.total - counts.rewritten}</strong> ürün kaynak açıklamasıyla duruyor.{process.env.ANTHROPIC_API_KEY ? '' : ' Otomatik yazım kapalı (API anahtarı tanımlı değil).'}</p>
      <h2>Son eşitleme</h2>
      <p>{sync ? `${when(sync.started_at)} → ${when(sync.finished_at)} · ${sync.ok ? 'başarılı' : sync.finished_at ? 'hatalı' : 'sürüyor'}` : 'Henüz yapılmadı.'}</p>
      {sync?.log && <pre className="pk-codes">{sync.log}</pre>}
      <AdminTools rules={rules} myIp={st.ip} envRules={parseList(process.env.ADMIN_IP_ALLOWLIST)} />
      <h2>Son güvenlik kayıtları</h2>
      <table className="pk-specs">
        <tbody>
          {log.map((l, i) => (
            <tr key={i}><th scope="row">{when(l.at)}</th><td>{l.actor_kind || '-'} · {l.action} · {l.ip || '-'}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
