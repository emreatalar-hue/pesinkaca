import Vitrin from '@/components/Vitrin.js';
import { groupLabels, menuGroups } from '@/lib/catalog.js';
import { searchPage, parseQuery } from '@/lib/search.js';
import groups from '@/lib/sync/groups.js';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { clientIp } from '@/lib/ip.js';
import { rateLimit } from '@/lib/security.js';
import { parsePage, parseCatFilters, pageHref, pageWindow, packRows } from '@/lib/rows.js';

export const dynamic = 'force-dynamic';
const allLabels = Object.fromEntries(groups.map((g) => [g.slug, g.name]));
const SEARCH_LIMIT = 60; // IP başına dakikada en çok arama
const one = (v) => (Array.isArray(v) ? v[0] : v);

// Hız sınırı: IP başına dakikada SEARCH_LIMIT arama. IP okunamazsa ya da sınır denetimi hata verirse arama engellenmez.
async function searchAllowed() {
  const ip = clientIp(await headers());
  if (!ip) return true;
  return rateLimit(`search:${ip}`, SEARCH_LIMIT, 60).catch(() => true);
}

/** Arama adresi: ?q=…&sirala=…&fiyat=…&grup=…&stok=1&sayfa=N (tanımsız değerler varsayılana döner). */
function readParams(sp) {
  const f = parseCatFilters({ fiyat: sp.fiyat, sirala: sp.sirala, stok: sp.stok });
  const grup = String(one(sp.grup) ?? '');
  return {
    q: String(one(sp.q) ?? '').replace(/\s+/g, ' ').trim().slice(0, 120),
    fiyat: f.fiyat,
    sirala: f.sirala,
    stok: Boolean(f.stok),
    grup: Object.hasOwn(allLabels, grup) ? grup : '',
  };
}

// Arama sayfaları dizine alınmaz (sayfalı ve süzülmüş adresler dahil); bağlantılar izlenir.
export async function generateMetadata({ searchParams }) {
  const sp = await searchParams;
  const { q } = readParams(sp);
  const page = parsePage(sp.sayfa) || 1;
  const text = q.slice(0, 80);
  return { title: text ? `"${text}" araması${page > 1 ? ` – Sayfa ${page}` : ''}` : 'Ürün ara', robots: { index: false, follow: true } };
}

export default async function SearchPage({ searchParams }) {
  const sp = await searchParams;
  const page = parsePage(sp.sayfa);
  if (!page) notFound();
  const f = readParams(sp);
  const text = f.q;
  const ok = parseQuery(text).length > 0;
  if (ok && !(await searchAllowed())) {
    return (
      <section className="pk-wrap pk-hero">
        <h1>Çok fazla arama yapıldı</h1>
        <p>Kısa sürede çok sayıda arama yaptınız. Lütfen bir dakika sonra tekrar deneyin.</p>
      </section>
    );
  }
  const res = ok ? await searchPage(text, { page, sirala: f.sirala, fiyat: f.fiyat, grup: f.grup, stok: f.stok }) : null;
  if (ok && !res) notFound(); // olmayan sayfa
  const total = res?.total || 0;
  const filters = { q: text, fiyat: f.fiyat, sirala: f.sirala, grup: f.grup, stok: f.stok || undefined };
  const narrowed = f.grup || f.fiyat !== '0-0' || f.stok;
  const cats = ok && !total && !narrowed ? await menuGroups().catch(() => []) : [];
  const allCount = res ? res.groups.reduce((s, g) => s + g.n, 0) : 0;
  const base = '/ara';
  return (
    <>
      <section className="pk-wrap pk-hero">
        <h1>{ok ? `"${text}" için ${total}${res?.capped && !f.grup ? '+' : ''} ürün` : 'Ürün ara'}</h1>
        <p>
          {!ok && 'Aramak istediğiniz ürünün adını, markasını ya da kodunu yukarıdaki arama kutusuna yazın.'}
          {ok && total > 0 && res.mode === 'strict' && 'Ürün adına, markaya, kategoriye ya da ürün koduna göre bulunan sonuçlar.'}
          {ok && total > 0 && res.mode === 'fuzzy' && 'Tam eşleşen ürün bulunamadı; yazılışı benzeyen ürünler gösteriliyor.'}
          {ok && total > 0 && res.mode === 'loose' && 'Tüm kelimeleri içeren ürün bulunamadı; kelimelerin bir kısmını içeren en yakın ürünler gösteriliyor.'}
          {ok && !total && (narrowed ? 'Bu süzgeçlerle ürün bulunamadı. Süzgeçleri kaldırarak tekrar deneyin.' : 'Sonuç bulunamadı. Daha kısa ya da farklı bir kelimeyle deneyin; ürün kodunu da yazabilirsiniz.')}
        </p>
        {res && res.groups.length > 1 && (
          // Kategori çipleri: sonuçların dağıldığı kategoriler ve ürün sayıları; tıklayınca o kategoriye süzülür (JS gerekmez).
          <nav className="pk-subnav pk-search-chips" aria-label="Sonuçların kategorileri">
            <a href={pageHref(base, 1, { ...filters, grup: '' })} className={!f.grup ? 'is-on' : ''} aria-current={!f.grup ? 'true' : undefined}>Tümü <small>{allCount}</small></a>
            {res.groups.map((g) => (
              <a key={g.slug} href={pageHref(base, 1, { ...filters, grup: g.slug })} className={f.grup === g.slug ? 'is-on' : ''} aria-current={f.grup === g.slug ? 'true' : undefined}>
                {g.name} <small>{g.n}</small>
              </a>
            ))}
          </nav>
        )}
      </section>
      {cats.length > 0 && (
        <section className="pk-wrap">
          <h2>Kategorilere göz atın</h2>
          <nav className="pk-subnav" aria-label="Kategoriler">
            {cats.map((c) => <a key={c.slug} href={`/kategori/${c.slug}`}>{c.name} <small>{c.n}</small></a>)}
          </nav>
        </section>
      )}
      {res && (total > 0 || narrowed) && (
        <Vitrin
          packed={packRows(res.rows)} heading="h2"
          total={total}
          stockCount={res.stockCount}
          server={{ base, filters, searchLabel: 'Aramayı değiştir', searchPlaceholder: 'Ürün, marka ya da kod ara', qMax: 120 }}
          labels={{ ...groupLabels, ...allLabels }} showGroups={false} mixedLabel="En ilgili" />
      )}
      {res && res.pages > 1 && (
        <nav className="pk-wrap pk-pager" aria-label="Sayfalar">
          {res.page > 1 && <a href={pageHref(base, res.page - 1, filters)} rel="prev">‹ Önceki</a>}
          {pageWindow(res.page, res.pages).map((p, i) => (p === null
            ? <span key={`gap-${i}`} aria-hidden="true">…</span>
            : <a key={p} href={pageHref(base, p, filters)} className={p === res.page ? 'is-on' : ''} aria-current={p === res.page ? 'page' : undefined} aria-label={`Sayfa ${p}`}>{p}</a>))}
          {res.page < res.pages && <a href={pageHref(base, res.page + 1, filters)} rel="next">Sonraki ›</a>}
        </nav>
      )}
    </>
  );
}
