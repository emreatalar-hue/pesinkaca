export default function robots() {
  const base = process.env.APP_URL || 'https://pesinkaca.com';
  return { rules: [{ userAgent: '*', allow: '/', disallow: ['/admin', '/api', '/hesap', '/giris', '/kayit', '/sepet', '/odeme', '/siparis'] }], sitemap: `${base}/sitemap.xml` };
}
