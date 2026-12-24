'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

// PEKA yapay zekâ asistanının sağ alttaki düğmesi. Asıl panel (components/PekaPanel.js) ayrı pakettir ve yalnız gerektiğinde yüklenir:
// düğmenin üzerine gelince / dokununca / odaklanınca önceden, tıklanınca açılır. Sayfa değiştiğinde panel açıksa (geniş ekranda)
// tarayıcı boşta kaldığında yeniden yüklenip açılır. Konuşma belirteci localStorage'da (pk_peka_cid), açık durumu sessionStorage'da.
const OPEN_KEY = 'pk_peka_open';
let loader = null;
const loadPanel = () => (loader ||= import('./PekaPanel.js').then((m) => m.default));

export default function PekaLauncher({ cfg }) {
  const [Panel, setPanel] = useState(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const fab = useRef(null);

  const show = useCallback(async () => {
    setBusy(true);
    try {
      const P = await loadPanel();
      setPanel(() => P);
      setOpen(true);
      try {
        sessionStorage.setItem(OPEN_KEY, '1');
      } catch {
        /* gizli sekme */
      }
    } catch {
      loader = null;
    } finally {
      setBusy(false);
    }
  }, []);

  const hide = useCallback(() => {
    setOpen(false);
    try {
      sessionStorage.removeItem(OPEN_KEY);
    } catch {
      /* gizli sekme */
    }
    setTimeout(() => fab.current?.focus(), 0);
  }, []);

  useEffect(() => {
    let wasOpen = false;
    try {
      wasOpen = sessionStorage.getItem(OPEN_KEY) === '1';
    } catch {
      /* gizli sekme */
    }
    // Dar ekranda panel tüm ekranı kaplar; yeni sayfayı (ör. tıklanan ürün) örtmesin diye yeniden açılmaz.
    if (!wasOpen || !window.matchMedia('(min-width: 768px)').matches) return;
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1200));
    const id = idle(() => show());
    return () => (window.cancelIdleCallback ? window.cancelIdleCallback(id) : clearTimeout(id));
  }, [show]);

  const [admin, setAdmin] = useState(false);
  useEffect(() => setAdmin(window.location.pathname.startsWith('/admin')), []);
  if (admin) return null;
  return (
    <>
      {!open && (
        <button
          ref={fab}
          type="button"
          className="pk-peka-fab"
          aria-haspopup="dialog"
          aria-label="PEKA yapay zekâ asistanını aç"
          onPointerEnter={loadPanel}
          onFocus={loadPanel}
          onTouchStart={loadPanel}
          onClick={show}
          disabled={busy}
        >
          <span className="pk-peka-fab-ico" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" d="M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10l-5 4v-4H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" /><circle cx="8" cy="10" r="1.4" fill="#14181A" /><circle cx="12" cy="10" r="1.4" fill="#14181A" /><circle cx="16" cy="10" r="1.4" fill="#14181A" /></svg>
          </span>
          <span className="pk-peka-fab-txt">PEKA</span>
          <span className="pk-peka-fab-sub">Asistan</span>
        </button>
      )}
      {open && Panel && <Panel cfg={cfg} onClose={hide} />}
    </>
  );
}
