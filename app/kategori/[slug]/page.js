import { notFound } from 'next/navigation';
import Vitrin from '@/components/Vitrin.js';
import { categoryPage, groupLabels } from '@/lib/catalog.js';
import groups from '@/lib/sync/groups.js';

export const dynamic = 'force-dynamic';
const allLabels = Object.fromEntries(groups.map((g) => [g.slug, g.name]));

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const name = allLabels[slug];
  return name ? { title: `${name} fiyatları`, description: `${name}: kargo ve KDV dahil güncel peşin fiyatlar.`, alternates: { canonical: `/kategori/${slug}` } } : {};
}

export default async function CategoryPage({ params }) {
  const { slug } = await params;
  const data = /^[a-z0-9-]{1,60}$/.test(slug) ? await categoryPage(slug) : null;
  if (!data) notFound();
  return (
    <>
      <section className="pk-wrap pk-hero">
        <h1>{data.category.name}</h1>
        {/* Kategori yazısı yalnızca yönetici ya da eşitleme tarafından yazılır ve kayıt sırasında temizlenir. */}
        <div className="pk-prose" dangerouslySetInnerHTML={{ __html: data.category.description_html }} />
      </section>
      <Vitrin rows={data.rows} labels={{ ...groupLabels, ...allLabels }} showGroups={false} mixedLabel="Önerilen" />
    </>
  );
}
