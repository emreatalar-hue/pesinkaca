// Kupon / kampanya: sorgulama, sepete uygulama ve yönetici işlemleri.
// İndirim her zaman sunucuda hesaplanır; istemcinin gönderdiği tutar ya da indirim kullanılmaz.
import { query, one, many } from './db.js';
import { couponDiscount, normalizeCouponCode } from './engage-rules.js';
import { COUPON_FREE_STATUSES, sqlList } from './order-status.js';

export const findCoupon = (code) => one('SELECT * FROM coupons WHERE code = $1', [code]);

/**
 * Sepet tutarına kuponu uygular. Dönüş: { subtotal, discount, total, coupon, couponError }
 * coupon: uygulanan kod (geçerliyse), couponError: müşteriye gösterilecek açıklama.
 * subtotal yalnız ürün ara toplamıdır (kargo hariç): indirim ve kuponun "en az tutar" (min_total) koşulu buna göre
 * hesaplanır. Buradaki total kargo içermez; sipariş toplamı lib/shipping.js grandTotal ile kargo eklenerek bulunur.
 */
export async function priceWithCoupon(subtotal, rawCode) {
  const base = { subtotal, discount: 0, total: subtotal, coupon: null, couponError: null };
  if (rawCode === undefined || rawCode === null || rawCode === '') return base;
  const code = normalizeCouponCode(rawCode);
  if (!code) return { ...base, couponError: 'Kupon kodu geçersiz.' };
  const r = couponDiscount(await findCoupon(code), subtotal);
  if (r.error) return { ...base, couponError: r.error };
  return { ...r, coupon: code, couponError: null };
}

/**
 * Sipariş işlemi içinde (aynı istemci bağlantısı) kullanım hakkını koşullu olarak bir artırır ve indirimi yeniden hesaplar.
 * Satır kilidi eşzamanlı siparişlerde kullanım sınırının aşılmasını önler. Kupon artık geçerli değilse null döner.
 */
export async function consumeCoupon(client, code, subtotal) {
  const r = await client.query(
    `UPDATE coupons SET used_count = used_count + 1
      WHERE code = $1 AND active AND (max_uses IS NULL OR used_count < max_uses)
        AND (starts_at IS NULL OR starts_at <= now()) AND (ends_at IS NULL OR ends_at > now())
      RETURNING *`,
    [code]
  );
  if (!r.rowCount) return null;
  const row = r.rows[0];
  // Artırmadan önceki sayıyla aynı kurallar (en az tutar, üst sınırlar) yeniden denetlenir.
  const d = couponDiscount({ ...row, used_count: row.used_count - 1 }, subtotal);
  return d.error ? null : d;
}

export const adminCoupons = () =>
  many(
    `SELECT c.*, coalesce(u.orders, 0)::int AS orders, coalesce(u.discount_sum, 0) AS discount_sum
       FROM coupons c
       LEFT JOIN (SELECT coupon_code, count(*) AS orders, sum(discount) AS discount_sum FROM orders
                   WHERE coupon_code IS NOT NULL AND status NOT IN (${sqlList(COUPON_FREE_STATUSES)}) GROUP BY coupon_code) u ON u.coupon_code = c.code
      ORDER BY c.active DESC, c.created_at DESC LIMIT 200`
  );

export async function createCoupon(v) {
  const row = await one(
    `INSERT INTO coupons (code, kind, value, min_total, starts_at, ends_at, max_uses) VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (code) DO NOTHING RETURNING id`,
    [v.code, v.kind, v.value, v.minTotal, v.startsAt, v.endsAt, v.maxUses]
  );
  return row?.id ?? null; // null: bu kod zaten var
}

export const setCouponActive = (id, active) => query('UPDATE coupons SET active = $2 WHERE id = $1', [id, active]).then((r) => r.rowCount > 0);
