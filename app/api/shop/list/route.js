// Vitrinin kalan ürünleri: sayfa ilk FIRST_ROWS ürünle açılır, gerisi buradan sıkıştırılmış olarak yüklenir.
import { NextResponse } from 'next/server';
import { homeProducts, categoryPage } from '@/lib/catalog.js';
import { packRows, parsePage } from '@/lib/rows.js';

export const dynamic = 'force-dynamic';
const SLUG = /^[a-z0-9-]{1,60}$/;
const cache = new Map(); // anahtar → { at, body }; 60 sn süreyle aynı liste yeniden hesaplanmaz (en çok 40 liste tutulur)
const TTL = 60_000;

async function load(k, slug, alt, page) {
  if (k === 'home') return homeProducts();
  // Kategori: yalnız istenen sayfa (sayfa başına CAT_PAGE ürün); tüm kategori tek istekte belleğe alınmaz.
  if (k === 'cat' && page && SLUG.test(slug) && (!alt || SLUG.test(alt))) return (await categoryPage(slug, alt || null, page))?.rows ?? null;
  return null;
}

export async function GET(request) {
  const u = new URL(request.url);
  const k = u.searchParams.get('k') || '';
  const slug = u.searchParams.get('slug') || '';
  const alt = u.searchParams.get('alt') || '';
  const page = parsePage(u.searchParams.get('sayfa'));
  const key = `${k}|${slug}|${alt}|${page}`;
  let hit = cache.get(key);
  if (!hit || Date.now() - hit.at > TTL) {
    const rows = await load(k, slug, alt, page);
    if (!rows) return NextResponse.json({ error: 'Liste bulunamadı.' }, { status: 404 });
    hit = { at: Date.now(), body: JSON.stringify({ rows: packRows(rows) }) };
    cache.set(key, hit);
    if (cache.size > 40) cache.delete(cache.keys().next().value);
  }
  return new NextResponse(hit.body, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=60' } });
}
