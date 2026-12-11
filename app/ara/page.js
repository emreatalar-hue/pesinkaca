import Vitrin from '@/components/Vitrin.js';
import { groupLabels, menuGroups } from '@/lib/catalog.js';
import { searchProducts, searchTerms } from '@/lib/search.js';
import groups from '@/lib/sync/groups.js';
import { headers } from 'next/headers';
import { clientIp } from '@/lib/ip.js';
import { rateLimit } from '@/lib/security.js';

export const dynamic = 'force-dynamic';
const allLabels = Object.fromEntries(groups.map((g) => [g.slug, g.name]));
const SEARCH_LIMIT = 60; // IP başına dakikada en çok arama

// Hız sınırı: IP başına dakikada SEARCH_LIMIT arama. IP okunamazsa ya da sınır denetimi hata verirse arama engellenmez.
async function searchAllowed() {
  const ip = clientIp(await headers());
  if (!ip) return true;
  return rateLimit(`search:${ip}`, SEARCH_LIMIT, 60).catch(() => true);
}

export async function generateMetadata({ searchParams }) {
  const { q } = await searchParams;
  const text = String(q || '').slice(0, 80);
  return { title: text ? `"${text}" araması` : 'Ürün ara', robots: { index: false, follow: true } };
}

export default async function SearchPage({ searchParams }) {
  const { q } = await searchParams;
  const text = String(q || '').trim().slice(0, 120);
  const ok = searchTerms(text).length > 0;
  if (ok && !(await searchAllowed())) {
    return (
      <section className="pk-wrap pk-hero">
        <h1>Çok fazla arama yapıldı</h1>
        <p>Kısa sürede çok sayıda arama yaptınız. Lütfen bir dakika sonra tekrar deneyin.</p>
      </section>
    );
  }
  const rows = ok ? await searchProducts(text) : [];
  const cats = rows.length ? [] : await menuGroups().catch(() => []);
  return (
    <>
      <section className="pk-wrap pk-hero">
        <h1>{ok ? `"${text}" için ${rows.length}${rows.length >= 300 ? '+' : ''} ürün` : 'Ürün ara'}</h1>
        <p>{ok ? (rows.length ? 'Ürün adına, markaya ya da ürün koduna göre bulunan sonuçlar.' : 'Sonuç bulunamadı. Daha kısa ya da farklı bir kelimeyle deneyin; ürün kodunu da yazabilirsiniz.') : 'Aramak istediğiniz ürünün adını, markasını ya da kodunu yukarıdaki arama kutusuna yazın.'}</p>
      </section>
      {cats.length > 0 && (
        <section className="pk-wrap">
          <h2>Kategorilere göz atın</h2>
          <nav className="pk-subnav" aria-label="Kategoriler">
            {cats.map((c) => <a key={c.slug} href={`/kategori/${c.slug}`}>{c.name} <small>{c.n}</small></a>)}
          </nav>
        </section>
      )}
      {rows.length > 0 && <Vitrin rows={rows} labels={{ ...groupLabels, ...allLabels }} showGroups={false} mixedLabel="En ilgili" />}
    </>
  );
}
