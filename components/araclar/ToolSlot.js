'use client';
// Ürün sayfasındaki hesaplama aracı kutusu. Sayfaya yalnız bu küçük yükleyici iner; araç kodu (components/araclar/<Araç>.js) ve
// önerilecek ürün listesi (/api/araclar/<araç>) ziyaretçi "Aracı açın"a basınca yüklenir (React.lazy; PekaSlot ile aynı yol).
// Kutu kapalıyken yüksekliği sabittir; açılınca yalnız altına doğru büyür (ziyaretçinin isteğiyle, yerleşim kayması sayılmaz).
import { lazy, Suspense, useEffect, useRef, useState } from 'react';

const TOOLS = {
  su: lazy(() => import('./SuMotoru.js')),
  jen: lazy(() => import('./Jenerator.js')),
  fidan: lazy(() => import('./Fidan.js')),
  ilac: lazy(() => import('./Ilaclama.js')),
  hasat: lazy(() => import('./Hasat.js')),
};

export default function ToolSlot({ tool, own, wa = '', all = null, page }) {
  const [open, setOpen] = useState(false);
  const [products, setProducts] = useState([]);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    fetch(`/api/araclar/${tool}`, { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : { products: [] }))
      .then((d) => { if (live && Array.isArray(d.products)) setProducts(d.products); })
      .catch(() => {});
    return () => { live = false; };
  }, [open, tool]);
  useEffect(() => {
    if (open) box.current?.focus({ preventScroll: true });
  }, [open]);
  const Tool = TOOLS[tool];
  if (!Tool) return null;
  return (
    <>
      <div className="pk-toolslot-act">
        <button type="button" className="pk-btn" aria-expanded={open} aria-controls="pk-toolslot-body" onClick={() => setOpen((v) => !v)}>
          {open ? 'Aracı kapatın' : 'Aracı açın'}
        </button>
        <a href={page}>Ayrı sayfada açın</a>
      </div>
      <div id="pk-toolslot-body" ref={box} tabIndex={-1} hidden={!open} className="pk-toolslot-body">
        {open && (
          <Suspense fallback={<p className="pk-meta">Araç yükleniyor…</p>}>
            <Tool products={products} own={own} wa={wa} all={all} />
          </Suspense>
        )}
      </div>
    </>
  );
}
