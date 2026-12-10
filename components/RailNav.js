'use client';
import { useEffect, useState } from 'react';

/** Vitrin kaydırma düğmeleri (‹ ›): yalnızca fareyle kullanılan geniş ekranlarda görünür; liste dokunarak, tekerlekle ya da Tab ile de kayar. */
export default function RailNav({ target, title }) {
  const [edge, setEdge] = useState({ start: true, end: false });
  useEffect(() => {
    const el = document.getElementById(target);
    if (!el) return undefined;
    const update = () => setEdge({ start: el.scrollLeft <= 4, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4 });
    update();
    el.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      el.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [target]);
  const go = (dir) => {
    const el = document.getElementById(target);
    if (!el) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({ left: dir * el.clientWidth * 0.9, behavior: reduce ? 'auto' : 'smooth' });
  };
  if (edge.start && edge.end) return null; // tüm kartlar sığıyorsa düğme gerekmez
  return (
    <span className="pk-rail-nav">
      <button type="button" aria-controls={target} aria-label={`${title}: önceki ürünler`} disabled={edge.start} onClick={() => go(-1)}>‹</button>
      <button type="button" aria-controls={target} aria-label={`${title}: sonraki ürünler`} disabled={edge.end} onClick={() => go(1)}>›</button>
    </span>
  );
}
