// Havale ile sipariş: sepet fiyatlama, sipariş oluşturma, sipariş görüntüleme ve durum yönetimi.
import { query, one, many, tx } from './db.js';
import { encryptJson, decryptJson, randomToken, sha256, safeEqual } from './crypto.js';
import { normalizeCart, newOrderNo, STATUS } from './shop-rules.js';
import { canMove } from './order-flow.js';
import { SELLER } from './seller-config.js';
import { priceWithCoupon, consumeCoupon } from './coupons.js';
import { shippingFor, grandTotal } from './shipping.js';
import { guardLines, UNPRICED_ERROR } from './price-guard.js';

const CUSTOMER_CTX = 'orders.customer';

/**
 * Sepeti veritabanındaki güncel fiyat ve stokla eşleştirir. İstemcinin gönderdiği fiyat hiçbir yerde kullanılmaz.
 * total: stoktaki ürünlerin ara toplamı (kargo hariç; kupon bu tutara uygulanır). shipping: lib/shipping.js kuralıyla
 * hesaplanan kargo ücreti; her satırda shippingFee (o satırın kargo ücreti) bulunur.
 */
export async function quote(items) {
  const cart = normalizeCart(items);
  if (!cart.length) return { lines: [], total: 0, shipping: 0, missing: [] };
  const rows = await many('SELECT id, sku, slug, name, price, in_stock, thumb FROM products WHERE sku = ANY($1) AND NOT pending', [cart.map((c) => c.sku)]);
  const bySku = new Map(rows.map((r) => [r.sku, r]));
  const lines = [];
  const missing = [];
  for (const c of cart) {
    const p = bySku.get(c.sku);
    if (!p) {
      missing.push(c.sku);
      continue;
    }
    lines.push({ productId: p.id, sku: p.sku, slug: p.slug, name: p.name, thumb: p.thumb, price: Number(p.price), qty: c.qty, inStock: p.in_stock });
  }
  guardLines(lines); // fiyatı 0 / geçersiz satır stokta sayılmaz, unpriced işaretlenir
  const total = lines.filter((l) => l.inStock).reduce((s, l) => s + Math.round(l.price * 100) * l.qty, 0) / 100;
  const ship = shippingFor(lines);
  const fees = new Map(ship.lines.map((x) => [x.sku, x.fee]));
  for (const l of lines) l.shippingFee = fees.get(l.sku) || 0;
  return { lines, total, shipping: ship.total, missing };
}

/**
 * Siparişi oluşturur. Stokta olmayan ya da artık bulunmayan ürün varsa sipariş açılmaz.
 * Kupon varsa indirim sunucuda yeniden hesaplanır ve kullanım hakkı sipariş işlemi içinde koşullu olarak artırılır.
 * Dönen erişim anahtarı yalnızca bir kez (bu yanıtta) verilir; veritabanında özeti tutulur.
 */
export async function createOrder({ items, customer, userId, expectedTotal, coupon }) {
  const q = await quote(items);
  if (!q.lines.length) return { error: 'Sepetiniz boş.' };
  if (q.lines.some((l) => l.unpriced)) return { error: UNPRICED_ERROR, refresh: true };
  if (q.missing.length || q.lines.some((l) => !l.inStock)) return { error: 'Sepetinizdeki bazı ürünler artık stokta değil. Sepeti kontrol edip tekrar deneyin.', refresh: true };
  const pricing = await priceWithCoupon(q.total, coupon);
  if (pricing.couponError) return { error: pricing.couponError, coupon: true };
  // Kargo sunucuda hesaplanır ve indirimden etkilenmez: toplam = ara toplam − indirim + kargo.
  const shipping = q.shipping;
  const total = grandTotal(pricing.subtotal, pricing.discount, shipping);
  // Müşterinin onayladığı (indirimli, kargolu) tutar ile güncel tutar farklıysa (fiyat güncellendiyse) sipariş açılmaz.
  if (!Number.isFinite(expectedTotal) || Math.round(expectedTotal * 100) !== Math.round(total * 100)) {
    return { error: 'Sepetinizdeki fiyatlar güncellendi. Lütfen yeni tutarı kontrol edip tekrar onaylayın.', refresh: true };
  }
  const key = randomToken(24);
  for (let attempt = 0; attempt < 5; attempt++) {
    const orderNo = newOrderNo();
    try {
      const id = await tx(async (c) => {
        if (pricing.coupon) {
          const d = await consumeCoupon(c, pricing.coupon, q.total);
          // Bu arada kullanım hakkı dolduysa, kupon kapatıldıysa ya da indirim değiştiyse işlem geri alınır.
          if (!d || Math.round(d.discount * 100) !== Math.round(pricing.discount * 100)) throw Object.assign(new Error('coupon'), { couponGone: true });
        }
        const r = await c.query(
          `INSERT INTO orders (order_no, user_id, status, payment_method, payment_status, total, subtotal, discount, shipping, coupon_code, customer_enc, access_hash)
           VALUES ($1, $2, 'odeme-bekleniyor', 'havale', 'bekliyor', $3, $4, $5, $6, $7, 'x', $8) RETURNING id`,
          [orderNo, userId || null, total, pricing.subtotal, pricing.discount, shipping, pricing.coupon, sha256(key)]
        );
        const orderId = r.rows[0].id;
        // Müşteri bilgisi sipariş kimliğine bağlı bağlamla şifrelenir: başka siparişe taşınırsa çözülemez.
        await c.query('UPDATE orders SET customer_enc = $1 WHERE id = $2', [encryptJson(customer, `${CUSTOMER_CTX}:${orderId}`), orderId]);
        for (const l of q.lines) {
          await c.query('INSERT INTO order_items (order_id, product_id, sku, name, unit_price, quantity) VALUES ($1, $2, $3, $4, $5, $6)', [orderId, l.productId, l.sku, l.name, l.price, l.qty]);
        }
        return orderId;
      });
      return { id, orderNo, key, total, shipping, coupon: pricing.coupon };
    } catch (err) {
      if (err.couponGone) return { error: 'Kupon artık geçerli değil (kullanım hakkı dolmuş ya da kampanya bitmiş olabilir). Kuponu kaldırıp tekrar deneyin.', coupon: true };
      if (err.code === '23505' && String(err.constraint || '').includes('order_no')) continue; // numara çakıştı, yenisini dene
      throw err;
    }
  }
  throw new Error('Sipariş numarası üretilemedi.');
}

function shape(o, items) {
  return {
    id: o.id,
    orderNo: o.order_no,
    status: o.status,
    statusLabel: STATUS[o.status] || o.status,
    total: Number(o.total),
    subtotal: o.subtotal === null || o.subtotal === undefined ? Number(o.total) : Number(o.subtotal),
    discount: Number(o.discount || 0),
    shipping: Number(o.shipping || 0), // eski siparişlerde 0 (kargo dahildi)
    couponCode: o.coupon_code || null,
    tracking: o.tracking,
    createdAt: o.created_at,
    paidAt: o.paid_at,
    notifiedAt: o.notified_at || null,
    bhGuid: o.bh_guid || null,
    bhUrl: /^https:\/\/([a-z0-9-]+\.)*bizimhesap\.com\//i.test(o.bh_url || '') ? o.bh_url : null,
    bhError: o.bh_error || null,
    userId: o.user_id,
    customer: (() => {
      try {
        return decryptJson(o.customer_enc, `${CUSTOMER_CTX}:${o.id}`);
      } catch {
        return { name: '(bilgi çözülemedi)' };
      }
    })(),
    items: items.map((i) => ({ sku: i.sku, name: i.name, price: Number(i.unit_price), qty: i.quantity, slug: i.slug })),
  };
}

const itemsOf = (ids) => many('SELECT i.order_id, i.sku, i.name, i.unit_price, i.quantity, p.slug FROM order_items i LEFT JOIN products p ON p.id = i.product_id WHERE i.order_id = ANY($1) ORDER BY i.id', [ids]);

/** Sipariş sayfası: erişim anahtarı doğruysa ya da sipariş giriş yapmış müşterinin kendisine aitse döner. */
export async function orderForViewer(orderNo, { key, userId }) {
  const o = await one('SELECT * FROM orders WHERE order_no = $1', [orderNo]);
  if (!o) return null;
  const keyOk = typeof key === 'string' && key.length >= 20 && key.length <= 64 && o.access_hash && safeEqual(sha256(key), o.access_hash);
  const ownerOk = userId && o.user_id && o.user_id === userId;
  if (!keyOk && !ownerOk) return null;
  // Bildirim ve muhasebe aktarımı bilgileri yalnızca yönetim paneli içindir.
  const { notifiedAt, bhGuid, bhUrl, bhError, ...view } = shape(o, await itemsOf([o.id]));
  return view;
}

export async function customerOrders(userId) {
  return many('SELECT order_no, status, total, shipping, created_at FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50', [userId]);
}

/** Yönetici listesi: son siparişler, isteğe bağlı durum süzgeci. */
export async function adminOrders(status) {
  const rows = STATUS[status]
    ? await many('SELECT * FROM orders WHERE status = $1 ORDER BY created_at DESC LIMIT 200', [status])
    : await many('SELECT * FROM orders ORDER BY created_at DESC LIMIT 200');
  if (!rows.length) return [];
  const items = await itemsOf(rows.map((r) => r.id));
  return rows.map((o) => shape(o, items.filter((i) => i.order_id === o.id)));
}

export const orderCounts = () => many('SELECT status, count(*)::int AS n FROM orders GROUP BY status');

/** Yönetici durum değişikliği. Ödeme alındı işaretlenince ödeme zamanı yazılır. */
export async function setOrderStatus(orderNo, status, tracking) {
  if (!STATUS[status]) return null;
  const cur = await one('SELECT status FROM orders WHERE order_no = $1', [orderNo]);
  if (!cur) return null;
  if (cur.status !== status && !canMove(cur.status, status)) return { invalid: true };
  const t = typeof tracking === 'string' ? tracking.replace(/[^\w\- ]/g, '').trim().slice(0, 60) : null;
  return one(
    `UPDATE orders SET status = $2,
        payment_status = CASE WHEN $2 IN ('odeme-alindi','kargoda','teslim-edildi') THEN 'odendi' WHEN $2 = 'iptal' THEN payment_status ELSE 'bekliyor' END,
        paid_at = CASE WHEN $2 IN ('odeme-alindi','kargoda','teslim-edildi') THEN coalesce(paid_at, now()) ELSE paid_at END,
        tracking = CASE WHEN $3::text IS NULL THEN tracking ELSE nullif($3::text, '') END,
        updated_at = now()
      WHERE order_no = $1 AND status = $4 RETURNING id, order_no, status`,
    [orderNo, status, t, cur.status]
  );
}

/** Satıcı bilgileri (ön bilgilendirme ve sözleşme metinlerinde kullanılır). */
export function sellerInfo() {
  const e = process.env;
  // Ortamda satıcı unvanı yazılmışsa tüm bilgiler ortamdan alınır; iki şirketin bilgileri karışmaz.
  const d = e.SATICI_UNVAN ? {} : SELLER;
  return {
    title: e.SATICI_UNVAN || d.title || '',
    address: e.SATICI_ADRES || d.address || '',
    phone: e.SATICI_TELEFON || d.phone || '',
    mobile: e.SATICI_GSM || d.mobile || '',
    email: e.SATICI_EPOSTA || d.email || '',
    taxOffice: e.SATICI_VERGI_DAIRESI || d.taxOffice || '',
    taxNo: e.SATICI_VERGI_NO || d.taxNo || '',
    tradeRegistry: e.SATICI_TICARET_SICIL || d.tradeRegistry || '',
    mersis: e.SATICI_MERSIS || d.mersis || '',
  };
}
