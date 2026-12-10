import { notFound } from 'next/navigation';
import CategoryView from '@/components/CategoryView.js';
import { categoryPage } from '@/lib/catalog.js';
import groups from '@/lib/sync/groups.js';

export const dynamic = 'force-dynamic';
const allLabels = Object.fromEntries(groups.map((g) => [g.slug, g.name]));

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const name = Object.hasOwn(allLabels, slug) ? allLabels[slug] : null;
  return name ? { title: `${name} fiyatları`, description: `${name}: kargo ve KDV dahil güncel peşin fiyatlar.`, alternates: { canonical: `/kategori/${slug}` } } : {};
}

export default async function CategoryPage({ params }) {
  const { slug } = await params;
  const data = /^[a-z0-9-]{1,60}$/.test(slug) ? await categoryPage(slug) : null;
  if (!data) notFound();
  return <CategoryView data={data} />;
}
