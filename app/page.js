import Vitrin from '@/components/Vitrin.js';
import { homeProducts, groupLabels } from '@/lib/catalog.js';

export const dynamic = 'force-dynamic'; // ürünler her açılışta karışık sırada gelir

export default async function HomePage() {
  const rows = await homeProducts();
  return (
    <>
      <section className="pk-wrap pk-hero">
        <h1>200.000 TL altındaki tüm ürünler, kargo ve KDV dahil peşin fiyatıyla tek sayfada.</h1>
        <p>Fiyat sormaya gerek yok: gördüğünüz fiyat, kargo ve KDV dahil güncel peşin fiyattır. Ek masraf çıkmaz.</p>
      </section>
      <Vitrin rows={rows} labels={groupLabels} />
    </>
  );
}
