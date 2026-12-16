'use client';
// "Şifremi unuttum", parola yenileme ve sipariş takibi formları (sunucu uçları: /api/auth/forgot, /api/auth/reset, /api/shop/track).
import { useState } from 'react';

async function post(url, data) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data || {}) });
  return res.json().catch(() => ({ ok: false, error: 'Sunucuya ulaşılamadı.' }));
}

export function ForgotForm() {
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const f = new FormData(e.currentTarget);
    const r = await post('/api/auth/forgot', { email: f.get('email') });
    setBusy(false);
    if (r.ok) setDone(r.message);
    else setError(r.error || 'İşlem yapılamadı.');
  }
  if (done) return <p className="pk-ok" role="status">{done}</p>;
  return (
    <form className="pk-form" onSubmit={submit}>
      {error && <p className="pk-error" role="alert">{error}</p>}
      <label>E-posta<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
      <button disabled={busy}>Yenileme bağlantısı gönder</button>
    </form>
  );
}

export function ResetForm({ token }) {
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setError('');
    const f = new FormData(e.currentTarget);
    if (f.get('password') !== f.get('again')) return setError('Parolalar aynı değil.');
    setBusy(true);
    const r = await post('/api/auth/reset', { token, password: f.get('password') });
    setBusy(false);
    if (r.ok) setDone(true);
    else setError(r.error || 'İşlem yapılamadı.');
  }
  if (done) {
    return (
      <p className="pk-ok" role="status">
        Parolanız yenilendi. Güvenliğiniz için tüm cihazlardaki oturumlar kapatıldı. <a href="/giris">Yeni parolanızla giriş yapın</a>.
      </p>
    );
  }
  return (
    <form className="pk-form" onSubmit={submit}>
      {error && <p className="pk-error" role="alert">{error}</p>}
      <label>Yeni parola (en az 10 karakter)<input name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={200} /></label>
      <label>Yeni parola (tekrar)<input name="again" type="password" autoComplete="new-password" required minLength={10} maxLength={200} /></label>
      <button disabled={busy}>Parolayı yenile</button>
    </form>
  );
}

export function TrackForm() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const f = new FormData(e.currentTarget);
    const r = await post('/api/shop/track', { orderNo: f.get('orderNo'), email: f.get('email') });
    if (r.ok && typeof r.next === 'string' && r.next.startsWith('/')) {
      window.location.href = r.next;
      return;
    }
    setBusy(false);
    setError(r.error || 'İşlem yapılamadı.');
  }
  return (
    <form className="pk-form" onSubmit={submit}>
      {error && <p className="pk-error" role="alert">{error}</p>}
      <label>Sipariş numarası
        <input name="orderNo" required maxLength={20} placeholder="PK-261216-01234" autoComplete="off" autoCapitalize="characters" spellCheck={false} pattern="\s*[Pp][Kk]-?\d{6}-?\d{5}\s*" title="Sipariş numarası PK-YYAAGG-NNNNN biçimindedir." />
      </label>
      <label>Siparişte kullandığınız e-posta
        <input name="email" type="email" autoComplete="email" required maxLength={254} />
      </label>
      <button disabled={busy}>Siparişimi göster</button>
    </form>
  );
}
