import { requireAdminPage, ADMIN_META, when } from '@/lib/admin-guard.js';
import AdminNav from '@/components/AdminNav.js';
import AdminMailTest from '@/components/AdminMail.js';
import { envStatus, senderInfo, dnsReport, mailQueueSummary } from '@/lib/mail-check.js';
import { mailConfigured } from '@/lib/mailer.js';

export const metadata = { title: 'E-posta · Yönetim', ...ADMIN_META };

const KIND = { onay: 'Sipariş onayı', hatirlatma: 'Ödeme hatırlatma', 'odeme-alindi': 'Ödeme alındı', kargoda: 'Kargoya verildi', 'teslim-edildi': 'Teslim edildi', iptal: 'İptal' };
const STATUS = { bekliyor: 'bekliyor', gonderildi: 'gönderildi', hata: 'hata', atlandi: 'atlandı' };
const mask = (s) => String(s ?? '').replace(/[^\s<>@]+@[^\s<>]+/g, '<adres>').slice(0, 160);

function Check({ label, r, hint }) {
  if (!r) return null;
  return (
    <tr>
      <td>{label}</td>
      <td><span className={`pk-st ${r.ok ? 'pk-st-odeme-alindi' : 'pk-st-iptal'}`}>{r.ok ? 'var' : 'yok'}</span></td>
      <td><code>{r.value || '—'}</code>{r.note ? <><br />{r.note}</> : null}{!r.ok && hint ? <><br />{hint}</> : null}</td>
    </tr>
  );
}

export default async function AdminMailPage() {
  const st = await requireAdminPage();
  const env = envStatus();
  const sender = senderInfo();
  const [dns, queue] = await Promise.all([dnsReport(sender.domain), mailQueueSummary()]);
  const ready = mailConfigured();
  return (
    <div className="pk-wrap">
      <h1>E-posta</h1>
      <AdminNav active="eposta" admin={st.admin} />
      <p>
        Sipariş, ödeme ve kargo e-postaları ile yönetici bildirimleri SMTP ile gönderilir. Ayarlar yalnız Easypanel&apos;deki ortam değişkenlerinden okunur;
        parola bu sayfada ya da veritabanında görünmez. Değişkenleri girdikten sonra uygulamayı yeniden dağıtın.
      </p>
      {!ready && <p className="pk-error" role="status">SMTP ayarları eksik: e-postalar kuyrukta bekliyor, ayarlar tamamlanınca gönderilir.</p>}

      <h2>Ortam değişkenleri</h2>
      <div className="pk-table-wrap">
        <table className="pk-admin-table">
          <thead><tr><th>Değişken</th><th>Durum</th><th>Ne için</th></tr></thead>
          <tbody>
            {env.map((v) => (
              <tr key={v.name}>
                <td><code>{v.name}</code></td>
                <td><span className={`pk-st ${v.set ? 'pk-st-odeme-alindi' : v.required ? 'pk-st-iptal' : ''}`}>{v.set ? 'tanımlı' : v.required ? 'eksik' : 'boş'}</span></td>
                <td>{v.help}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="pk-meta">Gönderen: {sender.address ? <code>{sender.name} &lt;{sender.address}&gt;</code> : 'tanımlı değil'}</p>

      <h2>Alan adı kayıtları{sender.domain ? ` (${sender.domain})` : ''}</h2>
      {!dns && <p>Gönderen adresi tanımlanınca alan adının DNS kayıtları burada denetlenir.</p>}
      {dns && (
        <div className="pk-table-wrap">
          <table className="pk-admin-table">
            <thead><tr><th>Kayıt</th><th>Durum</th><th>Değer</th></tr></thead>
            <tbody>
              <Check label="MX" r={dns.mx} hint="Posta kutusu sağlayıcınızın verdiği MX kayıtlarını ekleyin." />
              <Check label="SPF (TXT)" r={dns.spf} hint="Sağlayıcınızın verdiği satırı ekleyin, örnek: v=spf1 include:saglayici-adresi ~all" />
              <Check label="DMARC (_dmarc TXT)" r={dns.dmarc} hint="Örnek: v=DMARC1; p=none; rua=mailto:destek@pesinkaca.com" />
              {dns.dkim ? <Check label={`DKIM (${dns.selector}._domainkey)`} r={dns.dkim} hint="Sağlayıcınızın panelinde DKIM'i açıp verdiği TXT kaydını ekleyin." /> : (
                <tr><td>DKIM</td><td>—</td><td>Denetlemek için <code>MAIL_DKIM_SELECTOR</code> değişkenine sağlayıcınızın seçicisini yazın.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <h2>Deneme e-postası</h2>
      <p>Müşteri e-postalarıyla aynı gönderen adresinden kısa bir ileti gönderir (saatte en çok 5).</p>
      <AdminMailTest ready={ready} />

      <h2>Son 30 gün</h2>
      {queue.byKind.length === 0 && <p>Henüz müşteri e-postası yok.</p>}
      {queue.byKind.length > 0 && (
        <div className="pk-table-wrap">
          <table className="pk-admin-table">
            <thead><tr><th>Tür</th><th>Durum</th><th>Adet</th></tr></thead>
            <tbody>
              {queue.byKind.map((r) => (
                <tr key={`${r.kind}-${r.status}`}><td>{KIND[r.kind] || r.kind}</td><td>{STATUS[r.status] || r.status}</td><td>{r.n}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {queue.errors.length > 0 && (
        <>
          <h2>Son hatalar</h2>
          <ul>
            {queue.errors.map((e, i) => (
              <li key={i}>{when(e.created_at)} · {e.order_no} · {KIND[e.kind] || e.kind} · {e.tries} deneme: {mask(e.last_error)}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
