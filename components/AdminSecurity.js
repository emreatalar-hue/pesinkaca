'use client';
import { useState } from 'react';

async function post(url, data) {
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data || {}) });
    return await res.json();
  } catch {
    return { ok: false, error: 'Sunucuya ulaşılamadı.' };
  }
}

/** Açık yönetici oturumlarından bu cihaz dışındakileri kapatır. */
export function CloseOtherSessions({ count }) {
  const [msg, setMsg] = useState('');
  if (count < 1) return <p>Başka açık oturum yok.</p>;
  return (
    <div>
      <button type="button" className="pk-btn is-ghost" onClick={async () => {
        if (!window.confirm('Bu cihaz dışındaki tüm yönetici oturumları kapatılsın mı?')) return;
        const r = await post('/api/admin/sessions-close-others');
        if (r.ok) window.location.reload();
        else setMsg(r.error || 'Yapılamadı.');
      }}>Diğer oturumları kapat ({count})</button>
      {msg && <p className="pk-error" role="alert">{msg}</p>}
    </div>
  );
}

/** Yönetici parolası değişikliği: eski parola (+ iki adım açıksa doğrulama kodu). */
export function AdminPasswordForm({ needCode = true }) {
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  return (
    <form className="pk-form pk-narrow" onSubmit={async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const f = new FormData(form);
      if (f.get('next') !== f.get('again')) return setMsg({ ok: false, text: 'Yeni parolalar aynı değil.' });
      setBusy(true);
      const r = await post('/api/admin/password-change', { current: f.get('current'), next: f.get('next'), code: f.get('code') || '' });
      setBusy(false);
      if (r.ok) form.reset();
      setMsg({ ok: r.ok, text: r.ok ? 'Parola değişti. Diğer cihazlardaki oturumlar kapatıldı.' : r.error || 'Değiştirilemedi.' });
    }}>
      <label>Şu anki parola<input name="current" type="password" autoComplete="current-password" required /></label>
      <label>Yeni parola<input name="next" type="password" autoComplete="new-password" minLength={14} required /></label>
      <label>Yeni parola (tekrar)<input name="again" type="password" autoComplete="new-password" minLength={14} required /></label>
      {needCode && <label>Doğrulama uygulamasındaki kod<input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={12} required /></label>}
      <button disabled={busy}>Parolayı değiştir</button>
      {msg && <p className={msg.ok ? 'pk-note' : 'pk-error'} role="status">{msg.text}</p>}
    </form>
  );
}
