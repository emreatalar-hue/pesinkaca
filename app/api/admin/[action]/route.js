import { NextResponse } from 'next/server';
import { handleAuth } from '@/lib/authflow.js';
import { adminState, adminMfaRequired } from '@/lib/auth.js';
import { query, one } from '@/lib/db.js';
import { sameOrigin, readJson, audit } from '@/lib/security.js';
import { parseRule, ipMatches } from '@/lib/ip.js';
import { setOrderStatus, setOrderTracking, addOrderNote } from '@/lib/shop.js';
import { isStatus, adminLabel } from '@/lib/order-status.js';
import { ORDER_NO_RE } from '@/lib/shop-rules.js';
import { answerQuestion, hideQuestion, markQuoteHandled, setQuoteStatus } from '@/lib/engage.js';
import { createCoupon, setCouponActive } from '@/lib/coupons.js';
import { cleanAnswer, validateCouponInput, validQuoteStatus } from '@/lib/engage-rules.js';
import { validateProductInput, validatePasswordChange } from '@/lib/admin-rules.js';
import { updateProductAdmin, closeOtherAdminSessions } from '@/lib/admin-data.js';
import { rateLimit } from '@/lib/security.js';
import { verifyPassword, passwordProblem, hashPassword } from '@/lib/password.js';
import { verifySecondFactor, getAccount } from '@/lib/accounts.js';
import { sendTestMail } from '@/lib/mail-check.js';
import { setSupportStatus, deleteConversation } from '@/lib/peka-store.js';
import { validSupportStatus } from '@/lib/peka-rules.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const AUTH_ACTIONS = new Set(['login', '2fa', 'logout', '2fa-setup', '2fa-enable']);
const fail = (status, error) => NextResponse.json({ ok: false, error }, { status });

export async function POST(request, { params }) {
  const { action } = await params;
  if (AUTH_ACTIONS.has(action)) return handleAuth('admin', action, request);

  // Buradan sonrası yalnızca tam yetkili yönetici içindir (IP kuralı varsa izinli adres; ikinci adım yalnız ADMIN_IKI_ADIM açıksa).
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

  if (action === 'ip-add') {
    const rule = String(body.rule || '').trim();
    if (!parseRule(rule)) return fail(400, 'Geçerli bir IP adresi ya da aralık yazın (ör. 203.0.113.5 ya da 203.0.113.0/24).');
    // Kendini dışarıda bırakmayı önle: ilk kural şu anki adresinizi kapsamalıdır.
    const existing = await one('SELECT count(*)::int AS n FROM admin_ip_allowlist');
    if (existing.n === 0 && !process.env.ADMIN_IP_ALLOWLIST && !(st.ip && ipMatches(st.ip, rule))) {
      return fail(400, `İlk kural şu an bağlandığınız adresi (${st.ip || 'bilinmiyor'}) kapsamalı; aksi halde panele erişiminiz kesilir.`);
    }
    await query('INSERT INTO admin_ip_allowlist (rule, note, created_by) VALUES ($1, $2, $3) ON CONFLICT (rule) DO NOTHING', [rule, String(body.note || '').slice(0, 120), st.admin.id]);
    audit('admin_ip_add', { kind: 'admin', id: st.admin.id, ip: st.ip, meta: { rule } });
    return NextResponse.json({ ok: true });
  }

  if (action === 'ip-remove') {
    const id = Number(body.id);
    if (!Number.isSafeInteger(id)) return fail(400, 'Geçersiz istek.');
    const rows = (await query('SELECT id, rule FROM admin_ip_allowlist')).rows;
    const rest = rows.filter((r) => r.id != id);
    // Silindikten sonra kalan kurallar şu anki adresi dışarıda bırakıyorsa reddet.
    if (rest.length && !process.env.ADMIN_IP_ALLOWLIST && !rest.some((r) => st.ip && ipMatches(st.ip, r.rule))) {
      return fail(400, 'Bu kural silinirse şu an bağlandığınız adres izin listesinin dışında kalır.');
    }
    await query('DELETE FROM admin_ip_allowlist WHERE id = $1', [id]);
    audit('admin_ip_remove', { kind: 'admin', id: st.admin.id, ip: st.ip, meta: { id } });
    return NextResponse.json({ ok: true });
  }

  if (action === 'order-status') {
    const orderNo = String(body.orderNo || '');
    const status = String(body.status || '');
    if (!ORDER_NO_RE.test(orderNo) || !isStatus(status)) return fail(400, 'Geçersiz istek.');
    const str = (v) => (typeof v === 'string' ? v : undefined);
    const r = await setOrderStatus(orderNo, status, { tracking: str(body.tracking), carrier: str(body.carrier), trackingUrl: str(body.trackingUrl), notify: body.notify !== false });
    if (!r) return fail(404, 'Sipariş bulunamadı ya da başka bir sekmede güncellendi; sayfayı yenileyin.');
    if (r.invalid) return fail(r.bad ? 400 : 409, r.error || 'Bu durum değişikliği yapılamaz. Sayfayı yenileyin.');
    audit('order_status', { kind: 'admin', id: st.admin.id, ip: st.ip, meta: { orderNo, status, notify: body.notify !== false } });
    return NextResponse.json({ ok: true, status: r.status, statusLabel: adminLabel(r.status), paymentStatus: r.payment_status });
  }

  // Gönderi takip bilgisi (firma, takip no, lojistik için isteğe bağlı https bağlantısı).
  if (action === 'order-tracking') {
    const orderNo = String(body.orderNo || '');
    if (!ORDER_NO_RE.test(orderNo)) return fail(400, 'Geçersiz istek.');
    const str = (v) => (typeof v === 'string' ? v : undefined);
    const r = await setOrderTracking(orderNo, { tracking: str(body.tracking), carrier: str(body.carrier), trackingUrl: str(body.trackingUrl) });
    if (!r) return fail(404, 'Sipariş bulunamadı; sayfayı yenileyin.');
    if (r.invalid) return fail(r.bad ? 400 : 409, r.error);
    audit('order_tracking', { kind: 'admin', id: st.admin.id, ip: st.ip, meta: { orderNo, carrier: r.carrier || null } });
    return NextResponse.json({ ok: true, tracking: r.tracking, carrier: r.carrier, trackingUrl: r.tracking_url });
  }

  // Operatör notu: yalnız yönetici; metin şifreli saklanır, audit kaydına metin yazılmaz.
  if (action === 'order-note') {
    const orderNo = String(body.orderNo || '');
    if (!ORDER_NO_RE.test(orderNo) || typeof body.note !== 'string') return fail(400, 'Geçersiz istek.');
    if (!(await rateLimit(`order-note:${st.admin.id}`, 120, 3600))) return fail(429, 'Çok fazla not eklendi; biraz sonra yeniden deneyin.');
    const r = await addOrderNote(orderNo, body.note, st.admin.id);
    if (!r) return fail(404, 'Sipariş bulunamadı; sayfayı yenileyin.');
    if (r.error) return fail(400, r.error);
    audit('order_note_add', { kind: 'admin', id: st.admin.id, ip: st.ip, meta: { orderNo, note: r.id } });
    return NextResponse.json({ ok: true, note: r });
  }

  // Ürün soruları: cevaplayıp yayınlama ya da gizleme.
  if (action === 'question-answer' || action === 'question-hide') {
    const id = Number(body.id);
    if (!Number.isSafeInteger(id) || id < 1) return fail(400, 'Geçersiz istek.');
    let r;
    if (action === 'question-answer') {
      const a = cleanAnswer(body.answer);
      if (a.error) return fail(400, a.error);
      r = await answerQuestion(id, a.value);
    } else {
      r = await hideQuestion(id);
    }
    if (!r) return fail(404, 'Soru bulunamadı ya da başka bir sekmede güncellendi; sayfayı yenileyin.');
    audit(action === 'question-answer' ? 'question_answer' : 'question_hide', { kind: 'admin', id: st.admin.id, ip: st.ip, meta: { question: id } });
    return NextResponse.json({ ok: true });
  }

  if (action === 'quote-handled') {
    const id = Number(body.id);
    if (!Number.isSafeInteger(id) || id < 1) return fail(400, 'Geçersiz istek.');
    if (!(await markQuoteHandled(id))) return fail(404, 'Talep bulunamadı ya da zaten işlendi; sayfayı yenileyin.');
    audit('quote_request_handled', { kind: 'admin', id: st.admin.id, ip: st.ip, meta: { request: id } });
    return NextResponse.json({ ok: true });
  }

  // Teklif talebi durumu: yeni / arandi / kapandi (/admin/teklifler).
  if (action === 'quote-status') {
    const id = Number(body.id);
    if (!Number.isSafeInteger(id) || id < 1 || !validQuoteStatus(body.status)) return fail(400, 'Geçersiz istek.');
    const r = await setQuoteStatus(id, body.status);
    if (!r) return fail(404, 'Talep bulunamadı; sayfayı yenileyin.');
    audit('quote_request_status', { kind: 'admin', id: st.admin.id, ip: st.ip, meta: { request: id, status: body.status } });
    return NextResponse.json({ ok: true, status: r.status });
  }

  // PEKA destek talebi durumu (yeni / arandı / kapandı).
  if (action === 'peka-destek') {
    const id = Number(body.id);
    if (!Number.isSafeInteger(id) || id < 1 || !validSupportStatus(body.status)) return fail(400, 'Geçersiz istek.');
    const r = await setSupportStatus(id, body.status);
    if (!r) return fail(404, 'Talep bulunamadı; sayfayı yenileyin.');
    audit('peka_support_status', { kind: 'admin', id: st.admin.id, ip: st.ip, meta: { request: id, status: body.status } });
    return NextResponse.json({ ok: true, status: r.status });
  }

  // PEKA yazışmasını sil (KVKK silme talebi): konuşma, mesajları ve bağlı destek talepleri.
  if (action === 'peka-sil') {
    const id = Number(body.id);
    if (!Number.isSafeInteger(id) || id < 1) return fail(400, 'Geçersiz istek.');
    const r = await deleteConversation(id);
    if (!r) return fail(404, 'Yazışma bulunamadı; sayfayı yenileyin.');
    audit('peka_conversation_delete', { kind: 'admin', id: st.admin.id, ip: st.ip, meta: { conversation: id, ref: r.ref, support: r.support } });
    return NextResponse.json({ ok: true });
  }

  if (action === 'coupon-create') {
    const v = validateCouponInput(body);
    if (v.error) return fail(400, v.error);
    const id = await createCoupon(v.value);
    if (!id) return fail(409, 'Bu kupon kodu zaten var.');
    audit('coupon_create', { kind: 'admin', id: st.admin.id, ip: st.ip, meta: { code: v.value.code, kind: v.value.kind, value: v.value.value } });
    return NextResponse.json({ ok: true });
  }

  if (action === 'coupon-active') {
    const id = Number(body.id);
    if (!Number.isSafeInteger(id) || id < 1 || typeof body.active !== 'boolean') return fail(400, 'Geçersiz istek.');
    if (!(await setCouponActive(id, body.active))) return fail(404, 'Kupon bulunamadı.');
    audit(body.active ? 'coupon_activate' : 'coupon_deactivate', { kind: 'admin', id: st.admin.id, ip: st.ip, meta: { coupon: id } });
    return NextResponse.json({ ok: true });
  }

  if (action === 'sync') {
    // Eşitleme web sürecinde çalıştırılmaz (büyük listeler sitenin belleğini doldurmasın); işçi süreci bir dakika içinde başlatır.
    audit('sync_manual', { kind: 'admin', id: st.admin.id, ip: st.ip });
    await query('INSERT INTO sync_requests DEFAULT VALUES');
    return NextResponse.json({ ok: true });
  }

  // Ürün: elle fiyat, stok zorlaması, sitede gizleme (yalnız admin_* sütunları; eşitleme bunları ezmez).
  if (action === 'product-update') {
    const v = validateProductInput(body);
    if (v.error) return fail(400, v.error);
    // Teklif ürününe (fiyatı gösterilmez) elle fiyat girilmez: fiyat yalnız fiyat listesinden gelir (data/marine-outboard-prices.json).
    if (v.value.price !== null && v.value.price !== undefined && (await one('SELECT 1 FROM products WHERE id = $1 AND quote_only', [v.value.id]))) {
      return fail(400, 'Bu ürün fiyat teklifiyle satılıyor; fiyatı fiyat listesinden gelir (data/marine-outboard-prices.json). Elle fiyat girilemez.');
    }
    const product = await updateProductAdmin(v.value.id, v.value);
    if (!product) return fail(404, 'Ürün bulunamadı.');
    audit('product_admin_update', { kind: 'admin', id: st.admin.id, ip: st.ip, meta: { sku: product.sku, price: v.value.price, stock: v.value.stock, hidden: v.value.hidden } });
    return NextResponse.json({ ok: true, product });
  }

  if (action === 'sessions-close-others') {
    const r = await closeOtherAdminSessions(st.admin.id, st.session.id);
    audit('admin_sessions_closed', { kind: 'admin', id: st.admin.id, ip: st.ip, meta: { closed: r.rowCount } });
    return NextResponse.json({ ok: true, closed: r.rowCount });
  }

  if (action === 'password-change') {
    if (!(await rateLimit(`admin-password:${st.admin.id}`, 5, 900))) return fail(429, 'Çok fazla deneme yapıldı. 15 dakika sonra tekrar deneyin.');
    const needCode = adminMfaRequired();
    const v = validatePasswordChange(body, { needCode });
    if (v.error) return fail(400, v.error);
    const problem = passwordProblem(v.value.next, { min: 14 });
    if (problem) return fail(400, problem);
    const admin = await getAccount('admin', st.admin.id);
    const ok = admin && (await verifyPassword(v.value.current, admin.password_hash)) && (!needCode || (await verifySecondFactor('admin', admin, v.value.code)));
    if (!ok) {
      audit('admin_password_change_failed', { kind: 'admin', id: st.admin.id, ip: st.ip });
      return fail(401, needCode ? 'Şu anki parola ya da kod hatalı.' : 'Şu anki parola hatalı.');
    }
    await query('UPDATE admins SET password_hash = $2 WHERE id = $1', [st.admin.id, await hashPassword(v.value.next)]);
    await closeOtherAdminSessions(st.admin.id, st.session.id);
    audit('admin_password_changed', { kind: 'admin', id: st.admin.id, ip: st.ip });
    return NextResponse.json({ ok: true });
  }

  // Deneme e-postası: SMTP ayarlarını sınamak için girilen adrese kısa bir ileti (saatte en çok 5).
  if (action === 'mail-test') {
    if (!(await rateLimit(`mail-test:${st.admin.id}`, 5, 3600))) return fail(429, 'Saatte en çok 5 deneme e-postası gönderilebilir.');
    const r = await sendTestMail(body.to);
    audit('mail_test', { kind: 'admin', id: st.admin.id, ip: st.ip, meta: { ok: r.ok } });
    return r.ok ? NextResponse.json({ ok: true }) : fail(400, r.error);
  }

  return fail(404, 'Bulunamadı.');
}
