import { requireAdminPage, ADMIN_META, when } from '@/lib/admin-guard.js';
import AdminNav from '@/components/AdminNav.js';
import AdminPager from '@/components/AdminPager.js';
import { AdminIpRules } from '@/components/AccountForms.js';
import { CloseOtherSessions, AdminPasswordForm } from '@/components/AdminSecurity.js';
import { many } from '@/lib/db.js';
import { parseList } from '@/lib/ip.js';
import { adminMfaRequired } from '@/lib/auth.js';
import { auditPage, adminSessions } from '@/lib/admin-data.js';

export const metadata = { title: 'Güvenlik · Yönetim', ...ADMIN_META };

// Denetim kaydındaki ek bilgi: yalnız kısa, kişisel veri içermeyen alanlar gösterilir.
const metaText = (m) => {
  if (!m || typeof m !== 'object') return '';
  const s = Object.entries(m).filter(([, v]) => v !== null && v !== undefined && typeof v !== 'object').map(([k, v]) => `${k}: ${String(v).slice(0, 60)}`).join(', ');
  return s ? ` · ${s}` : '';
};
const device = (ua) => {
  const u = String(ua || '');
  const os = /iPhone|iPad/.test(u) ? 'iOS' : /Android/.test(u) ? 'Android' : /Windows/.test(u) ? 'Windows' : /Mac OS/.test(u) ? 'macOS' : /Linux/.test(u) ? 'Linux' : 'Bilinmeyen sistem';
  const br = /Edg\//.test(u) ? 'Edge' : /OPR\//.test(u) ? 'Opera' : /Firefox\//.test(u) ? 'Firefox' : /Chrome\//.test(u) ? 'Chrome' : /Safari\//.test(u) ? 'Safari' : 'tarayıcı';
  return `${br} · ${os}`;
};

export default async function AdminSecurityPage({ searchParams }) {
  const st = await requireAdminPage();
  const sp = await searchParams;
  const [rules, sessions, log] = await Promise.all([
    many('SELECT id, rule, note FROM admin_ip_allowlist ORDER BY id'),
    adminSessions(st.admin.id),
    auditPage(sp.sayfa),
  ]);
  const others = sessions.filter((s) => String(s.id) !== String(st.session.id));
  return (
    <div className="pk-wrap">
      <h1>Güvenlik</h1>
      <AdminNav active="guvenlik" admin={st.admin} />
      <p>{adminMfaRequired() ? 'Yönetim panelinde iki adımlı doğrulama açık.' : 'Yönetim paneline kullanıcı adı ve parolayla girilir; iki adımlı doğrulama kapalı (açmak için ortama ADMIN_IKI_ADIM=acik yazılır). Güçlü bir parola kullanın, IP kısıtlaması önerilir.'} Oturum 30 dakika hareketsizlikte, en geç 12 saatte kapanır.</p>
      <h2>IP kısıtlaması</h2>
      <AdminIpRules rules={rules} myIp={st.ip} envRules={parseList(process.env.ADMIN_IP_ALLOWLIST)} />
      <h2>Açık oturumlarınız</h2>
      <ul>
        {sessions.map((s) => (
          <li key={s.id}>{device(s.user_agent)} · {s.ip || 'adres bilinmiyor'} · açılış {when(s.created_at)} · son işlem {when(s.last_seen)}{String(s.id) === String(st.session.id) ? ' · bu cihaz' : s.mfa_passed ? '' : ' · ikinci adım bekleniyor'}</li>
        ))}
      </ul>
      <CloseOtherSessions count={others.length} />
      <h2>Parola değiştir</h2>
      <AdminPasswordForm needCode={adminMfaRequired()} />
      <h2>Güvenlik ve işlem kayıtları</h2>
      <table className="pk-specs">
        <tbody>
          {log.rows.map((l, i) => (
            <tr key={i}><th scope="row">{when(l.at)}</th><td>{l.actor_kind || '-'} · {l.action} · {l.ip || '-'}{metaText(l.meta)}</td></tr>
          ))}
        </tbody>
      </table>
      <AdminPager base="/admin/guvenlik" page={log.page} pages={log.pages} />
    </div>
  );
}
