'use client';
import { useEffect, useState } from 'react';

async function post(url, data) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data || {}) });
  const json = await res.json().catch(() => ({ ok: false, error: 'Sunucuya ulaşılamadı.' }));
  return json;
}

/**
 * Giriş formu. Adımlar: parola → (açıksa) 6 haneli kod → tamam.
 * Yöneticide iki adımlı doğrulama kurulmamışsa giriş, kurulum adımına yönlendirir.
 */
export default function LoginForm({ kind = 'customer', initialStep = 'login' }) {
  const api = kind === 'admin' ? '/api/admin/' : '/api/auth/';
  const home = kind === 'admin' ? '/admin' : '/hesap';
  const [step, setStep] = useState(initialStep);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [setup, setSetup] = useState(null);
  const [codes, setCodes] = useState(null);

  useEffect(() => {
    if (step === 'enroll' && !setup) {
      post(api + '2fa-setup').then((r) => (r.ok ? setSetup(r) : setError(r.error)));
    }
  }, [step, setup, api]);

  async function submit(e, action, fields) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const form = new FormData(e.currentTarget);
    const r = await post(api + action, Object.fromEntries(fields.map((f) => [f, form.get(f)])));
    setBusy(false);
    if (!r.ok) return setError(r.error || 'İşlem yapılamadı.');
    if (r.backupCodes) {
      setCodes(r.backupCodes);
      return setStep('codes');
    }
    if (r.next === 'ok') window.location.href = home;
    else setStep(r.next);
  }

  return (
    <div className="pk-form">
      {error && <p className="pk-error" role="alert">{error}</p>}

      {step === 'login' && (
        <form onSubmit={(e) => submit(e, 'login', ['login', 'password'])}>
          <label>{kind === 'admin' ? 'Kullanıcı adı' : 'E-posta'}
            <input name="login" type={kind === 'admin' ? 'text' : 'email'} autoComplete="username" required />
          </label>
          <label>Parola
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
          <button disabled={busy}>Giriş yap</button>
        </form>
      )}

      {step === '2fa' && (
        <form onSubmit={(e) => submit(e, '2fa', ['code'])}>
          <label>Doğrulama kodu
            <input name="code" inputMode="numeric" autoComplete="one-time-code" placeholder="6 haneli kod ya da yedek kod" required autoFocus />
          </label>
          <button disabled={busy}>Doğrula</button>
        </form>
      )}

      {step === 'enroll' && (
        <form onSubmit={(e) => submit(e, '2fa-enable', ['code'])}>
          <p>Devam etmek için iki adımlı doğrulamayı kurun. Telefonunuzdaki doğrulama uygulamasıyla (Google Authenticator, Microsoft Authenticator vb.) kare kodu okutun.</p>
          {setup ? (
            <>
              <img src={setup.qr} alt="İki adımlı doğrulama kare kodu" width="220" height="220" />
              <p>Kare kodu okutamıyorsanız bu anahtarı elle girin: <code>{setup.secret}</code></p>
            </>
          ) : (
            <p>Kare kod hazırlanıyor…</p>
          )}
          <label>Uygulamadaki 6 haneli kod
            <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" required />
          </label>
          <button disabled={busy || !setup}>Kurulumu tamamla</button>
        </form>
      )}

      {step === 'codes' && codes && (
        <div>
          <p><strong>Yedek kodlarınız.</strong> Telefonunuza ulaşamadığınızda her biri bir kez kullanılabilir. Bu kodlar bir daha gösterilmez; güvenli bir yere kaydedin.</p>
          <pre className="pk-codes">{codes.join('\n')}</pre>
          <a className="pk-btn" href={home}>Kaydettim, devam et</a>
        </div>
      )}
    </div>
  );
}
