import Vitrin from '@/components/Vitrin.js';
import { feeText, thresholdText } from '@/lib/ui-money.js';
import Rails from '@/components/Rails.js';
import { homeProducts, homeRails, groupLabels, menuGroups } from '@/lib/catalog.js';
import { FIRST_ROWS } from '@/lib/rows.js';
import { headers } from 'next/headers';
import { toDepartments } from '@/lib/departments.js';
import { SITE_NAME, HOME_TITLE, HOME_DESCRIPTION, websiteJsonLd } from '@/lib/brand.js';

export const dynamic = 'force-dynamic'; // ürünler her açılışta karışık sırada gelir
// Ana sayfa kendi adresini canonical gösterir (izleme parametreli adresler tek adrese toplanır). Başlık/açıklama lib/brand.js'ten.
// openGraph kök düzendekinin yerine geçtiği için site bilgileri burada yeniden verilir.
export const metadata = {
  title: { absolute: HOME_TITLE },
  description: HOME_DESCRIPTION,
  alternates: { canonical: '/' },
  openGraph: { type: 'website', siteName: SITE_NAME, locale: 'tr_TR', url: '/', title: HOME_TITLE, description: HOME_DESCRIPTION },
};

export default async function HomePage() {
  // Vitrinler okunamazsa (ör. veritabanı hatası) ana sayfa tüm ürün listesiyle yine açılır.
  const [rows, rails, menu] = await Promise.all([homeProducts(), homeRails().catch(() => []), menuGroups().catch(() => [])]);
  const stockTotal = menu.reduce((t, g) => t + g.n, 0) || rows.length;
  const groupCounts = rows.reduce((a, r) => ((a[r.group] = (a[r.group] || 0) + 1), a), {});
  const nf = new Intl.NumberFormat('tr-TR');
  // Mobil kategori kısayolları: üst menüdeki ana gruplar sırasıyla, stokta ürünü olan kategoriler (yalnız ≤ 760 px'te görünür).
  const shortcuts = toDepartments(menu).flatMap((d) => d.items);
  const nonce = (await headers()).get('x-nonce') || undefined;
  const siteLd = websiteJsonLd(process.env.APP_URL || 'https://pesinkaca.com');
  return (
    <>
      <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: JSON.stringify(siteLd).replace(/</g, '\\u003c') }} />
      <section className="pk-wrap pk-hero pk-hero-home">
        <div className="pk-hero-text">
          <h1>KDV dahil peşin fiyatlar, tek sayfada.</h1>
          <p className="pk-hero-long">Fiyat sormaya gerek yok: gördüğünüz fiyat KDV dahil güncel peşin fiyattır. {thresholdText()} ve üzeri ürünlerde kargo da dahildir; {thresholdText()} altındaki ürünlerde ürün başına {feeText()} kargo ücreti sepette ayrıca gösterilir.</p>
          {/* Mobilde (≤ 760 px) uzun metin yerine tek satır. */}
          <p className="pk-hero-short">Fiyat sormaya gerek yok, gördüğünüz fiyat KDV dahil.</p>
        </div>
        <ul className="pk-stats" aria-label="Mağaza özeti">
          <li><strong>{nf.format(stockTotal)}</strong><span>ürün stokta</span></li>
          <li><strong>{Object.keys(groupLabels).filter((g) => groupCounts[g]).length}</strong><span>kategori</span></li>
          <li><strong>Günde 3 kez</strong><span><span className="pk-stat-more">fiyat ve stok </span>güncelleme</span></li>
        </ul>
      </section>
      {shortcuts.length > 0 && (
        <nav className="pk-wrap pk-homecats" aria-label="Kategori kısayolları">
          <ul>
            {shortcuts.map((c) => <li key={c.slug}><a href={`/kategori/${c.slug}`}>{c.name}</a></li>)}
          </ul>
        </nav>
      )}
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
