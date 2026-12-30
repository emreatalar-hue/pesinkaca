export default function robots() {
  const base = process.env.APP_URL || 'https://pesinkaca.com';
  return { rules: [{ userAgent: '*', allow: '/', disallow: ['/admin', '/api', '/hesap', '/giris', '/kayit', '/sepet', '/odeme', '/siparis',
    // Search Console (2026-12-30): noindex olan ve tarama bütçesini harcayan sayfalar — ürün başına teklif formu, favoriler,
    // karşılaştırma ve kategori filtre/sıralama adresleri. /teklif-foto/ görselleri ve ?sayfa= sayfalaması açık kalır.
    '/teklif?', '/favoriler', '/karsilastir', '/*?fiyat=', '/*&fiyat=', '/*?sirala=', '/*&sirala=', '/*?marka=', '/*&marka=', '/*?stok=', '/*&stok='] }], sitemap: `${base}/sitemap.xml` };
}
