'use client';
import { useState } from 'react';
import { priceText } from '@/lib/format.js';

// Yönetici paneli: ürün soruları, teklif talepleri ve kuponlar.
async function post(action, data) {
  try {
    const res = await fetch(`/api/admin/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
    return await res.json();
  } catch {
    return { ok: false, error: 'Sunucuya ulaşılamadı.' };
  }
}
const when = (d) => (d ? new Date(d).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' }) : '-');

function QuestionRow({ q }) {
  const [answer, setAnswer] = useState(q.answer || '');
  const [status, setStatus] = useState(q.status);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run(action) {
    if (action === 'question-hide' && !window.confirm('Bu soru gizlensin mi? Sitede görünmez ve soran kişiye bildirim gönderilmez.')) return;
    setBusy(true);
    setError('');
    const r = await post(action, { id: q.id, answer });
    setBusy(false);
    if (r.ok) setStatus(action === 'question-hide' ? 'gizli' : 'yayinda');
    else setError(r.error || 'Kaydedilemedi.');
  }
  return (
    <details className="pk-order" open={q.status === 'bekliyor'}>
      <summary>
        <strong>{q.product_name}</strong> · {when(q.created_at)} · {q.display_name || 'Ziyaretçi'} ·{' '}
        <span className={`pk-st ${status === 'yayinda' ? 'pk-st-teslim-edildi' : status === 'gizli' ? 'pk-st-iptal' : 'pk-st-odeme-bekleniyor'}`}>{status === 'yayinda' ? 'Yayında' : status === 'gizli' ? 'Gizlendi' : 'Bekliyor'}</span>
      </summary>
      <div className="pk-order-body">
        <p><a href={`/urun/${q.slug}`} target="_blank" rel="noopener">Ürün sayfası</a>{q.pending ? ' (ürün şu an sitede gizli)' : ''}</p>
        <p className="pk-qa-q">{q.question}</p>
        {status !== 'gizli' && (
          <>
            <label className="pk-form">Cevap<textarea value={answer} maxLength={2000} rows={4} onChange={(e) => setAnswer(e.target.value)} /></label>
            <div className="pk-actions">
              <button type="button" className="pk-btn" disabled={busy || answer.trim().length < 2} onClick={() => run('question-answer')}>{status === 'yayinda' ? 'Cevabı güncelle' : 'Cevapla ve yayınla'}</button>
              <button type="button" className="pk-btn is-ghost" disabled={busy} onClick={() => run('question-hide')}>Gizle</button>
            </div>
          </>
        )}
        {q.status === 'yayinda' && <p className="pk-meta">Soran kişiye bildirim: {q.asker_notified_at ? 'gönderildi' : 'bekliyor ya da e-posta yok'}</p>}
        {error && <p className="pk-error" role="alert">{error}</p>}
      </div>
    </details>
  );
}

export function AdminQuestions({ pending, published }) {
  return (
    <>
      {pending.length ? <div className="pk-orders">{pending.map((q) => <QuestionRow key={q.id} q={q} />)}</div> : <p>Cevap bekleyen soru yok.</p>}
      {published.length > 0 && (
        <details>
          <summary>Son yayınlanan sorular ({published.length})</summary>
          <div className="pk-orders">{published.map((q) => <QuestionRow key={q.id} q={q} />)}</div>
        </details>
      )}
    </>
  );
}

function QuoteRow({ r }) {
  const [status, setStatus] = useState(r.status);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const d = r.data || {};
  return (
    <details className="pk-order">
      <summary>
        <strong>{d.company}</strong> · {when(r.createdAt)} · {r.productName || 'Ürün belirtilmedi'} · {r.quantity} adet ·{' '}
        <span className={`pk-st ${status === 'islendi' ? 'pk-st-teslim-edildi' : 'pk-st-odeme-bekleniyor'}`}>{status === 'islendi' ? 'İşlendi' : 'Yeni'}</span>
      </summary>
      <div className="pk-order-body">
        {r.slug && <p><a href={`/urun/${r.slug}`} target="_blank" rel="noopener">Ürün sayfası</a></p>}
        <p>{d.name} · {d.phone} · {d.email}</p>
        {d.note && <p className="pk-qa-q">Not: {d.note}</p>}
        <p className="pk-meta">E-posta bildirimi: {r.notifiedAt ? 'gönderildi' : 'gönderilmedi'}{r.handledAt ? ` · İşlendi: ${when(r.handledAt)}` : ''}</p>
        {status === 'yeni' && (
          <div className="pk-actions">
            <button
              type="button"
              className="pk-btn"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError('');
                const x = await post('quote-handled', { id: r.id });
                setBusy(false);
                if (x.ok) setStatus('islendi');
                else setError(x.error || 'Kaydedilemedi.');
              }}
            >
              İşlendi olarak işaretle
            </button>
          </div>
        )}
        {error && <p className="pk-error" role="alert">{error}</p>}
      </div>
    </details>
  );
}

export function AdminQuoteRequests({ requests }) {
  if (!requests.length) return <p>Teklif talebi yok.</p>;
  return <div className="pk-orders">{requests.map((r) => <QuoteRow key={r.id} r={r} />)}</div>;
}

export function AdminCoupons({ coupons }) {
  const [msg, setMsg] = useState('');
  const [kind, setKind] = useState('yuzde');
  async function create(e) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    setMsg('');
    const r = await post('coupon-create', { ...f, kind });
    if (r.ok) window.location.reload();
    else setMsg(r.error || 'Kaydedilemedi.');
  }
  async function toggle(c) {
    if (c.active && !window.confirm(`${c.code} kuponu kapatılsın mı?`)) return;
    const r = await post('coupon-active', { id: Number(c.id), active: !c.active });
    if (r.ok) window.location.reload();
    else setMsg(r.error || 'Kaydedilemedi.');
  }
  return (
    <div>
      {coupons.length ? (
        <table className="pk-specs pk-coupons">
          <thead>
            <tr><th scope="col">Kod</th><th scope="col">İndirim</th><th scope="col">Koşullar</th><th scope="col">Kullanım</th><th scope="col">Durum</th></tr>
          </thead>
          <tbody>
            {coupons.map((c) => (
              <tr key={c.id}>
                <td><code>{c.code}</code></td>
                <td>{c.kind === 'yuzde' ? `%${Number(c.value)}` : priceText(c.value)}</td>
                <td>
                  {Number(c.min_total) > 0 ? `En az ${priceText(c.min_total)}` : 'Alt sınır yok'}
                  {c.starts_at ? ` · ${when(c.starts_at)}` : ''}{c.ends_at ? ` → ${when(c.ends_at)}` : ''}
                </td>
                <td>{c.used_count}{c.max_uses ? ` / ${c.max_uses}` : ''} · {c.orders} sipariş · {priceText(c.discount_sum)} indirim</td>
                <td><button type="button" className="pk-link" onClick={() => toggle(c)}>{c.active ? 'Açık · kapat' : 'Kapalı · aç'}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>Henüz kupon yok.</p>
      )}
      <p className="pk-meta">Kullanım sayısı sipariş oluşturulunca artar; iptal edilen siparişlerin kullanımı geri verilmez. Sipariş ve indirim toplamına iptaller dahil değildir.</p>
      <form className="pk-form pk-coupon-new" onSubmit={create}>
        <h3>Yeni kupon</h3>
        <label>Kod<input name="code" required minLength={3} maxLength={30} placeholder="ör. YILBASI10" autoCapitalize="characters" /></label>
        <div className="pk-radios" role="radiogroup" aria-label="İndirim türü">
          <label className="pk-check"><input type="radio" name="kindRadio" checked={kind === 'yuzde'} onChange={() => setKind('yuzde')} /> Yüzde (en fazla %50)</label>
          <label className="pk-check"><input type="radio" name="kindRadio" checked={kind === 'tutar'} onChange={() => setKind('tutar')} /> Tutar (TL)</label>
        </div>
        <label>{kind === 'yuzde' ? 'İndirim yüzdesi' : 'İndirim tutarı (TL)'}<input name="value" type="number" required min={1} max={kind === 'yuzde' ? 50 : 1000000} step="0.01" /></label>
        <label>En az sepet tutarı (TL, isteğe bağlı)<input name="minTotal" type="number" min={0} step="0.01" /></label>
        <label>Başlangıç (İstanbul saati, isteğe bağlı)<input name="startsAt" type="datetime-local" /></label>
        <label>Bitiş (isteğe bağlı)<input name="endsAt" type="datetime-local" /></label>
        <label>Toplam kullanım sınırı (boş: sınırsız)<input name="maxUses" type="number" min={1} step={1} /></label>
        {msg && <p className="pk-error" role="alert">{msg}</p>}
        <button>Kuponu oluştur</button>
      </form>
    </div>
  );
}
