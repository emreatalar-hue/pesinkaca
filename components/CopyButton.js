'use client';
import { useState } from 'react';

// Panoya kopyalama düğmesi. Sonuç ekran okuyuculara aria-live ile duyurulur; pano izni yoksa eski yöntem denenir,
// o da olmazsa kullanıcıya metni elle seçmesi söylenir.
export function CopyButton({ text, label, done: doneLabel = 'Kopyalandı' }) {
  const [state, setState] = useState(''); // '' | 'ok' | 'fail'
  async function copy() {
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      try {
        const t = document.createElement('textarea');
        t.value = text;
        t.setAttribute('readonly', '');
        t.style.position = 'fixed';
        t.style.opacity = '0';
        document.body.appendChild(t);
        t.select();
        ok = document.execCommand('copy');
        t.remove();
      } catch {
        ok = false;
      }
    }
    setState(ok ? 'ok' : 'fail');
    setTimeout(() => setState(''), 2500);
  }
  return (
    <>
      <button type="button" className={`pk-copy${state === 'ok' ? ' is-done' : ''}`} onClick={copy}>
        {state === 'ok' ? doneLabel : label}
      </button>
      <span className="pk-sr" role="status" aria-live="polite">
        {state === 'ok' ? `${doneLabel}: ${text}` : state === 'fail' ? 'Kopyalanamadı; metni elle seçip kopyalayın.' : ''}
      </span>
    </>
  );
}
