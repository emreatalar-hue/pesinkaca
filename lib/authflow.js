// Giriş, kayıt ve iki adımlı doğrulama uçlarının ortak işleyicisi (müşteri ve yönetici).
import { NextResponse, after } from 'next/server';
import { cookies } from 'next/headers';
import QRCode from 'qrcode';
import { clientIp } from './ip.js';
import { COOKIES, cookieOptions, createSession, readSession, destroySession, destroyAllSessions, rateLimit, audit, sameOrigin, readJson } from './security.js';
import { createCustomer, checkPassword, getAccount, registerFailure, clearFailures, isLocked, startTotpSetup, enableTotp, verifySecondFactor, disableTotp, normalizeEmail, validEmail, describeCustomer } from './accounts.js';
import { passwordProblem, verifyPassword } from './password.js';
import { adminIpAllowed, adminMfaRequired } from './auth.js';
import { processResetRequest, resetPassword, resetMailReady, resetEmailKey, RESET_SENT_TEXT, RESET_UNAVAILABLE_TEXT } from './password-reset.js';

export const LOGIN_FAILED = 'Bilgiler hatalı ya da çok fazla hatalı deneme yapıldı; bir süre sonra tekrar deneyin.';
const fail = (status, error) => NextResponse.json({ ok: false, error }, { status });

function withSession(kind, data, session) {
  const res = NextResponse.json({ ok: true, ...data });
  res.cookies.set(COOKIES[kind], session.token, cookieOptions(kind, session.maxAge));
  return res;
}

export async function handleAuth(kind, action, request) {
  const ip = clientIp(request.headers);
  // Yönetici uçları izin listesi dışındaki adreslere yokmuş gibi davranır (diğer denetimlerden önce).
  if (kind === 'admin' && !(await adminIpAllowed(ip))) return new NextResponse('Not Found', { status: 404 });
  if (!sameOrigin(request)) return fail(403, 'Geçersiz istek kaynağı.');

  let body;
  try {
    body = await readJson(request);
  } catch {
    return fail(400, 'Geçersiz istek.');
  }
  const meta = { ip, userAgent: request.headers.get('user-agent') };
  const token = (await cookies()).get(COOKIES[kind])?.value;
  const session = await readSession(kind, token);
  const account = session ? await getAccount(kind, session.subject_id) : null;

  switch (action) {
    case 'register': {
      if (kind !== 'customer') return fail(404, 'Bulunamadı.');
      if (!(await rateLimit(`register:${ip}`, 5, 3600))) return fail(429, 'Çok fazla deneme yapıldı. Lütfen daha sonra tekrar deneyin.');
      const email = normalizeEmail(body.email);
      const name = String(body.name || '').trim();
      if (!validEmail(email)) return fail(400, 'Geçerli bir e-posta adresi yazın.');
      if (name.length < 2) return fail(400, 'Adınızı yazın.');
      const problem = passwordProblem(body.password);
      if (problem) return fail(400, problem);
      const id = await createCustomer({ email, password: body.password, name });
      if (!id) return fail(409, 'Bu e-posta adresiyle bir hesap var. Giriş yapmayı deneyin.');
      audit('register', { kind, id, ip });
      return withSession(kind, { next: 'ok' }, await createSession(kind, id, { mfaPassed: true, ...meta }));
    }

    case 'login': {
      if (!(await rateLimit(`login:${kind}:${ip}`, 10, 600))) return fail(429, 'Çok fazla deneme yapıldı. 10 dakika sonra tekrar deneyin.');
      const row = await checkPassword(kind, body.login, String(body.password || ''), ip);
      if (!row) {
        audit('login_failed', { kind, ip });
        // Hesap yok / parola yanlış / hesap kilitli ayrımı yapılmaz (aynı metin, aynı durum kodu).
        return fail(401, LOGIN_FAILED);
      }
      await destroySession(kind, token); // oturum sabitlemeye karşı: girişte her zaman yeni belirteç
      // Yöneticide ikinci adım yalnız ADMIN_IKI_ADIM=acik ise istenir (varsayılan kapalı); müşteride yalnızca kendisi açtıysa.
      const needsSecond = kind === 'admin' ? adminMfaRequired() : Boolean(row.totp_enabled);
      audit(needsSecond ? 'login_password_ok' : 'login', { kind, id: row.id, ip });
      const next = !needsSecond ? 'ok' : row.totp_enabled ? '2fa' : 'enroll';
      return withSession(kind, { next }, await createSession(kind, row.id, { mfaPassed: !needsSecond, ...meta }));
    }

    case '2fa': {
      if (!session || session.mfa_passed || !account) return fail(401, 'Önce giriş yapın.');
      if (await isLocked(kind, account.id, ip)) {
        await destroySession(kind, token);
        return fail(401, 'Kod hatalı ya da süresi dolmuş.');
      }
      if (!(await rateLimit(`2fa:${kind}:${account.id}`, 6, 600))) return fail(429, 'Çok fazla hatalı kod. 10 dakika sonra tekrar deneyin.');
      if (!(await verifySecondFactor(kind, account, body.code))) {
        await registerFailure(kind, account.id, ip);
        audit('2fa_failed', { kind, id: account.id, ip });
        return fail(401, 'Kod hatalı ya da süresi dolmuş.');
      }
      await clearFailures(kind, account.id, ip);
      await destroySession(kind, token);
      audit('login', { kind, id: account.id, ip, meta: { mfa: true } });
      return withSession(kind, { next: 'ok' }, await createSession(kind, account.id, { mfaPassed: true, ...meta }));
    }

    // "Şifremi unuttum" (yalnız müşteri; yönetici uçlarında bu eylemler yoktur). Yanıt hesabın varlığından bağımsızdır:
    // arama, belirteç ve gönderim yanıttan sonra (after) yapılır. Hız sınırı: adres başına saatte 5, e-posta başına saatte 3.
    case 'forgot': {
      if (kind !== 'customer') return fail(404, 'Bulunamadı.');
      if (!resetMailReady()) return fail(503, RESET_UNAVAILABLE_TEXT);
      const email = normalizeEmail(body.email);
      if (!validEmail(email)) return fail(400, 'Geçerli bir e-posta adresi yazın.');
      if (!(await rateLimit(`pwreset:ip:${ip}`, 5, 3600))) return fail(429, 'Çok fazla deneme yapıldı. Lütfen bir saat sonra tekrar deneyin.');
      // E-posta sınırı aşıldıysa da aynı yanıt verilir (kayıtlı olsun olmasın), yalnız e-posta gönderilmez.
      if (await rateLimit(resetEmailKey(email), 3, 3600)) after(() => processResetRequest(email));
      audit('password_reset_request', { kind, ip });
      return NextResponse.json({ ok: true, message: RESET_SENT_TEXT }, { headers: { 'cache-control': 'no-store' } });
    }

    case 'reset': {
      if (kind !== 'customer') return fail(404, 'Bulunamadı.');
      if (!(await rateLimit(`pwreset-do:${ip}`, 10, 3600))) return fail(429, 'Çok fazla deneme yapıldı. Lütfen daha sonra tekrar deneyin.');
      const r = await resetPassword(String(body.token || ''), String(body.password || ''));
      if (r.error) return fail(400, r.error);
      audit('password_reset', { kind, id: r.userId, ip });
      // Bu tarayıcıdaki oturum çerezi de silinir (oturumlar veritabanında zaten kapatıldı).
      const res = NextResponse.json({ ok: true }, { headers: { 'cache-control': 'no-store' } });
      res.cookies.set(COOKIES[kind], '', cookieOptions(kind, 0));
      return res;
    }

    case 'logout': {
      await destroySession(kind, token);
      const res = NextResponse.json({ ok: true });
      res.cookies.set(COOKIES[kind], '', cookieOptions(kind, 0));
      return res;
    }

    case '2fa-setup':
    case '2fa-enable': {
      // Müşteri: tam oturum gerekir. Yönetici: parolayı geçmiş ama henüz kurulum yapmamış oturum da kabul edilir.
      const allowed = account && (session.mfa_passed || (kind === 'admin' && !account.totp_enabled));
      if (!allowed) return fail(401, 'Önce giriş yapın.');
      if (account.totp_enabled) return fail(400, 'İki adımlı doğrulama zaten açık.');
      if (action === '2fa-setup') {
        const label = kind === 'admin' ? `yonetici:${account.username}` : describeCustomer(account).email;
        const { secret, uri } = await startTotpSetup(kind, account.id, label);
        return NextResponse.json({ ok: true, secret, qr: await QRCode.toDataURL(uri, { margin: 1, width: 220 }) }, { headers: { 'cache-control': 'no-store' } });
      }
      if (!(await rateLimit(`2fa-enable:${kind}:${account.id}`, 10, 600))) return fail(429, 'Çok fazla deneme yapıldı.');
      const codes = await enableTotp(kind, account.id, body.code);
      if (!codes) return fail(400, 'Kod hatalı. Uygulamadaki güncel 6 haneli kodu yazın.');
      audit('2fa_enabled', { kind, id: account.id, ip });
      // Diğer cihazlardaki oturumlar kapanır; bu cihaz ikinci adımı geçmiş yeni bir oturum alır.
      await destroyAllSessions(kind, account.id);
      const res = withSession(kind, { backupCodes: codes }, await createSession(kind, account.id, { mfaPassed: true, ...meta }));
      res.headers.set('cache-control', 'no-store');
      return res;
    }

    case '2fa-disable': {
      if (kind !== 'customer') return fail(404, 'Bulunamadı.'); // yönetici iki adımlı doğrulamayı kapatamaz
      if (!account || !session.mfa_passed) return fail(401, 'Önce giriş yapın.');
      if (!(await rateLimit(`2fa-disable:${account.id}`, 5, 600))) return fail(429, 'Çok fazla deneme yapıldı.');
      const ok = (await verifyPassword(String(body.password || ''), account.password_hash)) && (await verifySecondFactor(kind, account, body.code));
      if (!ok) return fail(401, 'Parola ya da kod hatalı.');
      await disableTotp(kind, account.id);
      audit('2fa_disabled', { kind, id: account.id, ip });
      return NextResponse.json({ ok: true });
    }

    default:
      return fail(404, 'Bulunamadı.');
  }
}
