import { notFound, permanentRedirect } from 'next/navigation';
import { autoFeeText, feeText, priceNote, priceText, thresholdText } from '@/lib/ui-money.js';
import { WITHDRAWAL_DAYS } from '@/lib/policy.js';
import { headers } from 'next/headers';
import { productBySlug, relatedProducts, sameNameProducts, subgroupName, slugRedirect } from '@/lib/catalog.js';
import { sellerInfo } from '@/lib/shop.js';
import StickyBuy from '@/components/StickyBuy.js';
import { telHref, waHref, waProductText } from '@/lib/contact.js';
import { Card } from '@/components/Vitrin.js';
import { AddToCart } from '@/components/Cart.js';
import { GaEvent } from '@/components/Analytics.js';
import { gaItem } from '@/lib/analytics.js';
import Gallery from '@/components/Gallery.js';
import groups from '@/lib/sync/groups.js';
import { AlertForm, QuestionForm, QuoteActions } from '@/components/ProductForms.js';
import { isQuoteOnly, quoteWhatsapp, quoteWhatsappText, shownCode, QUOTE_LABEL, QUOTE_BADGE } from '@/lib/quote-only.js';
import { CompareToggle } from '@/components/Compare.js';
import { FavToggle } from '@/components/Favorites.js';
import { publicQuestions } from '@/lib/engage.js';
import { productMetaDescription } from '@/lib/meta.js';
import { isShippingExtra, isAutoShippingExtra, isAutoPart, handlingText } from '@/lib/shipping.js';
import Carriers from '@/components/Carriers.js';
import { carrierLogos } from '@/lib/carrier-logos.js';
import { productTitle, productJsonLd, isPriced } from '@/lib/seo.js';
import { twinLabel } from '@/lib/twin-title.js';
import { warrantyLine } from '@/lib/warranty.js';
import { shipBySentence } from '@/lib/ship-date.js';
import SafePay from '@/components/SafePay.js';
import { isThinOutOfStock } from '@/lib/thin-page.js';
import { publicReviews } from '@/lib/reviews.js';
import { reviewJsonLd, ratingText, REVIEW_PAGE } from '@/lib/review-rules.js';
import Stars from '@/components/Stars.js';
import { ReviewList } from '@/components/Reviews.js';
import ToolSlot from '@/components/araclar/ToolSlot.js';
import { toolFor, specsFor, suggestable, pumpKind } from '@/lib/araclar/urun.js';
import { toolByKey, toolPath } from '@/lib/araclar/tools.js';

export const dynamic = 'force-dynamic';
const labels = Object.fromEntries(groups.map((g) => [g.slug, g.name]));
const plain = (html) => String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const load = (slug) => (/^[a-z0-9-]{1,160}$/.test(slug) ? productBySlug(slug) : null);

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const p = await load(slug);
  if (!p) return {};
  // Sayfadaki openGraph kök düzendekinin yerine geçer (birleştirilmez): site bilgileri burada yeniden verilir.
  // Ürün fotoğrafı yoksa sitenin paylaşım görseline düşülür; boş liste görseli tamamen siler.
  const image = p.images?.[0] || { url: '/opengraph-image.png', width: 1200, height: 630, alt: 'peşin kaça? — KDV dahil peşin fiyatlar' };
  // Açıklaması çok kısa üründe marka, kod, kategori ve fiyatla tamamlanır (lib/meta.js).
  const subLabel = p.subgroup && p.subgroup !== 'diger' ? subgroupName(p.group_slug, p.subgroup) : '';
  const description = productMetaDescription(p, undefined, { category: subLabel || labels[p.group_slug] || '', code: shownCode(p) });
  const seoTitle = typeof p.meta?.seoTitle === 'string' ? p.meta.seoTitle : '';
  // Aynı adlı başka ürün varsa başlığa ayırt edici bilgi eklenir; sorgu hata verirse başlık eskisi gibi kalır.
  const label = seoTitle ? '' : twinLabel(p, await sameNameProducts(p).catch(() => []), shownCode(p));
  return {
    // Teklif kataloğunda SEO başlığı verilmişse o kullanılır (products.meta.seoTitle).
    title: productTitle(seoTitle || p.name, p.price, label), // uzunsa " | pesinkaca.com" eki atılır (lib/seo.js)
    description,
    alternates: { canonical: `/urun/${p.slug}` },
    openGraph: { type: 'website', siteName: 'peşin kaça?', locale: 'tr_TR', url: `/urun/${p.slug}`, title: p.name, description, images: [image] },
    twitter: { card: 'summary_large_image', title: p.name, description, images: [image] },
    // Stokta olmayan ve açıklaması boş / başlıkla aynı ürün: sayfa açık kalır ama dizine alınmaz (lib/thin-page.js).
    ...(isThinOutOfStock(p) ? { robots: { index: false, follow: true } } : {}),
  };
}

// Fiyat kutusundaki çizgi simgeler (süs; ekran okuyucudan gizli).
const ICONS = {
  truck: 'M3 6h11v9H3zM14 9h4l3 3v3h-7M7.5 18.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zM18.5 18.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0z',
  bank: 'M3 10l9-5 9 5M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18',
  shield: 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6zM9 12l2 2 4-4',
  chat: 'M4 19l1.4-4A8 8 0 1 1 9 18.6zM9 10h6M9 13h4',
  phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z',
};
function Icon({ d }) {
  return (
    <svg className="pk-ico" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={d} />
    </svg>
  );
}

export default async function ProductPage({ params }) {
  const { slug } = await params;
  const p = await load(slug);
  if (!p) {
    // Kaldırılıp yerine yeni ürün eklenen ürünün eski adresi yeni ürüne kalıcı yönlenir (slug_redirects; Saçar SACAR_REPLACE).
    const to = await slugRedirect(String(slug || '')).catch(() => null);
    if (to) permanentRedirect(`/urun/${to}`);
  }
  if (!p) notFound();
  const related = await relatedProducts(p);
  // Soru-cevap tablosu okunamazsa (ör. şema henüz uygulanmadıysa) ürün sayfası yine açılır.
  const questions = await publicQuestions(p.id).catch(() => []);
  // Doğrulanmış alıcı yorumları (yalnız onaylı). Özet products.review_count / review_avg; okunamazsa bölüm boş görünür.
  const reviewCount = Number(p.review_count) || 0;
  const reviews = reviewCount > 0 ? await publicReviews(p.id, 0, REVIEW_PAGE).catch(() => []) : [];
  const reviewStats = { count: reviews.length ? reviewCount : 0, avg: p.review_avg };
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
  // Sepete ekleme penceresi: ürünün kısa bilgisi ve aynı kategoriden stokta, fiyatlı en çok 4 öneri.
  const addedInfo = {
    name: p.name,
    thumb: p.thumb || p.images?.[0]?.url || '',
    price,
    note: priceNote(price, { auto: isAutoPart(p) }),
    related: related.filter((r) => r.inStock && Number(r.price) > 0).slice(0, 4).map((r) => ({ slug: r.slug, name: r.name, thumb: r.thumb || '', price: Number(r.price) })),
  };
  // Birim fiyatı eşiğin (1.500 TL) altındaysa kargo ayrıca alınır (her ürün için bir kez); üzerindeyse ücretsizdir.
  // Otomotiv parçalarında (isAutoPart) "sepete tek kargo": sepetteki otomotiv parçalarının toplamı eşiğin altındaysa bir kez ücret.
  const auto = isAutoPart(p);
  const shipExtra = auto ? isAutoShippingExtra(price) : isShippingExtra(price);
  // Fiyatı 0 / geçersiz ürün satılmaz: JSON-LD'de fiyat yazılmaz, sayfada fiyat yerine iletişim notu gösterilir.
  const priced = isPriced(p.price);
  // Garanti satırı: Kadıoğlu/Kadmec/Nutmec ve KBK ürünlerinde "Üretici", marintek ürünlerinde "Türkiye distribütörü", diğerlerinde
  // "Resmi dağıtıcı" (lib/warranty.js).
  const warranty = warrantyLine(p);
  // Stoktaki ürünlerde tahmini kargoya veriliş tarihi (iş günü; hafta sonu ve resmi tatiller atlanır). Teslim tarihi değildir.
  const shipBy = p.in_stock && priced ? shipBySentence() : null;
  // Ölçüm (GA4/Google Ads, yalnız çerez onayıyla; components/Analytics.js): view_item ve add_to_cart için ürün bilgisi.
  const ga = priced ? { sku: p.sku, name: p.name, price, brand: p.brand || '', category: labels[p.group_slug] || '' } : null;
  // Teklif ürünü (lib/quote-only.js): fiyat, kargo, kargoya veriliş, havale kutusu ve sepet yok; "Fiyat teklifi al" formu + WhatsApp + telefon.
  const quote = isQuoteOnly(p);
  const quoteWa = quote ? waHref(quoteWhatsapp(seller), quoteWhatsappText(p, `${base}/urun/${p.slug}`)) : '';
  // Hesaplama aracı (lib/araclar): su motoru, jeneratör, toprak burgu, ilaçlama ve hasat makinelerinde; ürünün okunabilen teknik
  // değerleriyle (ad + açıklama) "bu ürün yeter mi" sonucu verir. Araç kodu yalnız ziyaretçi açınca iner (components/araclar/ToolSlot.js).
  const toolKey = quote ? null : toolFor(p);
  const tool = toolKey ? toolByKey(toolKey) : null;
  const toolOwn = tool ? { id: p.id, name: p.name, price, spec: specsFor(toolKey, p), ...(toolKey === 'su' ? { kind: pumpKind(p.name) || 'yuzey', boat: p.group_slug === 'tekne-tatli-su' || /\b(?:12|24) ?(?:v|volt)\b/i.test(p.name) } : {}) } : null;
  const jsonLd = productJsonLd(p, base, plain(p.short_html) || plain(p.description_html).slice(0, 500), reviewJsonLd(reviewStats, reviews));
  return (
    <div className="pk-wrap pk-product">
      {/* JSON içindeki "<" kaçırılır; ürün metni betik etiketini kapatamaz. */}
      {jsonLd && <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />}
      <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: JSON.stringify(crumbLd).replace(/</g, '\\u003c') }} />
      <nav className="pk-crumbs" aria-label="Konum">
        <a href="/">Ana sayfa</a> / <a href={`/kategori/${p.group_slug}`}>{labels[p.group_slug]}</a>{subName && <> / <a href={`/kategori/${p.group_slug}/${p.subgroup}`}>{subName}</a></>} / <span className="pk-crumb-current" aria-current="page">{p.name}</span>
      </nav>
      <div className="pk-product-top">
        {p.meta?.representativeImage ? (
          // Katalogda fotoğrafın başka modelden / temsili olduğu belirtilmiş (teklif kataloğu).
          <div className="pk-gallery-wrap">
            <Gallery images={(p.images?.length ? p.images : [p.thumb]).filter(Boolean)} name={p.name} />
            <p className="pk-meta pk-photo-note">Görsel temsilidir.</p>
          </div>
        ) : (
          <Gallery images={(p.images?.length ? p.images : [p.thumb]).filter(Boolean)} name={p.name} />
        )}
        <div className="pk-summary">
          <div className="pk-sku">{labels[p.group_slug]} · Kod: {shownCode(p)}</div>
          <h1>{p.name}</h1>
          {reviewStats.count > 0 && (
            <p className="pk-rv-sum">
              <a href="#yorumlar"><Stars value={p.review_avg} /> <strong>{ratingText(p.review_avg)}</strong> <span>({reviewStats.count} değerlendirme)</span></a>
            </p>
          )}
          {quote ? (
          <div className="pk-pricebox pk-pricebox-quote" id="pk-pricebox">
            <div className="pk-pb-head">
              <span className="pk-pb-label">fiyat teklifi</span>
              <span className={`pk-pb-stock ${p.in_stock ? 'is-in' : 'is-out'}`}>{p.in_stock ? QUOTE_BADGE : 'Şu an satışta değil'}</span>
            </div>
            <div className="pk-price pk-price-quote pk-price-quote-lg"><span>{QUOTE_LABEL}</span></div>
            <p className="pk-pb-sub">Bu ürünün güncel fiyatını ve teslim süresini size özel olarak bildiriyoruz. Formu doldurun ya da WhatsApp'tan, telefonla bize ulaşın; en kısa sürede dönüş yapalım.</p>
            <QuoteActions slug={p.slug} wa={quoteWa} tel={seller.phone ? telHref(seller.phone) : ''} phone={seller.phone || ''} />
            <ul className="pk-pb-trust">
              {warranty && <li><Icon d={ICONS.shield} /><span><strong>{warranty.strong}</strong> {warranty.rest}</span></li>}
              <li><Icon d={ICONS.chat} /><span><strong>Fiyat teklifi ücretsizdir,</strong> sizi hiçbir yükümlülük altına sokmaz</span></li>
            </ul>
          </div>
          ) : (
          <div className="pk-pricebox" id="pk-pricebox">
            <div className="pk-pb-head">
              <span className="pk-pb-label">{p.price_label || 'peşin fiyat'}</span>
              <span className={`pk-pb-stock ${p.in_stock && priced ? 'is-in' : 'is-out'}`}>{p.in_stock && priced ? 'Stokta' : 'Stokta yok'}</span>
            </div>
            {priced ? <>
            <div className="pk-price pk-price-lg"><span>{priceText(price)}</span></div>
            <p className="pk-pb-sub">{shipExtra
              ? (auto
                ? `KDV dahil, kargo hariç. Sepete tek kargo: ${thresholdText()} altı otomotiv siparişlerine sepette bir kez ${autoFeeText()} kargo eklenir; otomotiv parçalarınızın toplamı ${thresholdText()} ve üzerindeyse kargo ücretsizdir.`
                : `KDV dahil, kargo hariç: sepette bu ürün için ${feeText()} kargo ücreti eklenir.`)
              : 'Kargo ve KDV dahil, ödemede ek ücret çıkmaz.'}</p>
            <AddToCart sku={p.sku} inStock={p.in_stock} info={addedInfo} ga={ga} />
            {ga && <GaEvent name="view_item" items={[gaItem(ga)]} />}
            {shipBy && <p className="pk-shipby">{shipBy.lead} <strong>{shipBy.date}</strong> {shipBy.tail}</p>}
            <SafePay seller={seller} compact />
            </> : <p className="pk-pb-sub"><strong>Stokta yok</strong> / fiyat bilgisi için bize ulaşın.</p>}
            <ul className="pk-pb-trust">
              {priced && (shipExtra ? (auto ? (
                <li><Icon d={ICONS.truck} /><span><strong>Sepete tek kargo {autoFeeText()},</strong> {thresholdText()} ve üzeri otomotiv siparişinde ücretsiz</span></li>
              ) : (
                <li><Icon d={ICONS.truck} /><span><strong>Kargo ücreti {feeText()},</strong> KDV dahil</span></li>
              )
              ) : (
                <li><Icon d={ICONS.truck} /><span><strong>Ücretsiz kargo,</strong> KDV ve kargo ücreti dahil</span></li>
              ))}
              <li><Icon d={ICONS.bank} /><span><strong>Sadece EFT / havale ile,</strong> tek çekim / taksit yok!</span></li>
              {warranty && <li><Icon d={ICONS.shield} /><span><strong>{warranty.strong}</strong> {warranty.rest}</span></li>}
            </ul>
            <Carriers logos={carrierLogos()} className="pk-carriers-pb" />
            {priced && <p className="pk-meta">{handlingText()} içinde kargoya verilir.</p>}
            <p className="pk-pb-return">Teslimden itibaren {WITHDRAWAL_DAYS} gün cayma hakkı · <a href="/iade-ve-cayma">İade ve cayma koşulları</a></p>
            {(seller.mobile || seller.phone) && (
              <div className="pk-pb-help">
                <span>Sorunuz mu var? Hemen yanıtlayalım.</span>
                <div className="pk-pb-help-btns">
                  {seller.mobile && (
                    <a className="pk-pb-wa" href={waHref(seller.mobile, waProductText(p))} target="_blank" rel="noopener noreferrer">
                      <Icon d={ICONS.chat} />WhatsApp'tan sorun
                    </a>
                  )}
                  {seller.phone && (
                    <a className="pk-pb-tel" href={telHref(seller.phone)}>
                      <Icon d={ICONS.phone} />{seller.phone}
                    </a>
                  )}
                </div>
              </div>
            )}
          </div>
          )}
          <div className="pk-pb-more">
            {!quote && <AlertForm slug={p.slug} inStock={p.in_stock && priced} />}
            <FavToggle id={p.id} name={p.name} inline />
            {!quote && <CompareToggle slug={p.slug} name={p.name} inline />}
            {!quote && <p className="pk-meta pk-b2b"><a className="pk-b2b-link" rel="nofollow" href={`/teklif?urun=${encodeURIComponent(p.slug)}`}>Kurumsal / toplu alım için teklif isteyin</a></p>}
          </div>
          {/* Açıklamalar eşitleme sırasında sanitize-html ile temizlenerek kaydedilir. */}
          {p.short_html && <div className="pk-prose pk-lead" dangerouslySetInnerHTML={{ __html: p.short_html }} />}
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
      {!quote && <StickyBuy sku={p.sku} inStock={p.in_stock && priced} price={priceText(price)} note={priceNote(price, { auto })} info={addedInfo} ga={ga} />}
      {tool && (
        <section className="pk-desc pk-toolslot" aria-labelledby="hesaplama-araci">
          <div className="pk-toolslot-head">
            <img src={tool.icon} alt="" width="64" height="64" loading="lazy" decoding="async" />
            <div>
              <h2 id="hesaplama-araci">Hesaplama aracı: {tool.name}</h2>
              <p>{tool.short}{toolOwn.spec && suggestable(toolKey, toolOwn.spec) && toolKey !== 'ilac' ? ' Sonuçta bu ürünün işinize yetip yetmediğini de görürsünüz.' : ''}</p>
            </div>
          </div>
          <ToolSlot tool={toolKey} own={toolOwn} wa={seller.mobile || ''} all={tool.all} page={toolPath(tool)} />
        </section>
      )}
      <section className="pk-desc">
        <h2>Açıklama</h2>
        <div className="pk-prose" dangerouslySetInnerHTML={{ __html: p.description_html }} />
      </section>
      <section className="pk-desc pk-reviews" id="yorumlar">
        <h2>Alıcı yorumları</h2>
        {reviewStats.count > 0 ? (
          <>
            <p className="pk-rv-sum"><Stars value={p.review_avg} /> <strong>{ratingText(p.review_avg)}</strong> <span>· {reviewStats.count} değerlendirme · yalnız bu ürünü satın alıp teslim alan müşterilerimiz yazabilir</span></p>
            <ReviewList
              slug={p.slug}
              total={reviewStats.count}
              initial={reviews.map((r) => ({ id: Number(r.id), rating: r.rating, title: r.title, body: r.body, name: r.display_name, reply: r.reply, date: new Date(r.shown_at).toISOString(), edited: Boolean(r.edited_at) }))}
            />
          </>
        ) : (
          <p className="pk-meta">Bu ürün için henüz yayınlanmış değerlendirme yok. Değerlendirmeleri yalnız ürünü bizden satın alıp teslim alan müşterilerimiz, sipariş sayfalarından yazabilir.</p>
        )}
      </section>
      <section className="pk-desc pk-qa" id="sorular">
        <h2>Soru ve cevaplar</h2>
        {questions.length ? (
          <ul className="pk-qa-list">
            {questions.map((q) => (
              <li key={q.id}>
                <p className="pk-qa-q"><strong>Soru:</strong> {q.question}</p>
                <p className="pk-qa-meta">{q.display_name || 'Ziyaretçi'} · {new Date(q.created_at).toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', year: 'numeric' })}</p>
                <p className="pk-qa-a"><strong>Cevap:</strong> {q.answer}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="pk-meta">Bu ürün hakkında henüz yayınlanmış soru yok. İlk soruyu siz sorun.</p>
        )}
        <QuestionForm slug={p.slug} />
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
