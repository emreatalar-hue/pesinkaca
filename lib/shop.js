// Havale ile sipariş: sepet fiyatlama, sipariş oluşturma, sipariş görüntüleme ve durum yönetimi.
import { query, one, many, tx } from './db.js';
import { encrypt, encryptJson, decryptJson, randomToken, sha256, safeEqual, blindIndex } from './crypto.js';
import { normalizeCart, newOrderNo, STATUS, PAY_DAYS, previewCustomer, MAX_QTY } from './shop-rules.js';
import { canMove } from './order-flow.js';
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
/** Durum değişikliğinde müşteriye e-posta kuyruğa alınan durumlar (lib/customer-mail-tasks.js). */
const STATUS_MAIL_KINDS = ['odeme-alindi', 'kargoda', 'teslim-edildi', 'iptal'];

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

/** Yönetici listesi: son siparişler, isteğe bağlı durum süzgeci. */
export async function adminOrders(status, orderNo) {
  // orderNo: sipariş numarasının başı (ör. PK-261215); yalnız harf, rakam ve "-" kabul edilir. Verilirse durum süzgeci uygulanmaz.
  const no = String(orderNo || '').trim().toUpperCase();
  const rows = /^[A-Z0-9-]{3,20}$/.test(no)
    ? await many("SELECT * FROM orders WHERE order_no LIKE $1 || '%' ORDER BY created_at DESC LIMIT 200", [no])
    : STATUS[status]
      ? await many('SELECT * FROM orders WHERE status = $1 ORDER BY created_at DESC LIMIT 200', [status])
      : await many('SELECT * FROM orders ORDER BY created_at DESC LIMIT 200');
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const items = await itemsOf(ids);
  const mails = await many('SELECT order_id, kind, status, tries, sent_at, last_error, created_at FROM order_mails WHERE order_id = ANY($1) ORDER BY id', [ids]);
  return rows.map((o) => shape(o, items.filter((i) => i.order_id === o.id), mails.filter((m) => m.order_id === o.id)));
}

export const orderCounts = () => many('SELECT status, count(*)::int AS n FROM orders GROUP BY status');

/**
 * Yönetici durum değişikliği. Ödeme alındı işaretlenince ödeme zamanı yazılır.
 * carrier: 'dhl' | 'yurtici' | 'aras' | '' (temizle) | undefined (değiştirme).
 * Durum gerçekten değiştiyse ve müşteri e-postası olan bir durumsa (ödeme alındı, kargoda, teslim, iptal) e-posta aynı
 * sorguda kuyruğa alınır (sipariş + tür başına bir kez).
 */
export async function setOrderStatus(orderNo, status, tracking, carrier) {
  if (!STATUS[status]) return null;
  const cur = await one('SELECT status FROM orders WHERE order_no = $1', [orderNo]);
  if (!cur) return null;
  if (cur.status !== status && !canMove(cur.status, status)) return { invalid: true };
  const t = typeof tracking === 'string' ? tracking.replace(/[^\w\- ]/g, '').trim().slice(0, 60) : null;
  const cr = typeof carrier === 'string' ? (isCarrier(carrier) ? carrier : '') : null;
  const mailKind = cur.status !== status && STATUS_MAIL_KINDS.includes(status) ? status : null;
  return one(
    `WITH u AS (UPDATE orders SET status = $2,
        payment_status = CASE WHEN $2 IN ('odeme-alindi','kargoda','teslim-edildi') THEN 'odendi' WHEN $2 = 'iptal' THEN payment_status ELSE 'bekliyor' END,
        paid_at = CASE WHEN $2 IN ('odeme-alindi','kargoda','teslim-edildi') THEN coalesce(paid_at, now()) ELSE paid_at END,
        tracking = CASE WHEN $3::text IS NULL THEN tracking ELSE nullif($3::text, '') END,
        carrier = CASE WHEN $5::text IS NULL THEN carrier ELSE nullif($5::text, '') END,
        updated_at = now()
      WHERE order_no = $1 AND status = $4 RETURNING id, order_no, status),
     m AS (INSERT INTO order_mails (order_id, kind) SELECT id, $6::text FROM u WHERE $6::text IS NOT NULL ON CONFLICT (order_id, kind) DO NOTHING)
     SELECT * FROM u`,
    [orderNo, status, t, cur.status, cr, mailKind]
  );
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
