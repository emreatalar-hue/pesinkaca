import { notFound, redirect } from 'next/navigation';
import CategoryView from '@/components/CategoryView.js';
import { headers } from 'next/headers';
import { categoryPage, subgroupName, subgroupStats } from '@/lib/catalog.js';
import { categoryDescription, categoryCrumbLd, pageOpenGraph, subCategoryDescription, subCategoryTitle } from '@/lib/seo.js';
import groups from '@/lib/sync/groups.js';
import { hasTwinName } from '@/lib/sync/subgroups.js';
import { isMarineGroup } from '@/lib/sync/marintek-cats.js';
import subTexts from '@/data/subgroup-texts.json';
import { parsePage, pageHref, parseCatFilters, isFiltered } from '@/lib/rows.js';

export const dynamic = 'force-dynamic';
const allLabels = Object.fromEntries(groups.map((g) => [g.slug, g.name]));
const SLUG = /^[a-z0-9-]{1,60}$/;

export async function generateMetadata({ params, searchParams }) {
  const { slug, alt } = await params;
  const sp = await searchParams;
  const page = parsePage(sp.sayfa) || 1;
  const suffix = page > 1 ? ` – Sayfa ${page}` : '';
  const group = Object.hasOwn(allLabels, slug) ? allLabels[slug] : null;
  const name = SLUG.test(alt) ? subgroupName(slug, alt) : null;
  if (!group || !name) return {};
  const twin = hasTwinName(slug, alt);
  // Süzülmüş adresler dizine alınmaz; canonical yalın alt kategori sayfasıdır.
  if (isFiltered(parseCatFilters(sp))) return { title: subCategoryTitle(name, group, { twin }), robots: { index: false, follow: true }, alternates: { canonical: `/kategori/${slug}/${alt}` }, openGraph: pageOpenGraph(`/kategori/${slug}/${alt}`) };
  // Meta açıklama: alt kategorinin kendi yazısı (yalnız 1. sayfa); yoksa canlı veriden (stok, marka, en düşük fiyat). Veri okunamazsa eksik parça atlanır.
  const text = page === 1 && Object.hasOwn(subTexts, slug) && Object.hasOwn(subTexts[slug], alt) ? subTexts[slug][alt] : '';
  const stats = text ? null : await subgroupStats(slug, alt).catch(() => null);
  return {
    title: subCategoryTitle(name, group, { twin, suffix }),
    description: categoryDescription(text, subCategoryDescription({ name, group, marine: isMarineGroup(slug), stats, page })),
    alternates: { canonical: pageHref(`/kategori/${slug}/${alt}`, page) },
    openGraph: pageOpenGraph(pageHref(`/kategori/${slug}/${alt}`, page)),
  };
}

export default async function SubCategoryPage({ params, searchParams }) {
  const { slug, alt } = await params;
  const sp = await searchParams;
  const page = parsePage(sp.sayfa);
  const data = page && SLUG.test(slug) && SLUG.test(alt) ? await categoryPage(slug, alt, page, parseCatFilters(sp)) : null;
  if (!data) notFound();
  // Ürünü kalmamış alt kategori (ürünleri başka alt kategoriye ya da kategoriye taşınmış; ör. /kategori/tarim/diger) boş sayfa yerine
  // kategorinin kendisine geçici olarak yönlenir: alt kategori yeniden dolarsa adres kendiliğinden açılır.
  if (data.total === 0 && !isFiltered(data.filters)) redirect(`/kategori/${slug}`);
  const nonce = (await headers()).get('x-nonce') || undefined;
  const crumbLd = categoryCrumbLd(process.env.APP_URL || 'https://pesinkaca.com', data.category, data.sub);
  return (
    <>
      <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: JSON.stringify(crumbLd).replace(/</g, '\\u003c') }} />
      <CategoryView data={data} />
    </>
  );
}
