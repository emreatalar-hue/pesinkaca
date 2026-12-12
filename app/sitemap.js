import { many } from '@/lib/db.js';

export const dynamic = 'force-dynamic';

// Kurumsal ve yasal bilgi sayfaları.
const INFO_PAGES = ['/hakkimizda', '/iletisim', '/iade-ve-cayma', '/on-bilgilendirme', '/mesafeli-satis-sozlesmesi', '/kvkk', '/cerez-politikasi'];

export default async function sitemap() {
  const base = process.env.APP_URL || 'https://pesinkaca.com';
  const cats = await many('SELECT slug FROM categories');
  // Stokta olmayan ürünlerin sayfaları açık kalır ama site haritasında öne çıkarılmaz.
  const subs = await many("SELECT DISTINCT p.group_slug, p.subgroup FROM products p JOIN categories c ON c.slug = p.group_slug WHERE p.in_stock AND NOT p.pending AND p.price > 0 AND p.subgroup <> 'diger'");
  const products = await many('SELECT slug, synced_at FROM products WHERE in_stock AND NOT pending ORDER BY synced_at DESC LIMIT 45000');
  return [
    { url: base, changeFrequency: 'hourly', priority: 1 },
    ...INFO_PAGES.map((path) => ({ url: `${base}${path}`, changeFrequency: 'monthly', priority: 0.3 })),
    ...cats.map((c) => ({ url: `${base}/kategori/${c.slug}`, changeFrequency: 'daily', priority: 0.8 })),
    ...subs.map((s) => ({ url: `${base}/kategori/${s.group_slug}/${s.subgroup}`, changeFrequency: 'daily', priority: 0.7 })),
    ...products.map((p) => ({ url: `${base}/urun/${p.slug}`, lastModified: p.synced_at, changeFrequency: 'daily', priority: 0.6 })),
  ];
}
