import { NextResponse } from 'next/server';
import { createQuestion, createAlert, deleteAlert, createQuoteRequest, createProductQuote } from '@/lib/engage.js';
import { validateQuestion, validateAlert, validateQuoteRequest, validateProductQuote, validToken } from '@/lib/engage-rules.js';
import { clientIp } from '@/lib/ip.js';
import { sameOrigin, readJson, rateLimit, audit } from '@/lib/security.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const fail = (status, error) => NextResponse.json({ ok: false, error }, { status, headers: { 'cache-control': 'no-store' } });
const okJson = (data = {}) => NextResponse.json({ ok: true, ...data }, { headers: { 'cache-control': 'no-store' } });
const SLOW = 'Çok fazla deneme yapıldı. Lütfen daha sonra tekrar deneyin.';

// Ziyaretçi formları: ürün sorusu, stok/fiyat bildirimi, kurumsal teklif, ürün fiyat teklifi (fiyatı gösterilmeyen ürünler) ve bildirim iptali.
// Her biri Origin denetimi, adres başına hız sınırı ve doğrulamadan geçer; görünmez "website" alanı doluysa (bot) kayıt yapılmaz.
const LIMITS = { soru: [5, 3600], bildirim: [10, 3600], teklif: [5, 3600], 'urun-teklif': [5, 3600], iptal: [30, 3600] };

export async function POST(request, { params }) {
  const { action } = await params;
  if (!Object.hasOwn(LIMITS, action)) return fail(404, 'Bulunamadı.');
  if (!sameOrigin(request)) return fail(403, 'Geçersiz istek kaynağı.');
  const ip = clientIp(request.headers);
  let body;
  try {
    body = await readJson(request, 10_000);
  } catch {
    return fail(400, 'Geçersiz istek.');
  }
  // Bal küpü: gerçek kullanıcı bu alanı görmez. Bot fark etmesin diye başarılı yanıt döner.
  if (action !== 'iptal' && typeof body.website === 'string' && body.website.trim() !== '') return okJson();

  // Önce doğrulama (veritabanına dokunmaz; yazım hatası deneme hakkını harcamaz), sonra hız sınırı.
  const VALIDATE = { soru: validateQuestion, bildirim: validateAlert, teklif: validateQuoteRequest, 'urun-teklif': validateProductQuote, iptal: (b) => (validToken(b.t) ? { value: { t: b.t } } : { error: 'Bağlantı geçersiz.' }) };
  const v = VALIDATE[action](body);
  if (v.error) return fail(400, v.error);
  if (!(await rateLimit(`form-${action}:${ip}`, ...LIMITS[action]))) return fail(429, SLOW);

  try {
    if (action === 'soru') {
      const r = await createQuestion(v.value);
      if (r.error) return fail(404, r.error);
      return okJson();
    }

    if (action === 'bildirim') {
      const r = await createAlert(v.value);
      if (r.error) return fail(404, r.error);
      return okJson({ kind: r.kind, cancelUrl: `/bildirim/iptal?t=${encodeURIComponent(r.token)}` });
    }

    if (action === 'teklif') {
      await createQuoteRequest(v.value);
      audit('quote_request', { ip, meta: { slug: v.value.slug || null, quantity: v.value.quantity } });
      return okJson();
    }

    if (action === 'urun-teklif') {
      const r = await createProductQuote(v.value);
      if (r.error) return fail(404, r.error);
      audit('product_quote_request', { ip, meta: { slug: v.value.slug, request: r.id } });
      return okJson();
    }

    // iptal
    return okJson({ removed: await deleteAlert(v.value.t) });
  } catch (err) {
    console.error(`[form ${action}]`, err.message);
    return fail(500, 'İsteğiniz şu an kaydedilemedi. Lütfen biraz sonra tekrar deneyin.');
  }
}
