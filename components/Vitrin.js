'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { priceText } from '@/lib/format.js';
import SafeImg from './SafeImg.js';
import { unpackRows } from '@/lib/rows.js';
import { CompareToggle } from './Compare.js';

const BANDS = [['0-0', 'Tüm fiyatlar'], ['0-10000', '10.000 TL altı'], ['10000-50000', '10.000 – 50.000 TL'], ['50000-100000', '50.000 – 100.000 TL'], ['100000-0', '100.000 TL üzeri']];

export function Card({ p, label }) {
  const url = `/urun/${p.slug}`;
  return (
    <li className="pk-card">
      <a className="pk-img" href={url} tabIndex={-1} aria-hidden="true">
        <SafeImg src={p.thumb} alt="" width="300" height="225" loading="lazy" decoding="async" />
        <span className={`pk-stock ${p.inStock ? 'is-in' : 'is-out'}`}>{p.inStock ? 'Stokta' : 'Stokta yok'}</span>
      </a>
      <div className="pk-body">
        <CompareToggle slug={p.slug} name={p.name} />
        <div className="pk-sku">{label} · Kod: {p.sku}</div>
        <h3 className="pk-title"><a href={url}>{p.name}</a></h3>
        <div className="pk-price"><span>{priceText(p.price)}</span> <small>{p.label ? `${p.label} · ` : ''}kargo ve KDV dahil</small></div>
        <a className="pk-btn" href={url}>Ürünü incele</a>
      </div>
    </li>
  );
}

/** Ürün ızgarası: kategori ve fiyat filtresi, arama, sıralama; kaydırdıkça devamı yüklenir. Gelen sıra "karışık" sıradır. */
export default function Vitrin({ rows: firstRows, moreUrl = null, total = null, groupCounts = null, labels, step = 60, mixedLabel = 'Karışık', showGroups = true }) {
  // Sayfa ilk ürünlerle açılır; moreUrl verilmişse kalan ürünler arka planda yüklenip listenin sonuna eklenir.
  // Yükleme bitene kadar sayılar sunucunun verdiği toplamlardan gösterilir; böylece sayılar sonradan zıplamaz.
  const [rows, setRows] = useState(firstRows);
  const [full, setFull] = useState(!moreUrl);
  useEffect(() => {
    setRows(firstRows);
    setFull(!moreUrl);
    if (!moreUrl) return undefined;
    let alive = true;
    const run = async () => {
      try {
        const res = await fetch(moreUrl, { credentials: 'same-origin' });
        const rest = res.ok ? unpackRows((await res.json()).rows) : [];
        const seen = new Set(firstRows.map((r) => r.id));
        if (alive && rest.length) setRows([...firstRows, ...rest.filter((r) => r && r.id && !seen.has(r.id))]);
      } catch {
        /* kalan ürünler yüklenemezse ilk ürünlerle devam edilir */
      }
      if (alive) setFull(true);
    };
    // Boşta çağrı kimliği ile zamanlayıcı kimliği ayrı sayılardır; yalnızca kurulanı iptal edilir.
    const useIdle = typeof window.requestIdleCallback === 'function';
    const id = useIdle ? window.requestIdleCallback(run, { timeout: 1500 }) : setTimeout(run, 300);
    return () => {
      alive = false;
      if (useIdle) window.cancelIdleCallback?.(id);
      else clearTimeout(id);
    };
  }, [firstRows, moreUrl]);
  const [cat, setCat] = useState('all');
  const [band, setBand] = useState('0-0');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('rec');
  const [shown, setShown] = useState(step);
  const more = useRef(null);
  const bar = useRef(null);
  // Filtre kutusu üstte takılı kalır; aşağı kaydırırken gizlenir, yukarı kaydırınca geri gelir.
  // İçinde odak varken (arama yazılırken) gizlenmez.
  const [barHidden, setBarHidden] = useState(false);
  // Kategori bulutu açılıp kapanabilir; tercih bu tarayıcıda hatırlanır.
  const [chipsOpen, setChipsOpen] = useState(true);
  useEffect(() => {
    try {
      if (localStorage.getItem('pk_chips_open') === '0') setChipsOpen(false);
    } catch {
      /* tarayıcı depolaması kapalıysa varsayılan: açık */
    }
  }, []);
  const toggleChips = () =>
    setChipsOpen((v) => {
      try {
        localStorage.setItem('pk_chips_open', v ? '0' : '1');
      } catch {
        /* yok say */
      }
      return !v;
    });
  useEffect(() => {
    let last = window.scrollY;
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        // iOS lastik efekti: scrollY 0'ın altına ya da sayfa sonunun ötesine taşabilir; sınırla ki geri sekme "yukarı kaydırma" sayılmasın.
        const max = document.documentElement.scrollHeight - window.innerHeight;
        const y = Math.min(Math.max(window.scrollY, 0), Math.max(max, 0));
        const el = bar.current;
        if (!el || Math.abs(y - last) < 6) return;
        const focused = el.contains(document.activeElement);
        // Kutu, bölümün üstü (iç boşluk dahil) ekranın üstünü geçince takılır; ondan önce gizleme.
        const pastTop = el.parentElement ? el.parentElement.getBoundingClientRect().top < 0 : y > 200;
        setBarHidden(y > last && pastTop && !focused);
        last = y;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const ownCounts = useMemo(() => rows.reduce((a, r) => ((a[r.group] = (a[r.group] || 0) + 1), a), {}), [rows]);
  const counts = !full && groupCounts ? groupCounts : ownCounts;
  const allCount = !full && total != null ? total : rows.length;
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
      <div className={`pk-bar ${barHidden ? 'is-hidden' : ''}`} ref={bar} onFocus={() => setBarHidden(false)}>
        {showGroups && (
          <div className="pk-chips-head">
            <button type="button" className="pk-chips-toggle" aria-expanded={chipsOpen} aria-controls="pk-chips" onClick={toggleChips}>
              Kategoriler{cat !== 'all' && labels[cat] ? `: ${labels[cat]}` : ''} <span aria-hidden="true">{chipsOpen ? '▴' : '▾'}</span>
            </button>
            {cat !== 'all' && !chipsOpen && (
              <button type="button" className="pk-chips-clear" onClick={() => setCat('all')}>Tümünü göster</button>
            )}
          </div>
        )}
        {showGroups && (
          <div className="pk-chips" id="pk-chips" role="group" aria-label="Kategori" hidden={!chipsOpen}>
            <button type="button" className={`pk-chip ${cat === 'all' ? 'is-on' : ''}`} aria-pressed={cat === 'all'} onClick={() => setCat('all')}>Tümü <span>{allCount}</span></button>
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
      <p className="pk-meta"><strong>{!full && !q.trim() && band === '0-0' ? (cat === 'all' ? allCount : counts[cat] ?? list.length) : list.length}</strong> ürün</p>
      {cat !== 'all' && showGroups && <p className="pk-catlink">Bu kategorinin tüm ürünleri, 200.000 TL üzeri makineler dahil: <a href={`/kategori/${cat}`}>Kategori sayfasını aç</a></p>}
      <ul className="pk-grid">
        {list.slice(0, shown).map((p) => <Card key={p.id} p={p} label={labels[p.group] || ''} />)}
      </ul>
      {list.length === 0 && <p className="pk-empty">Bu filtrelerle ürün bulunamadı.</p>}
      <div ref={more} aria-hidden="true" />
    </section>
  );
}
