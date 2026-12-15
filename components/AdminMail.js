'use client';
import { useState } from 'react';

/** Deneme e-postası formu. */
export default function AdminMailTest({ ready }) {
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  return (
    <form className="pk-form pk-inline" onSubmit={async (e) => {
      e.preventDefault();
      const to = new FormData(e.currentTarget).get('to');
      setBusy(true);
      setMsg(null);
      try {
        const r = await (await fetch('/api/admin/mail-test', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ to }) })).json();
        setMsg({ ok: r.ok, text: r.ok ? 'Gönderildi. Gelen kutusunu (ve spam klasörünü) kontrol edin.' : r.error || 'Gönderilemedi.' });
      } catch {
        setMsg({ ok: false, text: 'Sunucuya ulaşılamadı.' });
      }
      setBusy(false);
    }}>
      <label>Alıcı adresi<input name="to" type="email" required maxLength={254} placeholder="adiniz@ornek.com" /></label>
      <button disabled={busy || !ready}>Deneme e-postası gönder</button>
      {!ready && <p className="pk-meta">SMTP ayarları tamamlanınca açılır.</p>}
      {msg && <p className={msg.ok ? 'pk-note' : 'pk-error'} role="status">{msg.text}</p>}
    </form>
  );
}
