'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import SafeImg from './SafeImg.js';

// Ürün galerisi: büyük fotoğraf + küçük resim şeridi, oklar, mobilde kaydırma, "1 / 5" sayacı.
// Büyük fotoğrafa tıklayınca tam ekran görüntüleyici (yerel <dialog>) açılır: masaüstünde tıklayarak, mobilde iki parmakla
// ya da çift dokunarak yakınlaştırma; ←/→ ile gezinme, Esc ile kapatma, odak görüntüleyicide kalır.
// Sunucu çıktısında ilk fotoğraf ve tüm küçük resimler bulunur (arama motorları fotoğrafları görür). Harici kütüphane yok.

const MAIN_WIDTHS = [400, 800, 1200];
const MAIN_SIZES = '(max-width: 900px) calc(100vw - 58px), 640px';
const SWIPE_PX = 40;
const ZOOM = 2.5;
const MAX_ZOOM = 4;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const isTyping = (el) => el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);

function Arrow({ dir }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={dir < 0 ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} />
    </svg>
  );
}

export default function Gallery({ images, name }) {
  const list = [...new Set((images || []).filter(Boolean))];
  const n = list.length;
  const [idx, setIdx] = useState(0);
  const [open, setOpen] = useState(false);
  const swipe = useRef(null);
  const swiped = useRef(0); // son kaydırmanın zamanı: hemen ardından gelen tıklama yok sayılır
  const opener = useRef(null);
  const thumbs = useRef(null);
  const go = useCallback((d) => setIdx((i) => (i + d + n) % n), [n]);
  const alt = (i) => (n > 1 ? `${name} – fotoğraf ${i + 1} / ${n}` : name);

  // Seçili küçük resim şeritte görünür tutulur (sayfa kaydırılmadan).
  useEffect(() => {
    const strip = thumbs.current;
    const el = strip?.children[idx];
    if (!strip || !el) return;
    const left = el.offsetLeft - strip.offsetLeft;
    if (left < strip.scrollLeft || left + el.offsetWidth > strip.scrollLeft + strip.clientWidth) strip.scrollTo({ left: left - 8, behavior: 'smooth' });
  }, [idx]);

  if (!n) return <div className="pk-gallery pk-gal-empty"><SafeImg src="" alt={name} width="800" height="600" /></div>;

  const onKeyDown = (e) => {
    if (open || n < 2 || isTyping(e.target)) return;
    if (e.key === 'ArrowLeft') (e.preventDefault(), go(-1));
    else if (e.key === 'ArrowRight') (e.preventDefault(), go(1));
  };
  // Dokunmatik kaydırma: yatay hareket SWIPE_PX'i geçerse önceki / sonraki fotoğraf; ardından gelen tıklama yok sayılır.
  const onPointerDown = (e) => {
    if (e.pointerType === 'mouse' || n < 2) return;
    swipe.current = { x: e.clientX, y: e.clientY };
  };
  const onPointerUp = (e) => {
    const s = swipe.current;
    swipe.current = null;
    if (!s) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 1.2) {
      swiped.current = Date.now();
      go(dx < 0 ? 1 : -1);
    }
  };
  const openViewer = (e) => {
    if (Date.now() - swiped.current < 400) return;
    opener.current = e.currentTarget;
    setOpen(true);
  };

  return (
    <div className="pk-gallery" role="region" aria-roledescription="fotoğraf galerisi" aria-label={`${name} fotoğrafları`} onKeyDown={onKeyDown}>
      <div className="pk-gal-stage" onPointerDown={onPointerDown} onPointerUp={onPointerUp} onPointerCancel={() => (swipe.current = null)}>
        <button type="button" className="pk-gal-open" onClick={openViewer} aria-label={`Fotoğrafı tam ekran aç: ${alt(idx)}`}>
          <SafeImg
            key={list[idx]}
            src={list[idx]}
            alt={alt(idx)}
            widths={MAIN_WIDTHS}
            sizes={MAIN_SIZES}
            width="800"
            height="600"
            loading="eager"
            fetchPriority={idx === 0 ? 'high' : undefined}
            decoding={idx === 0 ? undefined : 'async'}
            draggable="false"
          />
        </button>
        {n > 1 && (
          <>
            <button type="button" className="pk-gal-arrow pk-gal-prev" onClick={() => go(-1)} aria-label="Önceki fotoğraf"><Arrow dir={-1} /></button>
            <button type="button" className="pk-gal-arrow pk-gal-next" onClick={() => go(1)} aria-label="Sonraki fotoğraf"><Arrow dir={1} /></button>
            <p className="pk-gal-count" aria-live="polite" aria-atomic="true"><span className="pk-sr">Fotoğraf </span>{idx + 1} / {n}</p>
          </>
        )}
      </div>
      {n > 1 && (
        <ul className="pk-gal-thumbs" ref={thumbs} aria-label="Fotoğraflar">
          {list.map((src, i) => (
            <li key={src}>
              <button type="button" className={`pk-gal-thumb ${i === idx ? 'is-on' : ''}`} aria-current={i === idx ? 'true' : undefined} aria-label={`Fotoğraf ${i + 1} / ${n}`} onClick={() => setIdx(i)}>
                <SafeImg src={src} alt="" widths={[240]} sizes="76px" width="76" height="57" loading="lazy" decoding="async" draggable="false" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && <Lightbox list={list} idx={idx} go={go} alt={alt} name={name} returnTo={opener.current} onClose={() => setOpen(false)} />}
    </div>
  );
}

function Lightbox({ list, idx, go, alt, name, returnTo, onClose }) {
  const n = list.length;
  const dlg = useRef(null);
  const frame = useRef(null);
  const [z, setZ] = useState({ s: 1, ox: 50, oy: 50 });
  const zr = useRef(z);
  zr.current = z;
  const pointers = useRef(new Map());
  const gesture = useRef(null);
  const lastTap = useRef(0);
  const lastType = useRef('mouse');

  // Açılış: yerel modal (arka plan etkisiz, Esc), sayfa kaydırması kilitli; kapanınca odak açan düğmeye döner.
  useEffect(() => {
    const d = dlg.current;
    if (d?.showModal && !d.open) d.showModal();
    else d?.setAttribute('open', '');
    document.documentElement.classList.add('pk-noscroll');
    d?.querySelector('.pk-lb-close')?.focus();
    return () => {
      document.documentElement.classList.remove('pk-noscroll');
      if (returnTo?.isConnected) returnTo.focus();
    };
  }, [returnTo]);
  useEffect(() => setZ({ s: 1, ox: 50, oy: 50 }), [idx]);

  const close = () => {
    if (dlg.current?.open && dlg.current.close) dlg.current.close();
    onClose();
  };
  const pctAt = (x, y) => {
    const el = frame.current;
    if (!el) return { ox: 50, oy: 50 };
    const r = el.getBoundingClientRect();
    return { ox: clamp(((x - r.left) / r.width) * 100, 0, 100), oy: clamp(((y - r.top) / r.height) * 100, 0, 100) };
  };
  const toggleZoom = (x, y) => setZ((cur) => (cur.s > 1 ? { s: 1, ox: 50, oy: 50 } : { s: ZOOM, ...(x == null ? { ox: 50, oy: 50 } : pctAt(x, y)) }));

  const onKeyDown = (e) => {
    // Görüntüleyici galerinin içinde: tuşlar galeriye kabarcıklanıp ikinci kez işlenmesin.
    if (['Escape', 'ArrowLeft', 'ArrowRight'].includes(e.key)) e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'ArrowLeft' && n > 1) {
      e.preventDefault();
      go(-1);
    } else if (e.key === 'ArrowRight' && n > 1) {
      e.preventDefault();
      go(1);
    } else if (e.key === 'Tab') {
      // Odak tuzağı: Tab / Shift+Tab görüntüleyicinin düğmeleri arasında döner.
      const f = [...dlg.current.querySelectorAll('button:not([disabled])')];
      if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      const next = e.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : i === f.length - 1 ? 0 : i + 1;
      e.preventDefault();
      f[next].focus();
    }
  };

  // Hareketler: iki parmak = yakınlaştırma; yakınken tek parmak / fare = kaydırma; normalde yatay kaydırma = gezinme.
  const onPointerDown = (e) => {
    lastType.current = e.pointerType;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const pts = [...pointers.current.values()];
    const cur = zr.current;
    if (pts.length === 2) {
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      gesture.current = { type: 'pinch', d: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1, s: cur.s, origin: cur.s > 1 ? { ox: cur.ox, oy: cur.oy } : pctAt(mid.x, mid.y) };
    } else if (pts.length === 1) {
      gesture.current = { type: cur.s > 1 ? 'pan' : 'swipe', x: e.clientX, y: e.clientY, ox: cur.ox, oy: cur.oy };
    }
  };
  const onPointerMove = (e) => {
    if (!pointers.current.has(e.pointerId)) {
      // Masaüstü: yakınken fare imleci fotoğrafta gezdirilir.
      if (e.pointerType === 'mouse' && zr.current.s > 1) setZ((cur) => ({ ...cur, ...pctAt(e.clientX, e.clientY) }));
      return;
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (!g) return;
    const pts = [...pointers.current.values()];
    if (g.type === 'pinch' && pts.length === 2) {
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const s = clamp((g.s * d) / g.d, 1, MAX_ZOOM);
      setZ({ s, ...(s > 1 ? g.origin : { ox: 50, oy: 50 }) });
    } else if (g.type === 'pan' && frame.current) {
      const s = zr.current.s;
      if (e.pointerType === 'mouse') return setZ((cur) => ({ ...cur, ...pctAt(e.clientX, e.clientY) }));
      // transform-origin kaydırması: içerik dx kadar kaysın diye köken -dx/(s-1) kadar taşınır.
      const w = frame.current.offsetWidth || 1;
      const h = frame.current.offsetHeight || 1;
      setZ({ s, ox: clamp(g.ox - ((e.clientX - g.x) / (w * (s - 1))) * 100, 0, 100), oy: clamp(g.oy - ((e.clientY - g.y) / (h * (s - 1))) * 100, 0, 100) });
    }
  };
  const onPointerUp = (e) => {
    const start = pointers.current.get(e.pointerId);
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (pointers.current.size === 0) gesture.current = null;
    else if (g?.type === 'pinch') {
      // Bir parmak kalktı: kalan parmakla kaydırmaya geçilir.
      const [p] = [...pointers.current.values()];
      gesture.current = { type: zr.current.s > 1 ? 'pan' : 'none', x: p.x, y: p.y, ox: zr.current.ox, oy: zr.current.oy };
      return;
    }
    if (!g || !start || e.pointerType === 'mouse') return;
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    if (g.type === 'swipe' && Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 1.2) {
      if (n > 1) go(dx < 0 ? 1 : -1);
      lastTap.current = 0;
      return;
    }
    // Çift dokunma: yakınlaştır / uzaklaştır.
    if (Math.abs(dx) < 10 && Math.abs(dy) < 10 && g.type !== 'pinch') {
      const now = Date.now();
      if (now - lastTap.current < 300) {
        lastTap.current = 0;
        toggleZoom(e.clientX, e.clientY);
      } else lastTap.current = now;
    }
  };
  const onPointerCancel = (e) => {
    pointers.current.delete(e.pointerId);
    if (!pointers.current.size) gesture.current = null;
  };
  // Masaüstü: tıklama yakınlaştırır / uzaklaştırır (dokunmatikte çift dokunma kullanılır).
  const onFrameClick = (e) => {
    if (lastType.current === 'mouse') toggleZoom(e.clientX, e.clientY);
  };

  const zoomed = z.s > 1;
  return (
    <dialog
      ref={dlg}
      className="pk-lb"
      aria-label={`${name}: fotoğraf görüntüleyici`}
      onKeyDown={onKeyDown}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="pk-lb-bar">
        <p className="pk-lb-count" aria-live="polite" aria-atomic="true">{n > 1 ? `${idx + 1} / ${n}` : ''}</p>
        <button type="button" className="pk-lb-btn" onClick={() => toggleZoom()} aria-pressed={zoomed}>{zoomed ? 'Uzaklaştır' : 'Yakınlaştır'}</button>
        <button type="button" className="pk-lb-btn pk-lb-close" onClick={close} aria-label="Görüntüleyiciyi kapat">×</button>
      </div>
      <div
        className={`pk-lb-frame ${zoomed ? 'is-zoomed' : ''}`}
        ref={frame}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onClick={onFrameClick}
      >
        <SafeImg
          key={list[idx]}
          src={list[idx]}
          alt={alt(idx)}
          widths={[800, 1200]}
          sizes="100vw"
          decoding="async"
          draggable="false"
          style={{ transform: `scale(${z.s})`, transformOrigin: `${z.ox}% ${z.oy}%` }}
        />
      </div>
      {n > 1 && (
        <>
          <button type="button" className="pk-lb-arrow pk-lb-prev" onClick={() => go(-1)} aria-label="Önceki fotoğraf"><Arrow dir={-1} /></button>
          <button type="button" className="pk-lb-arrow pk-lb-next" onClick={() => go(1)} aria-label="Sonraki fotoğraf"><Arrow dir={1} /></button>
        </>
      )}
      <p className="pk-sr">Kapatmak için Esc, gezinmek için sol ve sağ ok tuşları. Yakınlaştırmak için fotoğrafa tıklayın ya da çift dokunun.</p>
    </dialog>
  );
}
