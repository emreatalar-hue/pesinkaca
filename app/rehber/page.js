import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { allGuides, guideDate, guideListLd } from '@/lib/guides.js';

const TITLE = 'Ürün seçim rehberleri';
const DESCRIPTION = 'Sitemizde satılan ürünler için seçim rehberleri: hangi özellik ne işe yarar, hangi model kime uygun, satın almadan önce nelere bakılır.';
const IMAGE = { url: '/opengraph-image.png', width: 1200, height: 630, alt: 'peşin kaça? — KDV dahil peşin fiyatlar' };
export const metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: '/rehber' },
  openGraph: { type: 'website', siteName: 'peşin kaça?', locale: 'tr_TR', url: '/rehber', title: TITLE, description: DESCRIPTION, images: [IMAGE] },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION, images: [IMAGE] },
};
export const dynamic = 'force-dynamic';

export default async function GuidesPage() {
  const guides = allGuides();
  if (!guides.length) notFound(); // yayında rehber yokken bağlantılar da gizlidir
  const nonce = (await headers()).get('x-nonce') || undefined;
  const ld = guideListLd(process.env.APP_URL || 'https://pesinkaca.com');
  return (
    <div className="pk-wrap pk-mid pk-guide">
      <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />
      <nav className="pk-crumbs" aria-label="Konum"><a href="/">Ana sayfa</a> / <span aria-current="page">Rehberler</span></nav>
      <h1>{TITLE}</h1>
      <p className="pk-guide-intro">Doğru ürünü seçmenize yardımcı olacak kısa ve sade rehberler. Her rehber, sitemizde satılan bir ürün grubunu anlatır.</p>
      <ul className="pk-guide-list">
        {guides.map((g) => (
          <li key={g.slug}>
            <small>{g.topic}</small>
            <h2><a href={`/rehber/${g.slug}`}>{g.title}</a></h2>
            <p>{g.description}</p>
            <small>Güncelleme: <time dateTime={g.updated}>{guideDate(g.updated)}</time></small>
          </li>
        ))}
      </ul>
    </div>
  );
}
