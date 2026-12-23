// Yazarken öneri (başlıktaki arama kutusu, components/SearchBox.js): en çok 6 ürün ve 3 kategori, hafif JSON.
// 2 karakterden kısa sorgu boş döner. IP başına dakikada ONERI_LIMIT istek (süreç içi sınır); yanıt kısa süre önbelleklenir.
import { NextResponse } from 'next/server';
import { suggest, parseQuery } from '@/lib/search.js';
import { clientIp } from '@/lib/ip.js';
import { memLimiter } from '@/lib/mem-limit.js';
import { pageHref } from '@/lib/rows.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ONERI_LIMIT = 60;
const allow = memLimiter({ limit: ONERI_LIMIT, windowMs: 60_000 });
const CACHE = { 'cache-control': 'public, max-age=60, stale-while-revalidate=60' };
const NO_STORE = { 'cache-control': 'no-store' };

export async function GET(request) {
  const q = String(new URL(request.url).searchParams.get('q') || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (q.length < 2 || !parseQuery(q).length) return NextResponse.json({ q, products: [], categories: [] }, { headers: CACHE });
  const ip = clientIp(request.headers);
  if (ip && !allow(ip)) return NextResponse.json({ q, products: [], categories: [], error: 'rate' }, { status: 429, headers: { ...NO_STORE, 'retry-after': '60' } });
  try {
    const r = await suggest(q);
    return NextResponse.json({
      q,
      total: r.total,
      products: r.products.map((p) => ({ name: p.name, href: `/urun/${p.slug}`, thumb: p.thumb, price: p.price, ...(p.quote ? { quote: true } : {}) })),
      categories: r.categories.map((c) => ({ name: c.name, n: c.n, href: pageHref('/ara', 1, { q, grup: c.slug }) })),
      all: pageHref('/ara', 1, { q }),
    }, { headers: CACHE });
  } catch (err) {
    console.error('[oneri]', err.message);
    return NextResponse.json({ q, products: [], categories: [], error: 'server' }, { status: 500, headers: NO_STORE });
  }
}
