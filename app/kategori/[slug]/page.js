import { notFound } from 'next/navigation';
import CategoryView from '@/components/CategoryView.js';
import { headers } from 'next/headers';
import { categoryPage, categoryMeta, categoryListedCount, relatedCategories } from '@/lib/catalog.js';
import { categoryDescription, categoryCrumbLd, pageOpenGraph } from '@/lib/seo.js';
import groups from '@/lib/sync/groups.js';
import { parsePage, pageHref, parseCatFilters, isFiltered } from '@/lib/rows.js';

export const dynamic = 'force-dynamic';
const allLabels = Object.fromEntries(groups.map((g) => [g.slug, g.name]));

export async function generateMetadata({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  const page = parsePage(sp.sayfa) || 1;
  const name = Object.hasOwn(allLabels, slug) ? allLabels[slug] : null;
  if (!name) return {};
  // Süzülmüş adresler dizine alınmaz; canonical yalın kategori sayfasıdır.
  if (isFiltered(parseCatFilters(sp))) return { title: `${name} fiyatları`, robots: { index: false, follow: true }, alternates: { canonical: `/kategori/${slug}` }, openGraph: pageOpenGraph(`/kategori/${slug}`) };
  // Her sayfa kendi adresini canonical gösterir (1. sayfa yalın adres); başlıkta sayfa numarası yer alır.
  const suffix = page > 1 ? ` – Sayfa ${page}` : '';
  // Meta açıklama kategori yazısından (düz metin, ≤155 karakter); yazı yoksa ya da okunamazsa genel şablon. 2. sayfadan sonra şablon
  // (aynı açıklama sayfalar arasında tekrar etmesin).
  const fallback = `${name}: KDV dahil güncel peşin fiyatlar.${page > 1 ? ` Sayfa ${page}.` : ''}`;
  const cat = page === 1 ? await categoryMeta(slug).catch(() => null) : null;
  // Ürünü kalmamış (ürünleri başka kategorilere taşınmış) kategori sayfası açık kalır ama dizine alınmaz.
  const empty = page === 1 && (await categoryListedCount(slug).catch(() => 1)) === 0;
  if (empty) return { title: `${name} fiyatları`, robots: { index: false, follow: true }, alternates: { canonical: `/kategori/${slug}` }, openGraph: pageOpenGraph(`/kategori/${slug}`) };
  return { title: `${name} fiyatları${suffix}`, description: categoryDescription(cat?.description_html, fallback), alternates: { canonical: pageHref(`/kategori/${slug}`, page) }, openGraph: pageOpenGraph(pageHref(`/kategori/${slug}`, page)) };
}

export default async function CategoryPage({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  const page = parsePage(sp.sayfa);
  const data = page && /^[a-z0-9-]{1,60}$/.test(slug) ? await categoryPage(slug, null, page, parseCatFilters(sp)) : null;
  if (!data) notFound();
  // Boş kategori: aynı menü başlığındaki dolu kategoriler önerilir (components/CategoryView.js).
  if (data.total === 0 && !isFiltered(data.filters)) data.related = await relatedCategories(slug).catch(() => []);
  const nonce = (await headers()).get('x-nonce') || undefined;
  const crumbLd = categoryCrumbLd(process.env.APP_URL || 'https://pesinkaca.com', data.category);
  return (
    <>
      <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: JSON.stringify(crumbLd).replace(/</g, '\\u003c') }} />
      <CategoryView data={data} />
    </>
  );
}
