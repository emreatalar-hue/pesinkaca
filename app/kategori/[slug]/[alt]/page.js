import { notFound } from 'next/navigation';
import CategoryView from '@/components/CategoryView.js';
import { categoryPage, subgroupName } from '@/lib/catalog.js';
import groups from '@/lib/sync/groups.js';
import subTexts from '@/data/subgroup-texts.json';
import { parsePage, pageHref, parseCatFilters, isFiltered } from '@/lib/rows.js';

export const dynamic = 'force-dynamic';
const allLabels = Object.fromEntries(groups.map((g) => [g.slug, g.name]));
const SLUG = /^[a-z0-9-]{1,60}$/;
// Arama sonuçlarında görünen uzunluğa göre kısaltır: 160 karakteri aşarsa son cümle ya da kelime sonunda keser.
const short = (t) => {
  if (t.length <= 160) return t;
  const cut = t.slice(0, 160);
  const end = cut.lastIndexOf('. ');
  return end > 80 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}…`;
};

export async function generateMetadata({ params, searchParams }) {
  const { slug, alt } = await params;
  const sp = await searchParams;
  const page = parsePage(sp.sayfa) || 1;
  const suffix = page > 1 ? ` – Sayfa ${page}` : '';
  const group = Object.hasOwn(allLabels, slug) ? allLabels[slug] : null;
  const name = SLUG.test(alt) ? subgroupName(slug, alt) : null;
  if (!group || !name) return {};
  // Süzülmüş adresler dizine alınmaz; canonical yalın alt kategori sayfasıdır.
  if (isFiltered(parseCatFilters(sp))) return { title: `${name} fiyatları · ${group}`, robots: { index: false, follow: true }, alternates: { canonical: `/kategori/${slug}/${alt}` } };
  return { title: `${name} fiyatları · ${group}${suffix}`, description: short((Object.hasOwn(subTexts, slug) && Object.hasOwn(subTexts[slug], alt) && subTexts[slug][alt]) || `${group} / ${name}: kargo ve KDV dahil güncel peşin fiyatlar.`), alternates: { canonical: pageHref(`/kategori/${slug}/${alt}`, page) } };
}

export default async function SubCategoryPage({ params, searchParams }) {
  const { slug, alt } = await params;
  const sp = await searchParams;
  const page = parsePage(sp.sayfa);
  const data = page && SLUG.test(slug) && SLUG.test(alt) ? await categoryPage(slug, alt, page, parseCatFilters(sp)) : null;
  if (!data) notFound();
  return <CategoryView data={data} />;
}
