'use client';
import { useEffect, useState } from 'react';
import { priceNote } from '@/lib/ui-money.js';
import { Card } from './Vitrin.js';
import { AddToCart } from './Cart.js';
import { AlertForm } from './ProductForms.js';
import { useFavorites, renameFavorites } from './Favorites.js';


async function loadProducts(ids) {
  try {
    const res = await fetch('/api/hesap/favori-urunler', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids }) });
    return await res.json();
  } catch {
    return { ok: false, error: 'Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.' };
  }
}

/** Favoriler sayfası: ürünler mevcut kart düzeniyle, güncel fiyat ve stokla; "Sepete ekle" ve fiyat/stok bildirimi. */
export default function FavoritesView({ member }) {
  const { ids, ready } = useFavorites(member);
  const [data, setData] = useState(null); // { products, forIds } | { error }
  // Ürün bilgisi kimlik kümesi değiştiğinde yeniden alınır; çıkarılan ürün listeden hemen düşer (yeni istek yapılmaz).
  const key = ids.join(',');
  const known = data?.forIds ? ids.every((id) => data.forIds.includes(id)) : false;
  useEffect(() => {
    if (!ready || known) return undefined;
    if (!ids.length) {
      setData({ products: [], forIds: [] });
      return undefined;
    }
    let live = true;
    loadProducts(ids).then((r) => {
      if (!live) return;
      // Eski kimlikli favori (yerine yeni ürün eklenmiş): misafir listesi yerinde güncellenir; yeni kimlik kümesiyle yeniden yüklenir.
      if (r.ok && r.renamed?.length) renameFavorites(r.renamed);
      setData(r.ok ? { products: r.products || [], forIds: [...ids, ...(r.renamed || []).map((x) => x.to)] } : { error: r.error || 'Favoriler yüklenemedi.' });
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready]);

  if (!ready || !data) return <p className="pk-meta">Favorileriniz yükleniyor…</p>;
  if (data.error) return <p className="pk-error" role="alert">{data.error}</p>;
  const list = (data.products || []).filter((p) => ids.includes(p.id));
  const hidden = ids.filter((id) => data.forIds.includes(id)).length - list.length;
  if (!ids.length) {
    return (
      <div className="pk-empty">
        <p>Favori listeniz boş. Ürün kartlarındaki ve ürün sayfasındaki kalp düğmesiyle ürünleri buraya ekleyebilirsiniz.</p>
        <a className="pk-btn" href="/">Ürünlere göz atın</a>
      </div>
    );
  }
  return (
    <>
      <p className="pk-meta"><strong>{list.length}</strong> ürün{hidden > 0 ? ` · ${hidden} ürün şu an satışta olmadığı için gösterilmiyor` : ''}</p>
      <ul className="pk-grid pk-fav-grid">
        {list.map((p) => (
          <Card key={p.id} p={p} heading="h2" label={p.groupName}>
            {p.quote ? (
              <a className="pk-btn" href={`/urun/${p.slug}#teklif`}>Fiyat teklifi al</a>
            ) : (
              <>
                <AddToCart sku={p.sku} inStock={p.inStock} info={{ name: p.name, thumb: p.thumb || '', price: p.price, note: priceNote(p.price, { auto: p.auto === true }) }} />
                <AlertForm slug={p.slug} inStock={p.inStock} />
              </>
            )}
          </Card>
        ))}
      </ul>
    </>
  );
}
