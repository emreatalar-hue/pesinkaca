import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { Card } from '@/components/Vitrin.js';
import { guideProducts } from '@/lib/catalog.js';
import { allGuides, guideBySlug, guideDate, guideLd } from '@/lib/guides.js';
import { organizationLd } from '@/lib/seo.js';
import { sellerInfo } from '@/lib/shop.js';
import groups from '@/lib/sync/groups.js';

export const dynamic = 'force-dynamic';
const labels = Object.fromEntries(groups.map((g) => [g.slug, g.name]));
const IMAGE = { url: '/opengraph-image.png', width: 1200, height: 630, alt: 'peşin kaça? — KDV dahil peşin fiyatlar' };

export async function generateMetadata({ params }) {
  const g = guideBySlug((await params).slug);
  if (!g) return {};
  const url = `/rehber/${g.slug}`;
  return {
    title: g.seoTitle,
    description: g.description,
    alternates: { canonical: url },
    openGraph: { type: 'article', siteName: 'peşin kaça?', locale: 'tr_TR', url, title: g.title, description: g.description, publishedTime: g.published, modifiedTime: g.updated, images: [IMAGE] },
    twitter: { card: 'summary_large_image', title: g.title, description: g.description, images: [IMAGE] },
  };
}

export default async function GuidePage({ params }) {
  const g = guideBySlug((await params).slug);
  if (!g) notFound();
  // Ürünler okunamazsa rehber yine açılır.
  const products = await guideProducts(g.related).catch(() => []);
  const others = allGuides().filter((x) => x.slug !== g.slug).slice(0, 6);
  const nonce = (await headers()).get('x-nonce') || undefined;
  const base = process.env.APP_URL || 'https://pesinkaca.com';
  const ld = guideLd(base, g, organizationLd(sellerInfo(), base));
  return (
    <div className="pk-wrap pk-mid pk-guide">
      {ld.map((x) => <script key={x['@type']} type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: JSON.stringify(x).replace(/</g, '\\u003c') }} />)}
      <nav className="pk-crumbs" aria-label="Konum"><a href="/">Ana sayfa</a> / <a href="/rehber">Rehberler</a> / <span className="pk-crumb-current" aria-current="page">{g.title}</span></nav>
      <article>
        <h1>{g.title}</h1>
        <p className="pk-meta">Güncelleme: <time dateTime={g.updated}>{guideDate(g.updated)}</time></p>
        <section className="pk-guide-answer" aria-labelledby="kisa-cevap">
          <h2 id="kisa-cevap">Kısa cevap</h2>
          <p>{g.answer}</p>
        </section>
        <nav className="pk-guide-toc" aria-label="İçindekiler">
          <strong>İçindekiler</strong>
          <ul>
            {g.sections.map((s) => <li key={s.id}><a href={`#${s.id}`}>{s.h2}</a></li>)}
            {g.faq.length > 0 && <li><a href="#sik-sorulanlar">Sık sorulanlar</a></li>}
            {products.length > 0 && <li><a href="#urunler">İlgili ürünler</a></li>}
          </ul>
        </nav>
        {g.sections.map((s) => (
          <section key={s.id}>
            <h2 id={s.id}>{s.h2}</h2>
            {/* HTML lib/guides.js guideHtml ile temizlenir (yalnız izinli etiketler, yalnız site içi bağlantı). */}
            <div className="pk-prose" dangerouslySetInnerHTML={{ __html: s.html }} />
          </section>
        ))}
        {g.faq.length > 0 && (
          <section className="pk-guide-faq">
            <h2 id="sik-sorulanlar">Sık sorulanlar</h2>
            {g.faq.map((f) => <div key={f.q} className="pk-prose"><h3>{f.q}</h3><p>{f.a}</p></div>)}
          </section>
        )}
        {g.sources.length > 0 && (
          <section>
            <h2>Kaynaklar</h2>
            <ul className="pk-guide-links">{g.sources.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.title}</a></li>)}</ul>
          </section>
        )}
      </article>
      {products.length > 0 && (
        <section>
          <h2 id="urunler">İlgili ürünler</h2>
          <ul className="pk-grid">{products.map((p) => <Card key={p.id} p={p} label={labels[p.group] || ''} />)}</ul>
        </section>
      )}
      {g.related.length > 0 && (
        <section>
          <h2>İlgili kategoriler</h2>
          <ul className="pk-guide-links">{g.related.map((r) => <li key={`${r.group}/${r.sub || ''}`}><a href={`/kategori/${r.group}${r.sub ? `/${r.sub}` : ''}`}>{r.label}</a></li>)}</ul>
        </section>
      )}
      {others.length > 0 && (
        <section>
          <h2>Diğer rehberler</h2>
          <ul className="pk-guide-links">{others.map((x) => <li key={x.slug}><a href={`/rehber/${x.slug}`}>{x.title}</a></li>)}</ul>
        </section>
      )}
    </div>
  );
}
