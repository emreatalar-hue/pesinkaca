// Terk edilen sepet hatırlatması (yalnız açık rızayla; ödeme sayfasındaki varsayılan işaretsiz kutu).
// Kayıt: e-posta şifreli (cart_reminders.email) + kör indeks, sepet (ürün kodu + adet), rıza zamanı / metin sürümü / metin özeti.
// Sipariş oluşunca bekleyen kayıt silinir. Sipariş oluşmazsa REMIND_HOURS (3) saat sonra TEK hatırlatma gönderilir
// (işçi: lib/order-tasks.js, dakikada bir); gönderilince e-posta ve sepet silinir. Her rıza (tarayıcı belirteci) kendi satırıdır;
// gönderimde e-posta başına tekilleştirilir: aynı e-postaya 7 günde en çok bir hatırlatma (cart_reminder_sent).
// Tüm kayıtlar en geç 7 gün sonra silinir. Günlüğe e-posta adresi yazılmaz.
import { many, one, query, tx } from './db.js';
import { encrypt, decrypt, decryptJson, blindIndex, sha256 } from './crypto.js';
import { mailConfigured, sendMail, plainAddr } from './mailer.js';
import { normalizeCart } from './shop-rules.js';
import { quote, sellerInfo } from './shop.js';
import { createShare } from './cart-share.js';
import { sharePath, remindEnabled, REMIND_CONSENT_VERSION, REMIND_CONSENT_TEXT, REMIND_HOURS, REMIND_KEEP_DAYS, REMIND_STALE_HOURS } from './cart-share-rules.js';
import { buildCartReminderMail } from './cart-remind-mail.js';
import { customerSender } from './customer-mail-tasks.js';

export const REMIND_EMAIL_CTX = 'cart_reminders.email';
const ORDER_CUSTOMER_CTX = 'orders.customer';
const MAX_TRIES = 5;
const BATCH = 20;

export const remindOn = () => remindEnabled(process.env, sellerInfo());
export const bidx = (email) => blindIndex(String(email).trim().toLowerCase(), REMIND_EMAIL_CTX);

/** Aynı e-posta için en çok bu kadar bekleyen rıza satırı (farklı tarayıcılar); fazlası kaydedilmez. */
export const MAX_PENDING_PER_EMAIL = 5;

/**
 * Rızalı kaydı yazar ya da günceller. Satır belirteç başınadır: tarayıcı yalnız kendi belirteciyle kendi satırını günceller
 * (e-postayı değiştirirse aynı satır yeni e-postayla güncellenir). Başka bir belirtecin satırına dokunulmaz.
 * Kayıt açılmayan durumlar (yanıt aynıdır; bilgi sızmaz): bu e-postaya son 7 günde hatırlatma gönderildi, bu e-postanın
 * zaten MAX_PENDING_PER_EMAIL bekleyen satırı var, belirtecin satırı gönderilmiş. Dönüş: { ok, saved } ya da { error }.
 */
export async function saveReminder({ token, email, items }) {
  if (!remindOn()) return { error: 'Sepet hatırlatması şu an kullanılamıyor.' };
  const cart = normalizeCart(items);
  if (!cart.length) return { error: 'Sepetiniz boş.' };
  const b = bidx(email);
  const th = sha256(token);
  // Tek işlem: (1) bu e-posta için kilit (bekleyen sayısı yarışına karşı), (2) bu belirtecin FARKLI e-postalı bekleyen satırı
  // silinir (e-posta düzeltilince eski adrese hatırlatma gitmesin; yalnız kendi belirtecine dokunur), (3) ekleme/güncelleme.
  const r = await tx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['cart_remind:' + b]);
    await c.query("DELETE FROM cart_reminders WHERE token_hash = $1 AND email_bidx <> $2 AND status <> 'gonderildi'", [th, b]);
    const r = await c.query(
      `INSERT INTO cart_reminders (token_hash, email_bidx, email_enc, items, consent_at, consent_version, consent_hash, remind_at)
       SELECT $1, $2, $3, $4, now(), $5, $6, now() + $7::numeric * interval '1 hour'
        WHERE NOT EXISTS (SELECT 1 FROM cart_reminder_sent s WHERE s.email_bidx = $2 AND s.sent_at > now() - $8::int * interval '1 day')
          AND (SELECT count(*) FROM cart_reminders o WHERE o.email_bidx = $2 AND o.status = 'bekliyor' AND o.token_hash <> $1) < $9
       ON CONFLICT (token_hash) DO UPDATE
         SET email_bidx = EXCLUDED.email_bidx, email_enc = EXCLUDED.email_enc, items = EXCLUDED.items, consent_at = now(),
             consent_version = EXCLUDED.consent_version, consent_hash = EXCLUDED.consent_hash, remind_at = EXCLUDED.remind_at,
             status = 'bekliyor', sent_at = NULL, tries = 0, retry_at = NULL, last_error = NULL
       WHERE cart_reminders.status <> 'gonderildi'`,
      [th, b, encrypt(String(email).trim(), REMIND_EMAIL_CTX), JSON.stringify(cart), REMIND_CONSENT_VERSION, sha256(REMIND_CONSENT_TEXT), REMIND_HOURS, REMIND_KEEP_DAYS, MAX_PENDING_PER_EMAIL]
    );
    return r;
  });
  return { ok: true, saved: r.rowCount > 0 };
}

/** Rızanın geri alınması (kutu kaldırıldı): yalnız bu belirtecin bekleyen satırı silinir. Satır silindiyse true. */
export async function cancelReminder(token) {
  const r = await query("DELETE FROM cart_reminders WHERE token_hash = $1 AND status <> 'gonderildi'", [sha256(token)]);
  return r.rowCount > 0;
}

/** Sipariş oluştu: bu e-postanın bekleyen hatırlatmaları silinir. */
export async function clearReminderForOrder(email) {
  if (!plainAddr(email)) return;
  await query("DELETE FROM cart_reminders WHERE email_bidx = $1 AND status <> 'gonderildi'", [bidx(email)]);
}

/** Kayıt tarihinden (gönderilenlerde gönderimden) 7 gün sonra silinir; 7 gün sınırı kaydı da 7 gün sonra silinir. */
export async function cleanupReminders() {
  await query("DELETE FROM cart_reminders WHERE greatest(consent_at, coalesce(sent_at, consent_at)) < now() - $1::int * interval '1 day'", [REMIND_KEEP_DAYS]);
  await query("DELETE FROM cart_reminder_sent WHERE sent_at < now() - $1::int * interval '1 day'", [REMIND_KEEP_DAYS]);
}

/** Bu e-posta için 7 günlük gönderim hakkını ayırır (atomik): son 7 günde gönderim varsa false. */
export async function reserveEmail(b) {
  const r = await one(
    `INSERT INTO cart_reminder_sent (email_bidx, sent_at) VALUES ($1, now())
     ON CONFLICT (email_bidx) DO UPDATE SET sent_at = now() WHERE cart_reminder_sent.sent_at < now() - $2::int * interval '1 day'
     RETURNING email_bidx`,
    [b, REMIND_KEEP_DAYS]
  );
  return Boolean(r);
}

const forget = (id, status, note) =>
  query("UPDATE cart_reminders SET status = $2, email_enc = NULL, items = '[]'::jsonb, retry_at = NULL, last_error = $3 WHERE id = $1", [id, status, note]);

/** İkinci güvence: kayıt silinememiş olsa da rıza zamanından sonra bu e-postayla sipariş verildiyse hatırlatma gönderilmez. */
async function orderedSince(email, since) {
  const rows = await many('SELECT id, customer_enc FROM orders WHERE created_at >= $1 ORDER BY created_at DESC LIMIT 500', [since]);
  const want = email.trim().toLowerCase();
  for (const o of rows) {
    try {
      if (String(decryptJson(o.customer_enc, `${ORDER_CUSTOMER_CTX}:${o.id}`)?.email || '').trim().toLowerCase() === want) return true;
    } catch {
      /* çözülemeyen kayıt atlanır */
    }
  }
  return false;
}

/** İşçi: süresi dolanları siler, zamanı gelen hatırlatmaları gönderir. Ayar eksikse hiçbir şey göndermez. */
export async function processCartReminders(log = console.log) {
  await cleanupReminders();
  await query('DELETE FROM cart_shares WHERE expires_at < now()');
  if (!remindOn() || !mailConfigured()) return;
  const sender = customerSender();
  if (!sender.from) return;
  const due = await many(
    `SELECT id FROM cart_reminders WHERE status = 'bekliyor' AND remind_at <= now() AND tries < $1 AND (retry_at IS NULL OR retry_at <= now())
      ORDER BY remind_at LIMIT $2`,
    [MAX_TRIES, BATCH]
  );
  if (!due.length) return;
  const base = (process.env.APP_URL || 'https://pesinkaca.com').replace(/\/$/, '');
  const seller = sellerInfo();
  for (const { id } of due) {
    const r = await one(
      "UPDATE cart_reminders SET retry_at = now() + interval '10 minutes' WHERE id = $1 AND status = 'bekliyor' AND (retry_at IS NULL OR retry_at <= now()) RETURNING *",
      [id]
    );
    if (!r) continue;
    if (new Date(r.remind_at).getTime() < Date.now() - REMIND_STALE_HOURS * 3600_000) {
      await forget(id, 'atlandi', 'Gönderilmedi: hatırlatma zamanı çok geçti.');
      log(`Sepet hatırlatması #${id} atlandı (zamanı geçti).`);
      continue;
    }
    let email = null;
    try {
      email = plainAddr(decrypt(r.email_enc, REMIND_EMAIL_CTX));
    } catch {
      email = null;
    }
    if (!email) {
      await forget(id, 'hata', 'E-posta adresi okunamadı ya da geçersiz.');
      continue;
    }
    if (await orderedSince(email, r.consent_at)) {
      await query('DELETE FROM cart_reminders WHERE id = $1', [id]);
      log(`Sepet hatırlatması #${id} silindi (sipariş verilmiş).`);
      continue;
    }
    const q = await quote(r.items);
    const lines = q.lines.filter((l) => l.inStock);
    if (!lines.length) {
      await forget(id, 'atlandi', 'Gönderilmedi: sepetteki ürünler stokta değil.');
      log(`Sepet hatırlatması #${id} atlandı (stokta ürün yok).`);
      continue;
    }
    // E-posta başına tekilleştirme: aynı e-postaya 7 günde en çok bir hatırlatma (farklı tarayıcıların satırları dahil).
    if (!(await reserveEmail(r.email_bidx))) {
      await query("DELETE FROM cart_reminders WHERE id = $1", [id]);
      log(`Sepet hatırlatması #${id} silindi (bu adrese son 7 günde hatırlatma gönderildi).`);
      continue;
    }
    try {
      const share = await createShare(lines.map((l) => ({ sku: l.sku, qty: l.qty })));
      if (!share.code) throw new Error(share.error || 'paylaşım kodu yok');
      const mail = buildCartReminderMail({ lines, url: `${base}${sharePath(share.code)}`, base, consentAt: r.consent_at, seller, replyTo: sender.replyTo });
      await sendMail({ to: [email], subject: mail.subject, text: mail.text, html: mail.html, from: sender.from, replyTo: sender.replyTo });
      await query("UPDATE cart_reminders SET status = 'gonderildi', sent_at = now(), email_enc = NULL, items = '[]'::jsonb, retry_at = NULL, last_error = NULL WHERE id = $1", [id]);
      // Aynı e-postanın diğer bekleyen satırları (başka tarayıcılar) artık gönderilmez: silinir.
      await query("DELETE FROM cart_reminders WHERE email_bidx = $1 AND id <> $2 AND status <> 'gonderildi'", [r.email_bidx, id]);
      log(`Sepet hatırlatması #${id} gönderildi.`);
    } catch (err) {
      // Gönderilemedi: 7 günlük hak geri verilir (yeniden denenebilsin).
      await query('DELETE FROM cart_reminder_sent WHERE email_bidx = $1', [r.email_bidx]).catch(() => {});
      const msg = String(err.message || '').replace(/[^\s<>@]+@[^\s<>]+/g, '<adres>').slice(0, 300);
      await query(
        `UPDATE cart_reminders SET tries = tries + 1, retry_at = now() + make_interval(mins => power(2, tries)::int), last_error = $3,
            status = CASE WHEN tries + 1 >= $2 THEN 'hata' ELSE 'bekliyor' END,
            email_enc = CASE WHEN tries + 1 >= $2 THEN NULL ELSE email_enc END
          WHERE id = $1`,
        [id, MAX_TRIES, msg]
      );
      log(`HATA sepet hatırlatması #${id}: ${msg}`);
      break;
    }
  }
}
