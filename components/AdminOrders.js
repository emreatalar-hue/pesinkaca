'use client';
import { useState } from 'react';
import { priceText } from '@/lib/format.js';
import { NEXT } from '@/lib/order-flow.js';
import { CARRIERS } from '@/lib/shipping.js';

// Müşteri e-postaları (lib/customer-mail.js MAIL_KIND_LABEL ile aynı adlar; istemci paketine sunucu modülü alınmaz).
const MAIL_LABEL = { onay: 'Sipariş onayı', hatirlatma: 'Ödeme hatırlatma', 'odeme-alindi': 'Ödeme alındı', kargoda: 'Kargoya verildi', 'teslim-edildi': 'Teslim edildi', iptal: 'İptal' };
const MAIL_STATE = { bekliyor: 'bekliyor', gonderildi: 'gönderildi', hata: 'gönderilemedi', atlandi: 'gönderilmedi (gerek kalmadı)' };
const short = (d) => (d ? new Date(d).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' }) : '');

const kb = (n) => (n >= 1048576 ? `${(n / 1048576).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

function Receipts({ list, orderNo }) {
  if (!list?.length) return null;
  return (
    <div className="pk-admin-receipts">
      <strong>Havale dekontu ({list.length})</strong>
      <ul>
        {list.map((r, i) => (
          <li key={r.id}>
            {i + 1}. {r.type === 'application/pdf' ? 'PDF' : 'Görsel'} · {kb(r.size)} · {new Date(r.createdAt).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' })}
            {' · '}
            {r.type !== 'application/pdf' && <><a href={`/api/admin/dekont/${r.id}`} target="_blank" rel="noopener noreferrer">Görüntüle<span className="pk-sr"> ({orderNo} dekont {i + 1}, yeni sekmede)</span></a>{' · '}</>}
            <a href={`/api/admin/dekont/${r.id}?indir=1`}>İndir<span className="pk-sr"> ({orderNo} dekont {i + 1})</span></a>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Row({ o }) {
  const [state, setState] = useState(o);
  const [tracking, setTracking] = useState(o.tracking || '');
  const [carrier, setCarrier] = useState(o.carrier || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function change(status) {
    if (status === 'iptal' && !window.confirm(`${o.orderNo} siparişi iptal edilsin mi?`)) return;
    setBusy(true);
    setError('');
    try {
      const r = await (await fetch('/api/admin/order-status', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ orderNo: o.orderNo, status, tracking: tracking !== (state.tracking || '') ? tracking : undefined, carrier: carrier !== (state.carrier || '') ? carrier : undefined }) })).json();
      if (r.ok) setState({ ...state, status: r.status, statusLabel: r.statusLabel, tracking: tracking || state.tracking, carrier: carrier || state.carrier });
      else setError(r.error || 'Güncellenemedi.');
    } catch {
      setError('Sunucuya ulaşılamadı.');
    }
    setBusy(false);
  }
  const c = o.customer || {};
  return (
    <details className="pk-order">
      <summary>
        <strong>{o.orderNo}</strong> · {new Date(o.createdAt).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' })} · {c.name} · <strong>{priceText(o.total)}</strong> · <span className={`pk-st pk-st-${state.status}`}>{state.statusLabel}</span>
        {o.receipts?.length > 0 && <> <span className="pk-st pk-st-dekont">Dekont yüklendi</span></>}
      </summary>
      <div className="pk-order-body">
        <ul>
          {o.items.map((i) => <li key={i.sku}>{i.qty} × {i.name} ({i.sku}) · {priceText(i.price * i.qty)}</li>)}
        </ul>
        {(o.discount > 0 || o.shipping > 0) && (
          <p>
            Ara toplam {priceText(o.subtotal)}
            {o.discount > 0 && <> · Kupon {o.couponCode || '-'}: -{priceText(o.discount)}</>}
            {o.shipping > 0 && <> · Kargo: +{priceText(o.shipping)}</>}
            {' · '}<strong>Toplam {priceText(o.total)}</strong>
          </p>
        )}
        <Receipts list={o.receipts} orderNo={o.orderNo} />
        <p>{c.phone} · {c.email}<br />{c.address}, {c.district} / {c.city}</p>
        {c.invoice === 'kurumsal' && <p>Fatura: {c.company} · {c.taxOffice} · {c.taxNo}</p>}
        {c.note && <p>Not: {c.note}</p>}
        <p className="pk-meta">
          E-posta bildirimi: {o.notifiedAt ? 'gönderildi' : 'gönderilmedi'}
          {' · '}Bizimhesap: {o.bhUrl ? <a href={o.bhUrl} target="_blank" rel="noopener noreferrer">aktarıldı</a> : o.bhGuid ? 'aktarıldı' : o.bhError ? `hata: ${o.bhError}` : 'ödeme alınınca aktarılır'}
        </p>
        <p className="pk-meta">
          Müşteri e-postaları:{' '}
          {o.mails?.length
            ? o.mails.map((m, n) => (
                <span key={m.kind}>
                  {n > 0 && ' · '}
                  {MAIL_LABEL[m.kind] || m.kind}: <span className={m.status === 'hata' ? 'pk-warn' : undefined}>{MAIL_STATE[m.status] || m.status}</span>
                  {m.status === 'gonderildi' && m.sentAt ? ` (${short(m.sentAt)})` : ''}
                  {m.status === 'bekliyor' && m.tries > 0 ? ` (${m.tries}. deneme başarısız, yeniden denenecek)` : ''}
                  {(m.status === 'hata' || (m.status === 'bekliyor' && m.tries > 0)) && m.lastError ? ` – ${m.lastError}` : ''}
                </span>
              ))
            : 'yok'}
          {o.hasLegal ? <> · <a href={`/admin/sozlesme/${encodeURIComponent(o.orderNo)}`} target="_blank" rel="noopener">Onaylanan sözleşme metni</a>{o.consentAt ? ` (onay: ${short(o.consentAt)})` : ''}</> : ' · Sözleşme metni saklanmamış (eski sipariş)'}
        </p>
        {(state.status === 'odeme-alindi' || state.status === 'kargoda') && (
          <>
            <label className="pk-inline">Kargo firması{' '}
              <select value={carrier} onChange={(e) => setCarrier(e.target.value)}>
                <option value="">Seçilmedi</option>
                {CARRIERS.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label className="pk-inline">Kargo takip no <input value={tracking} maxLength={60} onChange={(e) => setTracking(e.target.value)} /></label>
            {state.status === 'odeme-alindi' && <p className="pk-meta">Firma ve takip numarasını "Kargoya verildi"den önce girerseniz müşterinin "kargoya verildi" e-postasında takip bağlantısı yer alır (numara sonradan girilecekse e-posta 15 dakika bekletilir).</p>}
          </>
        )}
        <div className="pk-actions">
          {NEXT[state.status]?.map(([s, label]) => (
            <button key={s} type="button" className={`pk-btn ${s === 'iptal' ? 'is-ghost' : ''}`} disabled={busy} onClick={() => change(s)}>{label}</button>
          ))}
          {(state.status === 'odeme-alindi' || state.status === 'kargoda') && (
            <button type="button" className="pk-btn is-ghost" disabled={busy} onClick={() => change(state.status)}>Kargo bilgisini kaydet</button>
          )}
        </div>
        {error && <p className="pk-error" role="alert">{error}</p>}
      </div>
    </details>
  );
}

export default function AdminOrders({ orders }) {
  if (!orders.length) return <p>Bu süzgeçte sipariş yok.</p>;
  return <div className="pk-orders">{orders.map((o) => <Row key={o.id} o={o} />)}</div>;
}
