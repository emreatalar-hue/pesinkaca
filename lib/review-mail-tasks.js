// "Ürünlerinizi değerlendirin" e-postası: "Teslim edildi" e-postası gönderildikten 7 gün sonra, sipariş başına bir kez
// (review_mails tablosunda sipariş başına tek satır). Eşitleme işçisinde sipariş işleriyle birlikte dakikada bir çalışır.
// - E-posta ayarı (SMTP + MUSTERI_EPOSTA_GONDEREN) yoksa kuyrukta beklemez: vakti gelen siparişler 'atlandi' yazılır.
// - Yalnız son 14 günde teslim e-postası giden siparişler (özellik açıldığında eski siparişlere toplu gönderim olmaz).
// - Gönderim anında sipariş hâlâ "teslim edildi" değilse ya da tüm ürünleri zaten değerlendirilmişse gönderilmez ('atlandi').
// Günlüğe kişisel veri yazılmaz; yalnız sipariş numarası.
import { many, one, query } from './db.js';
import { decrypt, decryptJson } from './crypto.js';
import { mailConfigured, sendMail, plainAddr } from './mailer.js';
import { sellerInfo, ACCESS_KEY_CTX } from './shop.js';
import { customerSender } from './customer-mail-tasks.js';
import { buildReviewMail } from './review-mail.js';
import { REVIEW_MAIL_DELAY_DAYS, REVIEW_MAIL_WINDOW_DAYS } from './review-rules.js';

const CUSTOMER_CTX = 'orders.customer';
const MAX_TRIES = 6;
const BATCH = 20;
const open = (fn) => {
  try {
    return fn();
  } catch {
    return null;
  }
};
const maskAddr = (msg) => String(msg ?? '').replace(/[^\s<>@]+@[^\s<>]+/g, '<adres>');

/** Vakti gelen siparişler: teslim e-postası gönderilmiş, 7 gün geçmiş, 14 günden eski değil, review_mails'te satırı yok. */
const DUE_SQL = `SELECT m.order_id FROM order_mails m JOIN orders o ON o.id = m.order_id
  WHERE m.kind = 'teslim-edildi' AND m.status = 'gonderildi' AND o.status = 'teslim-edildi'
    AND m.sent_at <= now() - make_interval(days => $1) AND m.sent_at > now() - make_interval(days => $2)
    AND NOT EXISTS (SELECT 1 FROM review_mails r WHERE r.order_id = m.order_id)`;

export async function processReviewMails(log = console.log) {
  const configured = mailConfigured() && Boolean(plainAddr(process.env.MUSTERI_EPOSTA_GONDEREN));
  if (!configured) {
    // Ayar yokken teslim e-postası da gitmez; yine de vakti gelen (teslim kaydı 7 günü geçmiş) siparişler atlanır ki ayar
    // sonradan yapılınca geç ve toplu gönderim olmasın.
    const r = await query(
      `INSERT INTO review_mails (order_id, status, last_error)
       SELECT m.order_id, 'atlandi', 'E-posta ayarı yok.' FROM order_mails m
        WHERE m.kind = 'teslim-edildi' AND m.created_at <= now() - make_interval(days => $1)
          AND m.created_at > now() - make_interval(days => $2)
       ON CONFLICT (order_id) DO NOTHING`,
      [REVIEW_MAIL_DELAY_DAYS, REVIEW_MAIL_WINDOW_DAYS]
    );
    if (r.rowCount) log(`Değerlendirme e-postası atlandı (e-posta ayarı yok): ${r.rowCount} sipariş.`);
    return;
  }
  await query(`INSERT INTO review_mails (order_id) ${DUE_SQL} ON CONFLICT (order_id) DO NOTHING`, [REVIEW_MAIL_DELAY_DAYS, REVIEW_MAIL_WINDOW_DAYS]);
  const due = await many(
    `SELECT order_id FROM review_mails WHERE status = 'bekliyor' AND tries < $1 AND (retry_at IS NULL OR retry_at <= now()) ORDER BY created_at LIMIT $2`,
    [MAX_TRIES, BATCH]
  );
  if (!due.length) return;
  const base = (process.env.APP_URL || 'https://pesinkaca.com').replace(/\/$/, '');
  const sender = customerSender();
  for (const d of due) {
    const claimed = await one(
      "UPDATE review_mails SET retry_at = now() + interval '10 minutes' WHERE order_id = $1 AND status = 'bekliyor' AND (retry_at IS NULL OR retry_at <= now()) RETURNING order_id",
      [d.order_id]
    );
    if (!claimed) continue;
    const skip = (why) => query("UPDATE review_mails SET status = 'atlandi', retry_at = NULL, last_error = $2 WHERE order_id = $1", [d.order_id, why]);
    const o = await one('SELECT * FROM orders WHERE id = $1', [d.order_id]);
    if (!o || o.status !== 'teslim-edildi') {
      await skip('Sipariş artık "teslim edildi" durumunda değil.');
      continue;
    }
    // Siparişteki ve sitede kaydı duran, henüz değerlendirilmemiş ürünler.
    const items = await many(
      `SELECT DISTINCT ON (i.product_id) i.name FROM order_items i JOIN products p ON p.id = i.product_id
        WHERE i.order_id = $1 AND NOT EXISTS (SELECT 1 FROM product_reviews r WHERE r.order_id = i.order_id AND r.product_id = i.product_id)
        ORDER BY i.product_id, i.id`,
      [o.id]
    );
    if (!items.length) {
      await skip('Değerlendirilecek ürün yok.');
      continue;
    }
    const c = open(() => decryptJson(o.customer_enc, `${CUSTOMER_CTX}:${o.id}`));
    const to = plainAddr(c?.email);
    const key = o.access_key_enc ? open(() => decrypt(o.access_key_enc, `${ACCESS_KEY_CTX}:${o.id}`)) : null;
    if (!to || (!key && !o.user_id)) {
      await skip(!to ? 'Müşteri e-posta adresi okunamadı.' : 'Sipariş bağlantısı yok.');
      continue;
    }
    try {
      const mail = buildReviewMail({ o, c, items, key, base, seller: sellerInfo() });
      await sendMail({ to: [to], subject: mail.subject, text: mail.text, html: mail.html, from: sender.from, replyTo: sender.replyTo });
      await query("UPDATE review_mails SET status = 'gonderildi', sent_at = now(), retry_at = NULL, last_error = NULL WHERE order_id = $1", [o.id]);
      log(`Değerlendirme e-postası gönderildi: ${o.order_no}`);
    } catch (err) {
      await query(
        `UPDATE review_mails SET tries = tries + 1, retry_at = now() + make_interval(mins => power(2, tries)::int),
            status = CASE WHEN tries + 1 >= $2 THEN 'hata' ELSE 'bekliyor' END, last_error = $3 WHERE order_id = $1`,
        [o.id, MAX_TRIES, maskAddr(err.message).slice(0, 300)]
      );
      log(`HATA değerlendirme e-postası ${o.order_no}: ${maskAddr(err.message)}`);
      break;
    }
  }
}
