import { notFound } from 'next/navigation';
import CategoryView from '@/components/CategoryView.js';
import { categoryPage } from '@/lib/catalog.js';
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
  if (isFiltered(parseCatFilters(sp))) return { title: `${name} fiyatları`, robots: { index: false, follow: true }, alternates: { canonical: `/kategori/${slug}` } };
  // Her sayfa kendi adresini canonical gösterir (1. sayfa yalın adres); başlıkta sayfa numarası yer alır.
  const suffix = page > 1 ? ` – Sayfa ${page}` : '';
  return { title: `${name} fiyatları${suffix}`, description: `${name}: kargo ve KDV dahil güncel peşin fiyatlar.${page > 1 ? ` Sayfa ${page}.` : ''}`, alternates: { canonical: pageHref(`/kategori/${slug}`, page) } };
}

export default async function CategoryPage({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  const page = parsePage(sp.sayfa);
  const data = page && /^[a-z0-9-]{1,60}$/.test(slug) ? await categoryPage(slug, null, page, parseCatFilters(sp)) : null;
  if (!data) notFound();
  return <CategoryView data={data} />;
}
