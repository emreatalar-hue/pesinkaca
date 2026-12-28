'use client';
import { useState } from 'react';
import { priceText } from '@/lib/format.js';
import { STATUS_GROUPS, groupStatuses, nextStatuses, mailKindFor, statusDef, adminLabel, canEditTracking, isShipped, isDelivered, MAIL_KIND_LABEL, TRACKING_URL_MAX, NOTE_MAX } from '@/lib/order-status.js';
import { CARRIERS, carrierName } from '@/lib/shipping.js';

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

const PAID_WARNING = "Bu durum ödemeyi alınmış olarak kaydeder (müşteriye 'Ödeme alındı' e-postası gider, muhasebeye aktarılır).";
const OPT_GROUPS = STATUS_GROUPS.map((g) => ({ ...g, codes: groupStatuses(g.id) }));

/** Durum değiştir: gruplu açılır liste + bildirim seçenekleri (yalnız e-posta) + TAMAM. */
function StatusForm({ o, state, busy, onChange }) {
  const [to, setTo] = useState('');
  const [mail, setMail] = useState(true);
  const options = nextStatuses(state.status, state.paymentStatus);
  if (!options.length) return <p className="pk-meta">Bu sipariş son durumundadır; durumu değiştirilemez.</p>;
  const kind = to ? mailKindFor(state.status, to, state.paymentStatus) : null;
  const def = to ? statusDef(to) : null;
  // Ödenmemiş siparişi ödemeyi alınmış yazan bir duruma almak: açık uyarı + onay penceresi (e-posta kutusu kaldırılsa da).
  const marksPaid = Boolean(def && def.paid === true && state.paymentStatus !== 'odendi');
  const id = `pk-st-${o.orderNo}`;
  async function submit(e) {
    e.preventDefault();
    if (!to) return;
    if (to === 'iptal' && !window.confirm(`${o.orderNo} siparişi iptal edilsin mi?`)) return;
    if (marksPaid && !window.confirm(`${o.orderNo}: ${PAID_WARNING} Devam edilsin mi?`)) return;
    if (to === 'iade-edildi' && !window.confirm(`${o.orderNo} siparişi "İade Edildi" olarak kapatılsın mı? Bu son durumdur, geri alınamaz.`)) return;
    if (await onChange(to, kind ? mail : true)) {
      setTo('');
      setMail(true);
    }
  }
  return (
    <form className="pk-order-status" onSubmit={submit}>
      <label htmlFor={id}>Sipariş durumu</label>
      <select id={id} value={to} onChange={(e) => { setTo(e.target.value); setMail(true); }} disabled={busy}>
        <option value="">Yeni durum seçin</option>
        {OPT_GROUPS.map((g) => {
          const list = g.codes.filter((c) => options.includes(c));
          return list.length ? (
            <optgroup key={g.id} label={g.label}>
              {list.map((c) => <option key={c} value={c}>{c === 'odeme-bekleniyor' && state.status === 'iptal' ? 'Yeniden aç (Ödeme Bekleniyor)' : adminLabel(c)}</option>)}
            </optgroup>
          ) : null;
        })}
      </select>
      {def?.note && <p className="pk-meta">{adminLabel(to)}: {def.note}.</p>}
      {marksPaid && <p className="pk-warn pk-paid-warn" role="alert"><strong>Dikkat:</strong> {PAID_WARNING}</p>}
      {kind && (
        <fieldset className="pk-notify">
          <legend>Bildirim seçenekleri</legend>
          <label className="pk-check"><input type="checkbox" checked={mail} onChange={(e) => setMail(e.target.checked)} /><span><strong>E-Posta</strong> <span className="pk-meta">(müşteriye &quot;{MAIL_KIND_LABEL[kind]}&quot; e-postası)</span></span></label>
        </fieldset>
      )}
      {to && !kind && <p className="pk-meta">Bu durumda müşteriye e-posta gitmez; durum sipariş sayfasında görünür.</p>}
      <button type="submit" className="pk-btn" disabled={busy || !to}>TAMAM</button>
    </form>
  );
}

/** Gönderi takip bilgisi: firma + takip no; lojistikte isteğe bağlı https takip bağlantısı. */
function TrackingForm({ o, state, setState }) {
  const [carrier, setCarrier] = useState(state.carrier || '');
  const [tracking, setTracking] = useState(state.tracking || '');
  const [url, setUrl] = useState(state.trackingUrl || '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const r = await (await fetch('/api/admin/order-tracking', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ orderNo: o.orderNo, carrier, tracking, trackingUrl: carrier === 'lojistik' ? url : '' }) })).json();
      if (r.ok) {
        setState((s) => ({ ...s, carrier: r.carrier, tracking: r.tracking, trackingUrl: r.trackingUrl }));
        setMsg({ ok: true, text: 'Takip bilgisi kaydedildi.' });
      } else setMsg({ ok: false, text: r.error || 'Kaydedilemedi.' });
    } catch {
      setMsg({ ok: false, text: 'Sunucuya ulaşılamadı.' });
    }
    setBusy(false);
  }
  return (
    <details className="pk-order-sub">
      <summary>{state.tracking ? `Gönderi takip bilgisi: ${carrierName(state.carrier) || 'firma seçilmedi'} · ${state.tracking}` : 'Gönderi takip bilgisi ekle'}</summary>
      <form className="pk-order-track" onSubmit={save}>
        <label>Kargo firması
          <select value={carrier} onChange={(e) => setCarrier(e.target.value)}>
            <option value="">Seçilmedi</option>
            {CARRIERS.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label>Takip no <input value={tracking} maxLength={60} onChange={(e) => setTracking(e.target.value)} /></label>
        {carrier === 'lojistik' && <label>Takip bağlantısı (isteğe bağlı) <input type="url" inputMode="url" value={url} maxLength={TRACKING_URL_MAX} placeholder="https://" onChange={(e) => setUrl(e.target.value)} /></label>}
        <button type="submit" className="pk-btn is-ghost" disabled={busy}>Takip bilgisini kaydet</button>
      </form>
      {!isShipped(state.status) && !isDelivered(state.status) && <p className="pk-meta">Takip bilgisini &quot;Kargoya Verildi&quot;den önce girerseniz müşterinin &quot;kargoya verildi&quot; e-postasında takip bilgisi yer alır (numara sonradan girilecekse e-posta 15 dakika bekletilir).</p>}
      {msg && <p className={msg.ok ? 'pk-ok' : 'pk-error'} role={msg.ok ? 'status' : 'alert'}>{msg.text}</p>}
    </details>
  );
}

/** Operatör notları: yalnız yönetici görür; eklenir, silinmez; müşteriye ve e-postalara girmez. */
function Notes({ o }) {
  const [list, setList] = useState(o.notes || []);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function add(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await (await fetch('/api/admin/order-note', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ orderNo: o.orderNo, note: text }) })).json();
      if (r.ok) {
        setList((l) => [...l, r.note]);
        setText('');
      } else setError(r.error || 'Not eklenemedi.');
    } catch {
      setError('Sunucuya ulaşılamadı.');
    }
    setBusy(false);
  }
  return (
    <details className="pk-order-sub">
      <summary>Operatör Notları ({list.length})</summary>
      {list.length > 0 && (
        <ul className="pk-order-notes">
          {list.map((n) => <li key={n.id}><span className="pk-meta">{short(n.createdAt)}</span> {n.body}</li>)}
        </ul>
      )}
      <form onSubmit={add} className="pk-order-noteform">
        <label htmlFor={`pk-note-${o.orderNo}`}>Yeni not <span className="pk-meta">(yalnız yöneticiler görür; müşteriye gönderilmez)</span></label>
        <textarea id={`pk-note-${o.orderNo}`} value={text} maxLength={NOTE_MAX} rows={3} onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="pk-btn is-ghost" disabled={busy || !text.trim()}>Not ekle</button>
      </form>
      {error && <p className="pk-error" role="alert">{error}</p>}
    </details>
  );
}

function Row({ o }) {
  const [state, setState] = useState(o);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function change(status, notify) {
    setBusy(true);
    setError('');
    let ok = false;
    try {
      const r = await (await fetch('/api/admin/order-status', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ orderNo: o.orderNo, status, notify }) })).json();
      if (r.ok) {
        setState((s) => ({ ...s, status: r.status, statusLabel: r.statusLabel, paymentStatus: r.paymentStatus }));
        ok = true;
      } else setError(r.error || 'Güncellenemedi.');
    } catch {
      setError('Sunucuya ulaşılamadı.');
    }
    setBusy(false);
    return ok;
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
                  {MAIL_KIND_LABEL[m.kind] || m.kind}: <span className={m.status === 'hata' ? 'pk-warn' : undefined}>{MAIL_STATE[m.status] || m.status}</span>
                  {m.status === 'gonderildi' && m.sentAt ? ` (${short(m.sentAt)})` : ''}
                  {m.status === 'bekliyor' && m.tries > 0 ? ` (${m.tries}. deneme başarısız, yeniden denenecek)` : ''}
                  {(m.status === 'hata' || (m.status === 'bekliyor' && m.tries > 0)) && m.lastError ? ` – ${m.lastError}` : ''}
                </span>
              ))
            : 'yok'}
          {o.hasLegal ? <> · <a href={`/admin/sozlesme/${encodeURIComponent(o.orderNo)}`} target="_blank" rel="noopener">Onaylanan sözleşme metni</a>{o.consentAt ? ` (onay: ${short(o.consentAt)})` : ''}</> : ' · Sözleşme metni saklanmamış (eski sipariş)'}
        </p>
        {canEditTracking(state.status, state.paymentStatus) && <TrackingForm o={o} state={state} setState={setState} />}
        <StatusForm o={o} state={state} busy={busy} onChange={change} />
        <Notes o={o} />
        {error && <p className="pk-error" role="alert">{error}</p>}
      </div>
    </details>
  );
}

export default function AdminOrders({ orders }) {
  if (!orders.length) return <p>Bu süzgeçte sipariş yok.</p>;
  return <div className="pk-orders">{orders.map((o) => <Row key={o.id} o={o} />)}</div>;
}
