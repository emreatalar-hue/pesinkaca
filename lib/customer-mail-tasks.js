// Müşteriye giden sipariş e-postalarının gönderimi (eşitleme işçisinde, sipariş işleriyle birlikte dakikada bir).
//
// Kuyruk: order_mails tablosu, sipariş + tür başına tek satır (UNIQUE) → aynı e-posta iki kez kuyruğa giremez.
//  - onay: createOrder siparişle aynı işlemde ekler.
//  - odeme-alindi / kargoda / teslim-edildi / iptal / iade: setOrderStatus durum gerçekten değişince (ve yönetici bildirimi
//    kapatmadıysa) aynı sorguda ekler; hangi geçişte hangi tür: lib/order-status.js mailKindFor.
//  - hatirlatma: bu işçi ekler (ödeme bekleyen, ODEME_HATIRLATMA_SAAT saati dolmuş, son ödeme zamanı geçmemiş ve onay
//    e-postası kuyruğa alınmış siparişler; yani özellik açılmadan önceki siparişlere hatırlatma gitmez).
// Gönderim: satır önce 10 dakikalığına "alınır" (retry_at ileri atılır; eşzamanlı iki işçi aynı e-postayı göndermez),
// sipariş durumu yeniden denetlenir (lib/customer-mail.js mailDecision), sonra gönderilir. Hata olursa tries artar ve
// bekleme katlanarak uzar (1, 2, 4 … 128 dk); MAX_TRIES'ta 'hata' olur. SMTP hatası çoğunlukla sunucu kaynaklı olduğundan
// tur kesilir. SMTP ayarlı değilse hiçbir şey yapılmaz (günlüğe bir kez yazılır); kayıtlar bekler.
// Günlüğe müşteri e-postası ya da kişisel veri yazılmaz; yalnız sipariş numarası ve tür.
import { many, one, query } from './db.js';
import { decrypt, decryptJson } from './crypto.js';
import { mailConfigured, sendMail, plainAddr } from './mailer.js';
import { bankStatus, PAY_DAYS } from './shop-rules.js';
import { sellerInfo, ACCESS_KEY_CTX } from './shop.js';
import { RECEIPT_STATUSES } from './order-status.js';
import { buildCustomerMail, mailDecision, reminderHours, MAIL_KIND_LABEL } from './customer-mail.js';

const CUSTOMER_CTX = 'orders.customer';
const MAX_TRIES = 8;
const BATCH = 20;
/** Takip numarası girilmeden "kargoya verildi" yapılırsa e-posta bu kadar dakika bekletilir (yönetici numarayı ekleyebilsin). */
const KARGO_HOLD_MIN = 15;

let smtpWarned = false;

const open = (fn) => {
  try {
    return fn();
  } catch {
    return null;
  }
};

/** Hata metinlerindeki e-posta adreslerini gizler (bazı SMTP sunucuları alıcı adresini hata metnine yazar). */
const maskAddr = (msg) => String(msg ?? '').replace(/[^\s<>@]+@[^\s<>]+/g, '<adres>');

/** Gönderen ve yanıt adresi: MUSTERI_EPOSTA_GONDEREN (zorunlu; tanımlı değilse müşteri e-postaları kuyrukta bekler), isteğe bağlı MUSTERI_EPOSTA_YANIT. */
export const customerSender = (env = process.env) => ({
  from: plainAddr(env.MUSTERI_EPOSTA_GONDEREN) || undefined,
  replyTo: plainAddr(env.MUSTERI_EPOSTA_YANIT) || undefined,
});

export async function processCustomerMails(log = console.log) {
  // Müşteri e-postaları yalnız gönderen adresi (MUSTERI_EPOSTA_GONDEREN) tanımlandığında başlar; o zamana kadar kuyrukta bekler.
  if (!mailConfigured() || !plainAddr(process.env.MUSTERI_EPOSTA_GONDEREN)) {
    if (!smtpWarned) {
      smtpWarned = true;
      log('SMTP ya da MUSTERI_EPOSTA_GONDEREN ayarlı değil: müşteri e-postaları gönderilmiyor (kuyrukta bekliyor).');
    }
    return;
  }
  smtpWarned = false;

  const hours = reminderHours();
  if (hours > 0) {
    await query(
      `INSERT INTO order_mails (order_id, kind)
       SELECT o.id, 'hatirlatma' FROM orders o
        WHERE o.status = ANY($3) AND o.payment_status <> 'odendi'
          AND o.created_at <= now() - $1::numeric * interval '1 hour'
          AND o.created_at > now() - $2::int * interval '1 day'
          AND EXISTS (SELECT 1 FROM order_mails m WHERE m.order_id = o.id AND m.kind = 'onay')
       ON CONFLICT (order_id, kind) DO NOTHING`,
      [hours, PAY_DAYS, RECEIPT_STATUSES]
    );
  }

  const due = await many(
    `SELECT m.id, m.order_id, m.kind, m.created_at FROM order_mails m JOIN orders o ON o.id = m.order_id
      WHERE m.status = 'bekliyor' AND m.tries < $1 AND (m.retry_at IS NULL OR m.retry_at <= now())
        AND NOT (m.kind = 'kargoda' AND o.tracking IS NULL AND m.created_at > now() - $2::int * interval '1 minute')
      ORDER BY m.id LIMIT $3`,
    [MAX_TRIES, KARGO_HOLD_MIN, BATCH]
  );
  if (!due.length) return;

  const base = (process.env.APP_URL || 'https://pesinkaca.com').replace(/\/$/, '');
  const sender = customerSender();
  for (const m of due) {
    // Satırı al: başka bir işçi aynı anda alamaz; işlem yarıda kalırsa 10 dakika sonra yeniden denenir.
    const claimed = await one(
      "UPDATE order_mails SET retry_at = now() + interval '10 minutes' WHERE id = $1 AND status = 'bekliyor' AND (retry_at IS NULL OR retry_at <= now()) RETURNING id",
      [m.id]
    );
    if (!claimed) continue;
    const o = await one('SELECT * FROM orders WHERE id = $1', [m.order_id]);
    const label = `${o?.order_no || m.order_id} · ${MAIL_KIND_LABEL[m.kind] || m.kind}`;
    if (!o) {
      await query('DELETE FROM order_mails WHERE id = $1', [m.id]);
      continue;
    }
    const decision = mailDecision(m.kind, o, m.created_at, new Date(), { payDays: PAY_DAYS, hours });
    if (decision === 'drop') {
      await query('DELETE FROM order_mails WHERE id = $1', [m.id]);
      log(`Müşteri e-postası kaldırıldı (sipariş durumu değişti): ${label}`);
      continue;
    }
    if (decision === 'skip') {
      await query("UPDATE order_mails SET status = 'atlandi', retry_at = NULL, last_error = $2 WHERE id = $1", [m.id, 'Gönderilmedi: sipariş durumu ya da süresi artık uygun değil.']);
      log(`Müşteri e-postası atlandı: ${label}`);
      continue;
    }
    const c = open(() => decryptJson(o.customer_enc, `${CUSTOMER_CTX}:${o.id}`));
    const to = plainAddr(c?.email);
    if (!to) {
      await query("UPDATE order_mails SET status = 'hata', retry_at = NULL, last_error = $2 WHERE id = $1", [m.id, 'Müşteri e-posta adresi okunamadı ya da geçersiz.']);
      log(`HATA müşteri e-postası (adres yok/geçersiz): ${label}`);
      continue;
    }
    const key = o.access_key_enc ? open(() => decrypt(o.access_key_enc, `${ACCESS_KEY_CTX}:${o.id}`)) : null;
    const items = await many('SELECT i.sku, i.shown_code, i.name, i.unit_price, i.quantity, p.source FROM order_items i LEFT JOIN products p ON p.id = i.product_id WHERE i.order_id = $1 ORDER BY i.id', [o.id]);
    try {
      const mail = buildCustomerMail(m.kind, { o, c, items, key, base, bank: bankStatus(), seller: sellerInfo(), payDays: PAY_DAYS });
      await sendMail({ to: [to], subject: mail.subject, text: mail.text, html: mail.html, from: sender.from, replyTo: sender.replyTo });
      await query("UPDATE order_mails SET status = 'gonderildi', sent_at = now(), retry_at = NULL, last_error = NULL WHERE id = $1", [m.id]);
      log(`Müşteri e-postası gönderildi: ${label}`);
    } catch (err) {
      await query(
        `UPDATE order_mails SET tries = tries + 1, retry_at = now() + make_interval(mins => power(2, tries)::int),
            status = CASE WHEN tries + 1 >= $2 THEN 'hata' ELSE 'bekliyor' END, last_error = $3 WHERE id = $1`,
        [m.id, MAX_TRIES, maskAddr(err.message).slice(0, 300)]
      );
      log(`HATA müşteri e-postası ${label}: ${maskAddr(err.message)}`);
      break;
    }
  }
}
