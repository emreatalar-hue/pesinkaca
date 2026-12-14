import { notFound, redirect } from 'next/navigation';
import { adminState } from '@/lib/auth.js';
import { many, one } from '@/lib/db.js';
import { parseList } from '@/lib/ip.js';
import { AdminTools, LogoutButton } from '@/components/AccountForms.js';
import AdminOrders from '@/components/AdminOrders.js';
import { adminOrders, orderCounts } from '@/lib/shop.js';
import { STATUS, bankStatus } from '@/lib/shop-rules.js';
import { sellerLines } from '@/lib/legal.js';
import { AdminQuestions, AdminQuoteRequests, AdminCoupons } from '@/components/AdminEngage.js';
import { adminQuestions, adminQuoteRequests } from '@/lib/engage.js';
import { adminCoupons } from '@/lib/coupons.js';
import { mailConfigured } from '@/lib/mailer.js';
import { receiptsForOrders, pendingWithReceipt } from '@/lib/receipts.js';

export const metadata = { title: 'Yönetim paneli', robots: { index: false, follow: false } };
const when = (d) => (d ? new Date(d).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' }) : '-');

export default async function AdminPage({ searchParams }) {
  const st = await adminState();
  if (st.state === 'blocked') notFound();
  if (st.state !== 'ok') redirect('/admin/giris');
  const { durum } = await searchParams;
  const filter = STATUS[durum] ? durum : 'odeme-bekleniyor';
  const orderRows = await adminOrders(durum === 'tumu' ? null : filter);
  // Havale dekontları (yalnız özet bilgi; dosya /api/admin/dekont/<id> adresinden açılır).
  const receiptMap = await receiptsForOrders(orderRows.map((o) => o.id)).catch(() => ({}));
  const orders = orderRows.map((o) => ({ ...o, receipts: receiptMap[o.id] || [] }));
  const withReceipt = await pendingWithReceipt().catch(() => 0);
  const oc = Object.fromEntries((await orderCounts()).map((r) => [r.status, r.n]));
  const counts = await one(`SELECT count(*)::int AS total, count(*) FILTER (WHERE in_stock)::int AS stock,
      count(*) FILTER (WHERE in_stock AND price < 200000 AND group_slug NOT IN ('yedek-parca', 'otomotiv-yedek-parca', 'aksesuar'))::int AS home,
      count(*) FILTER (WHERE rewritten)::int AS rewritten, count(*) FILTER (WHERE pending)::int AS pending,
      count(*) FILTER (WHERE pending AND rewrite_fail >= 3)::int AS stuck FROM products`);
  const sync = await one('SELECT started_at, finished_at, ok, log FROM sync_runs ORDER BY id DESC LIMIT 1');
  const rules = await many('SELECT id, rule, note FROM admin_ip_allowlist ORDER BY id');
  const log = await many('SELECT at, actor_kind, action, ip FROM audit_log ORDER BY id DESC LIMIT 25');
  const questions = await adminQuestions();
  const quoteRequests = await adminQuoteRequests();
  const coupons = await adminCoupons();
  const bank = bankStatus();
  const newQuotes = quoteRequests.filter((r) => r.status === 'yeni').length;
  return (
    <div className="pk-wrap">
      <h1>Yönetim paneli</h1>
      <p>{st.admin.username} · <LogoutButton kind="admin" /></p>
      <h2>Siparişler</h2>
      {bank.missing && <p className="pk-error" role="alert"><strong>Banka hesabı gösterilemiyor:</strong> BANKA_HESAPLARI ortam değişkeni {bank.reason === 'yok' ? 'tanımlı değil' : 'geçerli hesap içermiyor (biçim ya da IBAN denetim hanesi hatalı)'}. Müşterilere IBAN yerine WhatsApp/telefon uyarısı gösteriliyor; siparişler alınmaya devam ediyor. Easypanel'de düzeltin. Biçim: Banka adı|Hesap sahibi|IBAN (birden fazlaysa ";" ile).</p>}
      {!bank.missing && bank.dropped > 0 && <p className="pk-error">BANKA_HESAPLARI içinde {bank.dropped} geçersiz satır atıldı (biçim ya da IBAN denetim hanesi hatalı); yalnız geçerli {bank.accounts.length} hesap gösteriliyor.</p>}
      {!sellerLines().complete && <p className="pk-error">Satıcı bilgileri eksik: SATICI_UNVAN, SATICI_ADRES, SATICI_TELEFON, SATICI_EPOSTA ortam değişkenlerini ekleyin (sözleşme sayfalarında gösterilir).</p>}
      <nav className="pk-chips" aria-label="Sipariş durumu">
        {Object.entries(STATUS).map(([k, label]) => (
          <a key={k} className={`pk-chip ${durum !== 'tumu' && filter === k ? 'is-on' : ''}`} href={`/admin?durum=${k}`}>{label} ({oc[k] || 0})</a>
        ))}
        <a className={`pk-chip ${durum === 'tumu' ? 'is-on' : ''}`} href="/admin?durum=tumu">Tümü</a>
      </nav>
      {withReceipt > 0 && <p className="pk-note" role="status"><strong>Dekont yüklenmiş, ödemesi bekleyen {withReceipt} sipariş var.</strong> Banka hesabında ödemeyi doğrulayıp siparişi &quot;Ödeme alındı&quot; olarak işaretleyin.</p>}
      <AdminOrders orders={JSON.parse(JSON.stringify(orders))} />
      {!mailConfigured() && <p className="pk-error">SMTP ayarlı değil: sipariş, soru, teklif ve stok/fiyat bildirim e-postaları gönderilmiyor (kayıtlar saklanır; ayar yapılınca gönderilir).</p>}
      <h2>Ürün soruları ({questions.pending.length})</h2>
      <AdminQuestions {...JSON.parse(JSON.stringify(questions))} />
      <h2>Teklif talepleri ({newQuotes})</h2>
      <AdminQuoteRequests requests={JSON.parse(JSON.stringify(quoteRequests))} />
      <h2>Kuponlar</h2>
      <AdminCoupons coupons={JSON.parse(JSON.stringify(coupons))} />
      <h2>Ürünler</h2>
      <p><strong>{counts.total}</strong> ürün · <strong>{counts.stock}</strong> stokta · <strong>{counts.home}</strong> ana sayfada</p>
      <p>Özgün açıklama: <strong>{counts.rewritten}</strong> ürün yazıldı, <strong>{counts.total - counts.rewritten}</strong> ürün kaynak açıklamasıyla duruyor.{process.env.ANTHROPIC_API_KEY ? '' : ' Otomatik yazım kapalı (API anahtarı tanımlı değil).'}</p>
      {counts.pending > 0 && <p>Açıklaması yazılmayı bekleyen ve bu yüzden sitede gösterilmeyen yeni ürün: <strong>{counts.pending}</strong>{counts.stuck ? ` (${counts.stuck} tanesi 3 denemede yazılamadı)` : ''}.</p>}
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
