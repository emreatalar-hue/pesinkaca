'use client';
import { useState } from 'react';

// Yönetici paneli: PEKA destek talepleri (sohbet içi form). Kişisel veriler sunucuda çözülür, yalnız bu sayfada görünür.
const STATUSES = [['yeni', 'Yeni'], ['arandi', 'Arandı'], ['kapandi', 'Kapandı']];
const CLS = { yeni: 'pk-st-odeme-bekleniyor', arandi: 'pk-st-kargoda', kapandi: 'pk-st-teslim-edildi' };
const when = (d) => (d ? new Date(d).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' }) : '-');

function Row({ r, open }) {
  const [status, setStatus] = useState(r.status);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const d = r.data || {};
  async function change(next) {
    if (next === status) return;
    setBusy(true);
    setError('');
    let x;
    try {
      const res = await fetch('/api/admin/peka-destek', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: r.id, status: next }) });
      x = await res.json();
    } catch {
      x = { ok: false, error: 'Sunucuya ulaşılamadı.' };
    }
    setBusy(false);
    if (x.ok) setStatus(x.status);
    else setError(x.error || 'Kaydedilemedi.');
  }
  return (
    <details className="pk-order pk-quote-row" open={open} id={`destek-${r.id}`}>
      <summary>
        <strong>#{r.id} · {d.name || '-'}</strong> · {when(r.createdAt)}{r.ref ? ` · ${r.ref}` : ''} · <span className={`pk-st ${CLS[status] || ''}`}>{STATUSES.find(([k]) => k === status)?.[1]}</span>
      </summary>
      <div className="pk-order-body">
        <table className="pk-specs pk-quote-data">
          <tbody>
            <tr><th scope="row">Ad soyad</th><td>{d.name || '-'}</td></tr>
            <tr><th scope="row">Telefon</th><td>{d.phone ? <a href={`tel:${d.phone}`}>{d.phone}</a> : '-'}</td></tr>
            <tr><th scope="row">E-posta</th><td>{d.email ? <a href={`mailto:${d.email}`}>{d.email}</a> : '-'}</td></tr>
            {d.note && <tr><th scope="row">Not</th><td className="pk-qa-q">{d.note}</td></tr>}
          </tbody>
        </table>
        <p className="pk-meta">
          {r.conversationId ? <a href={`/admin/peka?id=${r.conversationId}`}>Yazışmayı aç</a> : 'Yazışma silinmiş'} · E-posta bildirimi: {r.notifiedAt ? 'gönderildi' : 'gönderilmedi'} · KVKK onayı: {when(r.consentAt)}
          {r.statusAt ? ` · Son durum değişikliği: ${when(r.statusAt)}` : ''}
        </p>
        <div className="pk-radios pk-quote-status" role="radiogroup" aria-label={`Talep #${r.id} durumu`}>
          {STATUSES.map(([k, t]) => (
            <label key={k} className="pk-check">
              <input type="radio" name={`pst-${r.id}`} checked={status === k} disabled={busy} onChange={() => change(k)} /> {t}
            </label>
          ))}
        </div>
        {error && <p className="pk-error" role="alert">{error}</p>}
      </div>
    </details>
  );
}

export default function AdminPekaSupport({ requests, openId = null }) {
  if (!requests.length) return <p>Destek talebi yok.</p>;
  return <div className="pk-orders">{requests.map((r) => <Row key={r.id} r={r} open={openId === r.id || (openId === null && r.status === 'yeni')} />)}</div>;
}
