// Havale dekontu: müşteri sipariş sayfasından (erişim anahtarıyla ya da giriş yapmış sipariş sahibi olarak) yükler.
// Dosya veritabanında AES-256-GCM ile şifreli tutulur; bağlam sipariş + dekont kimliğidir. Herkese açık adresi yoktur,
// yalnız yönetici panelinden (2FA + IP kuralı) açılır. Yükleme olunca SIPARIS_BILDIRIM_EPOSTA adresine kısa bildirim gider (en iyi çaba).
import { randomUUID, createHash } from 'node:crypto';
import { one, many, query } from './db.js';
import { encryptBuffer, decryptBuffer, decryptJson, sha256, safeEqual, blindIndex } from './crypto.js';
import { mailConfigured, sendMail } from './mailer.js';
import { priceText } from './format.js';
import { RECEIPT_MAX_PER_ORDER, sizeText } from './pay-rules.js';

const ctx = (orderId, id) => `orders.receipt:${orderId}:${id}`;
const notifyTo = () => String(process.env.SIPARIS_BILDIRIM_EPOSTA || 'destek@zentra.com.tr').split(',').map((s) => s.trim()).filter(Boolean);
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Sipariş sayfasındaki erişim kuralının aynısı (lib/shop.js → orderForViewer): anahtar doğruysa ya da sipariş giriş yapan müşterinindir. */
export async function orderAccess(orderNo, { key, userId }) {
  const o = await one('SELECT id, order_no, status, total, user_id, access_hash, customer_enc FROM orders WHERE order_no = $1', [orderNo]);
  if (!o) return null;
  const keyOk = typeof key === 'string' && key.length >= 20 && key.length <= 64 && o.access_hash && safeEqual(sha256(key), o.access_hash);
  const ownerOk = userId && o.user_id && o.user_id === userId;
  return keyOk || ownerOk ? o : null;
}

/**
 * Dekontu kaydeder. Dönüş: { id, n } ya da { error: 'limit' | 'duplicate' }.
 * Aynı dosya aynı siparişe ikinci kez kaydedilmez (anahtarlı özetle denetlenir; özet dosyayı açığa çıkarmaz).
 */
export async function saveReceipt(order, buf, type, ip) {
  const n = (await one('SELECT count(*)::int AS n FROM order_receipts WHERE order_id = $1', [order.id])).n;
  if (n >= RECEIPT_MAX_PER_ORDER) return { error: 'limit' };
  const digest = blindIndex(createHash('sha256').update(buf).digest('hex'), `orders.receipt:${order.id}`);
  const id = randomUUID();
  const { keyId, data } = encryptBuffer(buf, ctx(order.id, id));
  const r = await one(
    `INSERT INTO order_receipts (id, order_id, content_type, size, key_id, data_enc, digest, ip)
     SELECT $1, $2, $3, $4, $5, $6, $7, $8
      WHERE (SELECT count(*) FROM order_receipts WHERE order_id = $2) < $9
     ON CONFLICT (order_id, digest) DO NOTHING RETURNING id`,
    [id, order.id, type, buf.length, keyId, data, digest, ip ? String(ip).slice(0, 64) : null, RECEIPT_MAX_PER_ORDER]
  );
  if (!r) {
    const dup = await one('SELECT 1 FROM order_receipts WHERE order_id = $1 AND digest = $2', [order.id, digest]);
    return { error: dup ? 'duplicate' : 'limit' };
  }
  return { id, n: n + 1 };
}

/** Sipariş sayfası için: { count, lastAt } (dosya içeriği okunmaz). */
export async function receiptSummary(orderId) {
  const r = await one('SELECT count(*)::int AS count, max(created_at) AS last_at FROM order_receipts WHERE order_id = $1', [orderId]);
  return { count: r?.count || 0, lastAt: r?.last_at || null };
}

/** Yönetici listesi: sipariş kimliği → [{ id, type, size, createdAt }] (dosya içeriği okunmaz). */
export async function receiptsForOrders(ids) {
  if (!ids.length) return {};
  const rows = await many('SELECT id, order_id, content_type, size, created_at FROM order_receipts WHERE order_id = ANY($1) ORDER BY created_at', [ids]);
  const out = {};
  for (const r of rows) (out[r.order_id] ||= []).push({ id: r.id, type: r.content_type, size: r.size, createdAt: r.created_at });
  return out;
}

/** Ödemesi beklenen ve dekontu yüklenmiş sipariş sayısı (panelde uyarı). */
export async function pendingWithReceipt() {
  const r = await one("SELECT count(DISTINCT o.id)::int AS n FROM orders o JOIN order_receipts r ON r.order_id = o.id WHERE o.status = 'odeme-bekleniyor'");
  return r?.n || 0;
}

/** Yönetici için dekont dosyası: { buf, type, orderNo, n } ya da null. */
export async function getReceipt(id) {
  if (!UUID_RE.test(String(id))) return null;
  const r = await one(
    `SELECT r.id, r.order_id, r.content_type, r.key_id, r.data_enc, o.order_no,
            (SELECT count(*)::int FROM order_receipts x WHERE x.order_id = r.order_id AND (x.created_at, x.id) <= (r.created_at, r.id)) AS n
       FROM order_receipts r JOIN orders o ON o.id = r.order_id WHERE r.id = $1`,
    [id]
  );
  if (!r) return null;
  return { buf: decryptBuffer(r.key_id, r.data_enc, ctx(r.order_id, r.id)), type: r.content_type, orderNo: r.order_no, n: r.n };
}

/** Satıcıya "dekont yüklendi" e-postası. Hata fırlatmaz; SMTP yoksa sessizce geçer (panelde rozet yine görünür). */
export async function notifyReceipt(order, receipt, { type, size }) {
  if (!mailConfigured()) return;
  try {
    let name = '';
    try {
      name = decryptJson(order.customer_enc, `orders.customer:${order.id}`)?.name || '';
    } catch {
      /* ad çözülemezse adsız gönderilir */
    }
    const base = String(process.env.APP_URL || 'https://pesinkaca.com').replace(/\/$/, '');
    await sendMail({
      to: notifyTo(),
      subject: `Dekont yüklendi ${order.order_no} · ${priceText(order.total)}${name ? ` · ${name}` : ''}`,
      text: [
        `${order.order_no} numaralı sipariş için müşteri havale dekontu yükledi (${receipt.n}. dekont).`,
        `Sipariş tutarı: ${priceText(order.total)}`,
        `Dosya: ${type === 'application/pdf' ? 'PDF' : 'görsel'} · ${sizeText(size)}`,
        '',
        'Dekont güvenlik nedeniyle e-postaya eklenmez; yönetim panelinden açabilirsiniz:',
        `${base}/admin?durum=odeme-bekleniyor`,
        '',
        'Ödemeyi banka hesabında doğruladıktan sonra siparişi "Ödeme alındı" olarak işaretleyin.',
      ].join('\n'),
    });
    await query('UPDATE order_receipts SET notified_at = now() WHERE id = $1', [receipt.id]);
  } catch (err) {
    console.error('[dekont bildirimi]', err.message);
  }
}
