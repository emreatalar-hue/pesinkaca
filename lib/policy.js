// Mağaza politikası sabitleri (saf modül): iade/cayma ve gönderim sayfalarında ortak kullanılır.
// Değerler ön bilgilendirme formu (madde 4–5) ve mesafeli satış sözleşmesi (madde 4–5) metinleriyle aynı olmalıdır;
// biri değişirse sözleşme metinleri de birlikte güncellenir.

/** Cayma hakkı süresi (gün, teslimden itibaren). */
export const WITHDRAWAL_DAYS = 14;
/** Satıcının geri ödeme süresi (gün, cayma bildiriminin ulaşmasından itibaren). */
export const REFUND_DAYS = 14;
/** Alıcının ürünü geri gönderme süresi (gün, cayma bildiriminden itibaren) — Yönetmelik m.13/1 (01.01.2026 itibarıyla 14 gün). */
export const RETURN_SEND_DAYS = 14;
/** Kargoya verilme süresi (Emre'nin kararı, 2026-12-12): ödeme hesaba geçtikten sonra. */
export const SHIP_WITHIN = '1–3 iş günü';
/** Yasal en uzun teslim süresi (gün, siparişten itibaren). */
export const MAX_DELIVERY_DAYS = 30;
