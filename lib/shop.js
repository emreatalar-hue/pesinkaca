// Havale ile sipariş: sepet fiyatlama, sipariş oluşturma, sipariş görüntüleme ve durum yönetimi.
import { query, one, many, tx } from './db.js';
import { encrypt, decrypt, encryptJson, decryptJson, randomToken, sha256, safeEqual, blindIndex } from './crypto.js';
import { normalizeCart, newOrderNo, STATUS, PAY_DAYS, previewCustomer, MAX_QTY } from './shop-rules.js';
import { canMove, moveProblem, mailKindFor, paymentAfter, isStatus, isGroup, groupStatuses, PAY_WAIT_FILTER, RECEIPT_STATUSES, adminLabel, canEditTracking, cleanTrackingNo, cleanTrackingUrl, TRACKING_URL_MAX, cleanOperatorNote, NOTE_CTX, STATUS_MAIL_KINDS } from './order-status.js';
import { SELLER } from './seller-config.js';
import { priceWithCoupon, consumeCoupon } from './coupons.js';
import { shippingFor, grandTotal, isCarrier, isAutoPart } from './shipping.js';
import { orderDocs } from './legal-docs.js';
import { guardLines, UNPRICED_ERROR } from './price-guard.js';
import { resolveSkus } from './sku-alias.js';
import { codeShownOf } from './quote-only.js';

export const CUSTOMER_CTX = 'orders.customer';
/** Sipariş sayfası erişim anahtarının şifreli kopyası (yalnız müşteri e-postalarındaki bağlantı için). */
export const ACCESS_KEY_CTX = 'orders.access_key';
/** Durum değişikliğinde müşteriye kuyruğa alınabilen e-posta türleri (lib/order-status.js; gönderim lib/customer-mail-tasks.js). */
export { STATUS_MAIL_KINDS };

/**
 * Siparişe özel doldurulmuş ön bilgilendirme formu ve mesafeli satış sözleşmesi (lib/legal-docs.js) ve özetleri.
 * lines: quote() satırları (yalnız stoktakiler kullanılır). Metin tarih içermez; aynı girdi aynı özeti verir.
 */
export function orderLegalDocs({ customer, lines, subtotal, discount, coupon, shipping, total }) {
  const order = {
    customer,
    lines: lines.filter((l) => l.inStock !== false).map((l) => ({ name: l.name, sku: l.sku, ...(l.codeShown ? { codeShown: l.codeShown } : {}), price: l.price, qty: l.qty, shippingFee: l.shippingFee || 0, auto: Boolean(l.auto) })),
    subtotal,
    discount,
    coupon,
    shipping,
    // Otomotiv parçalarının sepete bir kez eklenen kargo ücreti (shipping'in içindedir); yoksa 0.
    shippingAuto: shippingFor(lines.filter((l) => l.inStock !== false)).auto.fee,
    total,
  };
  const d = orderDocs({ seller: sellerInfo(), payDays: PAY_DAYS, order });
  return { ...d, hash: sha256(`${d.preInfo}\n\u0000\n${d.contract}`) };
}

/**
 * Ödeme adımındaki önizleme: sepet, kupon ve (eksik olabilen) form bilgisiyle doldurulmuş metinler.
 * Fiyat ve kargo sunucuda hesaplanır; kupon geçersizse indirimsiz metin döner.
 */
export async function legalPreview({ items, coupon, customer }) {
  const q = await quote(items);
  const inStock = q.lines.filter((l) => l.inStock);
  if (!inStock.length) return { error: 'Sepetiniz boş.' };
  const pricing = await priceWithCoupon(q.total, coupon);
  const p = pricing.couponError ? await priceWithCoupon(q.total) : pricing;
  const total = grandTotal(p.subtotal, p.discount, q.shipping);
  const d = orderLegalDocs({ customer: previewCustomer(customer || {}), lines: inStock, subtotal: p.subtotal, discount: p.discount, coupon: p.coupon, shipping: q.shipping, total });
  return { preInfo: d.preInfo, contract: d.contract, hash: d.hash, total };
}

/**
 * Sepeti veritabanındaki güncel fiyat ve stokla eşleştirir. İstemcinin gönderdiği fiyat hiçbir yerde kullanılmaz.
 * total: stoktaki ürünlerin ara toplamı (kargo hariç; kupon bu tutara uygulanır). shipping: lib/shipping.js kuralıyla
 * hesaplanan kargo ücreti; her satırda shippingFee (o satırın kargo ücreti) ve auto (otomotiv parçası, isAutoPart) bulunur.
 * Otomotiv parçası satırlarının shippingFee'si 0'dır; bu satırların sepete bir kez eklenen ücreti shippingAuto.fee'dedir
 * (shipping'in içindedir). shippingAuto: { lines, subtotal, fee, remaining } (lib/shipping.js shippingFor).
 */
export async function quote(items) {
  const cart = normalizeCart(items);
  if (!cart.length) return { lines: [], total: 0, shipping: 0, shippingAuto: { lines: 0, subtotal: 0, fee: 0, remaining: 0 }, missing: [], renamed: [] };
  // Kodu değişmiş ürünler (lib/sku-alias.js) eski kodla da bulunur; satır bugünkü kodla döner, renamed tarayıcıdaki sepeti günceller.
  const found = await resolveSkus(cart.map((c) => c.sku), { where: 'NOT p.pending', cols: 'p.slug, p.name, p.price, p.in_stock, p.thumb, p.source, p.quote_only' });
  const lines = [];
  const missing = [];
  const renamed = [];
  // Aynı ürüne çözülen satırlar (eski kod + yeni kod) tek satır olur: adetler toplanır (en çok MAX_QTY), satır bugünkü kodla döner;
  // kargo ve sipariş satırı ürün başına bir kez.
  const byId = new Map();
  for (const c of cart) {
    const p = found.get(c.sku);
    if (!p) {
      missing.push(c.sku);
      continue;
    }
    if (p.renamed) renamed.push({ from: c.sku, to: p.sku });
    const have = byId.get(p.id);
    if (have) {
      have.qty = Math.min(MAX_QTY, have.qty + c.qty);
      continue;
    }
    const line = { productId: p.id, sku: p.sku, slug: p.slug, name: p.name, thumb: p.thumb, price: Number(p.price), qty: c.qty, inStock: p.in_stock, auto: isAutoPart(p) };
    // Teklif ürünü (fiyatı gösterilmez; lib/quote-only.js) sepette satılmaz: fiyatsız satır olarak işaretlenir, sipariş açılmaz.
    if (p.quote_only) {
      line.quote = true;
      line.price = 0;
    }
    // Müşteriye gösterilen kod (teklif kataloğu: "Yamaha F20GMHS"); siparişte order_items.shown_code olarak saklanır.
    const shown = codeShownOf(p);
    if (shown) line.codeShown = shown;
    byId.set(p.id, line);
    lines.push(line);
  }
  guardLines(lines); // fiyatı 0 / geçersiz satır stokta sayılmaz, unpriced işaretlenir
  const total = lines.filter((l) => l.inStock).reduce((s, l) => s + Math.round(l.price * 100) * l.qty, 0) / 100;
  const ship = shippingFor(lines);
  const fees = new Map(ship.lines.map((x) => [x.sku, x.fee]));
  for (const l of lines) l.shippingFee = fees.get(l.sku) || 0;
  return { lines, total, shipping: ship.total, shippingAuto: ship.auto, missing, renamed };
}

/**
 * Siparişi oluşturur. Stokta olmayan ya da artık bulunmayan ürün varsa sipariş açılmaz.
 * Kupon varsa indirim sunucuda yeniden hesaplanır ve kullanım hakkı sipariş işlemi içinde koşullu olarak artırılır.
 * Dönen erişim anahtarı yalnızca bir kez (bu yanıtta) verilir; veritabanında özeti tutulur.
 */
export async function createOrder({ items, customer, userId, expectedTotal, coupon, legalHash }) {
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
  // Müşterinin ödeme adımında okuyup onayladığı doldurulmuş metin (özetiyle) sunucuda yeniden üretilen metinle aynı olmalı.
  const docs = orderLegalDocs({ customer, lines: q.lines, subtotal: pricing.subtotal, discount: pricing.discount, coupon: pricing.coupon, shipping, total });
  if (typeof legalHash !== 'string' || !safeEqual(legalHash, docs.hash)) {
    return { error: 'Ön bilgilendirme formu ve mesafeli satış sözleşmesi bilgileriniz güncellendi. Lütfen güncel metni kontrol edip yeniden onaylayın.', legal: true };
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
          `INSERT INTO orders (order_no, user_id, status, payment_method, payment_status, total, subtotal, discount, shipping, coupon_code, customer_enc, access_hash,
                               pre_info_html, contract_html, legal_hash, consent_at)
           VALUES ($1, $2, 'odeme-bekleniyor', 'havale', 'bekliyor', $3, $4, $5, $6, $7, 'x', $8, $9, $10, $11, now()) RETURNING id`,
          [orderNo, userId || null, total, pricing.subtotal, pricing.discount, shipping, pricing.coupon, sha256(key), docs.preInfo, docs.contract, docs.hash]
        );
        const orderId = r.rows[0].id;
        // Müşteri bilgisi sipariş kimliğine bağlı bağlamla şifrelenir: başka siparişe taşınırsa çözülemez.
        // Erişim anahtarı da (e-postadaki sipariş bağlantısı için) aynı şekilde şifreli saklanır.
        // email_bidx: misafir siparişin sonradan hesaba bağlanabilmesi için e-postanın anahtarlı özeti (lib/guest-orders.js).
        await c.query('UPDATE orders SET customer_enc = $1, access_key_enc = $2, email_bidx = $4 WHERE id = $3', [encryptJson(customer, `${CUSTOMER_CTX}:${orderId}`), encrypt(key, `${ACCESS_KEY_CTX}:${orderId}`), orderId, blindIndex(String(customer.email || '').trim().toLowerCase(), 'orders.email')]);
        // Müşteriye sipariş onayı e-postası: işçi gönderir (istek beklemez); satır tektir, iki kez gönderilmez.
        await c.query("INSERT INTO order_mails (order_id, kind) VALUES ($1, 'onay') ON CONFLICT DO NOTHING", [orderId]);
        for (const l of q.lines) {
          await c.query('INSERT INTO order_items (order_id, product_id, sku, name, unit_price, quantity, shown_code) VALUES ($1, $2, $3, $4, $5, $6, $7)', [orderId, l.productId, l.sku, l.name, l.price, l.qty, l.codeShown || null]);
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

function shape(o, items, mails = []) {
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
    carrier: o.carrier || null,
    trackingUrl: o.carrier === 'lojistik' ? cleanTrackingUrl(o.tracking_url) || null : null,
    paymentStatus: o.payment_status || null,
    hasLegal: Boolean(o.contract_html),
    consentAt: o.consent_at || null,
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
    items: items.map((i) => ({ sku: i.sku, ...(i.shown_code ? { codeShown: i.shown_code } : {}), name: i.name, price: Number(i.unit_price), qty: i.quantity, slug: i.slug, auto: isAutoPart(i) })),
    mails: mails.map((m) => ({ kind: m.kind, status: m.status, tries: m.tries, sentAt: m.sent_at, lastError: m.last_error, createdAt: m.created_at })),
  };
}

const itemsOf = (ids) => many('SELECT i.order_id, i.sku, i.shown_code, i.name, i.unit_price, i.quantity, p.slug, p.source FROM order_items i LEFT JOIN products p ON p.id = i.product_id WHERE i.order_id = ANY($1) ORDER BY i.id', [ids]);

/** Sipariş sayfası: erişim anahtarı doğruysa ya da sipariş giriş yapmış müşterinin kendisine aitse döner. */
export async function orderForViewer(orderNo, { key, userId }) {
  const o = await one('SELECT * FROM orders WHERE order_no = $1', [orderNo]);
  if (!o) return null;
  const keyOk = typeof key === 'string' && key.length >= 20 && key.length <= 64 && o.access_hash && safeEqual(sha256(key), o.access_hash);
  const ownerOk = userId && o.user_id && o.user_id === userId;
  if (!keyOk && !ownerOk) return null;
  // Bildirim ve muhasebe aktarımı bilgileri yalnızca yönetim paneli içindir.
  const { notifiedAt, bhGuid, bhUrl, bhError, mails, ...view } = shape(o, await itemsOf([o.id]));
  return view;
}

/** Siparişte saklanan, müşterinin onayladığı sözleşme metinleri (erişim anahtarı ya da sipariş sahibi; admin: { admin: true }). */
export async function orderLegalForViewer(orderNo, { key, userId, admin = false }) {
  const o = await one('SELECT id, order_no, user_id, access_hash, created_at, consent_at, pre_info_html, contract_html FROM orders WHERE order_no = $1', [orderNo]);
  if (!o) return null;
  const keyOk = typeof key === 'string' && key.length >= 20 && key.length <= 64 && o.access_hash && safeEqual(sha256(key), o.access_hash);
  const ownerOk = userId && o.user_id && o.user_id === userId;
  if (!admin && !keyOk && !ownerOk) return null;
  return { orderNo: o.order_no, createdAt: o.created_at, consentAt: o.consent_at, preInfo: o.pre_info_html, contract: o.contract_html };
}

export async function customerOrders(userId) {
  return many('SELECT order_no, status, total, shipping, created_at FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50', [userId]);
}

/** Yönetici listesi: son siparişler; süzgeç bir durum ya da bir grup (bekleyen / tamamlanan / iptal). Operatör notları yalnız buradadır. */
export async function adminOrders(status, orderNo, group) {
  // orderNo: sipariş numarasının başı (ör. PK-261215); yalnız harf, rakam ve "-" kabul edilir. Verilirse durum süzgeci uygulanmaz.
  const no = String(orderNo || '').trim().toUpperCase();
  const rows = /^[A-Z0-9-]{3,20}$/.test(no)
    ? await many("SELECT * FROM orders WHERE order_no LIKE $1 || '%' ORDER BY created_at DESC LIMIT 200", [no])
    : isStatus(status)
      ? await many('SELECT * FROM orders WHERE status = $1 ORDER BY created_at DESC LIMIT 200', [status])
      : isGroup(group)
        ? await many('SELECT * FROM orders WHERE status = ANY($1) ORDER BY created_at DESC LIMIT 200', [groupStatuses(group)])
        : group === PAY_WAIT_FILTER.id
          ? await many("SELECT * FROM orders WHERE status = ANY($1) AND payment_status <> 'odendi' ORDER BY created_at DESC LIMIT 200", [RECEIPT_STATUSES])
        : await many('SELECT * FROM orders ORDER BY created_at DESC LIMIT 200');
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const items = await itemsOf(ids);
  const mails = await many('SELECT order_id, kind, status, tries, sent_at, last_error, created_at FROM order_mails WHERE order_id = ANY($1) ORDER BY id', [ids]);
  const notes = await notesOf(ids);
  return rows.map((o) => ({
    ...shape(o, items.filter((i) => i.order_id === o.id), mails.filter((m) => m.order_id === o.id)),
    statusLabel: adminLabel(o.status),
    notes: notes.filter((n) => n.order_id === o.id).map(({ order_id, ...n }) => n),
  }));
}

export const orderCounts = () => many('SELECT status, count(*)::int AS n FROM orders GROUP BY status');

/**
 * Yönetici durum değişikliği (kurallar lib/order-status.js). Ödeme durumu hedef durumun `paid` bayrağıyla yazılır:
 * true → 'odendi' (+ paid_at), false → 'bekliyor', null → değişmez (beklemede, onay bekleyen durumlar, iptal); iade-edildi → 'iade'.
 * Geçiş kuralları sunucuda da denetlenir ({ invalid, error } → 409). opts: { tracking, carrier, trackingUrl, notify }.
 *   tracking/carrier/trackingUrl: undefined değiştirme, '' temizle (takip bilgisi aynı istekle kaydedilebilir).
 *   notify: false → müşteri e-postası kuyruğa alınmaz (varsayılan true; yalnız e-postası olan geçişlerde anlamlıdır).
 * Durum gerçekten değiştiyse ve geçişin e-postası varsa (mailKindFor) e-posta aynı sorguda kuyruğa alınır (sipariş + tür başına bir kez).
 */
export async function setOrderStatus(orderNo, status, opts = {}) {
  if (!isStatus(status)) return null;
  const cur = await one('SELECT status, payment_status, carrier FROM orders WHERE order_no = $1', [orderNo]);
  if (!cur) return null;
  const changing = cur.status !== status;
  if (changing && !canMove(cur.status, status, cur.payment_status)) return { invalid: true, error: moveProblem(cur.status, status, cur.payment_status) };
  const tr = trackingInput(withCarrier(opts, cur));
  if (tr.error) return { invalid: true, bad: true, error: tr.error };
  if (!changing && tr.any && !canEditTracking(cur.status, cur.payment_status)) return { invalid: true, error: 'Bu siparişe takip bilgisi eklenemez.' };
  const mailKind = changing && opts.notify !== false ? mailKindFor(cur.status, status, cur.payment_status) : null;
  const pay = changing ? paymentAfter(status, cur.payment_status) : cur.payment_status;
  return one(
    `WITH u AS (UPDATE orders SET status = $2,
        payment_status = $7::text,
        paid_at = CASE WHEN $7::text = 'odendi' THEN coalesce(paid_at, now()) ELSE paid_at END,
        tracking = CASE WHEN $3::text IS NULL THEN tracking ELSE nullif($3::text, '') END,
        carrier = CASE WHEN $5::text IS NULL THEN carrier ELSE nullif($5::text, '') END,
        tracking_url = CASE WHEN $8::text IS NULL THEN tracking_url ELSE nullif($8::text, '') END,
        updated_at = now()
      WHERE order_no = $1 AND status = $4 RETURNING id, order_no, status, payment_status),
     m AS (INSERT INTO order_mails (order_id, kind) SELECT id, $6::text FROM u WHERE $6::text IS NOT NULL ON CONFLICT (order_id, kind) DO NOTHING)
     SELECT * FROM u`,
    [orderNo, status, tr.tracking, cur.status, tr.carrier, mailKind, pay, tr.url]
  );
}

// Yalnız bağlantı gönderildiyse firma denetimi siparişteki firmayla yapılır.
const withCarrier = (opts, cur) => (typeof opts.carrier !== 'string' && typeof opts.trackingUrl === 'string' && opts.trackingUrl ? { ...opts, carrier: cur.carrier || '' } : opts);

/** Takip bilgisi girdisi: { tracking, carrier, url } (null = değiştirme) ya da { error }. Bağlantı yalnız https (≤300) ve yalnız lojistik firmasında. */
function trackingInput({ tracking, carrier, trackingUrl } = {}) {
  const t = typeof tracking === 'string' ? cleanTrackingNo(tracking) : null;
  if (typeof carrier === 'string' && carrier !== '' && !isCarrier(carrier)) return { error: 'Geçersiz kargo firması.' };
  const cr = typeof carrier === 'string' ? carrier : null;
  let url = null;
  if (typeof trackingUrl === 'string') {
    url = cleanTrackingUrl(trackingUrl);
    if (url === null) return { error: `Takip bağlantısı https:// ile başlayan, en çok ${TRACKING_URL_MAX} karakterlik bir adres olmalı.` };
    if (url && cr !== null && cr !== 'lojistik') return { error: 'Takip bağlantısı yalnız lojistik firmasıyla gönderilen siparişte yazılır.' };
  }
  // Firma lojistikten başka bir firmaya değişirse eski bağlantı temizlenir (o firmaların bağlantısı takip numarasından üretilir).
  if (cr !== null && cr !== 'lojistik') url = '';
  return { tracking: t, carrier: cr, url, any: t !== null || cr !== null || url !== null };
}

/** Yalnız gönderi takip bilgisini kaydeder (ödenmiş ve iptal/iade olmayan siparişte). Dönüş: satır, null (yok) ya da { invalid, error }. */
export async function setOrderTracking(orderNo, opts = {}) {
  const cur = await one('SELECT id, status, payment_status, carrier FROM orders WHERE order_no = $1', [orderNo]);
  if (!cur) return null;
  if (!canEditTracking(cur.status, cur.payment_status)) return { invalid: true, error: 'Takip bilgisi yalnız ödemesi alınmış, iptal ya da iade edilmemiş siparişe eklenir.' };
  const tr = trackingInput(withCarrier(opts, cur));
  if (tr.error) return { invalid: true, bad: true, error: tr.error };
  return one(
    `UPDATE orders SET tracking = CASE WHEN $2::text IS NULL THEN tracking ELSE nullif($2::text, '') END,
        carrier = CASE WHEN $3::text IS NULL THEN carrier ELSE nullif($3::text, '') END,
        tracking_url = CASE WHEN $4::text IS NULL THEN tracking_url ELSE nullif($4::text, '') END,
        updated_at = now()
      WHERE id = $1 RETURNING order_no, status, tracking, carrier, tracking_url`,
    [cur.id, tr.tracking, tr.carrier, tr.url]
  );
}

// ---- Operatör notları (yalnız yönetici; şifreli; müşteriye, e-postaya, satıcı bildirimine ve Bizimhesap'a girmez) ----
async function notesOf(ids) {
  const rows = await many('SELECT id, order_id, admin_id, body_enc, created_at FROM order_notes WHERE order_id = ANY($1) ORDER BY id', [ids]);
  return rows.map((r) => {
    let body;
    try {
      body = decrypt(r.body_enc, NOTE_CTX(r.order_id));
    } catch {
      body = '(not çözülemedi)';
    }
    return { id: Number(r.id), order_id: r.order_id, body, createdAt: r.created_at };
  });
}

/** Siparişe not ekler (silinmez). Dönüş: { id, body, createdAt } ya da null (sipariş yok) / { error }. */
export async function addOrderNote(orderNo, text, adminId) {
  const v = cleanOperatorNote(text);
  if (v.error) return { error: v.error };
  const o = await one('SELECT id FROM orders WHERE order_no = $1', [orderNo]);
  if (!o) return null;
  const r = await one('INSERT INTO order_notes (order_id, admin_id, body_enc) VALUES ($1, $2, $3) RETURNING id, created_at', [o.id, adminId || null, encrypt(v.value, NOTE_CTX(o.id))]);
  return { id: Number(r.id), body: v.value, createdAt: r.created_at };
}

/** Yalnız http(s) adresi kabul edilir (meslek odası davranış kuralları bağlantısı); değilse boş döner. */
function safeHttpUrl(v) {
  const s = String(v || '').trim();
  try {
    const u = new URL(s);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
  } catch {
    return '';
  }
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
    // KEP adresi ve meslek odası: boşsa hiçbir yerde gösterilmez (boş etiket yazılmaz).
    kep: String(e.SATICI_KEP || d.kep || '').trim(),
    chamber: String(e.SATICI_ODA || d.chamber || '').trim(),
    chamberUrl: safeHttpUrl(e.SATICI_ODA_URL || d.chamberUrl || ''),
    hours: e.SATICI_MESAI || d.hours || '',
  };
}
