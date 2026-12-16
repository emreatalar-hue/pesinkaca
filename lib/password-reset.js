// Müşteri hesabı "Şifremi unuttum" akışı (yönetici hesapları bu akışa dahil değildir; onlar konsoldan yenilenir:
// scripts/admin-password.mjs).
//
// - İstek (/sifremi-unuttum): her durumda aynı yanıt verilir. Hesap varsa 30 dakika geçerli, tek kullanımlık bir belirteç
//   üretilir; veritabanında yalnız SHA-256 özeti saklanır (password_resets.token_hash). Belirteç yalnız e-postadaki
//   /sifre-yenile?t=... bağlantısında bulunur. Hesap arama, belirteç yazma ve gönderim yanıttan SONRA yapılır
//   (lib/authflow.js → after), böylece yanıt süresi hesabın var olup olmadığını ele vermez.
// - Yenileme (/sifre-yenile): belirteç tek bir koşullu UPDATE ile "kullanıldı" yapılır (eşzamanlı iki istekten yalnızca biri
//   geçer). Yeni parola lib/password.js kurallarına uyar. Başarıda o müşterinin tüm oturumları kapanır, giriş kilitleri ve
//   diğer yenileme belirteçleri silinir. İki adımlı doğrulama açık olan hesapta girişte kod yine istenir.
// Tüm sorgular parametrelidir.
import { query, one, tx } from './db.js';
import { randomToken, sha256, blindIndex } from './crypto.js';
import { mailConfigured, sendMail, plainAddr } from './mailer.js';
import { hashPassword, passwordProblem } from './password.js';
import { normalizeEmail, validEmail, findAccount } from './accounts.js';

export const RESET_TTL_MIN = 30;
export const RESET_SENT_TEXT = 'Bu e-posta adresi kayıtlıysa parola yenileme bağlantısını gönderdik. Bağlantı 30 dakika geçerlidir; gelen kutunuzu ve istenmeyen klasörünü kontrol edin.';
export const RESET_UNAVAILABLE_TEXT = 'Şu an e-posta gönderilemiyor. Parolanızı yenilemek için lütfen bizimle iletişime geçin.';
export const RESET_BAD_LINK_TEXT = 'Bağlantı geçersiz, kullanılmış ya da süresi dolmuş. Yeni bir bağlantı isteyin.';

/** Belirteç biçimi: randomToken(32) → 43 karakter base64url. */
export const validResetToken = (t) => typeof t === 'string' && /^[A-Za-z0-9_-]{43}$/.test(t);

/** Müşteriye e-posta gönderilebiliyor mu (SMTP + müşteri e-postası gönderen adresi; bkz. lib/customer-mail-tasks.js). */
export function resetMailReady(env = process.env) {
  return mailConfigured() && Boolean(plainAddr(env.MUSTERI_EPOSTA_GONDEREN));
}

/** Hız sınırı anahtarı: e-posta düz yazılmaz, anahtarlı özeti kullanılır. */
export const resetEmailKey = (email) => `pwreset:email:${blindIndex(normalizeEmail(email), 'pwreset.email')}`;

/** E-posta metni (saf; test edilir). */
export function resetMail(link, ttl = RESET_TTL_MIN) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const text = [
    'Merhaba,',
    '',
    'pesinkaca.com hesabınız için parola yenileme isteği aldık. Yeni parolanızı belirlemek için bağlantıyı açın:',
    link,
    '',
    `Bağlantı ${ttl} dakika geçerlidir ve yalnız bir kez kullanılabilir.`,
    'Bu isteği siz yapmadıysanız bu e-postayı dikkate almayın; parolanız değişmez.',
    '',
    'peşin kaça? · pesinkaca.com',
  ].join('\n');
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1d1f1b;max-width:560px">
<p style="margin:0 0 12px">Merhaba,</p>
<p style="margin:0 0 12px">pesinkaca.com hesabınız için parola yenileme isteği aldık. Yeni parolanızı belirlemek için aşağıdaki düğmeyi kullanın.</p>
<p style="margin:0 0 16px"><a href="${esc(link)}" style="display:inline-block;background:#1f5f3a;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:6px;font-weight:bold">Parolamı yenile</a></p>
<p style="margin:0 0 12px">Bağlantı ${ttl} dakika geçerlidir ve yalnız bir kez kullanılabilir.</p>
<p style="margin:0 0 12px">Bu isteği siz yapmadıysanız bu e-postayı dikkate almayın; parolanız değişmez.</p>
<p style="margin:16px 0 0;color:#5b6157;font-size:13px">peşin kaça? · pesinkaca.com</p>
</div>`;
  return { subject: 'Parola yenileme bağlantınız', text, html };
}

/**
 * Yanıttan sonra çalışır: hesap varsa belirteç üretir ve e-postayı gönderir. Hesap yoksa hiçbir şey yapmaz.
 * Hata fırlatmaz (yanıt zaten gönderilmiştir); günlüğe e-posta adresi yazılmaz.
 * deps: testler için.
 */
export async function processResetRequest(email, { find = findAccount, send = sendMail, db = { query }, base = process.env.APP_URL || 'https://pesinkaca.com', env = process.env } = {}) {
  try {
    const e = normalizeEmail(email);
    if (!validEmail(e)) return false;
    const row = await find('customer', e);
    if (!row) return false;
    const token = randomToken(32);
    // Yeni istek öncekileri geçersiz kılar: aynı anda tek geçerli bağlantı.
    await db.query('DELETE FROM password_resets WHERE user_id = $1', [row.id]);
    await db.query('INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(mins => $3))', [sha256(token), row.id, RESET_TTL_MIN]);
    const link = `${String(base).replace(/\/$/, '')}/sifre-yenile?t=${token}`;
    const m = resetMail(link);
    await send({ to: e, ...m, from: plainAddr(env.MUSTERI_EPOSTA_GONDEREN) || undefined, replyTo: plainAddr(env.MUSTERI_EPOSTA_YANIT) || undefined });
    return true;
  } catch (err) {
    console.error('[parola yenileme]', String(err.message).replace(/[^\s<>@]+@[^\s<>]+/g, '<adres>'));
    return false;
  }
}

/** Sayfa açılırken: belirteç geçerli mi (tüketmez). */
export async function resetTokenUsable(token) {
  if (!validResetToken(token)) return false;
  const r = await one('SELECT 1 AS ok FROM password_resets WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()', [sha256(token)]);
  return Boolean(r?.ok);
}

/**
 * Parolayı yeniler. Dönüş: { ok: true } ya da { error }.
 * Parola kuralı belirteç tüketilmeden önce denetlenir (yazım hatası bağlantıyı yakmaz).
 */
export async function resetPassword(token, password) {
  if (!validResetToken(token)) return { error: RESET_BAD_LINK_TEXT };
  const problem = passwordProblem(password);
  if (problem) return { error: problem };
  const hash = await hashPassword(password);
  const userId = await tx(async (c) => {
    const r = await c.query('UPDATE password_resets SET used_at = now() WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() RETURNING user_id', [sha256(token)]);
    const id = r.rows[0]?.user_id;
    if (!id) return null;
    const u = await c.query('UPDATE users SET password_hash = $2 WHERE id = $1', [id, hash]);
    if (u.rowCount !== 1) return null;
    await c.query("DELETE FROM sessions WHERE kind = 'customer' AND subject_id = $1", [id]);
    await c.query('DELETE FROM login_locks WHERE key LIKE $1', [`customer:${id}:%`]);
    await c.query('DELETE FROM password_resets WHERE user_id = $1', [id]);
    return id;
  });
  if (!userId) return { error: RESET_BAD_LINK_TEXT };
  if (Math.random() < 0.05) query("DELETE FROM password_resets WHERE expires_at < now() - interval '1 day'").catch(() => {});
  return { ok: true, userId };
}
