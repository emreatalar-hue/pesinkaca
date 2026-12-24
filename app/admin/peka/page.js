import { requireAdminPage, ADMIN_META, when } from '@/lib/admin-guard.js';
import AdminNav from '@/components/AdminNav.js';
import AdminPager from '@/components/AdminPager.js';
import AdminPekaSupport from '@/components/AdminPekaSupport.js';
import AdminPekaDelete from '@/components/AdminPekaDelete.js';
import { Md } from '@/components/PekaPanel.js';
import { adminConversations, adminConversation, adminSupport, supportCounts, spendSummary } from '@/lib/peka-store.js';
import { dailyLimitUsd, retentionDays, pekaEnabled, pekaModel, usdText } from '@/lib/peka-config.js';
import { validRef } from '@/lib/peka-text.js';
import { pageOf } from '@/lib/admin-data.js';

export const metadata = { title: 'PEKA asistan · Yönetim', ...ADMIN_META };
export const dynamic = 'force-dynamic';

const FILTERS = [['', 'Tümü'], ['destek', 'Destek talebi olan'], ['temsilci', 'Temsilci istenen'], ['butce', 'Bütçe dolan']];

// PEKA yapay zekâ asistanı: yazışmalar (şifreli; yalnız bu sayfada, yönetici oturumunda çözülür), destek talepleri ve harcama.
// Yazışmalar PEKA_SAKLAMA_GUN (varsayılan 90) gün sonra kendiliğinden silinir.
export default async function AdminPekaPage({ searchParams }) {
  const st = await requireAdminPage();
  const sp = await searchParams;
  const id = /^\d{1,12}$/.test(String(sp?.id || '')) ? Number(sp.id) : null;
  const destekNo = /^\d{1,12}$/.test(String(sp?.destek || '')) ? Number(sp.destek) : null;
  const section = sp?.bolum === 'destek' || destekNo ? 'destek' : 'konusma';
  const filter = FILTERS.some(([k]) => k === sp?.filtre) ? sp.filtre : '';
  const ref = validRef(String(sp?.ref || '').trim().toUpperCase()) ? String(sp.ref).trim().toUpperCase() : '';
  const [spend, counts] = await Promise.all([spendSummary(), supportCounts()]);
  const limit = dailyLimitUsd();
  const detail = id ? await adminConversation(id) : null;
  const list = !detail && section === 'konusma' ? await adminConversations({ page: pageOf(sp?.sayfa), filter, ref }) : null;
  const support = !detail && section === 'destek' ? await adminSupport() : null;
  return (
    <div className="pk-wrap">
      <h1>PEKA yapay zekâ asistanı</h1>
      <AdminNav active="peka" admin={st.admin} />
      <p className="pk-meta">
        Durum: <strong>{pekaEnabled() ? 'açık' : 'kapalı'}</strong> · Model: {pekaModel()} · Bugün: <strong>{usdText(spend.today.usd)}</strong> / {usdText(limit)} günlük tavan
        {' '}({spend.today.calls} API çağrısı, {spend.today.searches} web araması{spend.today.budgetHits ? `, bütçe dolduğu için yanıtlanmayan ${spend.today.budgetHits} mesaj` : ''}) · Bu ay: <strong>{usdText(spend.month.usd)}</strong>
      </p>
      <p className="pk-meta">Yazışmalar şifreli saklanır, yalnız bu sayfada görünür ve son mesajdan {retentionDays()} gün sonra kendiliğinden silinir. Günlük özet e-postasında (09:00) yalnız sayılar ve bu sayfanın bağlantısı bulunur. Harcama, API'nin bildirdiği token kullanımından tahmini hesaplanır; kesin tutar Anthropic faturasındadır.</p>
      <nav className="pk-chips" aria-label="Bölümler">
        <a className={`pk-chip ${section === 'konusma' && !detail ? 'is-on' : ''}`} href="/admin/peka">Yazışmalar</a>
        <a className={`pk-chip ${section === 'destek' ? 'is-on' : ''}`} href="/admin/peka?bolum=destek">Destek talepleri ({counts.yeni} yeni)</a>
      </nav>

      {sp?.silindi === '1' && !detail && <p className="pk-note" role="status">Yazışma ve bağlı destek talepleri silindi.</p>}
      {detail && (
        <section aria-labelledby="pk-peka-detail">
          <h2 id="pk-peka-detail">Yazışma {detail.conv.ref}</h2>
          <p className="pk-meta">
            Başlangıç: {when(detail.conv.createdAt)} · Son mesaj: {when(detail.conv.lastAt)} · Tahmini maliyet: {usdText(detail.conv.cost)} · Web araması: {detail.conv.searches}
            {detail.conv.path ? ` · Başladığı sayfa: ${detail.conv.path}` : ''}
            {detail.conv.handoffAt ? ` · Temsilci istendi: ${when(detail.conv.handoffAt)}` : ''}
            {detail.conv.budgetAt ? ' · Bütçe doldu' : ''}
          </p>
          {detail.support.length > 0 && <AdminPekaSupport requests={JSON.parse(JSON.stringify(detail.support))} />}
          <ol className="pk-peka-admin-log">
            {detail.messages.map((m) => (
              <li key={m.id} className={`pk-peka-msg ${m.role === 'user' ? 'is-user' : 'is-bot'}`}>
                <small>{m.role === 'user' ? 'Müşteri' : 'PEKA'} · {when(m.at)}{m.meta?.tools?.length ? ` · araçlar: ${m.meta.tools.join(', ')}` : ''}{m.meta?.canned ? ' · hazır yanıt' : ''}{m.meta?.redacted ? ` · kişisel bilgi gizlendi (yapay zekâya giden kopyada: ${[].concat(m.meta.redacted).join(', ')})` : ''}</small>
                {m.role === 'user' ? <p>{m.text}</p> : <Md text={m.text} hosts={m.meta?.hosts || null} />}
                {m.meta?.sources?.length > 0 && <p className="pk-peka-src">Kaynaklar: {m.meta.sources.map((s) => s.url).join(' · ')}</p>}
              </li>
            ))}
          </ol>
          <AdminPekaDelete id={detail.conv.id} refNo={detail.conv.ref} />
          <p><a href="/admin/peka">← Tüm yazışmalar</a></p>
        </section>
      )}

      {list && (
        <>
          <nav className="pk-chips" aria-label="Süzgeç">
            {FILTERS.map(([k, t]) => (
              <a key={k || 'tumu'} className={`pk-chip ${filter === k ? 'is-on' : ''}`} aria-current={filter === k ? 'page' : undefined} href={k ? `/admin/peka?filtre=${k}` : '/admin/peka'}>{t}</a>
            ))}
          </nav>
          <form className="pk-admin-search" action="/admin/peka" method="get">
            <label>Görüşme no<input name="ref" defaultValue={ref} placeholder="P-XXXXXX" maxLength={8} /></label>
            <button className="pk-btn">Ara</button>
          </form>
          <p className="pk-meta">{list.total} yazışma</p>
          {list.rows.length ? (
            <div className="pk-table-wrap">
              <table className="pk-specs pk-peka-table">
                <thead>
                  <tr><th>Tarih</th><th>Görüşme no</th><th>İlk soru</th><th>Mesaj</th><th>Destek / temsilci</th><th>Maliyet</th></tr>
                </thead>
                <tbody>
                  {list.rows.map((r) => (
                    <tr key={r.id}>
                      <td>{when(r.lastAt)}</td>
                      <td><a href={`/admin/peka?id=${r.id}`}>{r.ref}</a></td>
                      <td>{r.first ? (r.first.length > 120 ? `${r.first.slice(0, 119)}…` : r.first) : '-'}</td>
                      <td>{r.messages}</td>
                      <td>{[r.support && 'Destek talebi', r.handoff && 'Temsilci istendi', r.budget && 'Bütçe doldu'].filter(Boolean).join(', ') || '-'}</td>
                      <td>{usdText(r.cost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>Bu listede yazışma yok.</p>
          )}
          <AdminPager base="/admin/peka" params={{ filtre: filter, ref }} page={list.page} pages={list.pages} />
        </>
      )}

      {support && <AdminPekaSupport requests={JSON.parse(JSON.stringify(support))} openId={destekNo} />}
    </div>
  );
}
