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
/**
 * Cayma hakkının kullanılamadığı durumlar (Mesafeli Sözleşmeler Yönetmeliği m. 15; sitedeki ürünler açısından öne çıkanlar).
 * İade ve cayma sayfası ile ön bilgilendirme formu / mesafeli satış sözleşmesi bu listeyi birlikte kullanır.
 */
export const WITHDRAWAL_EXCEPTIONS = Object.freeze([
  'Alıcının istekleri veya kişisel ihtiyaçları doğrultusunda hazırlanan ürünler (ör. siparişe özel ölçü ya da donanımla üretilen makine ve tesisler).',
  'Tesliminden sonra ambalaj, bant, mühür, paket gibi koruyucu unsurları açılmış olan ve iadesi sağlık ve hijyen açısından uygun olmayan ürünler.',
  'Tesliminden sonra başka ürünlerle karışan ve doğası gereği ayrıştırılması mümkün olmayan ürünler.',
  'Tesliminden sonra koruyucu unsurları (ambalaj, bant, mühür, paket) açılmış bilgisayar sarf malzemeleri (ör. toner, kartuş) ile maddi ortamda sunulan dijital içerik ve yazılımlar.',
]);
