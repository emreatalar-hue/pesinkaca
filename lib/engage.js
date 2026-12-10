// Ürün soru-cevap, stok/fiyat bildirimi ve kurumsal teklif talepleri (veritabanı işlemleri).
// E-postalar web sürecinde gönderilmez; işçi süreci (lib/engage-tasks.js) dakikada bir gönderir.
import { query, one, many } from './db.js';
import { encrypt, encryptJson, decryptJson, blindIndex, randomToken, sha256 } from './crypto.js';
import { alertKindFor } from './engage-rules.js';

export const QUESTION_EMAIL_CTX = 'product_questions.email';
export const ALERT_EMAIL_CTX = 'product_alerts.email';
export const QUOTE_REQ_CTX = 'quote_requests.data';

// Yalnızca sitede gösterilen (bekleyen olmayan) ürünler.
const visibleProduct = (slug) => one('SELECT id, slug, name, sku, price, in_stock FROM products WHERE slug = $1 AND NOT pending', [slug]);

// ---------------------------------------------------------------- Soru-cevap

export async function createQuestion({ slug, name, email, question }) {
  const p = await visibleProduct(slug);
  if (!p) return { error: 'Ürün bulunamadı.' };
  await query('INSERT INTO product_questions (product_id, display_name, email_enc, question) VALUES ($1, $2, $3, $4)', [p.id, name, encrypt(email, QUESTION_EMAIL_CTX), question]);
  return { ok: true };
}

/** Ürün sayfası: yayınlanmış ve cevaplanmış sorular, en yeni önce (en fazla 20). */
export const publicQuestions = (productId) =>
  many(
    `SELECT id, display_name, question, answer, created_at, answered_at FROM product_questions
      WHERE product_id = $1 AND status = 'yayinda' AND answer IS NOT NULL ORDER BY created_at DESC LIMIT 20`,
    [productId]
  );

/** Yönetici: bekleyen sorular ve son yayınlananlar. Soranın e-postası panelde gösterilmez. */
export async function adminQuestions() {
  const cols = 'q.id, q.display_name, q.question, q.answer, q.status, q.created_at, q.answered_at, q.asker_notified_at, p.name AS product_name, p.slug, p.pending';
  const pending = await many(`SELECT ${cols} FROM product_questions q JOIN products p ON p.id = q.product_id WHERE q.status = 'bekliyor' ORDER BY q.created_at LIMIT 100`);
  const published = await many(`SELECT ${cols} FROM product_questions q JOIN products p ON p.id = q.product_id WHERE q.status = 'yayinda' ORDER BY q.answered_at DESC NULLS LAST LIMIT 20`);
  return { pending, published };
}

export const pendingQuestionCount = async () => (await one("SELECT count(*)::int AS n FROM product_questions WHERE status = 'bekliyor'")).n;

/** Cevaplar ve yayınlar. Yalnızca bekleyen (ya da cevabı düzeltilen yayındaki) soru güncellenir. */
export const answerQuestion = (id, answer) =>
  one(
    `UPDATE product_questions SET answer = $2, status = 'yayinda', answered_at = coalesce(answered_at, now())
      WHERE id = $1 AND status IN ('bekliyor', 'yayinda') RETURNING id`,
    [id, answer]
  );

/** Gizler: soru sitede görünmez, soranın e-postası silinir (artık bildirim gönderilmez). */
export const hideQuestion = (id) => one("UPDATE product_questions SET status = 'gizli', email_enc = NULL WHERE id = $1 AND status <> 'gizli' RETURNING id", [id]);

// ---------------------------------------------------------------- Stok / fiyat bildirimi

/**
 * Bildirim kaydı. Tür ürünün o anki stok durumundan belirlenir: stokta yoksa "stok", stoktaysa "fiyat".
 * Aynı e-posta aynı ürün ve tür için yeniden kaydolursa kayıt yenilenir (bilgi sızdırılmaz: yanıt aynıdır).
 * Dönen iptal belirteci yalnızca bu yanıtta verilir; veritabanında özeti tutulur.
 */
export async function createAlert({ slug, email }) {
  const p = await visibleProduct(slug);
  if (!p) return { error: 'Ürün bulunamadı.' };
  if (!(Number(p.price) > 0)) return { error: 'Bu ürün için bildirim alınamıyor.' };
  const kind = alertKindFor(p.in_stock);
  const token = randomToken(32);
  await query(
    `INSERT INTO product_alerts (product_id, kind, email_enc, email_bidx, price_at, token_hash) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (product_id, kind, email_bidx) DO UPDATE
       SET email_enc = EXCLUDED.email_enc, price_at = EXCLUDED.price_at, token_hash = EXCLUDED.token_hash,
           created_at = now(), notified_at = NULL, tries = 0, retry_at = NULL`,
    [p.id, kind, encrypt(email, ALERT_EMAIL_CTX), blindIndex(email, ALERT_EMAIL_CTX), p.price, sha256(token)]
  );
  return { ok: true, kind, token };
}

/** İptal bağlantısı: kayıt tamamen silinir. */
export async function deleteAlert(token) {
  const r = await query('DELETE FROM product_alerts WHERE token_hash = $1', [sha256(token)]);
  return r.rowCount > 0;
}

// ---------------------------------------------------------------- Kurumsal teklif

export async function createQuoteRequest(v) {
  const p = v.slug ? await visibleProduct(v.slug) : null;
  const data = { company: v.company, name: v.name, phone: v.phone, email: v.email, note: v.note };
  await query('INSERT INTO quote_requests (product_id, product_name, quantity, data_enc) VALUES ($1, $2, $3, $4)', [p?.id || null, p?.name || null, v.quantity, encryptJson(data, QUOTE_REQ_CTX)]);
  return { ok: true };
}

const openQuoteData = (enc) => {
  try {
    return decryptJson(enc, QUOTE_REQ_CTX);
  } catch {
    return null;
  }
};

/** Yönetici: yeni talepler ve son işlenenler. */
export async function adminQuoteRequests() {
  const rows = await many(
    `(SELECT r.*, p.slug FROM quote_requests r LEFT JOIN products p ON p.id = r.product_id WHERE r.status = 'yeni' ORDER BY r.created_at DESC LIMIT 100)
     UNION ALL
     (SELECT r.*, p.slug FROM quote_requests r LEFT JOIN products p ON p.id = r.product_id WHERE r.status = 'islendi' ORDER BY r.handled_at DESC NULLS LAST LIMIT 20)`
  );
  return rows.map((r) => ({
    id: Number(r.id),
    productName: r.product_name,
    slug: r.slug,
    quantity: r.quantity,
    status: r.status,
    createdAt: r.created_at,
    handledAt: r.handled_at,
    notifiedAt: r.notified_at,
    data: openQuoteData(r.data_enc) || { company: '(bilgi çözülemedi)' },
  }));
}

export const markQuoteHandled = (id) => one("UPDATE quote_requests SET status = 'islendi', handled_at = now() WHERE id = $1 AND status = 'yeni' RETURNING id", [id]);
