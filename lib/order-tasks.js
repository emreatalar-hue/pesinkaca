// Sipariş sonrası işler (eşitleme işçisinde dakikada bir çalışır):
//  1) Yeni sipariş bildirimi SIPARIS_BILDIRIM_EPOSTA adresine (varsayılan destek@zentra.com.tr) gönderilir: sipariş no, tarih,
//     tutar, ürünler ve panel bağlantısı; müşterinin kişisel verileri e-postaya yazılmaz (lib/order-format.js orderMailText).
//  2) BIZIMHESAP_FIRM_ID tanımlıysa ödemesi alınan sipariş Bizimhesap'a satış faturası/siparişi olarak aktarılır.
//  3) Müşteriye sipariş onayı, ödeme hatırlatma ve durum e-postaları (lib/customer-mail-tasks.js).
// Başarısız denemeler sayılır ve sınırlı sayıda yeniden denenir; web sürecini hiç bekletmez.
import { many, query } from './db.js';
import { decryptJson } from './crypto.js';
import { priceText } from './format.js';
import { mailConfigured, sendMail } from './mailer.js';
import { orderMailText, bizimhesapPayload } from './order-format.js';
import { processCustomerMails } from './customer-mail-tasks.js';
import { processCartReminders } from './cart-remind.js';
import { CLOSED_STATUSES } from './order-status.js';

const CUSTOMER_CTX = 'orders.customer';
const MAX_TRIES = 8;

const notifyTo = () => String(process.env.SIPARIS_BILDIRIM_EPOSTA || 'destek@zentra.com.tr').split(',').map((s) => s.trim()).filter(Boolean);

async function load(where, params) {
  const orders = await many(`SELECT * FROM orders WHERE ${where} ORDER BY created_at LIMIT 10`, params);
  if (!orders.length) return [];
  const items = await many('SELECT order_id, sku, shown_code, name, unit_price, quantity FROM order_items WHERE order_id = ANY($1) ORDER BY id', [orders.map((o) => o.id)]);
  return orders.map((o) => {
    let c;
    try {
      c = decryptJson(o.customer_enc, `${CUSTOMER_CTX}:${o.id}`);
    } catch {
      c = null;
    }
    return { o, c, items: items.filter((i) => i.order_id === o.id) };
  });
}

async function sendNotifications(log) {
  if (!mailConfigured()) return;
  // Yalnızca son 2 günün siparişleri: özellik ilk açıldığında eski siparişler toplu gönderilmez.
  // Başarısız denemeden sonra bekleme katlanarak artar (1, 2, 4 … 128 dk): SMTP birkaç saat bozuk kalsa da bildirim kaybolmaz.
  const list = await load(
    "notified_at IS NULL AND notify_tries < $1 AND created_at > now() - interval '2 days' AND (notify_retry_at IS NULL OR notify_retry_at <= now())",
    [MAX_TRIES]
  );
  for (const x of list) {
    try {
      await sendMail({
        to: notifyTo(),
        // Konu ve yanıt adresinde de müşteri bilgisi yok (ad / e-posta e-posta sunucularında açık kalırdı).
        subject: `Yeni sipariş ${x.o.order_no} · ${priceText(x.o.total)}`,
        text: orderMailText(x),
      });
      await query('UPDATE orders SET notified_at = now() WHERE id = $1', [x.o.id]);
      log(`Sipariş ${x.o.order_no} bildirimi gönderildi.`);
    } catch (err) {
      await query("UPDATE orders SET notify_tries = notify_tries + 1, notify_retry_at = now() + make_interval(mins => power(2, notify_tries)::int) WHERE id = $1", [x.o.id]);
      log(`HATA sipariş ${x.o.order_no} e-postası: ${err.message}`);
      break; // hata çoğunlukla sunucu/ayar kaynaklıdır; diğer siparişlerin deneme hakkı boşa harcanmaz
    }
  }
}

async function pushBizimhesap(log) {
  const firmId = process.env.BIZIMHESAP_FIRM_ID;
  if (!firmId) return;
  const url = process.env.BIZIMHESAP_URL || 'https://bizimhesap.com/api/b2b/addinvoice';
  // Yalnızca son 14 günde ödemesi alınanlar: özellik açıldığında eski siparişler toplu aktarılmaz. Ödeme alınmış her durum
  // (Onaylandı, Üretim/Montaj/Tedarik Sürecinde, Beklemede, Hazırlanıyor, kargo ve teslim) aktarılır; iptal ve iade aktarılmaz.
  const list = await load(
    "bh_guid IS NULL AND bh_tries < $1 AND payment_status = 'odendi' AND NOT (status = ANY($2)) AND paid_at > now() - interval '14 days' AND (bh_retry_at IS NULL OR bh_retry_at <= now())",
    [MAX_TRIES, CLOSED_STATUSES]
  );
  for (const x of list) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(bizimhesapPayload(x, firmId)),
        signal: AbortSignal.timeout(30_000),
      });
      const body = await res.text();
      let j = {};
      try {
        j = JSON.parse(body);
      } catch {
        /* JSON olmayan yanıt aşağıda hata sayılır */
      }
      if (!res.ok || j.error || !j.guid) throw new Error(j.error || `HTTP ${res.status} ${body.slice(0, 120)}`);
      await query('UPDATE orders SET bh_guid = $2, bh_url = $3, bh_error = NULL WHERE id = $1', [x.o.id, String(j.guid).slice(0, 80), j.url ? String(j.url).slice(0, 300) : null]);
      log(`Sipariş ${x.o.order_no} Bizimhesap'a aktarıldı.`);
    } catch (err) {
      await query('UPDATE orders SET bh_tries = bh_tries + 1, bh_retry_at = now() + make_interval(mins => power(2, bh_tries)::int), bh_error = $2 WHERE id = $1', [x.o.id, String(err.message).slice(0, 300)]);
      log(`HATA sipariş ${x.o.order_no} Bizimhesap: ${err.message}`);
    }
  }
}

export async function processOrderTasks(log = console.log) {
  await sendNotifications(log);
  await pushBizimhesap(log);
  // Müşteri e-postalarındaki bir hata satıcı bildirimini ve muhasebe aktarımını etkilemez (ve tersi).
  try {
    await processCustomerMails(log);
  } catch (err) {
    log(`HATA müşteri e-postaları: ${err.message}`);
  }
  // Sepet hatırlatmaları (yalnız açık rızayla; lib/cart-remind.js) ve süresi dolan paylaşım/hatırlatma kayıtlarının silinmesi.
  try {
    await processCartReminders(log);
  } catch (err) {
    log(`HATA sepet hatırlatmaları: ${err.message}`);
  }
}
