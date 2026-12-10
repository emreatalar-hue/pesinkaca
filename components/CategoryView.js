import Vitrin from '@/components/Vitrin.js';
import { groupLabels } from '@/lib/catalog.js';
import groups from '@/lib/sync/groups.js';
import subTexts from '@/data/subgroup-texts.json';
import { FIRST_ROWS } from '@/lib/rows.js';

const allLabels = Object.fromEntries(groups.map((g) => [g.slug, g.name]));

/** Kategori ya da alt kategori sayfası: başlık, alt kategori seçimi, kategori yazısı ve ürünler. */
export default function CategoryView({ data }) {
  const { category, subs, sub, rows } = data;
  const total = subs.reduce((s, x) => s + x.n, 0);
  return (
    <>
      <section className="pk-wrap pk-hero">
        <nav className="pk-crumbs" aria-label="Konum">
          <a href="/">Ana sayfa</a> / {sub ? <a href={`/kategori/${category.slug}`}>{category.name}</a> : <span>{category.name}</span>}
          {sub && <> / <span>{sub.name}</span></>}
        </nav>
        <h1>{sub ? `${sub.name}` : category.name}</h1>
        {subs.length > 1 && (
          <nav className="pk-subnav" aria-label={`${category.name} alt kategorileri`}>
            <a href={`/kategori/${category.slug}`} className={!sub ? 'is-on' : ''} aria-current={!sub ? 'page' : undefined}>Tümü <small>{total}</small></a>
            {subs.map((s) => (
              <a key={s.slug} href={`/kategori/${category.slug}/${s.slug}`} className={sub?.slug === s.slug ? 'is-on' : ''} aria-current={sub?.slug === s.slug ? 'page' : undefined}>
                {s.name} <small>{s.n}</small>
              </a>
            ))}
          </nav>
        )}
        {/* Kategori yazısı yalnızca yönetici ya da eşitleme tarafından yazılır ve kayıt sırasında temizlenir. */}
        {!sub && <div className="pk-prose" dangerouslySetInnerHTML={{ __html: category.description_html }} />}
        {sub && (
          <div className="pk-prose">
            {Object.hasOwn(subTexts, category.slug) && Object.hasOwn(subTexts[category.slug], sub.slug) && <p>{subTexts[category.slug][sub.slug]}</p>}
            <p>Sayfadaki tüm fiyatlara kargo ve KDV dahildir; gördüğünüz tutar ödeyeceğiniz tutardır.</p>
          </div>
        )}
      </section>
      <Vitrin
        rows={rows.slice(0, FIRST_ROWS)}
        moreUrl={rows.length > FIRST_ROWS ? `/api/shop/list?k=cat&slug=${category.slug}${sub ? `&alt=${sub.slug}` : ''}` : null}
        total={rows.length}
        labels={{ ...groupLabels, ...allLabels }} showGroups={false} mixedLabel="Önerilen" />
    </>
  );
}
