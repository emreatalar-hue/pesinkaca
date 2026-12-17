'use client';
import { useState } from 'react';
import { hasContact } from '@/lib/review-rules.js';

// Yönetici paneli: doğrulanmış alıcı yorumları (bekleyen / yayında / reddedildi), onay, ret ve satıcı yanıtı.
async function post(data) {
  try {
    const res = await fetch('/api/admin/yorum', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
    return await res.json();
  } catch {
    return { ok: false, error: 'Sunucuya ulaşılamadı.' };
  }
}
const when = (d) => (d ? new Date(d).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' }) : '-');
const LABEL = { bekliyor: 'Bekliyor', yayinda: 'Yayında', reddedildi: 'Reddedildi' };
const CLS = { bekliyor: 'pk-st-odeme-bekleniyor', yayinda: 'pk-st-teslim-edildi', reddedildi: 'pk-st-iptal' };

function ReviewRow({ r }) {
  const [status, setStatus] = useState(r.status);
  const [reply, setReply] = useState(r.reply || '');
  const [saved, setSaved] = useState(r.reply || '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ ok: '', error: '' });
  const flagged = hasContact(`${r.title} ${r.body} ${r.display_name}`);
  async function run(data, after) {
    setBusy(true);
    setMsg({ ok: '', error: '' });
    const x = await post({ id: r.id, ...data });
    setBusy(false);
    if (x.ok) after(x);
    else setMsg({ ok: '', error: x.error || 'Kaydedilemedi.' });
  }
  return (
    <details className="pk-order" open={r.status === 'bekliyor'}>
      <summary>
        <strong>{r.product_name}</strong> · {'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)} · {r.display_name} · {when(r.edited_at || r.created_at)} ·{' '}
        <span className={`pk-st ${CLS[status]}`}>{LABEL[status]}</span>{r.edited_at ? ' · düzenlendi' : ''}
      </summary>
      <div className="pk-order-body">
        <p><a href={`/urun/${r.slug}`} target="_blank" rel="noopener">Ürün sayfası</a>{r.pending ? ' (ürün şu an sitede gizli)' : ''} · Sipariş: <a href={`/admin/siparisler?no=${encodeURIComponent(r.order_no)}`}>{r.order_no}</a></p>
        {flagged && <p className="pk-error" role="alert">Bu yorumda bağlantı, e-posta ya da telefon numarasına benzeyen bir ifade var; yayınlamadan önce kontrol edin.</p>}
        {r.title && <p><strong>{r.title}</strong></p>}
        <p className="pk-qa-q">{r.body}</p>
        <div className="pk-actions">
          {status !== 'yayinda' && <button type="button" className="pk-btn" disabled={busy} onClick={() => run({ op: 'onayla' }, () => setStatus('yayinda'))}>Onayla ve yayınla</button>}
          {status !== 'reddedildi' && <button type="button" className="pk-btn is-ghost" disabled={busy} onClick={() => window.confirm('Bu yorum reddedilsin mi? Sitede görünmez.') && run({ op: 'reddet' }, () => setStatus('reddedildi'))}>Reddet</button>}
        </div>
        {status !== 'reddedildi' && (
          <>
            <label className="pk-form">Satıcı yanıtı (isteğe bağlı, yorumun altında yayınlanır)<textarea value={reply} maxLength={2000} rows={3} onChange={(e) => setReply(e.target.value)} /></label>
            <div className="pk-actions">
              <button type="button" className="pk-btn is-ghost" disabled={busy || reply.trim() === saved.trim()} onClick={() => run({ op: 'yanit', reply }, (x) => { setSaved(x.reply || ''); setMsg({ ok: x.reply ? 'Yanıt kaydedildi.' : 'Yanıt kaldırıldı.', error: '' }); })}>
                {reply.trim() ? 'Yanıtı kaydet' : 'Yanıtı kaldır'}
              </button>
            </div>
          </>
        )}
        {msg.ok && <p className="pk-ok" role="status">{msg.ok}</p>}
        {msg.error && <p className="pk-error" role="alert">{msg.error}</p>}
      </div>
    </details>
  );
}

export function AdminReviews({ pending, published, rejected }) {
  return (
    <>
      {pending.length ? <div className="pk-orders">{pending.map((r) => <ReviewRow key={r.id} r={r} />)}</div> : <p>Onay bekleyen yorum yok.</p>}
      {published.length > 0 && (
        <details>
          <summary>Yayındaki son yorumlar ({published.length})</summary>
          <div className="pk-orders">{published.map((r) => <ReviewRow key={r.id} r={r} />)}</div>
        </details>
      )}
      {rejected.length > 0 && (
        <details>
          <summary>Reddedilen son yorumlar ({rejected.length})</summary>
          <div className="pk-orders">{rejected.map((r) => <ReviewRow key={r.id} r={r} />)}</div>
        </details>
      )}
    </>
  );
}
