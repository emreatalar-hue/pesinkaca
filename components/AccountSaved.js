'use client';
import { useState } from 'react';
import { CITIES } from './Cart.js';

// Hesabım: kayıtlı teslimat adresleri, fatura bilgisi ve misafir siparişlerin hesaba bağlanması.
async function post(action, data) {
  try {
    const res = await fetch(`/api/hesap/${action}`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data || {}) });
    return await res.json();
  } catch {
    return { ok: false, error: 'Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.' };
  }
}

const formatPhone = (p) => String(p || '').replace(/^(\d{4})(\d{3})(\d{2})(\d{2})$/, '$1 $2 $3 $4');

/** Adres alanları (ödeme formuyla aynı alanlar ve sınırlar). */
export function AddressFields({ value = {}, idPrefix = 'pk-addr' }) {
  return (
    <>
      <label>Ad soyad<input name="name" autoComplete="name" required minLength={3} maxLength={120} defaultValue={value.name || ''} /></label>
      <label>Cep telefonu<input name="phone" type="tel" autoComplete="tel" inputMode="tel" required placeholder="05XX XXX XX XX" defaultValue={value.phone ? formatPhone(value.phone) : ''} /></label>
      <label>İl
        <select name="city" required defaultValue={value.city || ''} id={`${idPrefix}-city`}>
          <option value="" disabled>Seçin</option>
          {CITIES.map((c) => <option key={c}>{c}</option>)}
          {value.city && !CITIES.includes(value.city) && <option>{value.city}</option>}
        </select>
      </label>
      <label>İlçe<input name="district" autoComplete="address-level2" required maxLength={60} defaultValue={value.district || ''} /></label>
      <label>Açık adres<textarea name="address" autoComplete="street-address" required minLength={10} maxLength={400} rows={3} placeholder="Mahalle, cadde/sokak, bina ve daire numarası" defaultValue={value.address || ''} /></label>
    </>
  );
}

/** "Adreslerim": en çok `max` adres; ekle, düzenle, sil, varsayılan yap. */
export function AddressBook({ initial = [], max = 5 }) {
  const [list, setList] = useState(initial);
  const [edit, setEdit] = useState(null); // null | 'new' | adres kimliği
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  async function run(action, data, done) {
    setBusy(true);
    setError('');
    setStatus('');
    const r = await post(action, data);
    setBusy(false);
    if (!r.ok) return setError(r.error || 'İşlem yapılamadı.');
    if (r.addresses) setList(r.addresses);
    setStatus(done);
    setEdit(null);
  }

  function submit(e, id) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    const { makeDefault, ...address } = f;
    run('adres-kaydet', { id, address, makeDefault: makeDefault === 'on' }, id ? 'Adres güncellendi.' : 'Adres kaydedildi.');
  }

  const form = (a, id) => (
    <form className="pk-form pk-addr-form" onSubmit={(e) => submit(e, id)}>
      <AddressFields value={a || {}} idPrefix={`pk-addr-${id || 'new'}`} />
      {!(a && a.isDefault) && <label className="pk-check"><input type="checkbox" name="makeDefault" defaultChecked={!list.length} /> Varsayılan adresim olsun</label>}
      <div className="pk-addr-actions">
        <button disabled={busy}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</button>
        <button type="button" className="pk-link" onClick={() => { setEdit(null); setError(''); }}>Vazgeç</button>
      </div>
    </form>
  );

  return (
    <div className="pk-addrbook">
      {list.length === 0 && edit !== 'new' && <p className="pk-meta">Kayıtlı adresiniz yok. Kaydettiğiniz adresi ödeme sayfasında tek tıkla seçebilirsiniz.</p>}
      <ul className="pk-addr-list">
        {list.map((a) => (
          <li key={a.id} className={`pk-addr ${a.isDefault ? 'is-default' : ''}`}>
            {edit === a.id ? form(a, a.id) : (
              <>
                <div className="pk-addr-text">
                  <strong>{a.name}</strong>{a.isDefault && <span className="pk-addr-tag">Varsayılan</span>}
                  <span>{a.address}</span>
                  <span>{a.district} / {a.city}</span>
                  <span>{formatPhone(a.phone)}</span>
                </div>
                <div className="pk-addr-actions">
                  <button type="button" className="pk-link" onClick={() => { setEdit(a.id); setError(''); setStatus(''); }}>Düzenle</button>
                  {!a.isDefault && <button type="button" className="pk-link" disabled={busy} onClick={() => run('adres-varsayilan', { id: a.id }, 'Varsayılan adres değişti.')}>Varsayılan yap</button>}
                  <button type="button" className="pk-link" disabled={busy} onClick={() => window.confirm('Bu adres silinsin mi?') && run('adres-sil', { id: a.id }, 'Adres silindi.')}>Sil</button>
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
      {edit === 'new' ? form(null, null) : list.length < max ? (
        <button type="button" className="pk-btn pk-btn-ghost" onClick={() => { setEdit('new'); setError(''); setStatus(''); }}>Yeni adres ekle</button>
      ) : (
        <p className="pk-meta">En çok {max} adres kaydedebilirsiniz. Yeni adres eklemek için birini silin.</p>
      )}
      {error && <p className="pk-error" role="alert">{error}</p>}
      <p className="pk-sr" role="status">{status}</p>
      {status && <p className="pk-meta" aria-hidden="true">{status}</p>}
    </div>
  );
}

/** Fatura alanları (ödeme formuyla aynı). */
export function InvoiceFields({ kind, setKind, value = {} }) {
  return (
    <>
      <div className="pk-radios" role="radiogroup" aria-label="Fatura türü">
        <label className="pk-check"><input type="radio" name="invoiceType" checked={kind === 'bireysel'} onChange={() => setKind('bireysel')} /> Bireysel (teslimat adresine)</label>
        <label className="pk-check"><input type="radio" name="invoiceType" checked={kind === 'kurumsal'} onChange={() => setKind('kurumsal')} /> Kurumsal</label>
      </div>
      {kind === 'kurumsal' && (
        <>
          <label>Firma unvanı<input name="company" required maxLength={160} defaultValue={value.company || ''} /></label>
          <label>Vergi dairesi<input name="taxOffice" required maxLength={80} defaultValue={value.taxOffice || ''} /></label>
          <label>Vergi numarası<input name="taxNo" inputMode="numeric" required pattern="[0-9]{10,11}" defaultValue={value.taxNo || ''} /></label>
        </>
      )}
    </>
  );
}

/** "Fatura bilgilerim": bireysel / kurumsal (unvan, vergi dairesi, vergi no). */
export function InvoiceForm({ initial = null }) {
  const [saved, setSaved] = useState(initial);
  const [kind, setKind] = useState(initial?.invoice || 'bireysel');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [formKey, setFormKey] = useState(0);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setStatus('');
    const f = Object.fromEntries(new FormData(e.currentTarget));
    const r = await post('fatura-kaydet', { invoice: { invoice: kind, company: f.company, taxOffice: f.taxOffice, taxNo: f.taxNo } });
    setBusy(false);
    if (!r.ok) return setError(r.error || 'Kaydedilemedi.');
    setSaved(r.invoice);
    setStatus('Fatura bilgileriniz kaydedildi.');
  }
  async function remove() {
    if (!window.confirm('Kayıtlı fatura bilgisi silinsin mi?')) return;
    setBusy(true);
    const r = await post('fatura-sil');
    setBusy(false);
    if (!r.ok) return setError(r.error || 'Silinemedi.');
    setSaved(null);
    setKind('bireysel');
    setFormKey((n) => n + 1);
    setStatus('Fatura bilgisi silindi.');
  }
  return (
    <form key={formKey} className="pk-form pk-inv-form" onSubmit={submit}>
      <InvoiceFields kind={kind} setKind={setKind} value={saved || {}} />
      <div className="pk-addr-actions">
        <button disabled={busy}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</button>
        {saved && <button type="button" className="pk-link" disabled={busy} onClick={remove}>Kayıtlı bilgiyi sil</button>}
      </div>
      {error && <p className="pk-error" role="alert">{error}</p>}
      <p className="pk-meta" role="status">{status}</p>
    </form>
  );
}

/**
 * Misafir siparişler: hesabın e-postasına doğrulama bağlantısı gönderir. Sipariş olsun olmasın aynı metin ve aynı yanıt
 * (sayı ancak e-postadaki bağlantı açılınca, onay ekranında gösterilir).
 */
export function GuestOrderLink() {
  const [state, setState] = useState({ busy: false, error: '', message: '' });
  async function send() {
    setState({ busy: true, error: '', message: '' });
    const r = await post('siparis-bagla-iste');
    setState({ busy: false, error: r.ok ? '' : r.error || 'Gönderilemedi.', message: r.ok ? r.message : '' });
  }
  return (
    <div className="pk-guestlink">
      <p>Daha önce üye olmadan bu e-posta adresiyle sipariş verdiyseniz, siparişlerinizi hesabınıza bağlamak için e-postanıza bir bağlantı gönderebiliriz.</p>
      {state.message ? <p className="pk-meta" role="status">{state.message}</p> : (
        <button type="button" className="pk-btn pk-btn-ghost" disabled={state.busy} onClick={send}>{state.busy ? 'Gönderiliyor…' : 'Bağlantıyı gönder'}</button>
      )}
      {state.error && <p className="pk-error" role="alert">{state.error}</p>}
    </div>
  );
}

/** /hesap/siparis-bagla: bağlantı açılınca onay düğmesi (belirteç sayfa açılırken tüketilmez). */
export function ConfirmOrderLink({ token, count = null }) {
  const [state, setState] = useState({ busy: false, error: '', linked: null });
  async function confirm() {
    setState({ busy: true, error: '', linked: null });
    const r = await post('siparis-bagla-onay', { token });
    setState({ busy: false, error: r.ok ? '' : r.error || 'Bağlanamadı.', linked: r.ok ? r.linked : null });
  }
  if (state.linked !== null) {
    return (
      <div role="status">
        <p><strong>{state.linked > 0 ? `${state.linked} sipariş hesabınıza bağlandı.` : 'Bağlanacak sipariş kalmamış.'}</strong></p>
        <a className="pk-btn" href="/hesap">Hesabıma dön</a>
      </div>
    );
  }
  return (
    <div>
      <p>{count > 0 ? <>Bu e-posta adresiyle üye olmadan verilmiş <strong>{count}</strong> sipariş</> : 'Bu e-posta adresiyle üye olmadan verilmiş siparişler'} hesabınıza bağlanacak ve Hesabım sayfasında listelenecek.</p>
      <button type="button" className="pk-btn" disabled={state.busy} onClick={confirm}>{state.busy ? 'Bağlanıyor…' : 'Siparişlerimi hesabıma bağla'}</button>
      {state.error && <p className="pk-error" role="alert">{state.error}</p>}
    </div>
  );
}
