// PayTR iFrame API. Kaynak: https://dev.paytr.com/iframe-api (1. ve 2. adım).
// Kart bilgisi sitemize hiç ulaşmaz; müşteri PayTR'nin iframe'indeki formu doldurur.
import { createHmac, timingSafeEqual } from 'node:crypto';

export function paytrConfig() {
  const cfg = { merchantId: process.env.PAYTR_MERCHANT_ID, merchantKey: process.env.PAYTR_MERCHANT_KEY, merchantSalt: process.env.PAYTR_MERCHANT_SALT };
  if (!cfg.merchantId || !cfg.merchantKey || !cfg.merchantSalt) throw new Error('PayTR bilgileri (PAYTR_MERCHANT_ID / KEY / SALT) tanımlı değil.');
  return cfg;
}

/** paytr_token: belirtilen alanlar sırayla birleştirilir, sonuna salt eklenir, merchant_key ile HMAC-SHA256, base64. */
export function paytrToken(cfg, f) {
  const text = `${cfg.merchantId}${f.userIp}${f.merchantOid}${f.email}${f.paymentAmount}${f.userBasket}${f.noInstallment}${f.maxInstallment}${f.currency}${f.testMode}`;
  return createHmac('sha256', cfg.merchantKey).update(text + cfg.merchantSalt).digest('base64');
}

/**
 * Ödeme formu için belirteç ister.
 * @param order { oid, email, amountKurus, items:[{name, price, qty}], name, address, phone, ip }
 * @returns iframe adresi
 */
export async function paytrCreate(order, { okUrl, failUrl, testMode = process.env.PAYTR_TEST_MODE === '1' ? 1 : 0 } = {}) {
  const cfg = paytrConfig();
  const basket = Buffer.from(JSON.stringify(order.items.map((i) => [String(i.name).slice(0, 120), Number(i.price).toFixed(2), i.qty]))).toString('base64');
  const f = { userIp: order.ip, merchantOid: order.oid, email: order.email, paymentAmount: order.amountKurus, userBasket: basket, noInstallment: 0, maxInstallment: 0, currency: 'TL', testMode };
  const body = new URLSearchParams({
    merchant_id: cfg.merchantId,
    user_ip: f.userIp,
    merchant_oid: f.merchantOid,
    email: f.email,
    payment_amount: String(f.paymentAmount),
    paytr_token: paytrToken(cfg, f),
    user_basket: basket,
    debug_on: testMode ? '1' : '0',
    no_installment: '0',
    max_installment: '0',
    user_name: String(order.name).slice(0, 60),
    user_address: String(order.address).slice(0, 400),
    user_phone: String(order.phone).slice(0, 20),
    merchant_ok_url: okUrl,
    merchant_fail_url: failUrl,
    timeout_limit: '30',
    currency: 'TL',
    test_mode: String(testMode),
    lang: 'tr',
  });
  const res = await fetch('https://www.paytr.com/odeme/api/get-token', { method: 'POST', body, signal: AbortSignal.timeout(20_000) });
  const json = await res.json().catch(() => null);
  if (!json || json.status !== 'success') throw new Error(`PayTR belirteç alınamadı: ${json?.reason || res.status}`);
  return { iframeUrl: `https://www.paytr.com/odeme/guvenli/${json.token}` };
}

/** Bildirim (callback) imzası: merchant_oid + salt + status + total_amount, merchant_key ile HMAC-SHA256, base64. */
export function paytrCallbackValid(cfg, post) {
  if (!post?.hash || !post.merchant_oid) return false;
  const expected = createHmac('sha256', cfg.merchantKey).update(`${post.merchant_oid}${cfg.merchantSalt}${post.status}${post.total_amount}`).digest('base64');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(post.hash));
  return a.length === b.length && timingSafeEqual(a, b);
}
