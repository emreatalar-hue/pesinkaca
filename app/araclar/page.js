import { headers } from 'next/headers';
import { TOOLS, TOOLS_PATH } from '@/lib/araclar/tools.js';
import ToolCards from '@/components/araclar/ToolCards.js';

// Hesaplama araçları (Emre'nin isteği, 2027-01-01: Agro Makine önizlemesindeki araçlar; lib/araclar, components/araclar).
const TITLE = 'Hesaplama araçları';
const DESCRIPTION = 'Su motoru, jeneratör, fidan, ilaçlama ve zeytin hasadı için ücretsiz hesaplama araçları: ihtiyacınızı ölçün, stokta uygun modelleri görün.';
const IMAGE = { url: '/opengraph-image.png', width: 1200, height: 630, alt: 'peşin kaça? — KDV dahil peşin fiyatlar' };
export const metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: TOOLS_PATH },
  openGraph: { type: 'website', siteName: 'peşin kaça?', locale: 'tr_TR', url: TOOLS_PATH, title: TITLE, description: DESCRIPTION, images: [IMAGE] },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION, images: [IMAGE] },
};

export default async function ToolsPage() {
  const nonce = (await headers()).get('x-nonce') || undefined;
  const base = process.env.APP_URL || 'https://pesinkaca.com';
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [{ name: 'Ana sayfa', item: `${base}/` }, { name: TITLE, item: `${base}${TOOLS_PATH}` }].map((x, i) => ({ '@type': 'ListItem', position: i + 1, ...x })),
  };
  return (
    <div className="pk-wrap pk-mid pk-tools-page">
      <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />
      <nav className="pk-crumbs" aria-label="Konum"><a href="/">Ana sayfa</a> / <span aria-current="page">{TITLE}</span></nav>
      <h1>{TITLE}</h1>
      <p className="pk-guide-intro">Makineyi almadan önce ihtiyacınızı ölçün. Birkaç bilgi girin; sonucu, hesabın nasıl yapıldığını ve stokta uygun modelleri görün.</p>
      <ToolCards tools={TOOLS} />
    </div>
  );
}
