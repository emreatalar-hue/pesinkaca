'use client';
import { useState } from 'react';
import { CopyButton } from './CopyButton.js';
import { shareLinks } from '@/lib/cart-share-rules.js';

/**
 * /sepet: "Sepeti paylaş". Sepet (yalnız ürün kodu + adet) sunucuda kısa bir koda çevrilir (/sepet/p/<kod>, 30 gün geçerli).
 * Paylaşım: bağlantıyı kopyala, WhatsApp (wa.me/?text=), e-posta (mailto:). Sunucudan e-posta gönderilmez.
 */
export default function ShareCart({ items }) {
  const [state, setState] = useState({ busy: false, url: '', error: '', sig: '' });
  const sig = JSON.stringify(items);
  const url = state.sig === sig ? state.url : '';
  async function make() {
    setState((s) => ({ ...s, busy: true, error: '' }));
    try {
      const res = await fetch('/api/shop/share', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ items: items.map((x) => ({ sku: x.sku, qty: x.qty })) }) });
      const r = await res.json();
      if (!r.ok || typeof r.path !== 'string' || !r.path.startsWith('/sepet/p/')) throw new Error(r.error || 'Bağlantı oluşturulamadı.');
      setState({ busy: false, url: `${window.location.origin}${r.path}`, error: '', sig });
    } catch (err) {
      setState({ busy: false, url: '', error: err.message || 'Bağlantı oluşturulamadı.', sig: '' });
    }
  }
  const links = url ? shareLinks(url) : null;
  return (
    <section className="pk-share" aria-label="Sepeti paylaş">
      {!url && (
        <button type="button" className="pk-btn is-ghost pk-share-btn" onClick={make} disabled={state.busy || !items.length}>
          {state.busy ? 'Bağlantı hazırlanıyor…' : 'Sepeti paylaş'}
        </button>
      )}
      {state.error && <p className="pk-error" role="alert">{state.error}</p>}
      {url && (
        <div className="pk-share-box">
          <label htmlFor="pk-share-url">Sepet bağlantınız (30 gün geçerli)</label>
          <input id="pk-share-url" readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
          <div className="pk-share-actions">
            <CopyButton text={url} label="Bağlantıyı kopyala" />
            <a className="pk-share-link" href={links.whatsapp} target="_blank" rel="noopener noreferrer">WhatsApp&apos;ta paylaş</a>
            <a className="pk-share-link" href={links.mail}>E-postayla gönder</a>
          </div>
          <p className="pk-meta">Bağlantı yalnız ürünleri ve adetleri içerir; adınız, e-postanız ya da adresiniz yer almaz. Açan kişi güncel fiyatları görür ve ürünleri kendi sepetine ekleyebilir (ör. firma içi onay için).</p>
        </div>
      )}
    </section>
  );
}
