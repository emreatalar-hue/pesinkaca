import { headers } from 'next/headers';
import { infoCrumbLd } from '@/lib/seo.js';

/** Kurumsal / yasal sayfaların konum yolu (Ana sayfa / Sayfa) ve aynı yolun BreadcrumbList verisi. */
export default async function InfoCrumbs({ name, path }) {
  const nonce = (await headers()).get('x-nonce') || undefined;
  const ld = infoCrumbLd(process.env.APP_URL || 'https://pesinkaca.com', name, path);
  return (
    <>
      <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />
      <nav className="pk-crumbs" aria-label="Konum"><a href="/">Ana sayfa</a> / <span aria-current="page">{name}</span></nav>
    </>
  );
}
