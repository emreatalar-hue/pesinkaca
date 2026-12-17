import { NextResponse } from 'next/server';
import { adminState } from '@/lib/auth.js';
import { sameOrigin, readJson, audit } from '@/lib/security.js';
import { decideReview, replyReview } from '@/lib/reviews.js';
import { cleanReply } from '@/lib/review-rules.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const fail = (status, error) => NextResponse.json({ ok: false, error }, { status });

/** Yönetici: yorum onayı / reddi / satıcı yanıtı. body: { op: 'onayla' | 'reddet' | 'yanit', id, reply? } */
export async function POST(request) {
  const st = await adminState();
  if (st.state === 'blocked') return new NextResponse('Not Found', { status: 404 });
  if (!sameOrigin(request)) return fail(403, 'Geçersiz istek kaynağı.');
  if (st.state !== 'ok') return fail(401, 'Önce giriş yapın.');
  let body;
  try {
    body = await readJson(request);
  } catch {
    return fail(400, 'Geçersiz istek.');
  }
  const id = Number(body.id);
  if (!Number.isSafeInteger(id) || id < 1) return fail(400, 'Geçersiz istek.');
  const NOT_FOUND = 'Yorum bulunamadı ya da başka bir sekmede güncellendi; sayfayı yenileyin.';
  if (body.op === 'onayla' || body.op === 'reddet') {
    const r = await decideReview(id, body.op === 'onayla' ? 'yayinda' : 'reddedildi');
    if (!r) return fail(404, NOT_FOUND);
    audit(body.op === 'onayla' ? 'review_publish' : 'review_reject', { kind: 'admin', id: st.admin.id, ip: st.ip, meta: { review: id } });
    return NextResponse.json({ ok: true, status: r.status });
  }
  if (body.op === 'yanit') {
    const v = cleanReply(body.reply);
    if (v.error) return fail(400, v.error);
    if (!(await replyReview(id, v.value))) return fail(404, NOT_FOUND);
    audit('review_reply', { kind: 'admin', id: st.admin.id, ip: st.ip, meta: { review: id, removed: v.value === null } });
    return NextResponse.json({ ok: true, reply: v.value });
  }
  return fail(400, 'Geçersiz istek.');
}
