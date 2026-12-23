'use client';
import { useState } from 'react';

// Yönetici paneli: teklif talepleri (ürün fiyat teklifi + kurumsal / toplu alım). Kişisel veriler sunucuda çözülür, yalnız bu sayfada görünür.
const STATUSES = [['yeni', 'Yeni'], ['arandi', 'Arandı'], ['kapandi', 'Kapandı']];
const CLS = { yeni: 'pk-st-odeme-bekleniyor', arandi: 'pk-st-kargoda', kapandi: 'pk-st-teslim-edildi' };
const when = (d) => (d ? new Date(d).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' }) : '-');

async function post(action, data) {
  try {
    const res = await fetch(`/api/admin/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
    return await res.json();
  } catch {
    return { ok: false, error: 'Sunucuya ulaşılamadı.' };
  }
}

function Row({ r, open }) {
  const [status, setStatus] = useState(r.status);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const d = r.data || {};
  const label = STATUSES.find(([k]) => k === status)?.[1] || status;
  async function change(next) {
    if (next === status) return;
    setBusy(true);
    setError('');
    const x = await post('quote-status', { id: r.id, status: next });
    setBusy(false);
    if (x.ok) setStatus(x.status);
    else setError(x.error || 'Kaydedilemedi.');
  }
  return (
    <details className="pk-order pk-quote-row" open={open} id={`talep-${r.id}`}>
      <summary>
        <strong>#{r.id} · {d.name || d.company || '-'}</strong> · {when(r.createdAt)} · {r.productName || 'Ürün belirtilmedi'}
        {r.kind === 'kurumsal' ? ` · kurumsal, ${r.quantity} adet` : ''} · <span className={`pk-st ${CLS[status] || ''}`}>{label}</span>
      </summary>
      <div className="pk-order-body">
        <p>
          {r.kind === 'urun' ? 'Ürün fiyat teklifi' : 'Kurumsal / toplu alım'}
          {r.productSku ? ` · Kod: ${r.productSku}` : ''}
          {r.slug ? <> · <a href={`/urun/${r.slug}`} target="_blank" rel="noopener">Ürün sayfası</a></> : ''}
        </p>
        <table className="pk-specs pk-quote-data">
          <tbody>
            {d.company && <tr><th scope="row">Firma</th><td>{d.company}</td></tr>}
            <tr><th scope="row">Ad soyad</th><td>{d.name || '-'}</td></tr>
            <tr><th scope="row">Telefon</th><td>{d.phone ? <a href={`tel:${d.phone}`}>{d.phone}</a> : '-'}</td></tr>
            <tr><th scope="row">E-posta</th><td>{d.email ? <a href={`mailto:${d.email}`}>{d.email}</a> : '-'}</td></tr>
            {d.note && <tr><th scope="row">Mesaj</th><td className="pk-qa-q">{d.note}</td></tr>}
          </tbody>
        </table>
        <p className="pk-meta">E-posta bildirimi: {r.notifiedAt ? 'gönderildi' : 'gönderilmedi'}{r.consentAt ? ` · KVKK onayı: ${when(r.consentAt)}` : ''}{r.statusAt ? ` · Son durum değişikliği: ${when(r.statusAt)}` : ''}</p>
        <div className="pk-radios pk-quote-status" role="radiogroup" aria-label={`Talep #${r.id} durumu`}>
          {STATUSES.map(([k, t]) => (
            <label key={k} className="pk-check">
              <input type="radio" name={`st-${r.id}`} checked={status === k} disabled={busy} onChange={() => change(k)} /> {t}
            </label>
          ))}
        </div>
        {error && <p className="pk-error" role="alert">{error}</p>}
      </div>
    </details>
  );
}

export default function AdminQuotes({ requests, openId = null }) {
  if (!requests.length) return <p>Bu listede teklif talebi yok.</p>;
  return <div className="pk-orders">{requests.map((r) => <Row key={r.id} r={r} open={openId === r.id || (openId === null && r.status === 'yeni')} />)}</div>;
}
