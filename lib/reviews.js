// Doğrulanmış alıcı yorumları (veritabanı işlemleri). Kurallar: lib/review-rules.js.
// Yazma koşulları tek SQL ifadesinde denetlenir (yarış yok): sipariş "teslim edildi", ürün o siparişte, sipariş + ürün başına
// tek yorum; mevcut yorum yalnız ilk yazılıştan 30 gün içinde düzenlenir ve düzenlenince yeniden onaya düşer.
// Sipariş sahipliği (erişim anahtarı ya da üye oturumu) reviewOrder ile, sipariş sayfasındaki denetimin aynısıyla yapılır.
import { one, many, tx } from './db.js';
import { decryptJson, sha256, safeEqual } from './crypto.js';
import { REVIEW_EDIT_DAYS, REVIEW_PAGE, defaultDisplayName } from './review-rules.js';
import { isDelivered, DELIVERED_STATUSES, sqlList } from './order-status.js';

const CUSTOMER_CTX = 'orders.customer';

/**
 * Sipariş (yorum için): erişim anahtarı doğruysa ya da sipariş giriş yapmış müşterinin kendisine aitse döner
 * (lib/shop.js orderForViewer ile aynı kural). Dönüş: { id, orderNo, status, defaultName } ya da null.
 */
export async function reviewOrder(orderNo, { key, userId }) {
  const o = await one('SELECT id, order_no, user_id, status, access_hash, customer_enc FROM orders WHERE order_no = $1', [orderNo]);
  if (!o) return null;
  const keyOk = typeof key === 'string' && key.length >= 20 && key.length <= 64 && o.access_hash && safeEqual(sha256(key), o.access_hash);
  const ownerOk = userId && o.user_id && o.user_id === userId;
  if (!keyOk && !ownerOk) return null;
  let name = '';
  try {
    name = decryptJson(o.customer_enc, `${CUSTOMER_CTX}:${o.id}`)?.name || '';
  } catch {
    name = '';
  }
  return { id: o.id, orderNo: o.order_no, status: o.status, defaultName: defaultDisplayName(name) };
}

/** Siparişteki (sitede kaydı duran) ürünler ve varsa müşterinin yorumu. */
// Yerine yeni ürün eklenmiş ürün (sku_aliases 'replace', old_product_id): sipariş satırı yeni ürüne sayılır (yorumu oraya taşındı).
const ITEM_PRODUCT = (i) => `coalesce((SELECT a.product_id FROM sku_aliases a WHERE a.source = 'replace' AND a.old_product_id = ${i}.product_id LIMIT 1), ${i}.product_id)`;
export const reviewableItems = (orderId) =>
  many(
    `WITH it AS (SELECT i.id, i.order_id, i.name, ${ITEM_PRODUCT('i')} AS product_id FROM order_items i WHERE i.order_id = $1 AND i.product_id IS NOT NULL)
     SELECT DISTINCT ON (it.product_id) it.product_id, it.name, p.slug, p.pending,
            r.id AS review_id, r.rating, r.title, r.body, r.display_name, r.status, r.reply, r.created_at, r.edited_at,
            (r.created_at > now() - make_interval(days => $2)) AS editable
       FROM it JOIN products p ON p.id = it.product_id
       LEFT JOIN product_reviews r ON r.order_id = it.order_id AND r.product_id = it.product_id
      ORDER BY it.product_id, it.id`,
    [orderId, REVIEW_EDIT_DAYS]
  );

/** Ürünün yayındaki yorum özeti (products.review_count / review_avg) yeniden hesaplanır. c: işlem istemcisi. */
export const refreshReviewStats = (c, productId) =>
  c.query(
    `UPDATE products p SET review_count = s.n, review_avg = s.a
       FROM (SELECT count(*)::int AS n, round(avg(rating)::numeric, 2) AS a FROM product_reviews WHERE product_id = $1 AND status = 'yayinda') s
      WHERE p.id = $1 AND (p.review_count IS DISTINCT FROM s.n OR p.review_avg IS DISTINCT FROM s.a)`,
    [productId]
  );

/**
 * Yorum yazar ya da düzenler. order: reviewOrder sonucu (sahiplik denetlenmiş olmalı). v: validateReview değeri.
 * Dönüş: { ok, edited } | { error, status }.
 */
export async function saveReview(order, v) {
  if (!order || !isDelivered(order.status)) return { error: 'Yalnız teslim edilmiş siparişlerdeki ürünler değerlendirilebilir.', status: 403 };
  const name = v.name || order.defaultName || 'Alıcı';
  return tx(async (c) => {
    const r = await c.query(
      `INSERT INTO product_reviews (product_id, order_id, rating, title, body, display_name)
       SELECT $2, $1, $3, $4, $5, $6
        WHERE EXISTS (SELECT 1 FROM orders o WHERE o.id = $1 AND o.status IN (${sqlList(DELIVERED_STATUSES)}))
          AND (EXISTS (SELECT 1 FROM order_items i WHERE i.order_id = $1 AND i.product_id = $2)
               OR EXISTS (SELECT 1 FROM order_items i WHERE i.order_id = $1 AND ${ITEM_PRODUCT('i')} = $2))
          AND NOT EXISTS (SELECT 1 FROM sku_aliases a WHERE a.source = 'replace' AND a.old_product_id = $2)
       ON CONFLICT (order_id, product_id) DO UPDATE
         SET rating = EXCLUDED.rating, title = EXCLUDED.title, body = EXCLUDED.body, display_name = EXCLUDED.display_name,
             status = 'bekliyor', edited_at = now(), published_at = NULL, decided_at = NULL
       WHERE product_reviews.created_at > now() - make_interval(days => $7)
       RETURNING id, (xmax <> 0) AS edited`,
      [order.id, v.productId, v.rating, v.title, v.body, name, REVIEW_EDIT_DAYS]
    );
    if (!r.rows[0]) {
      const existing = await c.query('SELECT 1 FROM product_reviews WHERE order_id = $1 AND product_id = $2', [order.id, v.productId]);
      if (existing.rows[0]) return { error: `Yorumlar yazıldıktan sonra ${REVIEW_EDIT_DAYS} gün içinde düzenlenebilir; bu süre doldu.`, status: 409 };
      return { error: 'Bu ürün bu siparişte yok ya da sipariş henüz teslim edilmedi.', status: 403 };
    }
    // Yayındaki yorum düzenlendiyse onaya düştü: özet hemen güncellenir.
    if (r.rows[0].edited) await refreshReviewStats(c, v.productId);
    return { ok: true, edited: r.rows[0].edited };
  });
}

/** Ürün sayfası: yayındaki yorumlar, en yeni önce (sayfalı). */
export const publicReviews = (productId, offset = 0, limit = REVIEW_PAGE) =>
  many(
    `SELECT id, rating, title, body, display_name, reply, replied_at, created_at, edited_at, coalesce(edited_at, created_at) AS shown_at
       FROM product_reviews WHERE product_id = $1 AND status = 'yayinda'
      ORDER BY published_at DESC, id DESC LIMIT $2 OFFSET $3`,
    [productId, limit, offset]
  );

/** Herkese açık "daha fazla" isteği: ürün sitede görünüyorsa. */
export async function publicReviewsBySlug(slug, offset) {
  const p = await one('SELECT id, review_count FROM products WHERE slug = $1 AND NOT pending', [slug]);
  if (!p) return null;
  return { total: Number(p.review_count) || 0, rows: await publicReviews(p.id, offset) };
}

// ---------------------------------------------------------------- Yönetici

const ADMIN_COLS = `r.id, r.rating, r.title, r.body, r.display_name, r.status, r.reply, r.replied_at, r.created_at, r.edited_at,
  r.published_at, r.decided_at, p.name AS product_name, p.slug, p.pending, o.order_no`;
const ADMIN_FROM = 'product_reviews r JOIN products p ON p.id = r.product_id JOIN orders o ON o.id = r.order_id';

/** Yönetici: bekleyen (en eski önce), son yayınlananlar ve son reddedilenler. Müşteri kişisel verisi gösterilmez. */
export async function adminReviews() {
  const [pending, published, rejected] = await Promise.all([
    many(`SELECT ${ADMIN_COLS} FROM ${ADMIN_FROM} WHERE r.status = 'bekliyor' ORDER BY coalesce(r.edited_at, r.created_at) LIMIT 100`),
    many(`SELECT ${ADMIN_COLS} FROM ${ADMIN_FROM} WHERE r.status = 'yayinda' ORDER BY r.published_at DESC NULLS LAST LIMIT 30`),
    many(`SELECT ${ADMIN_COLS} FROM ${ADMIN_FROM} WHERE r.status = 'reddedildi' ORDER BY r.decided_at DESC NULLS LAST LIMIT 30`),
  ]);
  return { pending, published, rejected };
}

export const pendingReviewCount = async () => (await one("SELECT count(*)::int AS n FROM product_reviews WHERE status = 'bekliyor'")).n;

/** Onay / ret. Dönüş: güncellenen satır ya da null. */
export function decideReview(id, status) {
  if (status !== 'yayinda' && status !== 'reddedildi') return null;
  return tx(async (c) => {
    const r = await c.query(
      `UPDATE product_reviews SET status = $2, decided_at = now(),
              published_at = CASE WHEN $2 = 'yayinda' THEN coalesce(published_at, now()) ELSE NULL END
        WHERE id = $1 AND status <> $2 RETURNING id, product_id, status`,
      [id, status]
    );
    if (!r.rows[0]) return null;
    await refreshReviewStats(c, r.rows[0].product_id);
    return r.rows[0];
  });
}

/** Satıcı yanıtı (null: kaldır). Reddedilen yoruma yanıt yazılmaz. */
export const replyReview = (id, reply) =>
  one(
    `UPDATE product_reviews SET reply = $2, replied_at = CASE WHEN $2::text IS NULL THEN NULL ELSE now() END
      WHERE id = $1 AND status <> 'reddedildi' RETURNING id`,
    [id, reply]
  );
