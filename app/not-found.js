import { menuGroups } from '@/lib/catalog.js';

// Bulunamayan sayfa: notFound() çağrıları ve hiçbir yolla eşleşmeyen adresler için. Next.js bu sayfayı 404 durum koduyla ve
// "noindex" etiketiyle sunar. Ziyaretçi arama kutusu ve popüler kategorilerle siteye geri yönlendirilir.
export const metadata = { title: 'Sayfa bulunamadı', robots: { index: false, follow: true } };

export default async function NotFound() {
  // Kategoriler okunamazsa (ör. veritabanı hatası) sayfa yine açılır, yalnız liste gösterilmez.
  const cats = (await menuGroups().catch(() => []))
    .filter((c) => !['yedek-parca', 'otomotiv-yedek-parca'].includes(c.slug))
    .sort((a, b) => b.n - a.n)
    .slice(0, 8);
  return (
    <div className="pk-wrap pk-mid pk-notfound">
      <h1>Aradığınız sayfa bulunamadı</h1>
      <p>Bağlantı eskimiş ya da ürün adresi değişmiş olabilir. Ürün adı, marka ya da ürün koduyla arayabilirsiniz.</p>
      <form action="/ara" method="get" role="search" className="pk-topsearch">
        <label htmlFor="pk-q404" className="sr-only">Sitede ara</label>
        <input id="pk-q404" name="q" type="search" placeholder="Ürün, marka ya da ürün kodu ara" maxLength={120} autoComplete="off" />
        <button type="submit">Ara</button>
      </form>
      {cats.length > 0 && (
        <>
          <h2>Popüler kategoriler</h2>
          <ul className="pk-notfound-cats">
            {cats.map((c) => (
              <li key={c.slug}><a href={`/kategori/${c.slug}`}>{c.name}</a> <small>({c.n} ürün stokta)</small></li>
            ))}
          </ul>
        </>
      )}
      <p><a href="/">Ana sayfaya dönün</a></p>
    </div>
  );
}
