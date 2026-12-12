import Vitrin from '@/components/Vitrin.js';
import Rails from '@/components/Rails.js';
import { homeProducts, homeRails, groupLabels, menuGroups } from '@/lib/catalog.js';
import { FIRST_ROWS } from '@/lib/rows.js';
import { thresholdText, feeText } from '@/lib/shipping.js';

export const dynamic = 'force-dynamic'; // ürünler her açılışta karışık sırada gelir
// Ana sayfa kendi adresini canonical gösterir (izleme parametreli adresler tek adrese toplanır). Başlık/açıklama kök düzenden gelir.
export const metadata = { alternates: { canonical: '/' } };

export default async function HomePage() {
  // Vitrinler okunamazsa (ör. veritabanı hatası) ana sayfa tüm ürün listesiyle yine açılır.
  const [rows, rails, menu] = await Promise.all([homeProducts(), homeRails().catch(() => []), menuGroups().catch(() => [])]);
  const stockTotal = menu.reduce((t, g) => t + g.n, 0) || rows.length;
  const groupCounts = rows.reduce((a, r) => ((a[r.group] = (a[r.group] || 0) + 1), a), {});
  const nf = new Intl.NumberFormat('tr-TR');
  return (
    <>
      <section className="pk-wrap pk-hero pk-hero-home">
        <div className="pk-hero-text">
          <h1>KDV dahil peşin fiyatlar, tek sayfada.</h1>
          <p>Fiyat sormaya gerek yok: gördüğünüz fiyat KDV dahil güncel peşin fiyattır. {thresholdText()} ve üzeri ürünlerde kargo da dahildir; {thresholdText()} altındaki ürünlerde ürün başına {feeText()} kargo ücreti sepette ayrıca gösterilir.</p>
        </div>
        <ul className="pk-stats" aria-label="Mağaza özeti">
          <li><strong>{nf.format(stockTotal)}</strong><span>ürün stokta</span></li>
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
        labels={groupLabels}
        eager={rails.length ? 0 : 4} />
    </>
  );
}
