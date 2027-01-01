import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { TOOLS, TOOLS_PATH, toolBySlug, toolPath } from '@/lib/araclar/tools.js';
import { toolProducts } from '@/lib/araclar/katalog.js';
import { sellerInfo } from '@/lib/shop.js';
import SuMotoru from '@/components/araclar/SuMotoru.js';
import Jenerator from '@/components/araclar/Jenerator.js';
import Fidan from '@/components/araclar/Fidan.js';
import Ilaclama from '@/components/araclar/Ilaclama.js';
import Hasat from '@/components/araclar/Hasat.js';
import Metin, { FAQ } from '@/components/araclar/Metin.js';
import ToolCards from '@/components/araclar/ToolCards.js';

export const dynamic = 'force-dynamic';
const COMPONENTS = { su: SuMotoru, jen: Jenerator, fidan: Fidan, ilac: Ilaclama, hasat: Hasat };
const IMAGE = { url: '/opengraph-image.png', width: 1200, height: 630, alt: 'peşin kaça? — KDV dahil peşin fiyatlar' };

export async function generateMetadata({ params }) {
  const t = toolBySlug((await params).slug);
  if (!t) return {};
  const url = toolPath(t);
  return {
    title: t.seoTitle,
    description: t.description,
    alternates: { canonical: url },
    openGraph: { type: 'website', siteName: 'peşin kaça?', locale: 'tr_TR', url, title: t.name, description: t.description, images: [IMAGE] },
    twitter: { card: 'summary_large_image', title: t.name, description: t.description, images: [IMAGE] },
  };
}

export default async function ToolPage({ params }) {
  const t = toolBySlug((await params).slug);
  if (!t) notFound();
  // Ürünler okunamazsa araç yine çalışır (öneri yerine iletişim notu görünür).
  const products = await toolProducts(t.key).catch(() => []);
  const seller = sellerInfo();
  const nonce = (await headers()).get('x-nonce') || undefined;
  const base = process.env.APP_URL || 'https://pesinkaca.com';
  const Tool = COMPONENTS[t.key];
  const ld = [
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [{ name: 'Ana sayfa', item: `${base}/` }, { name: 'Hesaplama araçları', item: `${base}${TOOLS_PATH}` }, { name: t.name, item: `${base}${toolPath(t)}` }].map((x, i) => ({ '@type': 'ListItem', position: i + 1, ...x })),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: FAQ[t.key].map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
    },
  ];
  return (
    <div className="pk-wrap pk-tool-page">
      {ld.map((x) => <script key={x['@type']} type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: JSON.stringify(x).replace(/</g, '\\u003c') }} />)}
      <nav className="pk-crumbs" aria-label="Konum"><a href="/">Ana sayfa</a> / <a href={TOOLS_PATH}>Hesaplama araçları</a> / <span className="pk-crumb-current" aria-current="page">{t.name}</span></nav>
      <header className="pk-tool-head">
        <h1>{t.name}</h1>
        <p>{t.lead}</p>
      </header>
      <Tool products={products} wa={seller.mobile || ''} all={t.all} />
      <Metin tool={t.key} />
      <section className="pk-tool-others">
        <h2>Diğer hesaplama araçları</h2>
        <ToolCards tools={TOOLS.filter((x) => x.key !== t.key)} heading="h3" />
      </section>
    </div>
  );
}
