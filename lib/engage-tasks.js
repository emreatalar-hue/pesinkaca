// Soru-cevap, stok/fiyat bildirimi ve teklif talebi e-postaları (eşitleme işçisinde dakikada bir çalışır).
// SMTP ayarlı değilse hiçbir şey gönderilmez ve işaretlenmez; ayarlanınca bekleyenler gönderilir.
// Başarısız denemeden sonra bekleme katlanarak artar (1, 2, 4 … 128 dk); hata çoğunlukla sunucu kaynaklı olduğundan tur kesilir.
import { many, query } from './db.js';
import { decrypt, decryptJson, randomToken, sha256 } from './crypto.js';
import { mailConfigured, sendMail } from './mailer.js';
import { questionAdminMail, questionAnsweredMail, alertMail, quoteRequestMail, productQuoteMail } from './engage-mail.js';
import { priceDropped, ALERT_DAYS } from './engage-rules.js';
import { QUESTION_EMAIL_CTX, ALERT_EMAIL_CTX, QUOTE_REQ_CTX } from './engage.js';

const MAX_TRIES = 8;
const BATCH = 20;
const notifyTo = () => String(process.env.SIPARIS_BILDIRIM_EPOSTA || 'destek@zentra.com.tr').split(',').map((s) => s.trim()).filter(Boolean);
const backoff = (col) => `${col}_tries = ${col}_tries + 1, ${col}_retry_at = now() + make_interval(mins => power(2, ${col}_tries)::int)`;
const open = (enc, ctx) => {
  try {
    return decrypt(enc, ctx);
  } catch {
    return null;
  }
};

/** Yeni soru → destek adresi. Yalnızca son 2 günün soruları (özellik ilk açıldığında ya da SMTP uzun süre kapalıyken toplu gönderim olmaz). */
async function newQuestions(log) {
  const list = await many(
    `SELECT q.*, p.name AS product_name, p.slug, p.sku, p.source FROM product_questions q JOIN products p ON p.id = q.product_id
      WHERE q.admin_notified_at IS NULL AND q.status = 'bekliyor' AND q.admin_tries < $1 AND q.created_at > now() - interval '2 days'
        AND (q.admin_retry_at IS NULL OR q.admin_retry_at <= now())
      ORDER BY q.created_at LIMIT $2`,
    [MAX_TRIES, BATCH]
  );
  for (const q of list) {
    try {
      await sendMail({ to: notifyTo(), ...questionAdminMail(q) });
      await query('UPDATE product_questions SET admin_notified_at = now() WHERE id = $1', [q.id]);
      log(`Soru #${q.id} bildirimi gönderildi.`);
    } catch (err) {
      await query(`UPDATE product_questions SET ${backoff('admin')} WHERE id = $1`, [q.id]);
      log(`HATA soru #${q.id} bildirimi: ${err.message}`);
      return false;
    }
  }
  return true;
}

/** Cevaplanan soru → soran kişi (ürün sitede gösteriliyorsa). Gönderilince e-posta adresi silinir. */
async function answeredQuestions(log) {
  const list = await many(
    `SELECT q.*, p.name AS product_name, p.slug FROM product_questions q JOIN products p ON p.id = q.product_id
      WHERE q.status = 'yayinda' AND q.asker_notified_at IS NULL AND q.email_enc IS NOT NULL AND q.answer IS NOT NULL AND NOT p.pending
        AND q.asker_tries < $1 AND q.answered_at > now() - interval '30 days' AND (q.asker_retry_at IS NULL OR q.asker_retry_at <= now())
      ORDER BY q.answered_at LIMIT $2`,
    [MAX_TRIES, BATCH]
  );
  for (const q of list) {
    const to = open(q.email_enc, QUESTION_EMAIL_CTX);
    if (!to) {
      await query('UPDATE product_questions SET asker_notified_at = now(), email_enc = NULL WHERE id = $1', [q.id]);
      continue;
    }
    try {
      await sendMail({ to, ...questionAnsweredMail(q) });
      await query('UPDATE product_questions SET asker_notified_at = now(), email_enc = NULL WHERE id = $1', [q.id]);
      log(`Soru #${q.id} cevabı soran kişiye bildirildi.`);
    } catch (err) {
      await query(`UPDATE product_questions SET ${backoff('asker')} WHERE id = $1`, [q.id]);
      log(`HATA soru #${q.id} cevap bildirimi: ${err.message}`);
      return false;
    }
  }
  return true;
}

/** Teklif talebi → destek adresi (son 7 gün). Yanıt adresi talep edenin e-postasıdır. */
async function quoteRequests(log) {
  const list = await many(
    `SELECT r.*, p.slug FROM quote_requests r LEFT JOIN products p ON p.id = r.product_id
      WHERE r.notified_at IS NULL AND r.notify_tries < $1 AND r.created_at > now() - interval '7 days'
        AND (r.notify_retry_at IS NULL OR r.notify_retry_at <= now())
      ORDER BY r.created_at LIMIT $2`,
    [MAX_TRIES, BATCH]
  );
  for (const r of list) {
    if (r.kind === 'urun') {
      // Ürün fiyat teklifi: kişisel veri çözülmez, e-postaya yazılmaz (yanıt adresi de verilmez); yalnız panel bağlantısı.
      try {
        await sendMail({ to: notifyTo(), ...productQuoteMail(r) });
        await query('UPDATE quote_requests SET notified_at = now() WHERE id = $1', [r.id]);
        log(`Fiyat teklifi talebi #${r.id} bildirimi gönderildi.`);
      } catch (err) {
        await query(`UPDATE quote_requests SET ${backoff('notify')} WHERE id = $1`, [r.id]);
        log(`HATA fiyat teklifi talebi #${r.id}: ${err.message}`);
        return false;
      }
      continue;
    }
    let d = null;
    try {
      d = decryptJson(r.data_enc, QUOTE_REQ_CTX);
    } catch {
      d = null;
    }
    try {
      await sendMail({ to: notifyTo(), replyTo: d?.email, ...quoteRequestMail(r, d) });
      await query('UPDATE quote_requests SET notified_at = now() WHERE id = $1', [r.id]);
      log(`Teklif talebi #${r.id} bildirimi gönderildi.`);
    } catch (err) {
      await query(`UPDATE quote_requests SET ${backoff('notify')} WHERE id = $1`, [r.id]);
      log(`HATA teklif talebi #${r.id}: ${err.message}`);
      return false;
    }
  }
  return true;
}

/**
 * Stok bildirimi: ürün yeniden stokta (ve sitede gösteriliyor). Fiyat bildirimi: fiyat kayıttakinden en az %1 düşük.
 * Her kayda bir kez gönderilir; gönderilince e-posta silinir ve iptal belirteci yenilenir (e-postadaki bağlantı kaydı siler).
 */
async function alerts(log) {
  const list = await many(
    `SELECT a.id, a.kind, a.email_enc, a.price_at, p.name, p.slug, p.price, p.source FROM product_alerts a JOIN products p ON p.id = a.product_id
      WHERE a.notified_at IS NULL AND a.email_enc IS NOT NULL AND a.tries < $1 AND (a.retry_at IS NULL OR a.retry_at <= now())
        AND p.in_stock AND NOT p.pending AND p.price > 0
        AND (a.kind = 'stok' OR (a.kind = 'fiyat' AND p.price * 100 <= a.price_at * 99))
      ORDER BY a.created_at LIMIT $2`,
    [MAX_TRIES, BATCH]
  );
  for (const a of list) {
    if (a.kind === 'fiyat' && !priceDropped(a.price, a.price_at)) continue;
    const to = open(a.email_enc, ALERT_EMAIL_CTX);
    if (!to) {
      await query('DELETE FROM product_alerts WHERE id = $1', [a.id]);
      continue;
    }
    const token = randomToken(32);
    try {
      await sendMail({ to, ...alertMail(a, token) });
      await query('UPDATE product_alerts SET notified_at = now(), email_enc = NULL, token_hash = $2 WHERE id = $1', [a.id, sha256(token)]);
      log(`${a.kind === 'stok' ? 'Stok' : 'Fiyat'} bildirimi #${a.id} gönderildi.`);
    } catch (err) {
      await query(`UPDATE product_alerts SET tries = tries + 1, retry_at = now() + make_interval(mins => power(2, tries)::int) WHERE id = $1`, [a.id]);
      log(`HATA bildirim #${a.id}: ${err.message}`);
      return false;
    }
  }
  return true;
}

let lastPurge = 0;
export async function processEngageTasks(log = console.log) {
  // Süresi dolan bildirim kayıtları (180 gün) saatte bir silinir; SMTP ayarından bağımsızdır.
  if (Date.now() - lastPurge > 3600_000) {
    lastPurge = Date.now();
    const r = await query('DELETE FROM product_alerts WHERE created_at < now() - make_interval(days => $1)', [ALERT_DAYS]);
    if (r.rowCount) log(`Süresi dolan ${r.rowCount} bildirim kaydı silindi.`);
    // Cevap bildirimi artık gönderilmeyecek sorularda (cevapsız 180 gün ya da bildirim süresi geçmiş) soranın e-postası silinir.
    await query(
      `UPDATE product_questions SET email_enc = NULL
        WHERE email_enc IS NOT NULL AND (created_at < now() - make_interval(days => $1) OR answered_at < now() - interval '30 days')`,
      [ALERT_DAYS]
    );
  }
  if (!mailConfigured()) return;
  // Bir adımda SMTP hatası olursa bu tur kesilir; diğer kayıtların deneme hakkı boşa harcanmaz.
  for (const step of [newQuestions, quoteRequests, answeredQuestions, alerts]) {
    if (!(await step(log))) return;
  }
}
