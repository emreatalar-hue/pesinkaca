'use client';
import { useState } from 'react';
import { useCart, clearCart } from './Cart.js';
import { applyShared } from '@/lib/cart-share-rules.js';

/** /sepet/p/<kod>: paylaşılan sepeti mevcut sepete ekler ya da sepeti onunla değiştirir. Yalnız stoktaki ürünler eklenir. */
export default function SharedCart({ items }) {
  const { items: current, ready, setQty } = useCart();
  const [done, setDone] = useState('');
  function apply(mode) {
    const next = applyShared(current, items, mode, null);
    if (mode === 'replace') clearCart();
    for (const x of next) setQty(x.sku, x.qty);
    setDone(mode);
    window.location.href = '/sepet';
  }
  if (!items.length) return null;
  const hasCart = ready && current.length > 0;
  return (
    <div className="pk-shared-actions">
      <button type="button" className="pk-btn" disabled={!ready || Boolean(done)} onClick={() => apply('merge')}>Sepetime ekle</button>
      {hasCart && <button type="button" className="pk-btn is-ghost" disabled={Boolean(done)} onClick={() => apply('replace')}>Sepetimi bununla değiştir</button>}
      {hasCart && <p className="pk-meta">Sepetinizde şu an {current.length} farklı ürün var. “Sepetime ekle” adetleri mevcut sepetinizle birleştirir (ürün başına en çok 10 adet); “Sepetimi bununla değiştir” mevcut sepetinizi siler.</p>}
      {done && <p className="pk-meta" role="status">Sepetiniz güncellendi, sepete yönlendiriliyorsunuz…</p>}
    </div>
  );
}
