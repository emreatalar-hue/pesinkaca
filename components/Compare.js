'use client';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { priceNote, priceText } from '@/lib/ui-money.js';
import { usePathname } from 'next/navigation';


import { COMPARE_MAX, attrRows, cleanSlugs, differs, toggleSlug } from '@/lib/compare-rules.js';
import { renameList } from '@/lib/rename-rules.js';
import { AddToCart } from './Cart.js';
import SafeImg from './SafeImg.js';
import { shownCode } from '@/lib/quote-only.js';

// Karşılaştırma listesi tarayıcıda (localStorage) yalnızca ürün adresleri (slug) olarak tutulur; ürün bilgisi sunucudan alınır.
// Sayfadaki tüm "Karşılaştır" düğmeleri tek bir ortak kaydı dinler (yüzlerce kartta yüzlerce ayrı dinleyici açılmaz).
const KEY = 'pk_compare_v1';
const EVT = 'pk-compare';
const EMPTY = [];

let cache = null;
const listeners = new Set();
function load() {
  try {
    return cleanSlugs(JSON.parse(window.localStorage.getItem(KEY) || '[]'));
  } catch {
    return EMPTY;
  }
}
const notify = () => listeners.forEach((fn) => fn());
// Başka sekmede değişti: liste yeniden okunur. İçerik aynıysa aynı dizi kalır; bileşenler boşuna yeniden çizilmez.
function refresh(e) {
  if (e?.key && e.key !== KEY) return;
  const next = load();
  if (!cache || next.join(',') !== cache.join(',')) cache = next;
  notify();
}
function subscribe(fn) {
  listeners.add(fn);
  if (listeners.size === 1) {
    window.addEventListener(EVT, notify);
    window.addEventListener('storage', refresh);
  }
  return () => {
    listeners.delete(fn);
    if (!listeners.size) {
      window.removeEventListener(EVT, notify);
      window.removeEventListener('storage', refresh);
    }
  };
}
const getSnapshot = () => (cache ??= load());
const getServerSnapshot = () => EMPTY;

function write(list) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* gizli sekme vb.: liste yalnızca bu sayfa açıkken tutulur */
  }
  cache = list;
  window.dispatchEvent(new Event(EVT));
}

export function useCompare() {
  const list = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  /** Ekler ya da çıkarır; liste doluysa false döner. */
  const toggle = useCallback((slug) => {
    const r = toggleSlug(getSnapshot(), slug);
    if (!r.full) write(r.list);
    return !r.full;
  }, []);
  const remove = useCallback((slugs) => {
    const drop = [].concat(slugs);
    write(getSnapshot().filter((s) => !drop.includes(s)));
  }, []);
  const clear = useCallback(() => write([]), []);
  return { list, toggle, remove, clear };
}

/** Ürün kartında ve ürün sayfasında "Karşılaştır" düğmesi. inline: ürün sayfasındaki metin bağlantısı görünümü. */
export function CompareToggle({ slug, name = '', inline = false }) {
  const { list, toggle } = useCompare();
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (!full) return undefined;
    const t = setTimeout(() => setFull(false), 2500);
    return () => clearTimeout(t);
  }, [full]);
  const on = list.includes(slug);
  const click = () => setFull(!toggle(slug));
  const text = full ? `En fazla ${COMPARE_MAX} ürün` : on ? 'Karşılaştırılıyor' : 'Karşılaştır';
  if (inline) {
    return (
      <p className="pk-meta pk-b2b pk-cmp-line">
        <button type="button" className="pk-link" onClick={click}>{on ? 'Karşılaştırmadan çıkar' : 'Karşılaştırmaya ekle'}</button>
        {full && <span role="status"> · En fazla {COMPARE_MAX} ürün karşılaştırılabilir. <a href="/karsilastir">Listeyi düzenleyin</a></span>}
        {on && list.length > 0 && <> · <a href="/karsilastir">Karşılaştır ({list.length})</a></>}
      </p>
    );
  }
  return (
    <>
      {/* Etiket yapılacak işi söyler (ekle / çıkar); durum etikete yansıdığı için aria-pressed ayrıca kullanılmaz. */}
      <button type="button" className={`pk-cmp-tg ${on ? 'is-on' : ''}`} aria-label={`${on ? 'Karşılaştırmadan çıkar' : 'Karşılaştırmaya ekle'}${name ? `: ${name}` : ''}`} title={full ? `En fazla ${COMPARE_MAX} ürün karşılaştırılabilir` : undefined} onClick={click}>
        <span aria-hidden="true">{text}</span>
      </button>
      {full && <span className="pk-sr" role="status">En fazla {COMPARE_MAX} ürün karşılaştırılabilir.</span>}
    </>
  );
}

/** Ekranın altında sabit karşılaştırma çubuğu: listede en az 1 ürün varsa görünür. */
export function CompareTray() {
  const { list, clear } = useCompare();
  const path = usePathname() || '';
  if (!list.length || /^\/(karsilastir|admin|odeme)(\/|$)/.test(path)) return null;
  return (
    <div className="pk-cmp-tray" role="region" aria-label="Karşılaştırma listesi">
      <span className="pk-cmp-count"><strong>{list.length}</strong> ürün karşılaştırmada <small>(en fazla {COMPARE_MAX})</small></span>
      <button type="button" className="pk-link" onClick={clear}>Temizle</button>
      <a className="pk-btn" href="/karsilastir">Karşılaştır</a>
    </div>
  );
}

/** /karsilastir sayfası: listedeki ürünleri sunucudan alır ve yan yana tablo olarak gösterir. */
export function CompareView() {
  const { list, remove, clear } = useCompare();
  const [ready, setReady] = useState(false);
  const [data, setData] = useState({}); // slug → ürün (null: bulunamadı)
  const [error, setError] = useState('');
  const known = useRef(data);
  known.current = data;
  useEffect(() => setReady(true), []);

  const sig = list.join(',');
  useEffect(() => {
    if (!ready || !list.length || list.every((s) => s in known.current)) return undefined;
    let live = true;
    setError('');
    (async () => {
      try {
        const res = await fetch(`/api/shop/compare?s=${encodeURIComponent(sig)}`, { credentials: 'same-origin' });
        const r = await res.json();
        if (!live) return;
        if (!res.ok || !r.ok) throw new Error(r.error || 'Ürünler yüklenemedi.');
        // Adresi değişen ürün (yerine yeni ürün eklenmiş): listedeki eski adres yerinde yenisiyle değişir (sıra korunur, tekrar atılır).
        const rn = renameList(list, r.renamed);
        if (rn.changed) write(rn.list);
        const now = rn.list;
        const next = Object.fromEntries(now.map((s) => [s, null]));
        r.products.forEach((p) => (next[p.slug] = p));
        setData((d) => ({ ...d, ...next }));
        // Artık satışta olmayan ürünler listeden sessizce çıkarılır.
        const gone = now.filter((s) => !next[s]);
        if (gone.length) remove(gone);
      } catch {
        if (live) setError('Ürün bilgileri şu an yüklenemedi. Sayfayı yenileyip tekrar deneyin.');
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, sig]);

  if (!ready) return <p className="pk-meta">Karşılaştırma listeniz yükleniyor…</p>;
  if (!list.length) {
    return (
      <div className="pk-empty">
        <p>Karşılaştırma listeniz boş.</p>
        <p className="pk-meta">Ürün kartlarındaki ya da ürün sayfasındaki “Karşılaştır” düğmesiyle en fazla {COMPARE_MAX} ürün ekleyebilirsiniz.</p>
        <a className="pk-btn" href="/">Ürünlere göz atın</a>
      </div>
    );
  }
  if (error) return <p className="pk-error" role="alert">{error}</p>;
  const products = list.map((s) => data[s]).filter(Boolean);
  if (list.some((s) => !(s in data)) && !products.length) return <p className="pk-meta">Ürün bilgileri yükleniyor…</p>;

  const cat = (p) => [p.groupName, p.subgroupName].filter(Boolean).join(' › ') || '—';
  const base = [
    { key: 'Fiyat (KDV\u00a0dahil)', cells: products.map((p) => <><strong className="pk-cmp-price">{priceText(p.price)}</strong>{p.priceLabel && <small> {p.priceLabel}</small>}<small className="pk-cmp-ship"> {priceNote(p.price, { auto: p.auto === true })}</small></>), values: products.map((p) => p.price) },
    { key: 'Stok', cells: products.map((p) => <span className={`pk-stock pk-static ${p.inStock ? 'is-in' : 'is-out'}`}>{p.inStock ? 'Stokta' : 'Stokta yok'}</span>), values: products.map((p) => p.inStock) },
    { key: 'Marka', values: products.map((p) => p.brand || '—') },
    { key: 'Kategori', values: products.map(cat) },
  ];
  const rows = [...base.map((r) => ({ ...r, differs: differs(r.values.map(String)) })), ...attrRows(products)];
  return (
    <>
      <p className="pk-meta">
        <strong>{products.length}</strong> ürün karşılaştırılıyor (en fazla {COMPARE_MAX}). Birbirinden farklı değerler vurgulanır.{' '}
        <button type="button" className="pk-link" onClick={clear}>Listeyi temizle</button>
      </p>
      {products.length === 1 && <p className="pk-note">Karşılaştırmak için en az bir ürün daha ekleyin. <a href="/">Ürünlere göz atın</a></p>}
      <div className="pk-cmp-scroll" role="region" aria-label="Karşılaştırma tablosu" tabIndex={0}>
        <table className="pk-cmp">
          <thead>
            <tr>
              <th scope="col"><span className="pk-sr">Ürün</span></th>
              {products.map((p) => (
                <th scope="col" key={p.slug}>
                  <button type="button" className="pk-cmp-x" aria-label={`${p.name}: karşılaştırmadan çıkar`} onClick={() => remove(p.slug)}>×</button>
                  <a className="pk-cmp-img" href={`/urun/${p.slug}`} tabIndex={-1} aria-hidden="true"><SafeImg src={p.thumb} alt="" width="200" height="150" widths={[240, 400]} sizes="200px" loading="lazy" decoding="async" /></a>
                  <a className="pk-cmp-name" href={`/urun/${p.slug}`}>{p.name}</a>
                  <small>Kod: {shownCode(p.sku)}</small>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className={r.differs ? 'is-diff' : undefined}>
                <th scope="row">{r.key}</th>
                {products.map((p, i) => <td key={p.slug}>{r.cells ? r.cells[i] : r.values[i]}</td>)}
              </tr>
            ))}
            <tr className="pk-cmp-buy">
              <th scope="row"><span className="pk-sr">Sepete ekle</span></th>
              {products.map((p) => <td key={p.slug}><AddToCart sku={p.sku} inStock={p.inStock} info={{ name: p.name, thumb: p.thumb || '', price: Number(p.price) || 0, note: priceNote(p.price, { auto: p.auto === true }) }} /></td>)}
            </tr>
          </tbody>
        </table>
      </div>
    </>
  );
}
