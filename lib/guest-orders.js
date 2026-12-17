// Misafir siparişlerin üye hesabına bağlanması.
//
// Güvenlik değerlendirmesi: kayıt sırasında e-posta doğrulanmaz (lib/authflow.js register). Bu yüzden aynı e-postayla verilmiş
// misafir siparişler kayıtta ya da girişte OTOMATİK bağlanmaz: başkasının e-postasıyla hesap açan biri o kişinin siparişlerini
// (adres, telefon, ürünler) göremez. Bunun yerine:
//  1. /hesap'ta misafir sipariş olsun olmasın aynı genel metin ve düğme gösterilir; uç her durumda aynı yanıtı verir
//     (e-postası doğrulanmamış hesaba sipariş varlığı/sayısı sızmaz). Sipariş yoksa e-posta gönderilmez.
//     Eşleşme orders.email_bidx ile yapılır (INDEX_KEY ile anahtarlı özet; e-posta düz aranmaz).
//  2. Hesabın e-postasına 30 dakika geçerli, tek kullanımlık bir bağlantı gönderilir; veritabanında yalnız
//     SHA-256 özeti saklanır (order_link_tokens). Yeni istek öncekileri geçersiz kılar. (lib/password-reset.js düzeni.)
//  3. Bağlantı açılınca (e-postanın sahibi olduğu kanıtlanmıştır) sayfa sipariş sayısını ve onay düğmesini gösterir (e-posta tarayıcılarının bağlantıyı önceden açması belirteci
//     yakmaz). Onay, belirtecin ait olduğu hesapla giriş yapılmış tarayıcıda yapılmalıdır: e-postayı alan kişi başkasının
//     açtığı bir hesaba (kendi e-postasıyla) yanlışlıkla sipariş bağlamasın.
//  4. Onayda belirteç tek koşullu UPDATE ile tüketilir ve o anki eşleşen misafir siparişler (user_id IS NULL) bağlanır.
// E-posta gönderimi ayarlı değilse (resetMailReady) özellik hiç gösterilmez.
import { query, one, many, tx } from './db.js';
import { randomToken, sha256, blindIndex, decryptJson } from './crypto.js';
import { sendMail, plainAddr } from './mailer.js';
import { normalizeEmail } from './accounts.js';
import { resetMailReady } from './password-reset.js';
import { CUSTOMER_CTX } from './shop.js';

export const LINK_TTL_MIN = 30;
export const LINK_BAD_TEXT = 'Bağlantı geçersiz, kullanılmış ya da süresi dolmuş. Hesabım sayfasından yeni bir bağlantı isteyin.';
export const LINK_WRONG_ACCOUNT_TEXT = 'Bu bağlantı başka bir hesap için gönderilmiş. Bağlantıyı isteyen hesapla giriş yapıp tekrar açın.';
export const LINK_SENT_TEXT = 'Bu e-posta adresiyle hesabınıza bağlanmamış sipariş varsa bağlantıyı hesabınızın e-posta adresine gönderdik. Bağlantı 30 dakika geçerlidir; gelen kutunuzu ve istenmeyen klasörünü kontrol edin.';
export const linkFeatureReady = (env = process.env) => resetMailReady(env);
export const validLinkToken = (t) => typeof t === 'string' && /^[A-Za-z0-9_-]{43}$/.test(t);

/** Siparişteki e-postanın anahtarlı özeti (orders.email_bidx). */
export const orderEmailIndex = (email) => blindIndex(normalizeEmail(email), 'orders.email');

let backfilled = false;
/**
 * Eski siparişlerin email_bidx alanını doldurur (yalnız hiçbir hesaba bağlı olmayanlar; parça parça, çağrı başına en çok
 * `batch`). Çözülemeyen kayıtlara '' yazılır (bir daha denenmez). Tümü dolunca bu süreçte bir daha sorgu yapılmaz.
 */
export async function backfillOrderEmails(batch = 500) {
  if (backfilled) return 0;
  const rows = await many('SELECT id, customer_enc FROM orders WHERE email_bidx IS NULL AND user_id IS NULL ORDER BY created_at LIMIT $1', [batch]);
  for (const r of rows) {
    let idx = '';
    try {
      const c = decryptJson(r.customer_enc, `${CUSTOMER_CTX}:${r.id}`);
      if (c?.email) idx = orderEmailIndex(c.email);
    } catch {
      idx = '';
    }
    await query('UPDATE orders SET email_bidx = $2 WHERE id = $1 AND email_bidx IS NULL', [r.id, idx]);
  }
  if (rows.length < batch) backfilled = true;
  return rows.length;
}

/** Hesabın e-postasıyla verilmiş, hiçbir hesaba bağlı olmayan sipariş sayısı. */
export async function guestOrderCount(email) {
  await backfillOrderEmails().catch(() => {});
  const r = await one('SELECT count(*)::int AS n FROM orders WHERE user_id IS NULL AND email_bidx = $1', [orderEmailIndex(email)]);
  return Number(r?.n || 0);
}

/** E-posta metni (saf; test edilir). */
export function linkMail(link, count, ttl = LINK_TTL_MIN) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const what = count > 1 ? `${count} siparişi` : 'siparişi';
  const text = [
    'Merhaba,',
    '',
    `pesinkaca.com hesabınızdan, bu e-posta adresiyle üye olmadan verilmiş ${what} hesabınıza bağlama isteği geldi. Onaylamak için bağlantıyı açın:`,
    link,
    '',
    `Bağlantı ${ttl} dakika geçerlidir, yalnız bir kez kullanılabilir ve isteği yapan hesapla giriş yapılmış tarayıcıda onaylanır.`,
    'Bu isteği siz yapmadıysanız bu e-postayı dikkate almayın; hiçbir sipariş bağlanmaz.',
    '',
    'peşin kaça? · pesinkaca.com',
  ].join('\n');
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1d1f1b;max-width:560px">
<p style="margin:0 0 12px">Merhaba,</p>
<p style="margin:0 0 12px">pesinkaca.com hesabınızdan, bu e-posta adresiyle üye olmadan verilmiş ${esc(what)} hesabınıza bağlama isteği geldi.</p>
<p style="margin:0 0 16px"><a href="${esc(link)}" style="display:inline-block;background:#1f5f3a;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:6px;font-weight:bold">Siparişlerimi hesabıma bağla</a></p>
<p style="margin:0 0 12px">Bağlantı ${ttl} dakika geçerlidir, yalnız bir kez kullanılabilir ve isteği yapan hesapla giriş yapılmış tarayıcıda onaylanır.</p>
<p style="margin:0 0 12px">Bu isteği siz yapmadıysanız bu e-postayı dikkate almayın; hiçbir sipariş bağlanmaz.</p>
<p style="margin:16px 0 0;color:#5b6157;font-size:13px">peşin kaça? · pesinkaca.com</p>
</div>`;
  return { subject: 'Misafir siparişlerinizi hesabınıza bağlayın', text, html };
}

/**
 * Yanıttan sonra çalışır: misafir sipariş varsa bağlantı e-postasını gönderir (hesabın kendi e-postasına), yoksa hiçbir şey
 * yapmaz. Dönüş (yalnız iç kullanım ve testler): { ok, count } | { error }.
 * deps: testler için.
 */
export async function requestOrderLink(user, { send = sendMail, db = { query }, count = guestOrderCount, base = process.env.APP_URL || 'https://pesinkaca.com', env = process.env } = {}) {
  if (!linkFeatureReady(env)) return { error: 'Şu an e-posta gönderilemiyor.' };
  const email = normalizeEmail(user.email);
  const n = await count(email);
  if (!n) return { error: 'Bu e-posta adresiyle verilmiş, hesaba bağlanmamış sipariş bulunamadı.' };
  const token = randomToken(32);
  await db.query('DELETE FROM order_link_tokens WHERE user_id = $1', [user.id]);
  await db.query('INSERT INTO order_link_tokens (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(mins => $3))', [sha256(token), user.id, LINK_TTL_MIN]);
  const link = `${String(base).replace(/\/$/, '')}/hesap/siparis-bagla?t=${token}`;
  await send({ to: email, ...linkMail(link, n), from: plainAddr(env.MUSTERI_EPOSTA_GONDEREN) || undefined, replyTo: plainAddr(env.MUSTERI_EPOSTA_YANIT) || undefined });
  return { ok: true, count: n };
}

/** Sayfa açılırken: belirteç kullanılabilir mi ve kime ait (tüketmez). Dönüş: { usable, userId } */
export async function linkTokenInfo(token) {
  if (!validLinkToken(token)) return { usable: false };
  const r = await one('SELECT user_id FROM order_link_tokens WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()', [sha256(token)]);
  return r ? { usable: true, userId: r.user_id } : { usable: false };
}

/**
 * Onay: belirteç bu kullanıcıya aitse tüketilir ve hesabın e-postasıyla verilmiş misafir siparişler bağlanır.
 * Dönüş: { ok, linked } | { error }. Başka hesabın belirteci tüketilmez.
 */
export async function confirmOrderLink(token, user) {
  if (!validLinkToken(token)) return { error: LINK_BAD_TEXT };
  const idx = orderEmailIndex(user.email);
  await backfillOrderEmails().catch(() => {});
  const r = await tx(async (c) => {
    const t = await c.query('SELECT user_id FROM order_link_tokens WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() FOR UPDATE', [sha256(token)]);
    if (!t.rowCount) return { error: LINK_BAD_TEXT };
    if (t.rows[0].user_id !== user.id) return { error: LINK_WRONG_ACCOUNT_TEXT };
    await c.query('UPDATE order_link_tokens SET used_at = now() WHERE token_hash = $1', [sha256(token)]);
    const u = await c.query('UPDATE orders SET user_id = $1, updated_at = now() WHERE user_id IS NULL AND email_bidx = $2', [user.id, idx]);
    await c.query('DELETE FROM order_link_tokens WHERE user_id = $1', [user.id]);
    return { ok: true, linked: u.rowCount };
  });
  if (Math.random() < 0.05) query("DELETE FROM order_link_tokens WHERE expires_at < now() - interval '1 day'").catch(() => {});
  return r;
}
