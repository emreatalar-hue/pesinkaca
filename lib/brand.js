// Marka adı ve ana sayfa SEO metinleri: tek kaynak. Logodaki yazım "peşin kaça?" her yerde (og:site_name, uygulama adı,
// yapılandırılmış veri) aynen kullanılır; arama motorları için yazım çeşitleri alternateName'dedir. Saf modül.

export const SITE_NAME = 'peşin kaça?';
export const SITE_ALT_NAMES = Object.freeze(['Peşin Kaça', 'pesinkaca.com']);

// Ana sayfa başlığı (≤ 60 karakter) ve açıklaması (≤ 155 karakter): stoktaki ana ürün gruplarını kapsar.
export const HOME_TITLE = `Bilgisayar, Tarım, Enerji, Deniz: Peşin Fiyat | ${SITE_NAME}`;
export const HOME_DESCRIPTION =
  'Bilgisayar, ağ ve yazıcı ürünleri; tarım ve bahçe makineleri, gıda işleme, enerji ve deniz araçları. KDV dahil peşin fiyat, havale/EFT ile ödeme.';

/** Ana sayfa schema.org WebSite verisi; site içi arama /ara?q= adresindedir (SearchAction). */
export function websiteJsonLd(base) {
  const root = String(base || '').replace(/\/+$/, '');
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: SITE_NAME,
    alternateName: [...SITE_ALT_NAMES],
    url: `${root}/`,
    inLanguage: 'tr-TR',
    potentialAction: {
      '@type': 'SearchAction',
      target: { '@type': 'EntryPoint', urlTemplate: `${root}/ara?q={search_term_string}` },
      'query-input': 'required name=search_term_string',
    },
  };
}
