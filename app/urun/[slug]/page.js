import { notFound } from 'next/navigation';
import { headers } from 'next/headers';
import { productBySlug, relatedProducts, subgroupName } from '@/lib/catalog.js';
import { sellerInfo } from '@/lib/shop.js';
import StickyBuy from '@/components/StickyBuy.js';
import { telHref, waHref } from '@/lib/contact.js';
import { Card } from '@/components/Vitrin.js';
import { priceText } from '@/lib/format.js';
import { AddToCart } from '@/components/Cart.js';
import SafeImg from '@/components/SafeImg.js';
import groups from '@/lib/sync/groups.js';

export const dynamic = 'force-dynamic';
const labels = Object.fromEntries(groups.map((g) => [g.slug, g.name]));
const plain = (html) => String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const load = (slug) => (/^[a-z0-9-]{1,160}$/.test(slug) ? productBySlug(slug) : null);

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const p = await load(slug);
  if (!p) return {};
  return {
    title: `${p.name} fiyatı: ${priceText(Number(p.price))}`,
    description: (plain(p.short_html) || plain(p.description_html)).slice(0, 155),
    alternates: { canonical: `/urun/${p.slug}` },
    openGraph: { title: p.name, images: p.images?.[0] ? [p.images[0]] : [] },
  };
}

export default async function ProductPage({ params }) {
  const { slug } = await params;
  const p = await load(slug);
  if (!p) notFound();
  const related = await relatedProducts(p);
  const subName = p.subgroup && p.subgroup !== 'diger' ? subgroupName(p.group_slug, p.subgroup) : null;
  const nonce = (await headers()).get('x-nonce') || undefined;
  const seller = sellerInfo();
  const base = process.env.APP_URL || 'https://pesinkaca.com';
  const crumbLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { name: 'Ana sayfa', item: `${base}/` },
      { name: labels[p.group_slug] || p.group_slug, item: `${base}/kategori/${p.group_slug}` },
      ...(subName ? [{ name: subName, item: `${base}/kategori/${p.group_slug}/${p.subgroup}` }] : []),
      { name: p.name },
    ].map((x, i) => ({ '@type': 'ListItem', position: i + 1, ...x })),
  };
  const price = Number(p.price);
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: p.name,
    sku: p.sku,
    image: p.images,
    description: plain(p.short_html) || plain(p.description_html).slice(0, 500),
    ...(p.brand ? { brand: { '@type': 'Brand', name: p.brand } } : {}),
    offers: {
      '@type': 'Offer',
      price: price.toFixed(2),
      priceCurrency: 'TRY',
      availability: p.in_stock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      url: `${process.env.APP_URL || ''}/urun/${p.slug}`,
      shippingDetails: { '@type': 'OfferShippingDetails', shippingRate: { '@type': 'MonetaryAmount', value: 0, currency: 'TRY' }, shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'TR' } },
    },
  };
  return (
    <div className="pk-wrap pk-product">
      {/* JSON içindeki "<" kaçırılır; ürün metni betik etiketini kapatamaz. */}
      <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: JSON.stringify(crumbLd).replace(/</g, '\\u003c') }} />
      <nav className="pk-crumbs" aria-label="Konum">
        <a href="/">Ana sayfa</a> / <a href={`/kategori/${p.group_slug}`}>{labels[p.group_slug]}</a>{subName && <> / <a href={`/kategori/${p.group_slug}/${p.subgroup}`}>{subName}</a></>} / <span>{p.sku}</span>
      </nav>
      <div className="pk-product-top">
        <div className="pk-gallery">
          {(p.images?.length ? p.images : [p.thumb]).filter(Boolean).map((src, i) => (
            <SafeImg key={src} src={src} alt={i === 0 ? p.name : ''} loading={i === 0 ? 'eager' : 'lazy'} />
          ))}
        </div>
        <div className="pk-summary">
          <div className="pk-sku">{labels[p.group_slug]} · Kod: {p.sku}</div>
          <h1>{p.name}</h1>
          <div className="pk-pricebox" id="pk-pricebox">
            <div className="pk-price pk-price-lg"><span>{priceText(price)}</span> <small>{p.price_label || 'peşin fiyat'} · kargo ve KDV dahil</small></div>
            <p><span className={`pk-stock pk-static ${p.in_stock ? 'is-in' : 'is-out'}`}>{p.in_stock ? 'Stokta' : 'Stokta yok'}</span></p>
            <AddToCart sku={p.sku} inStock={p.in_stock} />
            <ul className="pk-trust">
              <li>Kargo ücretsiz, faturalı satış</li>
              <li>Ödeme havale / EFT ile; banka hesapları {seller.title || 'şirketimiz'} adına</li>
              <li>Teslimattan sonra 14 gün içinde cayma hakkı</li>
            </ul>
            {(seller.mobile || seller.phone) && (
              <p className="pk-meta pk-ask">
                Sorunuz mu var?{' '}
                {seller.mobile && <a className="pk-wa" href={waHref(seller.mobile, `Merhaba, ${p.name} (Kod: ${p.sku}) hakkında bilgi almak istiyorum.`)} target="_blank" rel="noopener noreferrer">WhatsApp'tan sorun</a>}
                {seller.mobile && seller.phone && ' · '}
                {seller.phone && <a href={telHref(seller.phone)}>{seller.phone}</a>}
              </p>
            )}
          </div>
          {/* Açıklamalar eşitleme sırasında sanitize-html ile temizlenerek kaydedilir. */}
          <div className="pk-prose" dangerouslySetInnerHTML={{ __html: p.short_html }} />
          {Object.keys(p.attrs || {}).length > 0 && (
            <table className="pk-specs">
              <tbody>
                {Object.entries(p.attrs).map(([k, v]) => (
                  <tr key={k}><th scope="row">{k}</th><td>{[].concat(v).join(', ')}</td></tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
      <StickyBuy sku={p.sku} inStock={p.in_stock} price={priceText(price)} />
      <section className="pk-desc">
        <h2>Açıklama</h2>
        <div className="pk-prose" dangerouslySetInnerHTML={{ __html: p.description_html }} />
      </section>
      {related.length > 0 && (
        <section>
          <h2>Benzer ürünler</h2>
          <ul className="pk-grid">{related.map((r) => <Card key={r.id} p={r} label={labels[r.group] || ''} />)}</ul>
        </section>
      )}
    </div>
  );
}
