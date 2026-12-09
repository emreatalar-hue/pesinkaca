'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { priceText } from '@/lib/format.js';

const BANDS = [['0-0', 'Tüm fiyatlar'], ['0-10000', '10.000 TL altı'], ['10000-50000', '10.000 – 50.000 TL'], ['50000-100000', '50.000 – 100.000 TL'], ['100000-0', '100.000 TL üzeri']];

export function Card({ p, label }) {
  const url = `/urun/${p.slug}`;
  return (
    <li className="pk-card">
      <a className="pk-img" href={url} tabIndex={-1} aria-hidden="true">
        {p.thumb && <img src={p.thumb} alt="" width="300" height="225" loading="lazy" decoding="async" referrerPolicy="no-referrer" />}
        <span className={`pk-stock ${p.inStock ? 'is-in' : 'is-out'}`}>{p.inStock ? 'Stokta' : 'Stokta yok'}</span>
      </a>
      <div className="pk-body">
        <div className="pk-sku">{label} · Kod: {p.sku}</div>
        <h3 className="pk-title"><a href={url}>{p.name}</a></h3>
        <div className="pk-price"><span>{priceText(p.price)}</span> <small>{p.label ? `${p.label} · ` : ''}kargo ve KDV dahil</small></div>
        <a className="pk-btn" href={url}>Ürünü incele</a>
      </div>
    </li>
  );
}

/** Ürün ızgarası: kategori ve fiyat filtresi, arama, sıralama; kaydırdıkça devamı yüklenir. Gelen sıra "karışık" sıradır. */
export default function Vitrin({ rows, labels, step = 60, mixedLabel = 'Karışık', showGroups = true }) {
  const [cat, setCat] = useState('all');
  const [band, setBand] = useState('0-0');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('rec');
  const [shown, setShown] = useState(step);
  const more = useRef(null);

  const counts = useMemo(() => rows.reduce((a, r) => ((a[r.group] = (a[r.group] || 0) + 1), a), {}), [rows]);
  const list = useMemo(() => {
    const [min, max] = band.split('-').map(Number);
    const needle = q.trim().toLocaleLowerCase('tr-TR');
    const out = rows.filter((r) => (cat === 'all' || r.group === cat) && r.price >= min && (!max || r.price < max) && (!needle || `${r.sku} ${r.name}`.toLocaleLowerCase('tr-TR').includes(needle)));
    if (sort === 'asc') out.sort((a, b) => a.price - b.price);
    else if (sort === 'desc') out.sort((a, b) => b.price - a.price);
    else if (sort === 'az') out.sort((a, b) => a.name.localeCompare(b.name, 'tr'));
    return out;
  }, [rows, cat, band, q, sort]);

  useEffect(() => setShown(step), [cat, band, q, sort, step]);
  useEffect(() => {
    if (!more.current) return undefined;
    const io = new IntersectionObserver((entries) => entries[0].isIntersecting && setShown((n) => n + step), { rootMargin: '600px' });
    io.observe(more.current);
    return () => io.disconnect();
  }, [step]);

  return (
    <section className="pk-vitrin">
      <div className="pk-bar">
        {showGroups && (
          <div className="pk-chips" role="group" aria-label="Kategori">
            <button type="button" className={`pk-chip ${cat === 'all' ? 'is-on' : ''}`} aria-pressed={cat === 'all'} onClick={() => setCat('all')}>Tümü <span>{rows.length}</span></button>
            {Object.keys(labels).filter((g) => counts[g]).map((g) => (
              <button key={g} type="button" className={`pk-chip ${cat === g ? 'is-on' : ''}`} aria-pressed={cat === g} onClick={() => setCat(g)}>{labels[g]} <span>{counts[g]}</span></button>
            ))}
          </div>
        )}
        <div className="pk-tools">
          <label className="pk-search"><span className="sr-only">Ürün ara</span><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ürün adı ya da ürün kodu ara" /></label>
          <div className="pk-bands" role="group" aria-label="Fiyat aralığı">
            {BANDS.map(([v, t]) => (
              <button key={v} type="button" className={`pk-band ${band === v ? 'is-on' : ''}`} aria-pressed={band === v} onClick={() => setBand(v)}>{t}</button>
            ))}
          </div>
          <label className="pk-sort">Sırala
            <select value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="rec">{mixedLabel}</option>
              <option value="asc">Fiyat: düşükten yükseğe</option>
              <option value="desc">Fiyat: yüksekten düşüğe</option>
              <option value="az">Ada göre (A-Z)</option>
            </select>
          </label>
        </div>
      </div>
      <p className="pk-meta"><strong>{list.length}</strong> ürün</p>
      {cat !== 'all' && showGroups && <p className="pk-catlink">Bu kategorinin tüm ürünleri, 200.000 TL üzeri makineler dahil: <a href={`/kategori/${cat}`}>Kategori sayfasını aç</a></p>}
      <ul className="pk-grid">
        {list.slice(0, shown).map((p) => <Card key={p.id} p={p} label={labels[p.group] || ''} />)}
      </ul>
      {list.length === 0 && <p className="pk-empty">Bu filtrelerle ürün bulunamadı.</p>}
      <div ref={more} aria-hidden="true" />
    </section>
  );
}
