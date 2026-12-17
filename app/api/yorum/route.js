import { NextResponse } from 'next/server';
import { reviewOrder, saveReview, publicReviewsBySlug } from '@/lib/reviews.js';
import { validateReview, REVIEW_PAGE } from '@/lib/review-rules.js';
import { ORDER_NO_RE } from '@/lib/shop-rules.js';
import { validSlug } from '@/lib/engage-rules.js';
import { currentCustomer } from '@/lib/auth.js';
import { clientIp } from '@/lib/ip.js';
import { sameOrigin, readJson, rateLimit, audit } from '@/lib/security.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' };
const fail = (status, error) => NextResponse.json({ ok: false, error }, { status, headers: NO_STORE });
const SLOW = 'Çok fazla deneme yapıldı. Lütfen daha sonra tekrar deneyin.';

/**
 * Doğrulanmış alıcı yorumu yazma / düzenleme. Erişim: sipariş sayfasındakiyle aynı (?k= erişim anahtarı ya da siparişin
 * sahibi olan üye oturumu). Origin denetimi, bal küpü, adres başına hız sınırı (saatte 10) ve sahiplik denetiminden sonra sipariş başına sınır (saatte 20).
 * Sipariş durumu ve ürünün siparişte olması veritabanında tek ifadede denetlenir (lib/reviews.js saveReview).
 */
export async function POST(request) {
  if (!sameOrigin(request)) return fail(403, 'Geçersiz istek kaynağı.');
  const ip = clientIp(request.headers);
  let body;
  try {
    body = await readJson(request, 10_000);
  } catch {
    return fail(400, 'Geçersiz istek.');
  }
  if (typeof body.website === 'string' && body.website.trim() !== '') return NextResponse.json({ ok: true }, { headers: NO_STORE });
  const v = validateReview(body, ORDER_NO_RE);
  if (v.error) return fail(400, v.error);
  if (!(await rateLimit(`review:${ip}`, 10, 3600))) return fail(429, SLOW);
  try {
    const me = await currentCustomer();
    const order = await reviewOrder(v.value.orderNo, { key: v.value.key, userId: me?.id });
    // Sipariş yoksa ya da erişim yoksa aynı yanıt (siparişin varlığı ele verilmez).
    if (!order) return fail(404, 'Sipariş bulunamadı.');
    // Sipariş başına sınır sahiplik denetiminden sonra: başkası sipariş numarasıyla sahibinin hakkını tüketemez.
    if (!(await rateLimit(`review-order:${order.orderNo}`, 20, 3600))) return fail(429, SLOW);
    const r = await saveReview(order, v.value);
    if (r.error) return fail(r.status || 400, r.error);
    audit(r.edited ? 'review_edit' : 'review_create', { kind: me ? 'customer' : null, id: me?.id || null, ip, meta: { orderNo: order.orderNo, rating: v.value.rating } });
    return NextResponse.json({ ok: true, edited: r.edited }, { headers: NO_STORE });
  } catch (err) {
    console.error('[yorum]', err.message);
    return fail(500, 'Yorumunuz şu an kaydedilemedi. Lütfen biraz sonra tekrar deneyin.');
  }
}

/** Ürün sayfasındaki "daha fazla yorum": ?urun=<slug>&ofs=<n>. Yalnız yayındaki yorumlar. */
export async function GET(request) {
  const u = new URL(request.url);
  const slug = u.searchParams.get('urun') || '';
  const ofs = Number.parseInt(u.searchParams.get('ofs') || '0', 10);
  if (!validSlug(slug) || !Number.isSafeInteger(ofs) || ofs < 0 || ofs > 100000) return fail(400, 'Geçersiz istek.');
  const r = await publicReviewsBySlug(slug, ofs).catch(() => null);
  if (!r) return fail(404, 'Bulunamadı.');
  const rows = r.rows.map((x) => ({ id: Number(x.id), rating: x.rating, title: x.title, body: x.body, name: x.display_name, reply: x.reply, date: x.shown_at, edited: Boolean(x.edited_at) }));
  return NextResponse.json({ ok: true, total: r.total, rows, more: ofs + rows.length < r.total && rows.length === REVIEW_PAGE }, { headers: { 'cache-control': 'public, max-age=60' } });
}
