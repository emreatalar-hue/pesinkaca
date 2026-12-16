'use client';
import { useEffect, useState } from 'react';
import { useCart } from '@/components/Cart.js';
import { showAdded } from '@/components/AddedDialog.js';
import { trackItems } from '@/components/Analytics.js';
import { gaItem } from '@/lib/analytics.js';

/**
 * Mobilde ürün sayfası: fiyat kutusu ekrandan çıkınca altta sabit "Sepete ekle" çubuğu görünür.
 * Masaüstünde CSS ile gizlidir.
 */
export default function StickyBuy({ sku, inStock, price, note = '', info = null, ga = null }) {
  const { add } = useCart();
  const [show, setShow] = useState(false);
  const [done, setDone] = useState(false);
  useEffect(() => {
    const box = document.getElementById('pk-pricebox');
    if (!box || !('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver(([e]) => setShow(!e.isIntersecting && e.boundingClientRect.top < 0), { threshold: 0 });
    io.observe(box);
    return () => io.disconnect();
  }, []);
  if (!inStock) return null;
  return (
    // Gizliyken inert: ekran okuyucudan ve klavye sırasından çıkar (aria-hidden + odaklanabilir öğe sorunu olmaz).
    <div className={`pk-sticky ${show ? 'is-on' : ''}`} inert={!show}>
      <span className="pk-sticky-price"><strong>{price}</strong>{note && <small>{note}</small>}</span>
      {done ? (
        <a className="pk-btn" href="/sepet">Sepete git</a>
      ) : (
        <button type="button" className="pk-btn" onClick={() => { add(sku, 1); setDone(true); if (info) showAdded({ ...info, qty: 1 }); if (ga) trackItems('add_to_cart', [gaItem({ ...ga, qty: 1 })]); }}>Sepete ekle</button>
      )}
    </div>
  );
}
