'use client';
import { useState } from 'react';

// Ziyaretçi formları: ürün sorusu, stok/fiyat bildirimi, kurumsal teklif ve bildirim iptali.
async function post(url, data) {
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
    return await res.json();
  } catch {
    return { ok: false, error: 'Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.' };
  }
}

/** Bal küpü alanı: ekranda ve ekran okuyucuda görünmez; bot doldurursa kayıt yapılmaz. */
function Honeypot() {
  return (
    <div className="pk-hp" aria-hidden="true">
      <label>Web siteniz<input name="website" tabIndex={-1} autoComplete="off" defaultValue="" /></label>
    </div>
  );
}

function Consent({ purpose }) {
  return (
    <label className="pk-check pk-consent">
      <input type="checkbox" name="consent" required />
      <span><a href="/kvkk" target="_blank">KVKK aydınlatma metnini</a> okudum; bilgilerimin {purpose} işlenmesini kabul ediyorum.</span>
    </label>
  );
}

function useSubmit(url, build) {
  const [state, setState] = useState({ busy: false, error: '', done: null });
  async function onSubmit(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = Object.fromEntries(new FormData(form));
    setState({ busy: true, error: '', done: null });
    const r = await post(url, { ...build(f), website: f.website || '', consent: f.consent === 'on' });
    if (r.ok) {
      form.reset();
      setState({ busy: false, error: '', done: r });
    } else {
      setState({ busy: false, error: r.error || 'Gönderilemedi.', done: null });
    }
  }
  return [state, onSubmit];
}

/** Ürün sayfası, fiyat kutusunun altı: stokta yoksa "Stoğa gelince haber ver", stoktaysa "Fiyatı düşünce haber ver". */
export function AlertForm({ slug, inStock }) {
  const [open, setOpen] = useState(false);
  const [state, onSubmit] = useSubmit('/api/forms/bildirim', (f) => ({ slug, email: f.email }));
  const label = inStock ? 'Fiyatı düşünce haber ver' : 'Stoğa gelince haber ver';
  if (state.done) {
    return (
      <div className="pk-alertbox" role="status">
        <p><strong>Kaydınız alındı.</strong> {inStock ? 'Fiyat en az %1 düştüğünde' : 'Ürün yeniden stoğa girdiğinde'} size bir kez e-posta göndereceğiz. Kayıt 180 gün sonra kendiliğinden silinir.</p>
        {state.done.cancelUrl && <p className="pk-meta">Vazgeçerseniz kaydınızı <a href={state.done.cancelUrl}>buradan silebilirsiniz</a>.</p>}
      </div>
    );
  }
  if (!open) {
    return (
      <p className="pk-meta pk-b2b">
        <button type="button" className="pk-link" aria-expanded="false" onClick={() => setOpen(true)}>{label}</button>
      </p>
    );
  }
  return (
    <form className="pk-form pk-alertbox" onSubmit={onSubmit}>
      <strong>{label}</strong>
      <Honeypot />
      <label>E-posta<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
      <Consent purpose={inStock ? 'fiyat düşüşü bildirimi için' : 'stok bildirimi için'} />
      {state.error && <p className="pk-error" role="alert">{state.error}</p>}
      <button disabled={state.busy}>{state.busy ? 'Kaydediliyor…' : 'Haber ver'}</button>
    </form>
  );
}

/** Ürün sorusu formu: soru, yönetici cevaplayıp yayınlayana kadar sitede görünmez. */
export function QuestionForm({ slug }) {
  const [state, onSubmit] = useSubmit('/api/forms/soru', (f) => ({ slug, name: f.name, email: f.email, question: f.question }));
  if (state.done) {
    return <p className="pk-note" role="status"><strong>Sorunuz alındı.</strong> Cevaplandığında e-posta ile haber vereceğiz; soru ve cevap, onaylandıktan sonra bu sayfada yayınlanır.</p>;
  }
  return (
    <form className="pk-form pk-qa-form" onSubmit={onSubmit}>
      <h3>Soru sorun</h3>
      <Honeypot />
      <label>Görünecek adınız (isteğe bağlı)<input name="name" maxLength={40} autoComplete="given-name" placeholder="ör. Ayşe K." /></label>
      <label>E-posta (yayınlanmaz, yalnızca cevabı bildirmek için)<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
      <label>Sorunuz<textarea name="question" required minLength={10} maxLength={500} rows={4} /></label>
      <Consent purpose="sorumun cevaplanması ve cevabın bana e-postayla bildirilmesi için" />
      {state.error && <p className="pk-error" role="alert">{state.error}</p>}
      <button disabled={state.busy}>{state.busy ? 'Gönderiliyor…' : 'Soruyu gönder'}</button>
    </form>
  );
}

/** Kurumsal / toplu alım teklif formu. */
export function QuoteRequestForm({ slug }) {
  const [state, onSubmit] = useSubmit('/api/forms/teklif', (f) => ({ slug: slug || '', company: f.company, name: f.name, phone: f.phone, email: f.email, quantity: f.quantity, note: f.note }));
  if (state.done) {
    return <p className="pk-note" role="status"><strong>Talebiniz alındı.</strong> Ekibimiz en kısa sürede sizinle iletişime geçecek.</p>;
  }
  return (
    <form className="pk-form" onSubmit={onSubmit}>
      <Honeypot />
      <label>Firma adı<input name="company" autoComplete="organization" required minLength={2} maxLength={160} /></label>
      <label>Yetkili ad soyad<input name="name" autoComplete="name" required minLength={3} maxLength={120} /></label>
      <label>Telefon<input name="phone" type="tel" autoComplete="tel" inputMode="tel" required placeholder="05XX XXX XX XX" /></label>
      <label>E-posta<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
      <label>Adet<input name="quantity" type="number" inputMode="numeric" required min={1} max={100000} step={1} defaultValue={1} /></label>
      <label>Not (isteğe bağlı)<textarea name="note" maxLength={1000} rows={4} placeholder="Teslim yeri, istenen tarih, fatura bilgisi vb." /></label>
      <Consent purpose="teklif hazırlanması ve benimle iletişime geçilmesi için" />
      {state.error && <p className="pk-error" role="alert">{state.error}</p>}
      <button disabled={state.busy}>{state.busy ? 'Gönderiliyor…' : 'Teklif iste'}</button>
    </form>
  );
}

/** Bildirim iptali: e-posta tarayıcılarının bağlantıyı açması kaydı silmesin diye silme düğmeyle yapılır. */
export function UnsubscribeButton({ token }) {
  const [state, setState] = useState({ busy: false, msg: '', error: '' });
  async function run() {
    setState({ busy: true, msg: '', error: '' });
    const r = await post('/api/forms/iptal', { t: token });
    if (r.ok) setState({ busy: false, msg: r.removed ? 'Bildirim kaydınız silindi.' : 'Kayıt bulunamadı; daha önce silinmiş ya da süresi dolmuş olabilir.', error: '' });
    else setState({ busy: false, msg: '', error: r.error || 'İşlem yapılamadı.' });
  }
  if (state.msg) return <p className="pk-note" role="status">{state.msg}</p>;
  return (
    <>
      {state.error && <p className="pk-error" role="alert">{state.error}</p>}
      <div className="pk-actions">
        <button type="button" className="pk-btn" disabled={state.busy} onClick={run}>{state.busy ? 'Siliniyor…' : 'Bildirim kaydımı sil'}</button>
      </div>
    </>
  );
}
