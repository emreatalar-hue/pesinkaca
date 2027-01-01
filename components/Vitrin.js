'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { priceNote, priceText } from '@/lib/ui-money.js';
import SafeImg from './SafeImg.js';
import useFitPlaceholder from './useFitPlaceholder.js';
import { SEARCH_PLACEHOLDERS, CATEGORY_PLACEHOLDERS, LIST_PLACEHOLDERS } from '@/lib/fit-text.js';
import { unpackRows, BANDS, pageHref, DEFAULT_FILTERS } from '@/lib/rows.js';
import { CompareToggle } from './Compare.js';
import { FavToggle } from './Favorites.js';
import { ratingText, ratingLabel } from '@/lib/review-rules.js';
import { QUOTE_LABEL, QUOTE_BADGE, shownCode } from '@/lib/quote-only.js';

// Kart fotoğrafı: ızgarada mobilde 2 sütun, masaüstünde ~230-330 px; varyantlar 240/400/800 (yüksek yoğunluklu ekranlar).
export const CARD_SIZES = '(max-width: 600px) calc(50vw - 21px), 320px';
const CARD_WIDTHS = [240, 400, 800];

/** priority: 'high' (sayfanın en büyük görseli olabilecek ilk kart: hemen ve öncelikli), 'eager' (ilk satırlar), yoksa tembel. */
// children: kartın altına eklenecek ek düğmeler (ör. favoriler sayfasında "Sepete ekle" ve fiyat bildirimi).
// heading: ürün adının başlık düzeyi; üstünde ara başlık (h2) olmayan listelerde (kategori, arama, favoriler) 'h2' verilir, görünüm aynıdır.
export function Card({ p, label, priority, children = null, heading: Heading = 'h3' }) {
  const url = `/urun/${p.slug}`;
  return (
    <li className="pk-card">
      <FavToggle id={p.id} name={p.name} />
      <a className="pk-img" href={url} tabIndex={-1} aria-hidden="true">
        <SafeImg src={p.thumb} alt={p.name} width="300" height="225" widths={CARD_WIDTHS} sizes={CARD_SIZES} loading={priority ? 'eager' : 'lazy'} fetchPriority={priority === 'high' ? 'high' : undefined} decoding="async" />
        {p.quote ? (
          <span className="pk-stock is-in">{QUOTE_BADGE}</span>
        ) : (
          <span className={`pk-stock ${p.inStock ? 'is-in' : 'is-out'}`}>{p.inStock ? 'Stokta' : 'Stokta yok'}</span>
        )}
      </a>
      <div className="pk-body">
        {/* Karşılaştırma fiyat ister: teklif ürününde düğme yok. */}
        {!p.quote && <CompareToggle slug={p.slug} name={p.name} />}
        <div className="pk-sku">{`${label} · Kod: ${shownCode(p)}`}</div>
        <Heading className="pk-title"><a href={url}>{p.name}</a></Heading>
        {p.rc > 0 && ratingText(p.ra) && (
          <p className="pk-card-rating"><span aria-hidden="true"><span className="pk-card-star">★</span> {ratingText(p.ra)} <span className="pk-card-rc">({p.rc})</span></span><span className="pk-sr">{`${ratingLabel(p.ra)} puan, ${p.rc} değerlendirme`}</span></p>
        )}
        {/* Teklif ürünü (lib/quote-only.js): fiyat ve kargo notu yok. */}
        {p.quote ? (
          <div className="pk-price pk-price-quote"><span>{QUOTE_LABEL}</span></div>
        ) : (
          <div className="pk-price"><span>{priceText(p.price)}</span> <small>{`${p.label ? `${p.label} · ` : ''}${priceNote(p.price, { auto: p.auto === true })}`}</small></div>
        )}
        {children || <a className="pk-btn" href={url}>Ürünü incele</a>}
      </div>
    </li>
  );
}

/** Ürün ızgarası: kategori ve fiyat filtresi, arama, sıralama; kaydırdıkça devamı yüklenir. Gelen sıra "karışık" sıradır. */
// eager: ilk kaç kart hemen yüklenir (sayfanın ilk ekranı; React bunlar için önyükleme bağlantısı da üretir), ilki öncelikli. Ana sayfada vitrin rayların altındadır: 0.
// packed: lib/rows.js packRows çıktısı (rows yerine): sayfanın veri kopyasında alan adları her üründe tekrar etmez.
export default function Vitrin({ rows: plainRows = null, packed = null, heading = 'h3', moreUrl = null, total = null, groupCounts = null, labels, step = 60, mixedLabel = 'Karışık', showGroups = true, stockCount = null, server = null, eager = 4, stockWord = 'stokta' }) {
  // server: { base, filters } verilirse (sayfalı kategoriler) fiyat aralığı, arama ve sıralama sunucuda tüm kategoriye
  // uygulanır: araçlar adres parametreleriyle (?fiyat=&sirala=&q=) çalışır, liste istemcide yeniden süzülmez.
  const firstRows = useMemo(() => (packed ? unpackRows(packed) : plainRows || []), [packed, plainRows]);
  const sf = server ? { ...DEFAULT_FILTERS, ...(server.filters || {}) } : null;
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
  const unfiltered = !q.trim() && band === '0-0';
  const list = useMemo(() => {
    if (server) return rows;
    const [min, max] = band.split('-').map(Number);
    const needle = q.trim().toLocaleLowerCase('tr-TR');
    // Fiyat aralığı seçilince teklif ürünleri (fiyatsız) gösterilmez; fiyat sıralamasında en sona düşer.
    const out = rows.filter((r) => (cat === 'all' || r.group === cat) && r.price >= min && (!max || r.price < max) && (!(min || max) || !r.quote) && (!needle || `${r.sku} ${r.name}`.toLocaleLowerCase('tr-TR').includes(needle)));
    const quoteRank = (r) => (r.quote ? 1 : 0);
    if (sort === 'asc') out.sort((a, b) => quoteRank(a) - quoteRank(b) || a.price - b.price);
    else if (sort === 'desc') out.sort((a, b) => quoteRank(a) - quoteRank(b) || b.price - a.price);
    else if (sort === 'az') out.sort((a, b) => a.name.localeCompare(b.name, 'tr'));
    return out;
  }, [rows, cat, band, q, sort, server]);

  useEffect(() => setShown(step), [cat, band, q, sort, step]);
  useEffect(() => {
    if (!more.current) return undefined;
    const io = new IntersectionObserver((entries) => entries[0].isIntersecting && setShown((n) => n + step), { rootMargin: '600px' });
    io.observe(more.current);
    return () => io.disconnect();
  }, [step]);

  // Arama kutusunun yer tutucusu kutuya sığacak biçimde (dar ekranda kısa metin).
  const searchRef = useRef(null);
  const ph = useFitPlaceholder(searchRef, sf ? (server.searchPlaceholder ? SEARCH_PLACEHOLDERS : CATEGORY_PLACEHOLDERS) : LIST_PLACEHOLDERS);
  return (
    <section className="pk-vitrin">
      <div className={`pk-bar ${barHidden ? 'is-hidden' : ''}`} ref={bar} onFocus={() => setBarHidden(false)}>
        {showGroups && (
          <div className="pk-chips-head">
            <button type="button" className="pk-chips-toggle" aria-expanded={chipsOpen} aria-controls="pk-chips" onClick={toggleChips}>
              Filtrele{cat !== 'all' && labels[cat] ? `: ${labels[cat]}` : ''} <span aria-hidden="true">{chipsOpen ? '▴' : '▾'}</span>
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
        {sf ? (
          // Sunucu süzgeci: arama Enter ile, sıralama seçilince gönderilir; fiyat aralıkları bağlantıdır (JS olmadan da çalışır).
          <form className="pk-tools" method="get" action={server.base} role="search">
            <label className="pk-search"><span className="sr-only">{server.searchLabel || 'Bu kategoride ara'}</span><input ref={searchRef} type="search" name="q" defaultValue={sf.q} maxLength={server.qMax || 60} placeholder={ph} /></label>
            {sf.fiyat !== '0-0' && <input type="hidden" name="fiyat" value={sf.fiyat} />}
            {sf.grup && <input type="hidden" name="grup" value={sf.grup} />}
            {server.brands ? null : (sf.marka || []).map((m) => <input key={m} type="hidden" name="marka" value={m} />)}
            {server.stockToggle !== false && (
              // "Yalnız stokta olanlar": varsayılan kapalı (kategori tüm ürünlerini gösterir); seçilince adrese stok=1 yazılır.
              <label className="pk-stocktoggle">
                <input type="checkbox" name="stok" value="1" defaultChecked={Boolean(sf.stok)} onChange={(e) => e.currentTarget.form?.requestSubmit()} />
                <span>Yalnız {stockWord} olanlar</span>
              </label>
            )}
            {server.brands?.length > 0 && (
              <details className="pk-brands" open={sf.marka?.length > 0 || undefined}>
                <summary>Marka{sf.marka?.length ? ` (${sf.marka.length} seçili)` : ''}</summary>
                <fieldset className="pk-brand-list">
                  <legend className="sr-only">Marka seçin (birden çok seçilebilir)</legend>
                  {server.brands.map((b) => (
                    <label key={b.key} className="pk-brand">
                      <input type="checkbox" name="marka" value={b.key} defaultChecked={b.on} onChange={(e) => e.currentTarget.form?.requestSubmit()} />
                      <span>{b.name}</span> <small>{b.n}</small>
                    </label>
                  ))}
                </fieldset>
                {sf.marka?.length > 0 && <a className="pk-brand-clear" href={pageHref(server.base, 1, { ...sf, marka: [] })}>Marka seçimini temizle</a>}
              </details>
            )}
            <div className="pk-bands" role="group" aria-label="Fiyat aralığı">
              {BANDS.map(([v, t]) => (
                <a key={v} className={`pk-band ${sf.fiyat === v ? 'is-on' : ''}`} aria-current={sf.fiyat === v ? 'true' : undefined} href={pageHref(server.base, 1, { ...sf, fiyat: v })}>{t}</a>
              ))}
            </div>
            <label className="pk-sort">Sırala
              <select name="sirala" defaultValue={sf.sirala} onChange={(e) => e.currentTarget.form?.requestSubmit()}>
                <option value="rec">{mixedLabel}</option>
                <option value="asc">Fiyat: düşükten yükseğe</option>
                <option value="desc">Fiyat: yüksekten düşüğe</option>
                <option value="az">Ada göre (A-Z)</option>
              </select>
            </label>
            <button type="submit" className="sr-only">Uygula</button>
            {/* JS kapalıyken sıralama seçimi kendiliğinden gönderilmez: görünür düğme. */}
            <noscript><button type="submit" className="pk-band">Uygula</button></noscript>
          </form>
        ) : (
          <div className="pk-tools">
            <label className="pk-search"><span className="sr-only">Ürün ara</span><input ref={searchRef} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={ph} /></label>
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
        )}
      </div>
      {stockCount != null ? (
        // Kategori sayfaları stokta olmayan ürünleri de listeler: stoktaki ve toplam ürün sayısı ayrı yazılır (alt kategori düğmeleri
        // stoktaki sayıyı gösterir). Sunucu süzgecinde sayılar süzülmüş sonucun tamamına aittir.
        <p className="pk-meta">{server || unfiltered
          ? <><strong>{stockCount}</strong> {stockWord} · {total ?? allCount} ürün</>
          : <><strong>{list.filter((r) => r.inStock).length}</strong> {stockWord} · {list.length} ürün</>}</p>
      ) : (
        <p className="pk-meta"><strong>{!full && unfiltered ? (cat === 'all' ? allCount : counts[cat] ?? list.length) : list.length}</strong> ürün</p>
      )}
      {cat !== 'all' && showGroups && <p className="pk-catlink">Bu kategorinin tüm ürünleri için: <a href={`/kategori/${cat}`}>Kategori sayfasını aç</a></p>}
      <ul className="pk-grid">
        {/* Sayfalı kategoriler (server): sayfanın tüm ürünleri HTML'de (JS'siz de görünür, taranır); diğerleri kaydırdıkça açılır. */}
        {(server ? list : list.slice(0, shown)).map((p, i) => <Card key={p.id} p={p} heading={heading} label={labels[p.group] || ''} priority={i < eager ? (i === 0 ? 'high' : 'eager') : undefined} />)}
      </ul>
      {list.length === 0 && <p className="pk-empty">Bu filtrelerle ürün bulunamadı.</p>}
      {!server && <div ref={more} aria-hidden="true" />}
    </section>
  );
}
