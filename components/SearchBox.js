'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { priceText } from '@/lib/ui-money.js';
import SafeImg from './SafeImg.js';
import { SEARCH_PLACEHOLDERS } from '@/lib/fit-text.js';
import useFitPlaceholder from './useFitPlaceholder.js';

// Başlıktaki arama kutusu: yazarken öneri listesi (en çok 6 ürün + 3 kategori; /api/oneri). ARIA combobox + listbox düzeni:
// ↑/↓ öneriler arasında gezer, Enter seçili öneriyi açar (seçili yoksa formu gönderir), Esc listeyi kapatır.
// JavaScript kapalıyken ya da öneri yüklenemezse form olduğu gibi /ara?q=… adresine gönderilir.
const MIN_CHARS = 2;
const DELAY_MS = 200;

export default function SearchBox() {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const listId = `pk-sg-${uid}`;
  const [q, setQ] = useState('');
  const [data, setData] = useState(null); // { q, products, categories, all }
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const ctrl = useRef(null);
  const box = useRef(null);
  const input = useRef(null);
  // Yer tutucu kutuya sığacak biçimde seçilir (dar başlıkta, ör. 720–830 px ya da sepet/favori sayacı varken, kısa metin).
  const ph = useFitPlaceholder(input, SEARCH_PLACEHOLDERS);

  // Sorgu değişince 200 ms beklenir; önceki istek iptal edilir. Yanıt eski bir sorguya aitse kullanılmaz.
  useEffect(() => {
    const text = q.replace(/\s+/g, ' ').trim();
    ctrl.current?.abort();
    if (text.length < MIN_CHARS) {
      setData(null);
      setActive(-1);
      return undefined;
    }
    const ac = new AbortController();
    ctrl.current = ac;
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/oneri?q=${encodeURIComponent(text)}`, { signal: ac.signal, credentials: 'same-origin' });
        if (!res.ok) return;
        const json = await res.json();
        if (!ac.signal.aborted) {
          setData(json);
          setActive(-1);
        }
      } catch {
        /* iptal edildi ya da ağ hatası: öneri gösterilmez, form çalışmaya devam eder */
      }
    }, DELAY_MS);
    return () => {
      clearTimeout(t);
      ac.abort();
    };
  }, [q]);

  const cats = data?.categories || [];
  const prods = data?.products || [];
  // Seçilebilir öğeler sırayla: kategoriler, ürünler, "tüm sonuçlar".
  const items = [
    ...cats.map((c, i) => ({ key: `c${i}`, href: c.href })),
    ...prods.map((p, i) => ({ key: `p${i}`, href: p.href })),
    ...(data?.all && (cats.length || prods.length) ? [{ key: 'all', href: data.all }] : []),
  ];
  const shown = open && items.length > 0;
  const optId = (k) => `${listId}-${k}`;
  const idx = (k) => items.findIndex((x) => x.key === k);

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      if (shown) {
        e.preventDefault();
        setOpen(false);
        setActive(-1);
      }
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!items.length) return;
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActive(e.key === 'ArrowDown' ? 0 : items.length - 1);
        return;
      }
      const d = e.key === 'ArrowDown' ? 1 : -1;
      // -1: kutunun kendisi (seçili öneri yok); sondan sonra kutuya, kutudan önce sona döner.
      setActive((a) => {
        const n = a + d;
        if (n >= items.length) return -1;
        if (n < -1) return items.length - 1;
        return n;
      });
      return;
    }
    if (e.key === 'Enter' && shown && active >= 0 && items[active]) {
      e.preventDefault();
      window.location.href = items[active].href;
    }
  };

  // Odak kutunun dışına çıkınca liste kapanır (öneriye tıklama, odağı kutu içinde tutar).
  const onBlur = (e) => {
    if (!box.current?.contains(e.relatedTarget)) {
      setOpen(false);
      setActive(-1);
    }
  };
  const activeKey = shown && active >= 0 ? items[active]?.key : null;

  return (
    <form className="pk-topsearch" action="/ara" method="get" role="search" ref={box} onBlur={onBlur}>
      <label htmlFor="pk-q" className="sr-only">Sitede ara</label>
      <input
        ref={input}
        id="pk-q"
        name="q"
        type="search"
        placeholder={ph}
        maxLength={120}
        autoComplete="off"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={shown}
        aria-controls={listId}
        aria-activedescendant={activeKey ? optId(activeKey) : undefined}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
      />
      <button type="submit">Ara</button>
      <div id={listId} role="listbox" aria-label="Arama önerileri" className="pk-sg" hidden={!shown} onMouseDown={(e) => e.preventDefault()}>
        {cats.length > 0 && (
          <div role="group" aria-labelledby={`${listId}-hc`}>
            <div id={`${listId}-hc`} role="presentation" className="pk-sg-head">Kategoriler</div>
            {cats.map((c, i) => (
              <a key={c.href} id={optId(`c${i}`)} role="option" aria-selected={activeKey === `c${i}`} tabIndex={-1} className={`pk-sg-opt pk-sg-cat ${activeKey === `c${i}` ? 'is-on' : ''}`} href={c.href} onMouseEnter={() => setActive(idx(`c${i}`))}>
                <span>{c.name} içinde</span> <small>{c.n} ürün</small>
              </a>
            ))}
          </div>
        )}
        {prods.length > 0 && (
          <div role="group" aria-labelledby={`${listId}-hp`}>
            <div id={`${listId}-hp`} role="presentation" className="pk-sg-head">Ürünler</div>
            {prods.map((p, i) => (
              <a key={p.href} id={optId(`p${i}`)} role="option" aria-selected={activeKey === `p${i}`} tabIndex={-1} className={`pk-sg-opt pk-sg-prod ${activeKey === `p${i}` ? 'is-on' : ''}`} href={p.href} onMouseEnter={() => setActive(idx(`p${i}`))}>
                <SafeImg src={p.thumb} alt="" width="44" height="44" widths={[240]} sizes="44px" loading="lazy" decoding="async" />
                <span className="pk-sg-name">{p.name}</span>
                <strong className="pk-sg-price">{p.quote ? 'Teklif alın' : priceText(p.price)}</strong>
              </a>
            ))}
          </div>
        )}
        {items.some((x) => x.key === 'all') && (
          <a id={optId('all')} role="option" aria-selected={activeKey === 'all'} tabIndex={-1} className={`pk-sg-opt pk-sg-all ${activeKey === 'all' ? 'is-on' : ''}`} href={data.all} onMouseEnter={() => setActive(idx('all'))}>
            Tüm sonuçları gör{data.total ? ` (${data.total}${data.total >= 2400 ? '+' : ''})` : ''}
          </a>
        )}
      </div>
      <span className="sr-only" role="status" aria-live="polite">{shown ? `${cats.length + prods.length} öneri. Gezinmek için aşağı ok tuşunu kullanın.` : ''}</span>
    </form>
  );
}
