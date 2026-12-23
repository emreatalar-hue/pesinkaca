// Ürün soru-cevap, stok/fiyat bildirimi ve kurumsal teklif talepleri (veritabanı işlemleri).
// E-postalar web sürecinde gönderilmez; işçi süreci (lib/engage-tasks.js) dakikada bir gönderir.
import { query, one, many } from './db.js';
import { encrypt, encryptJson, decryptJson, blindIndex, randomToken, sha256 } from './crypto.js';
import { alertKindFor } from './engage-rules.js';
import { shownCode } from './quote-only.js';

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

export const markQuoteHandled = (id) => one("UPDATE quote_requests SET status = 'kapandi', handled_at = now(), status_at = now() WHERE id = $1 AND status <> 'kapandi' RETURNING id", [id]);

// ---------------------------------------------------------------- Ürün fiyat teklifi (fiyatı gösterilmeyen ürünler)

/**
 * "Fiyat teklifi al" formu: yalnız sitede görünen teklif ürünü (quote_only) için. Kişisel veriler (ad, telefon, e-posta, mesaj)
 * siparişlerdeki gibi şifrelenir (lib/crypto.js, DATA_KEYS); düz sütunlarda yalnız ürün adı ve kodu durur.
 */
export async function createProductQuote(v) {
  const p = await one('SELECT id, slug, name, sku, mpn, source, quote_only FROM products WHERE slug = $1 AND NOT pending', [v.slug]);
  if (!p) return { error: 'Ürün bulunamadı.' };
  if (!p.quote_only) return { error: 'Bu ürünün fiyatı sayfada yazıyor; sepete ekleyerek sipariş verebilirsiniz.' };
  const data = { name: v.name, phone: v.phone || '', email: v.email || '', note: v.message || '' };
  const r = await one(
    `INSERT INTO quote_requests (kind, product_id, product_name, product_sku, quantity, data_enc, consent_at) VALUES ('urun', $1, $2, $3, 1, $4, now()) RETURNING id`,
    [p.id, p.name, shownCode(p), encryptJson(data, QUOTE_REQ_CTX)]
  );
  return { ok: true, id: Number(r.id) };
}

/** Yönetici "Teklif talepleri" sayfası: durum süzgeciyle (boş: tümü), en yeni önce, en çok 200. Kişisel veriler çözülür. */
export async function adminQuotes({ status = '' } = {}) {
  const rows = await many(
    `SELECT r.*, p.slug, p.quote_only FROM quote_requests r LEFT JOIN products p ON p.id = r.product_id
      WHERE ($1 = '' OR (CASE WHEN r.status = 'islendi' THEN 'kapandi' ELSE r.status END) = $1)
      ORDER BY (r.status = 'yeni') DESC, r.created_at DESC LIMIT 200`,
    [status]
  );
  return rows.map((r) => ({
    id: Number(r.id),
    kind: r.kind || 'kurumsal',
    productName: r.product_name,
    productSku: r.product_sku,
    slug: r.slug,
    quantity: r.quantity,
    status: r.status === 'islendi' ? 'kapandi' : r.status,
    createdAt: r.created_at,
    statusAt: r.status_at || r.handled_at,
    consentAt: r.consent_at,
    notifiedAt: r.notified_at,
    data: openQuoteData(r.data_enc) || { name: '(bilgi çözülemedi)' },
  }));
}

/** Durum sayıları (yeni / arandı / kapandı). */
export async function quoteCounts() {
  const rows = await many(`SELECT CASE WHEN status = 'islendi' THEN 'kapandi' ELSE status END AS s, count(*)::int AS n FROM quote_requests GROUP BY 1`);
  return Object.fromEntries([['yeni', 0], ['arandi', 0], ['kapandi', 0], ...rows.map((r) => [r.s, r.n])]);
}

/** Durum değiştirir (yeni / arandi / kapandi). Dönüş: satır ya da null. */
export const setQuoteStatus = (id, status) =>
  one(
    `UPDATE quote_requests SET status = $2, status_at = now(), handled_at = CASE WHEN $2 = 'kapandi' THEN now() ELSE handled_at END
      WHERE id = $1 RETURNING id, status`,
    [id, status]
  );
