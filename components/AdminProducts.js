'use client';
import { useState } from 'react';
import { priceText } from '@/lib/format.js';
import { parseTl } from '@/lib/admin-rules.js';

const STOCK = [['', 'Kaynağa göre'], ['true', 'Stokta (zorla)'], ['false', 'Tükendi (zorla)']];

function Row({ p }) {
  const [state, setState] = useState(p);
  const [price, setPrice] = useState(p.admin_price == null ? '' : String(Number(p.admin_price)).replace('.', ','));
  const [stock, setStock] = useState(p.admin_stock == null ? '' : String(p.admin_stock));
  const [hidden, setHidden] = useState(Boolean(p.admin_hidden));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function save(e) {
    e.preventDefault();
    const value = parseTl(price);
    if (value !== null && !(Number.isFinite(value) && value > 0 && value < 100000000)) return setMsg('Fiyatı rakamla yazın (ör. 12.500 ya da 12500,90) ya da kaynak fiyatı için boş bırakın.');
    const src = Number(state.source_price);
    if (value !== null && src > 0 && (value < src * 0.5 || value > src * 2) && !window.confirm(`Girdiğiniz fiyat (${priceText(value)}) kaynak fiyatından (${priceText(src)}) çok farklı. Kaydedilsin mi?`)) return;
    setBusy(true);
    setMsg('');
    try {
      const r = await (await fetch('/api/admin/product-update', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: state.id, price: value, stock: stock === '' ? null : stock === 'true', hidden }) })).json();
      if (r.ok) {
        setState({ ...state, ...r.product });
        setMsg('Kaydedildi.');
      } else setMsg(r.error || 'Kaydedilemedi.');
    } catch {
      setMsg('Sunucuya ulaşılamadı.');
    }
    setBusy(false);
  }

  const manual = state.admin_price != null || state.admin_stock != null || state.admin_hidden;
  const visible = !state.pending && Number(state.price) > 0;
  return (
    <details className="pk-order">
      <summary>
        <strong>{state.name}</strong> · {state.sku} · <strong>{priceText(Number(state.price))}</strong>
        {' · '}<span className={`pk-st ${state.in_stock ? 'pk-st-odeme-alindi' : 'pk-st-iptal'}`}>{state.in_stock ? 'Stokta' : 'Tükendi'}</span>
        {state.admin_hidden ? <> <span className="pk-st pk-st-iptal">Gizli</span></> : !visible ? <> <span className="pk-st">Sitede görünmüyor</span></> : null}
        {manual && <> <span className="pk-st pk-st-dekont">Elle düzenlendi</span></>}
      </summary>
      <div className="pk-order-body">
        <p className="pk-meta">
          Kaynak: {state.source} · Kategori: {state.group_name || state.group_slug} · Kaynak fiyatı: {priceText(Number(state.source_price))} · Kaynakta {state.source_in_stock ? 'stokta' : 'stok dışı'}
          {state.hold_pending && !state.admin_hidden ? ' · Açıklaması yazılana kadar bekliyor' : ''}
          {visible && <> · <a href={`/urun/${encodeURIComponent(state.slug)}`} target="_blank" rel="noopener">Sitede aç<span className="pk-sr"> ({state.name}, yeni sekmede)</span></a></>}
        </p>
        <form className="pk-form pk-inline" onSubmit={save}>
          <label>Elle fiyat (TL, KDV dahil)<input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Boş: kaynak fiyatı" maxLength={14} /></label>
          <label>Stok<select value={stock} onChange={(e) => setStock(e.target.value)}>{STOCK.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label className="pk-check"><input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} /> Sitede gizle</label>
          <button disabled={busy}>Kaydet</button>
        </form>
        <p className="pk-meta">Elle girilen değerler eşitlemede korunur; kaynaktan gelen fiyat ve stok arka planda güncellenmeye devam eder. Alanı boşaltıp &quot;Kaynağa göre&quot; seçerseniz son kaynak değerine döner. Kaynak fiyatı 0 olan ürün, elle fiyat ve stok girilse de satışa açılmaz.</p>
        {msg && <p className={msg === 'Kaydedildi.' ? 'pk-note' : 'pk-error'} role="status">{msg}</p>}
      </div>
    </details>
  );
}

export default function AdminProducts({ products }) {
  if (!products.length) return <p>Bu süzgeçte ürün yok.</p>;
  return <div className="pk-orders">{products.map((p) => <Row key={p.id} p={p} />)}</div>;
}
