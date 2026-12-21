'use client';
import { useEffect, useRef, useState } from 'react';
import { priceText } from '@/lib/ui-money.js';
import SafeImg from './SafeImg.js';


// Sepete ekleme penceresi: ürün sepete eklenince "Ürün sepetinizde" penceresi açılır (Sepete git / Alışverişe devam et),
// altında aynı kategoriden birkaç ürün önerilir. Sayfada bir kez (app/layout.js) bulunur; ekleme düğmeleri showAdded() çağırır.
const EVT = 'pk-added';
const MAX_RELATED = 4;

/** Sepete eklenen ürünü pencerede gösterir. info: { name, thumb, price, note, qty, related: [{ slug, name, thumb, price }] } */
export function showAdded(info) {
  if (typeof window === 'undefined' || !info?.name) return false;
  window.dispatchEvent(new CustomEvent(EVT, { detail: info }));
  return true;
}

export default function AddedDialog() {
  const ref = useRef(null);
  const [info, setInfo] = useState(null);

  useEffect(() => {
    const onAdded = (e) => setInfo({ ...e.detail, at: Date.now() });
    window.addEventListener(EVT, onAdded);
    return () => window.removeEventListener(EVT, onAdded);
  }, []);

  useEffect(() => {
    const d = ref.current;
    if (!info || !d) return;
    if (typeof d.showModal === 'function') {
      if (!d.open) d.showModal();
    } else {
      d.setAttribute('open', '');
    }
    // Odak "Sepete git" düğmesinde başlar; Esc ve kapatma düğmesi pencereyi kapatır.
    d.querySelector('.pk-added-go')?.focus();
  }, [info]);

  const close = () => {
    const d = ref.current;
    if (!d) return;
    if (typeof d.close === 'function' && d.open) d.close();
    else d.removeAttribute('open');
  };

  const related = (info?.related || []).filter((r) => r && r.slug && r.name).slice(0, MAX_RELATED);
  return (
    <dialog
      ref={ref}
      className="pk-added-dlg"
      aria-labelledby="pk-added-title"
      onClose={() => setInfo(null)}
      onClick={(e) => {
        if (e.target === ref.current) close(); // pencerenin dışına (arka plana) tıklanınca kapanır
      }}
    >
      {info && (
        <div className="pk-added-box">
          <button type="button" className="pk-added-x" aria-label="Kapat" onClick={close}>
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
          </button>
          <div className="pk-added-main">
            {info.thumb && <SafeImg className="pk-added-img" src={info.thumb} alt="" width="96" height="96" widths={[240]} sizes="96px" decoding="async" />}
            <div className="pk-added-info">
              <p className="pk-added-ok" id="pk-added-title">
                <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#0B6B3A" /><path d="M7 12.5l3.2 3.2L17 9" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                Ürün sepetinizde
              </p>
              <p className="pk-added-name">{info.name}</p>
              {info.price > 0 && (
                <p className="pk-added-price">
                  {info.qty > 1 ? `${info.qty} adet × ` : ''}<strong>{priceText(info.price)}</strong>{info.note ? <small> {info.note}</small> : null}
                </p>
              )}
            </div>
            <div className="pk-added-acts">
              <a className="pk-btn pk-added-go" href="/sepet">Sepete git</a>
              <button type="button" className="pk-btn pk-btn-ghost" onClick={close}>Alışverişe devam et</button>
            </div>
          </div>
          {related.length > 0 && (
            <div className="pk-added-rel">
              <h2>Bunlara da göz atın</h2>
              <ul>
                {related.map((r) => (
                  <li key={r.slug}>
                    <a href={`/urun/${r.slug}`}>
                      <SafeImg src={r.thumb} alt="" width="160" height="120" widths={[240]} sizes="160px" loading="lazy" decoding="async" />
                      <span className="pk-added-rel-name">{r.name}</span>
                      {r.price > 0 && <strong>{priceText(r.price)}</strong>}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </dialog>
  );
}
