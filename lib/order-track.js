// Sipariş takibi (/siparis-takip): sipariş numarası + siparişte kullanılan e-posta doğruysa, siparişin mevcut erişim
// anahtarıyla (orders.access_key_enc; e-postadaki bağlantıyla aynı) sipariş sayfasına yönlendirilir. Yeni bir erişim yolu
// açılmaz: anahtar yoksa (eski sipariş) üye siparişi giriş sayfasına, değilse iletişime yönlendirilir.
//
// Neden e-posta (telefonun son 4 hanesi değil): son 4 hane yalnız 10.000 olasılıktır; e-posta tahmin edilemez.
// Karşılaştırma şifreli müşteri bilgisinin çözülmesiyle sabit zamanlı yapılır; sipariş yoksa da aynı iş yapılır.
// Kaba kuvvete karşı: adres başına hız sınırı (10 dakikada 10, günde 40) ve sipariş numarası başına kilit (15 dakikada 5 hatada
// 15 dakika; kilit kaydı sipariş var olsun olmasın tutulur, böylece kilit de siparişin varlığını ele vermez).
// Tüm hata durumları tek metinle yanıtlanır.
import { one } from './db.js';
import { decrypt, decryptJson, sha256, safeEqual } from './crypto.js';
import { ORDER_NO_RE } from './shop-rules.js';
import { normalizeEmail } from './accounts.js';
import { ACCESS_KEY_CTX } from './shop.js';

export const TRACK_RULE = { max: 5, window: 15, lock: 15 };
export const TRACK_FAILED = 'Sipariş bulunamadı ya da bilgiler eşleşmedi. Çok sayıda hatalı denemede bir süre beklemeniz gerekir.';

/** Kullanıcının yazdığı sipariş numarasını biçime getirir: boşluklar atılır, büyük harf, tireler eksikse eklenir. Geçersizse ''. */
export function normalizeOrderNo(input) {
  const s = String(input || '').replace(/\s+/g, '').toUpperCase().slice(0, 24);
  const m = /^PK-?(\d{6})-?(\d{5})$/.exec(s);
  const no = m ? `PK-${m[1]}-${m[2]}` : '';
  return ORDER_NO_RE.test(no) ? no : '';
}

export const trackLockKey = (orderNo) => `track:${orderNo}`;

const DUMMY = sha256('pk-track-dummy');
const open = (fn) => {
  try {
    return fn();
  } catch {
    return null;
  }
};

/**
 * Sorgu. Dönüş: { next: '/siparis/...?k=...' } | { next: '/giris', login: true } | { contact: true } | { error }.
 * deps: testler için (sipariş okuma ve kilit deposu).
 */
export async function trackOrder(orderNoInput, emailInput, { load = loadOrder, locks } = {}) {
  const orderNo = normalizeOrderNo(orderNoInput);
  const email = normalizeEmail(emailInput);
  if (!orderNo || !email || email.length > 254) return { error: TRACK_FAILED };
  const key = trackLockKey(orderNo);
  if (await locks.isLocked(key)) return { error: TRACK_FAILED };
  const o = await load(orderNo);
  const c = o ? open(() => decryptJson(o.customer_enc, `orders.customer:${o.id}`)) : null;
  const expected = c?.email ? sha256(normalizeEmail(c.email)) : DUMMY;
  const match = safeEqual(sha256(email), expected) && Boolean(o && c?.email);
  if (!match) {
    await locks.registerFailure(key, TRACK_RULE);
    return { error: TRACK_FAILED };
  }
  await locks.clear(key);
  const accessKey = o.access_key_enc ? open(() => decrypt(o.access_key_enc, `${ACCESS_KEY_CTX}:${o.id}`)) : null;
  if (accessKey) return { next: `/siparis/${encodeURIComponent(o.order_no)}?k=${encodeURIComponent(accessKey)}` };
  if (o.user_id) return { next: '/giris', login: true };
  return { contact: true };
}

export const loadOrder = (orderNo) => one('SELECT id, order_no, user_id, customer_enc, access_key_enc FROM orders WHERE order_no = $1', [orderNo]);
