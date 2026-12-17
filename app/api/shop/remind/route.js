import { NextResponse } from 'next/server';
import { saveReminder, cancelReminder, remindOn } from '@/lib/cart-remind.js';
import { validRemindToken, REMIND_CONSENT_VERSION } from '@/lib/cart-share-rules.js';
import { plainAddr } from '@/lib/mailer.js';
import { clientIp } from '@/lib/ip.js';
import { sameOrigin, readJson, rateLimit } from '@/lib/security.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const fail = (status, error) => NextResponse.json({ ok: false, error }, { status, headers: { 'cache-control': 'no-store' } });
const okJson = (data = {}) => NextResponse.json({ ok: true, ...data }, { headers: { 'cache-control': 'no-store' } });

// Sepet hatırlatması. Tarayıcı bu adrese YALNIZ müşteri kutuyu işaretleyince istek gönderir (components/CartRemind.js).
//  { op: 'save', token, email, items, consent: true, version }  → rızalı kayıt (e-posta şifreli + kör indeks)
//  { op: 'cancel', token }                                       → rıza geri alındı: bu belirtecin bekleyen satırı silinir
//                                                                  (silindiyse ok:true; silinecek satır yoksa 404 ok:false)
export async function POST(request) {
  if (!sameOrigin(request)) return fail(403, 'Geçersiz istek kaynağı.');
  const ip = clientIp(request.headers);
  let body;
  try {
    body = await readJson(request, 10_000);
  } catch {
    return fail(400, 'Geçersiz istek.');
  }
  if (!validRemindToken(body.token)) return fail(400, 'Geçersiz istek.');
  if (body.op === 'cancel') {
    if (!(await rateLimit(`remind-cancel:${ip}`, 60, 3600))) return fail(429, 'Çok fazla istek. Lütfen biraz sonra tekrar deneyin.');
    try {
      // Yalnız bu belirtecin satırı silinir. Silinecek bekleyen satır yoksa (gönderilmiş, sipariş verilmiş ya da hiç yok) bildirilir.
      if (await cancelReminder(body.token)) return okJson({ removed: true });
      return NextResponse.json({ ok: false, removed: false, error: 'Bu tarayıcıya ait bekleyen bir hatırlatma kaydı bulunamadı (gönderilmiş ya da silinmiş olabilir).' }, { status: 404, headers: { 'cache-control': 'no-store' } });
    } catch (err) {
      console.error('[remind]', err.message);
      return fail(500, 'İsteğiniz şu an işlenemedi. Lütfen biraz sonra tekrar deneyin.');
    }
  }
  if (body.op !== 'save') return fail(400, 'Geçersiz istek.');
  if (!remindOn()) return fail(404, 'Sepet hatırlatması şu an kullanılamıyor.');
  // Açık rıza: kutu işaretli ve güncel metin sürümü onaylanmış olmalı.
  if (body.consent !== true || body.version !== REMIND_CONSENT_VERSION) return fail(400, 'Hatırlatma için onay kutusunu işaretleyin.');
  const email = typeof body.email === 'string' ? body.email.trim() : '';
  if (email.length > 254 || !plainAddr(email)) return fail(400, 'Geçerli bir e-posta adresi yazın.');
  if (!(await rateLimit(`remind:${ip}`, 30, 3600))) return fail(429, 'Çok fazla istek. Lütfen biraz sonra tekrar deneyin.');
  try {
    const r = await saveReminder({ token: body.token, email, items: body.items });
    if (r.error) return fail(400, r.error);
    return okJson();
  } catch (err) {
    console.error('[remind]', err.message);
    return fail(500, 'Hatırlatma şu an kaydedilemedi. Lütfen biraz sonra tekrar deneyin.');
  }
}
