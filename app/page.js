import Vitrin from '@/components/Vitrin.js';
import Rails from '@/components/Rails.js';
import { homeProducts, homeRails, groupLabels } from '@/lib/catalog.js';
import { FIRST_ROWS } from '@/lib/rows.js';

export const dynamic = 'force-dynamic'; // ürünler her açılışta karışık sırada gelir

export default async function HomePage() {
  // Vitrinler okunamazsa (ör. veritabanı hatası) ana sayfa tüm ürün listesiyle yine açılır.
  const [rows, rails] = await Promise.all([homeProducts(), homeRails().catch(() => [])]);
  const groupCounts = rows.reduce((a, r) => ((a[r.group] = (a[r.group] || 0) + 1), a), {});
  const nf = new Intl.NumberFormat('tr-TR');
  return (
    <>
      <section className="pk-wrap pk-hero pk-hero-home">
        <div className="pk-hero-text">
          <h1>200.000 TL altındaki tüm ürünler, kargo ve KDV dahil peşin fiyatıyla tek sayfada.</h1>
          <p>Fiyat sormaya gerek yok: gördüğünüz fiyat, kargo ve KDV dahil güncel peşin fiyattır. Ek masraf çıkmaz.</p>
        </div>
        <ul className="pk-stats" aria-label="Mağaza özeti">
          <li><strong>{nf.format(rows.length)}</strong><span>stokta, 200.000 TL altı</span></li>
          <li><strong>{Object.keys(groupLabels).filter((g) => groupCounts[g]).length}</strong><span>kategori</span></li>
          <li><strong>Günde 3 kez</strong><span>fiyat ve stok güncelleme</span></li>
        </ul>
      </section>
      <Rails rails={rails} />
      <Vitrin
        rows={rows.slice(0, FIRST_ROWS)}
        moreUrl={rows.length > FIRST_ROWS ? '/api/shop/list?k=home' : null}
        total={rows.length}
        groupCounts={groupCounts}
        labels={groupLabels} />
    </>
  );
}
