'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FavCount } from './Favorites.js';

/**
 * Mobil kategori menüsü (≤ 760 px; masaüstünde CSS ile gizlidir, orada DeptMenu kullanılır).
 * Temel: <details>/<summary>. JavaScript yoksa "☰ Kategoriler" başlığın altında açılan bir liste olarak çalışır
 * (bölümler de iç içe <details> akordeondur); tüm bağlantılar sunucuda HTML'e yazılır.
 * JavaScript varsa soldan kayan tam boy çekmeceye dönüşür: role=dialog, odak içeri alınır ve içeride tutulur,
 * Esc / arka plan / kapat düğmesi / bağlantı kapatır, odak düğmeye döner, sayfa kaydırması kilitlenir.
 */
export default function MobileMenu({ depts, guides = false }) {
  const [open, setOpen] = useState(false);
  const [js, setJs] = useState(false);
  const box = useRef(null);
  const panel = useRef(null);
  const btn = useRef(null);
  const closeBtn = useRef(null);
  const returnFocus = useRef(false);

  // Hydrate'ten önce dokunulduysa <details> tarayıcının kendisiyle açılmıştır: DOM durumunu state'e eşitle.
  useEffect(() => {
    setJs(true);
    if (box.current?.open) setOpen(true);
  }, []);

  const close = useCallback((focusBack = true) => {
    returnFocus.current = focusBack;
    if (box.current) box.current.open = false;
    setOpen(false);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (!open) {
      root.classList.remove('pk-noscroll', 'pk-mnav-open');
      if (returnFocus.current) btn.current?.focus();
      returnFocus.current = false;
      return undefined;
    }
    root.classList.add('pk-noscroll', 'pk-mnav-open');
    closeBtn.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
        return;
      }
      if (e.key !== 'Tab' || !panel.current) return;
      // Odak çekmecenin içinde döner (yalnız görünen öğeler: kapalı bölümlerin bağlantıları atlanır).
      const items = [...panel.current.querySelectorAll('a[href],button,summary')].filter((el) => {
        // Kapalı bir bölümün içindeki öğeler (kendi başlığı hariç) atlanır: tarayıcı onlara odaklanamaz.
        const dept = el.closest('details:not([open])');
        if (dept && dept !== box.current && el.parentElement !== dept) return false;
        return el.getClientRects().length > 0;
      });
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (!panel.current.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    // Masaüstü genişliğine geçilirse çekmece kapanır (orada gizlidir).
    const mq = window.matchMedia?.('(min-width: 761px)');
    const onMq = (e) => e.matches && close(false);
    document.addEventListener('keydown', onKey);
    mq?.addEventListener?.('change', onMq);
    return () => {
      document.removeEventListener('keydown', onKey);
      mq?.removeEventListener?.('change', onMq);
    };
  }, [open, close]);

  // Sayfa geri/ileri önbellekten açılırsa (bfcache) çekmece kapalı başlar.
  useEffect(() => {
    const onShow = (e) => e.persisted && close(false);
    window.addEventListener('pageshow', onShow);
    return () => {
      window.removeEventListener('pageshow', onShow);
      document.documentElement.classList.remove('pk-noscroll', 'pk-mnav-open');
    };
  }, [close]);

  return (
    <details
      ref={box}
      className={`pk-mnav${js ? ' is-js' : ''}`}
      open={open}
      // Tarayıcının kendisi açarsa (ör. sayfada bul) durum eşitlenir.
      onToggle={(e) => e.currentTarget.open !== open && setOpen(e.currentTarget.open)}
    >
      <summary
        ref={btn}
        className="pk-mnav-btn"
        aria-controls="pk-mnav-panel"
        onClick={(e) => {
          e.preventDefault();
          if (open) close();
          else setOpen(true);
        }}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20"><path d="M3 6h18M3 12h18M3 18h18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" fill="none" /></svg>
        <span>Kategoriler</span>
      </summary>
      {js && <div className="pk-mnav-backdrop" aria-hidden="true" onClick={() => close()} />}
      <div
        ref={panel}
        id="pk-mnav-panel"
        className="pk-mnav-panel"
        role={js ? 'dialog' : undefined}
        aria-modal={js ? 'true' : undefined}
        aria-labelledby="pk-mnav-title"
        onClick={(e) => e.target.closest?.('a[href]') && close(false)}
      >
        <div className="pk-mnav-head">
          <p id="pk-mnav-title" className="pk-mnav-title">Kategoriler</p>
          {js && (
            <button ref={closeBtn} type="button" className="pk-mnav-close" aria-label="Kategorileri kapat" onClick={() => close()}>
              <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" fill="none" /></svg>
            </button>
          )}
        </div>
        <div className="pk-mnav-body">
          <a className="pk-mnav-all" href="/">Tüm ürünler</a>
          {depts.map((d) => {
            const total = d.items.reduce((s, c) => s + (Number(c.n) || 0), 0);
            return (
              <details key={d.key} className="pk-mnav-dept" name="pk-mnav-dept">
                <summary>
                  <span>{d.name}</span>
                  {total > 0 && <small>{total}<span className="pk-sr"> ürün</span></small>}
                </summary>
                <ul>
                  {d.items.map((c) => (
                    <li key={c.slug}>
                      <a href={`/kategori/${c.slug}`}>
                        <span>{c.name}</span>
                        {c.n ? <small>{c.n}<span className="pk-sr"> ürün</span></small> : null}
                      </a>
                    </li>
                  ))}
                </ul>
              </details>
            );
          })}
          <ul className="pk-mnav-extra" aria-label={guides ? 'Rehberler, hesaplama araçları, hesap ve sipariş' : 'Hesaplama araçları, hesap ve sipariş'}>
            {guides && <li><a href="/rehber">Rehberler</a></li>}
            <li><a href="/araclar">Hesaplama araçları</a></li>
            <li><a href="/siparis-takip">Sipariş takibi</a></li>
            <li><a href="/favoriler"><span>Favoriler</span><FavCount /></a></li>
            <li><a href="/hesap">Hesabım</a></li>
          </ul>
        </div>
      </div>
    </details>
  );
}
