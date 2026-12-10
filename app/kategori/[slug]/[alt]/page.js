import { notFound } from 'next/navigation';
import CategoryView from '@/components/CategoryView.js';
import { categoryPage, subgroupName } from '@/lib/catalog.js';
import groups from '@/lib/sync/groups.js';

export const dynamic = 'force-dynamic';
const allLabels = Object.fromEntries(groups.map((g) => [g.slug, g.name]));
const SLUG = /^[a-z0-9-]{1,60}$/;

export async function generateMetadata({ params }) {
  const { slug, alt } = await params;
  const group = allLabels[slug];
  const name = SLUG.test(alt) ? subgroupName(slug, alt) : null;
  if (!group || !name) return {};
  return { title: `${name} fiyatları · ${group}`, description: `${group} / ${name}: kargo ve KDV dahil güncel peşin fiyatlar.`, alternates: { canonical: `/kategori/${slug}/${alt}` } };
}

export default async function SubCategoryPage({ params }) {
  const { slug, alt } = await params;
  const data = SLUG.test(slug) && SLUG.test(alt) ? await categoryPage(slug, alt) : null;
  if (!data) notFound();
  return <CategoryView data={data} />;
}
