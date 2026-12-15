'use client';
import { useState } from 'react';
import LoginForm from './LoginForm.js';

async function post(url, data) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data || {}) });
  return res.json().catch(() => ({ ok: false, error: 'Sunucuya ulaşılamadı.' }));
}

export function RegisterForm() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const f = new FormData(e.currentTarget);
    const r = await post('/api/auth/register', { name: f.get('name'), email: f.get('email'), password: f.get('password') });
    setBusy(false);
    if (r.ok) window.location.href = '/hesap';
    else setError(r.error);
  }
  return (
    <form className="pk-form" onSubmit={submit}>
      {error && <p className="pk-error" role="alert">{error}</p>}
      <label>Ad soyad<input name="name" autoComplete="name" required minLength={2} maxLength={120} /></label>
      <label>E-posta<input name="email" type="email" autoComplete="email" required /></label>
      <label>Parola (en az 10 karakter)<input name="password" type="password" autoComplete="new-password" required minLength={10} /></label>
      <button disabled={busy}>Hesap oluştur</button>
    </form>
  );
}

export function LogoutButton({ kind = 'customer' }) {
  return (
    <button
      type="button"
      className="pk-link"
      onClick={async () => {
        await post(kind === 'admin' ? '/api/admin/logout' : '/api/auth/logout');
        window.location.href = kind === 'admin' ? '/admin/giris' : '/';
      }}
    >
      Çıkış yap
    </button>
  );
}

/** Müşteri hesabında iki adımlı doğrulamayı açma / kapama. */
export function TwoFactorSettings({ enabled }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  if (!enabled) {
    return open ? (
      <LoginForm kind="customer" initialStep="enroll" />
    ) : (
      <div>
        <p>İki adımlı doğrulama kapalı. Açtığınızda girişte parolanıza ek olarak telefonunuzdaki uygulamanın ürettiği kod da istenir.</p>
        <button type="button" className="pk-btn" onClick={() => setOpen(true)}>İki adımlı doğrulamayı aç</button>
      </div>
    );
  }
  async function disable(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const r = await post('/api/auth/2fa-disable', { password: f.get('password'), code: f.get('code') });
    if (r.ok) window.location.reload();
    else setError(r.error);
  }
  return (
    <div>
      <p><strong>İki adımlı doğrulama açık.</strong></p>
      {open ? (
        <form className="pk-form" onSubmit={disable}>
          {error && <p className="pk-error" role="alert">{error}</p>}
          <label>Parolanız<input name="password" type="password" autoComplete="current-password" required /></label>
          <label>Doğrulama kodu<input name="code" inputMode="numeric" autoComplete="one-time-code" required /></label>
          <button>Kapat</button>
        </form>
      ) : (
        <button type="button" className="pk-link" onClick={() => setOpen(true)}>Kapatmak istiyorum</button>
      )}
    </div>
  );
}

/** Yönetici paneli: IP izin listesi. */
export function AdminIpRules({ rules, myIp, envRules }) {
  const [msg, setMsg] = useState('');
  async function run(action, data) {
    setMsg('Çalışıyor…');
    const r = await post('/api/admin/' + action, data);
    if (r.ok) return window.location.reload();
    setMsg(r.error);
  }
  return (
    <div>
      {msg && <p className="pk-error" role="status">{msg}</p>}
      <p>Şu an bağlandığınız adres: <code>{myIp || 'bilinmiyor'}</code>. Liste boşsa panele her adresten (parola ve iki adımlı doğrulamayla) girilebilir.</p>
      {envRules.length > 0 && <p>Sunucu ayarından gelen kurallar (buradan silinemez): <code>{envRules.join(', ')}</code></p>}
      <ul>
        {rules.map((r) => (
          <li key={r.id}><code>{r.rule}</code> {r.note} <button type="button" className="pk-link" onClick={() => run('ip-remove', { id: r.id })}>Sil<span className="pk-sr"> ({r.rule})</span></button></li>
        ))}
      </ul>
      <form className="pk-form pk-inline" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); run('ip-add', { rule: f.get('rule'), note: f.get('note') }); }}>
        <label>IP ya da aralık<input name="rule" placeholder="203.0.113.5 ya da 203.0.113.0/24" required /></label>
        <label>Not<input name="note" placeholder="Ofis" maxLength={120} /></label>
        <button>Ekle</button>
      </form>
    </div>
  );
}

/** Yönetici paneli: elle eşitleme isteği. */
export function AdminSyncButton() {
  const [msg, setMsg] = useState('');
  async function run() {
    setMsg('Çalışıyor…');
    const r = await post('/api/admin/sync');
    setMsg(r.ok ? 'Eşitleme isteği alındı; bir dakika içinde başlar ve birkaç dakika sürer. Sonucu bu sayfayı yenileyerek görürsünüz.' : r.error);
  }
  return (
    <div>
      <button type="button" className="pk-btn" onClick={run}>Şimdi eşitle</button>
      {msg && <p className="pk-note" role="status">{msg}</p>}
    </div>
  );
}
