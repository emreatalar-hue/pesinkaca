'use client';
import { useEffect, useRef, useState } from 'react';

/**
 * Üst kategori menüsü: ana başlıklar (Tarım ve Bahçe, Ürün İşleme...) ve altında kategoriler.
 * Masaüstünde fareyle üzerine gelince, dokunmatikte tıklayınca açılır; dışarı tıklayınca ya da Esc ile kapanır.
 */
export default function DeptMenu({ depts }) {
  const [open, setOpen] = useState(null);
  const ref = useRef(null);
  const hoverable = useRef(false);

  useEffect(() => {
    hoverable.current = window.matchMedia?.('(hover: hover) and (pointer: fine)').matches ?? false;
    const onDoc = (e) => ref.current && !ref.current.contains(e.target) && setOpen(null);
    const onKey = (e) => e.key === 'Escape' && setOpen(null);
    document.addEventListener('click', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  return (
    <div className="pk-wrap pk-catnav-in" ref={ref} onBlur={(e) => !ref.current?.contains(e.relatedTarget) && setOpen(null)}>
      <a href="/" className="pk-dept-btn">Tüm ürünler</a>
      {depts.map((d) => {
        const isOpen = open === d.key;
        // Çok kategorili başlık (ör. Tekne ve Yat Malzemeleri): panel menü genişliğinde, çok sütunlu ve kaydırılabilir.
        const wide = d.items.length > 12;
        return (
          <div
            key={d.key}
            className={`pk-dept ${isOpen ? 'is-open' : ''} ${wide ? 'is-wide' : ''}`}
            onMouseEnter={() => hoverable.current && setOpen(d.key)}
            onMouseLeave={() => hoverable.current && setOpen((k) => (k === d.key ? null : k))}
          >
            <button type="button" className="pk-dept-btn" aria-expanded={isOpen} aria-controls={`pk-dept-${d.key}`} onClick={(e) => setOpen(hoverable.current && e.detail > 0 ? d.key : isOpen ? null : d.key)}>
              {d.name} <span aria-hidden="true">▾</span>
            </button>
            <div id={`pk-dept-${d.key}`} className={`pk-dept-panel ${wide ? 'is-wide' : ''}`} hidden={!isOpen}>
              {d.items.map((c) => (
                <a key={c.slug} href={`/kategori/${c.slug}`}>
                  {c.name} {c.n ? <small>{c.n}</small> : null}
                </a>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
