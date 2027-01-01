import { many } from '@/lib/db.js';
import { SUBGROUPS } from '@/lib/sync/subgroups.js';
import { lastMod } from '@/lib/seo.js';
import { allGuides } from '@/lib/guides.js';
import { TOOLS, TOOLS_PATH, toolPath } from '@/lib/araclar/tools.js';

export const dynamic = 'force-dynamic';

// Kurumsal ve yasal bilgi sayfaları.
const INFO_PAGES = ['/hakkimizda', '/iletisim', '/iade-ve-cayma', '/on-bilgilendirme', '/mesafeli-satis-sozlesmesi', '/kvkk', '/cerez-politikasi'];
// Kategori sayfasında listelenen ürünler (stokta olmayanlar dahil) ve stokta, satışa uygun ürünler.
// Teklif ürünleri (fiyatı gösterilmez, lib/quote-only.js) sayfası dizine açıktır.
const LISTED = 'NOT p.pending AND (p.price > 0 OR p.quote_only)';
const LIVE = `p.in_stock AND ${LISTED}`;

export default async function sitemap() {
  const base = process.env.APP_URL || 'https://pesinkaca.com';
  // lastmod: ürünün içeriği, fiyatı, stoğu ya da fotoğrafı gerçekten değiştiğinde yazılan products.updated_at.
  // Kategoriler: stokta ürünü olmayan (boş) kategori ve alt kategoriler haritaya girmez; lastmod listelenen ürünlerinin en yenisidir.
  const [cats, subs, products] = await Promise.all([
    many(
      `SELECT c.slug, max(p.updated_at) AS mod FROM categories c JOIN products p ON p.group_slug = c.slug AND ${LISTED}
        GROUP BY c.slug HAVING count(*) FILTER (WHERE p.in_stock) > 0 ORDER BY min(c.position), c.slug`
    ),
    many(
      `SELECT p.group_slug, p.subgroup, max(p.updated_at) AS mod FROM products p JOIN categories c ON c.slug = p.group_slug
        WHERE ${LISTED} AND p.subgroup <> 'diger' GROUP BY p.group_slug, p.subgroup HAVING count(*) FILTER (WHERE p.in_stock) > 0`
    ),
    // Stokta olmayan ve fiyatı 0 olan ürünlerin sayfaları açık kalır ama site haritasında yer almaz.
    many(`SELECT p.slug, p.updated_at FROM products p WHERE ${LIVE} ORDER BY p.updated_at DESC LIMIT 45000`),
  ]);
  // Yalnız tanımlı alt kategoriler (tanımsız adres 404 verir).
  const known = (g, s) => (SUBGROUPS[g] || []).some((d) => d.slug === s);
  const newest = cats.reduce((m, c) => (lastMod(c.mod) && (!m || lastMod(c.mod) > m) ? lastMod(c.mod) : m), undefined);
  const guides = allGuides();
  const newestGuide = guides.reduce((m, g) => (g.updated > m ? g.updated : m), '');
  return [
    { url: base, lastModified: newest, changeFrequency: 'hourly', priority: 1 },
    ...INFO_PAGES.map((path) => ({ url: `${base}${path}`, changeFrequency: 'monthly', priority: 0.3 })),
    ...(guides.length ? [{ url: `${base}/rehber`, lastModified: newestGuide, changeFrequency: 'weekly', priority: 0.5 }] : []),
    ...guides.map((g) => ({ url: `${base}/rehber/${g.slug}`, lastModified: g.updated, changeFrequency: 'monthly', priority: 0.6 })),
    // Hesaplama araçları (lib/araclar/tools.js).
    { url: `${base}${TOOLS_PATH}`, changeFrequency: 'monthly', priority: 0.5 },
    ...TOOLS.map((t) => ({ url: `${base}${toolPath(t)}`, changeFrequency: 'monthly', priority: 0.6 })),
    ...cats.map((c) => ({ url: `${base}/kategori/${c.slug}`, lastModified: lastMod(c.mod), changeFrequency: 'daily', priority: 0.8 })),
    ...subs.filter((s) => known(s.group_slug, s.subgroup)).map((s) => ({ url: `${base}/kategori/${s.group_slug}/${s.subgroup}`, lastModified: lastMod(s.mod), changeFrequency: 'daily', priority: 0.7 })),
    ...products.map((p) => ({ url: `${base}/urun/${p.slug}`, lastModified: lastMod(p.updated_at), changeFrequency: 'daily', priority: 0.6 })),
  ];
}
