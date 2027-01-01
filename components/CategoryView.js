import Vitrin from '@/components/Vitrin.js';
import { autoRuleSentence, feeText, nbspTL, thresholdText } from '@/lib/ui-money.js';
import groups from '@/lib/sync/groups.js';
import subTexts from '@/data/subgroup-texts.json';
import { packRows, pageHref, pageWindow } from '@/lib/rows.js';
import { allGuides, guidesFor } from '@/lib/guides.js';
import { AUTO_GROUP } from '@/lib/sync/title-groups.js';

const allLabels = Object.fromEntries(groups.map((g) => [g.slug, g.name]));

/**
 * Mobilde (≤ 760 px) 2 satıra kısalan kategori yazısı + "Devamını oku". JavaScript'siz: gizli onay kutusu ve etiket (CSS).
 * Metin HTML'de her zaman tamdır; masaüstünde kutu ve düğme görünmez, yazı olduğu gibi gösterilir.
 */
function MoreText({ id, children }) {
  return (
    <div className="pk-readmore">
      <input type="checkbox" id={id} className="pk-readmore-cb" />
      {children}
      <label htmlFor={id} className="pk-readmore-btn"><span className="pk-readmore-open">Devamını oku</span><span className="pk-readmore-close">Daha az göster</span></label>
    </div>
  );
}

/** Kategori ya da alt kategori sayfası: başlık, alt kategori seçimi, kategori yazısı ve ürünler. */
export default function CategoryView({ data }) {
  const { category, subs, sub, rows, page = 1, pages = 1, filters = null } = data;
  const total = data.stock ?? subs.reduce((s, x) => s + x.n, 0); // düğmelerdeki sayılar stoktaki ürünlerdir
  // Fiyat teklifiyle satılan ürünler (lib/quote-only.js) "Satışta" rozetlidir: o kategoride sayılar "satışta" diye yazılır.
  const word = data.hasQuote ? 'satışta' : 'stokta';
  // Otomotiv Yedek Parça kategorisi (KBK) "sepete tek kargo" kuralıyla gönderilir (lib/shipping.js). Ana kategori sayfasında kural
  // kategori yazısındadır (lib/sync/groups.js); alt kategori sayfalarında aşağıdaki cümle gösterilir.
  const autoCat = category.slug === AUTO_GROUP;
  const base = sub ? `/kategori/${category.slug}/${sub.slug}` : `/kategori/${category.slug}`;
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
            <a href={`/kategori/${category.slug}`} className={!sub ? 'is-on' : ''} aria-current={!sub ? 'page' : undefined}>Tümü <small>{total} {word}</small></a>
            {subs.map((s) => (
              <a key={s.slug} href={`/kategori/${category.slug}/${s.slug}`} className={sub?.slug === s.slug ? 'is-on' : ''} aria-current={sub?.slug === s.slug ? 'page' : undefined}>
                {s.name} <small>{s.n}<span className="sr-only"> {word}</span></small>
              </a>
            ))}
          </nav>
        )}
        {/* Kategori yazısı yalnızca yönetici ya da eşitleme tarafından yazılır ve kayıt sırasında temizlenir. */}
        {/* Yazı yalnız 1. sayfada: diğer sayfalar aynı metni tekrar etmez. */}
        {/* Boş kategoride (data.related) yazı gösterilmez: artık burada olmayan ürünleri anlatır. */}
        {!sub && page === 1 && !data.related && category.description_html && <MoreText id="pk-catdesc-more"><div className="pk-prose pk-readmore-text" dangerouslySetInnerHTML={{ __html: nbspTL(category.description_html) }} /></MoreText>}
        {sub && page === 1 && (
          <MoreText id="pk-catdesc-more">
          <div className="pk-prose pk-readmore-text">
            {Object.hasOwn(subTexts, category.slug) && Object.hasOwn(subTexts[category.slug], sub.slug) && <p>{subTexts[category.slug][sub.slug]}</p>}
            {autoCat
              ? <p>Sayfadaki tüm fiyatlara KDV dahildir. {autoRuleSentence()}</p>
              : <p>Sayfadaki tüm fiyatlara KDV dahildir. {thresholdText()} ve üzeri ürünlerde kargo da dahildir; {thresholdText()} altındaki ürünlerde ürün başına {feeText()} kargo ücreti eklenir.</p>}
          </div>
          </MoreText>
        )}
        {page === 1 && guidesFor(allGuides(), category.slug, sub?.slug).map((g) => (
          <p key={g.slug} className="pk-guide-ref">Seçim rehberi: <a href={`/rehber/${g.slug}`}>{g.title}</a></p>
        ))}
      </section>
      {data.related ? (
        // Ürünü kalmamış kategori (app/kategori/[slug]/page.js): boş liste yerine aynı menü başlığındaki dolu kategoriler.
        <section className="pk-wrap">
          <div className="pk-empty">
            <p>Bu kategoride şu anda ürün bulunmuyor.{data.related.length ? ' Aradığınız ürün şu kategorilerde olabilir:' : ''}</p>
            {data.related.length > 0 && (
              <nav className="pk-subnav pk-related-cats" aria-label="Önerilen kategoriler">
                {data.related.map((c) => <a key={c.slug} href={`/kategori/${c.slug}`}>{c.name} <small>{c.n}<span className="sr-only"> {word}</span></small></a>)}
              </nav>
            )}
            {!data.related.length && <p><a href="/">Ana sayfaya dönün</a></p>}
          </div>
        </section>
      ) : (
      <Vitrin
        packed={packRows(rows)} heading="h2"
        total={data.total ?? rows.length}
        stockCount={data.stockCount ?? rows.filter((r) => r.inStock).length}
        server={{ base, filters, brands: data.brands }}
        labels={{ [category.slug]: allLabels[category.slug] || category.name }} showGroups={false} mixedLabel="Önerilen" stockWord={word} />
      )}
      {pages > 1 && (
        // Taranabilir sayfa bağlantıları: kategorinin tüm ürünleri sayfalar boyunca gösterilir.
        <nav className="pk-wrap pk-pager" aria-label="Sayfalar">
          {page > 1 && <a href={pageHref(base, page - 1, filters)} rel="prev">‹ Önceki</a>}
          {pageWindow(page, pages).map((p, i) => (p === null
            ? <span key={`gap-${i}`} aria-hidden="true">…</span>
            : <a key={p} href={pageHref(base, p, filters)} className={p === page ? 'is-on' : ''} aria-current={p === page ? 'page' : undefined} aria-label={`Sayfa ${p}`}>{p}</a>))}
          {page < pages && <a href={pageHref(base, page + 1, filters)} rel="next">Sonraki ›</a>}
        </nav>
      )}
    </>
  );
}
