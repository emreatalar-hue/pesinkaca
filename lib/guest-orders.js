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
// Eski siparişler: email_bidx sonradan eklendi. İşçi (scripts/sync.mjs) eksikleri partiler hâlinde doldurur; her istek de
// kendi adına en çok ~3 sn doldurur. Doldurma bitmeden eşleşme bulunamazsa istek kuyruğa alınır ve doldurma bitince işlenir
// (yanıt her durumda aynıdır). "Bitti" bilgisi süreçte tutulmaz; her seferinde email_bidx IS NULL denetimi yapılır (kısmi indeks),
// böylece dağıtım sırasında eski kodla oluşmuş siparişler de yakalanır.
// E-posta gönderimi ayarlı değilse (resetMailReady) özellik hiç gösterilmez.
import { query, one, many, tx } from './db.js';
import { randomToken, sha256, blindIndex, decrypt, decryptJson } from './crypto.js';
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** email_bidx'i henüz yazılmamış misafir sipariş var mı (kısmi indeksle ucuz; kalıcı "bitti" işareti tutulmaz). */
export async function ordersMissingIndex(db = { one }) {
  return Boolean((await db.one('SELECT EXISTS (SELECT 1 FROM orders WHERE email_bidx IS NULL AND user_id IS NULL) AS x'))?.x);
}

/**
 * Eski misafir siparişlerin email_bidx alanını partiler hâlinde doldurur: her parti `batch` sipariş, partiler arasında
 * `pauseMs` bekleme, toplam en çok `maxMs`. Çözülemeyen kayıtlara '' yazılır (bir daha denenmez). Dönüş: { filled, done }.
 * Süre dolarsa kalan bir sonraki çağrıda sürer (işçi dakikada bir çağırır; istekler kısa süreli çağırır).
 * Eşzamanlı çağrılar aynı satırları iki kez işlemez (FOR UPDATE SKIP LOCKED).
 */
export async function backfillOrderEmails({ batch = 500, maxMs = 3000, pauseMs = 50 } = {}) {
  const until = Date.now() + maxMs;
  let filled = 0;
  for (;;) {
    const n = await tx(async (c) => {
      const rows = (await c.query('SELECT id, customer_enc FROM orders WHERE email_bidx IS NULL AND user_id IS NULL ORDER BY created_at LIMIT $1 FOR UPDATE SKIP LOCKED', [batch])).rows;
      if (!rows.length) return 0;
      const ids = [];
      const idx = [];
      for (const r of rows) {
        let v = '';
        try {
          const cst = decryptJson(r.customer_enc, `${CUSTOMER_CTX}:${r.id}`);
          if (cst?.email) v = orderEmailIndex(cst.email);
        } catch {
          v = '';
        }
        ids.push(r.id);
        idx.push(v);
      }
      await c.query('UPDATE orders o SET email_bidx = x.b FROM unnest($1::uuid[], $2::text[]) AS x(id, b) WHERE o.id = x.id AND o.email_bidx IS NULL', [ids, idx]);
      return rows.length;
    });
    filled += n;
    if (n < batch) {
      // Bu çağrının gördüğü satırlar bitti; başka bir çağrının kilitlediği parti kalmış olabilir.
      return { filled, done: !(await ordersMissingIndex()) };
    }
    if (Date.now() + pauseMs >= until) return { filled, done: false };
    await sleep(pauseMs);
  }
}

/** Hesabın e-postasıyla verilmiş, hiçbir hesaba bağlı olmayan sipariş sayısı. Doldurma bitmediyse done: false. */
export async function guestOrderCountState(email, { maxMs = 3000 } = {}) {
  const { done } = await backfillOrderEmails({ maxMs });
  const r = await one('SELECT count(*)::int AS n FROM orders WHERE user_id IS NULL AND email_bidx = $1', [orderEmailIndex(email)]);
  return { count: Number(r?.n || 0), done };
}
export const guestOrderCount = async (email) => (await guestOrderCountState(email)).count;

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
 * Yanıttan sonra çalışır (yanıt her durumda aynıdır). Eski siparişlerin doldurulması bu istek için en çok ~3 sn denenir:
 *  - Doldurma bitti (ya da eşleşen sipariş zaten bulundu): sipariş varsa bağlantı e-postası hemen gönderilir, yoksa hiçbir şey.
 *  - Doldurma bitmedi ve henüz eşleşme yok: istek kuyruğa alınır (order_link_requests); işçi doldurmayı bitirince
 *    processOrderLinkQueue aynı kararı verip gerekiyorsa e-postayı gönderir. İstek sessizce kaybolmaz.
 * E-posta gönderilemezse de istek kuyruğa alınır (işçi yeniden dener) ve hata fırlatılır.
 * Dönüş (iç kullanım ve testler): { ok, count } | { queued: true } | { error }.
 * deps: testler için.
 */
export async function requestOrderLink(user, { send = sendMail, db = { query }, count = guestOrderCountState, base = process.env.APP_URL || 'https://pesinkaca.com', env = process.env } = {}) {
  if (!linkFeatureReady(env)) return { error: 'Şu an e-posta gönderilemiyor.' };
  const email = normalizeEmail(user.email);
  const state = await count(email);
  const st = typeof state === 'number' ? { count: state, done: true } : state;
  if (!st.count) {
    if (st.done) return { error: 'Bu e-posta adresiyle verilmiş, hesaba bağlanmamış sipariş bulunamadı.' };
    await db.query('INSERT INTO order_link_requests (user_id) VALUES ($1) ON CONFLICT (user_id) DO UPDATE SET requested_at = now()', [user.id]);
    return { queued: true };
  }
  const token = randomToken(32);
  await db.query('DELETE FROM order_link_tokens WHERE user_id = $1', [user.id]);
  await db.query('INSERT INTO order_link_tokens (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(mins => $3))', [sha256(token), user.id, LINK_TTL_MIN]);
  await db.query('DELETE FROM order_link_requests WHERE user_id = $1', [user.id]);
  const link = `${String(base).replace(/\/$/, '')}/hesap/siparis-bagla?t=${token}`;
  try {
    await send({ to: email, ...linkMail(link, st.count), from: plainAddr(env.MUSTERI_EPOSTA_GONDEREN) || undefined, replyTo: plainAddr(env.MUSTERI_EPOSTA_YANIT) || undefined });
  } catch (err) {
    // Gönderilemedi: belirteç geçersiz kılınır, istek kuyruğa alınır; işçi sonraki turda yeniden dener (24 saat içinde).
    await db.query('DELETE FROM order_link_tokens WHERE user_id = $1', [user.id]);
    await db.query('INSERT INTO order_link_requests (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING', [user.id]);
    throw err;
  }
  return { ok: true, count: st.count };
}

/**
 * İşçi (scripts/sync.mjs, dakikada bir): eski siparişlerin doldurulmasını sürdürür (turda en çok ~50 sn) ve doldurma
 * bitince kuyruktaki bağlantı isteklerini işler (24 saatten eski istekler atılır). Hata fırlatmaz; kalan iş sonraki turda sürer.
 */
export async function processGuestOrderTasks(log = () => {}, { maxMs = 50_000, deps = {} } = {}) {
  try {
    if (await ordersMissingIndex()) {
      const r = await backfillOrderEmails({ maxMs, pauseMs: 200 });
      if (r.filled) log(`Misafir sipariş e-posta özeti: ${r.filled} sipariş dolduruldu${r.done ? ' (tamamlandı)' : ', devam edecek'}.`);
      if (!r.done) return;
    }
    await query("DELETE FROM order_link_requests WHERE requested_at < now() - interval '24 hours'");
    if (!linkFeatureReady()) return;
    const queue = await many('SELECT q.user_id, u.email_enc FROM order_link_requests q JOIN users u ON u.id = q.user_id ORDER BY q.requested_at LIMIT 20');
    for (const q of queue) {
      try {
        const email = decrypt(q.email_enc, 'users.email');
        const r = await requestOrderLink({ id: q.user_id, email }, deps);
        if (!r.queued) await query('DELETE FROM order_link_requests WHERE user_id = $1', [q.user_id]);
      } catch (err) {
        log(`Bağlantı isteği gönderilemedi (sonraki turda yeniden denenir): ${String(err.message).replace(/[^\s<>@]+@[^\s<>]+/g, '<adres>')}`);
      }
    }
  } catch (err) {
    log(`Misafir sipariş işleri: ${err.message}`);
  }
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
  await backfillOrderEmails({ maxMs: 3000 }).catch(() => {});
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
