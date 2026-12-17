// Doğrulanmış alıcı yorumları: form doğrulaması, içerik kuralları, görünen ad, puan metinleri ve JSON-LD parçası.
// Saf modül: veritabanına dokunmaz (birim testleri doğrudan kullanır).

export const REVIEW_TITLE_MAX = 80;
export const REVIEW_BODY_MIN = 20;
export const REVIEW_BODY_MAX = 1500;
export const REVIEW_NAME_MAX = 40;
export const REVIEW_REPLY_MAX = 2000;
/** Yorum, ilk yazıldığı tarihten itibaren bu kadar gün düzenlenebilir; düzenlenince yeniden onaya düşer. */
export const REVIEW_EDIT_DAYS = 30;
// Değerlendirme ricası yalnız teslimdeki teşekkür e-postasındadır (lib/customer-mail.js 'teslim-edildi'); ayrı değerlendirme
// e-postası gönderilmez (Emre'nin kararı, 2026-12-17).
/** Ürün sayfasında ilk açılışta ve her "daha fazla"da gösterilen yorum sayısı. */
export const REVIEW_PAGE = 10;
/** JSON-LD'ye yazılan en çok yorum (sayfada ilk görünenlerle aynı sıra: en yeni önce). */
export const REVIEW_LD_MAX = 5;
export const REVIEW_STATUSES = ['bekliyor', 'yayinda', 'reddedildi'];

// Tek satırlık alan: denetim karakterleri, "<" ve ">" atılır, boşluklar sadeleşir (lib/engage-rules.js ile aynı kural).
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
// Çok satırlı alan: satır sonları korunur (en fazla bir boş satır).
const cleanText = (v, max) =>
  String(v ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f<>]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);

// Soru kurallarındaki bağlantı denetimi + e-posta ve telefon numarası.
const LINK_RE = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|xyz|ru|info|top|site|online|shop|tr|io|me|co|biz)\b)/i;
const EMAIL_RE = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i;
const AT_RE = /@[a-z0-9.-]+/i;
/** 10+ rakamlı dizi (boşluk, nokta, tire, parantez ile ayrılmış olabilir) ya da 05xx ile başlayan cep telefonu. */
const PHONE_RE = /(\+?\d[\d\s().-]{8,}\d)/;
const digitsIn = (s) => (s.match(/\d/g) || []).length;
export function hasContact(s) {
  const t = String(s || '');
  if (LINK_RE.test(t) || EMAIL_RE.test(t) || AT_RE.test(t)) return true;
  const m = t.match(new RegExp(PHONE_RE.source, 'g')) || [];
  return m.some((x) => digitsIn(x) >= 10);
}

/** Varsayılan görünen ad: ilk ad + soyadın baş harfi ("Ayşe Nur Kaya" → "Ayşe K."). Ad yoksa "Alıcı". */
export function defaultDisplayName(fullName) {
  const parts = clean(fullName, 120).split(' ').filter(Boolean);
  if (!parts.length) return 'Alıcı';
  if (parts.length === 1) return parts[0].slice(0, REVIEW_NAME_MAX);
  // Soyadın baş harfi: yalnız harfler alınır ("Kaya." / "(Kaya)" / "-" gibi işaretler atılır); harf yoksa yalnız ilk ad.
  const letter = (parts.slice(1).reverse().map((w) => w.match(/\p{L}/u)?.[0]).find(Boolean)) || '';
  const first = parts[0].slice(0, REVIEW_NAME_MAX - 3);
  return letter ? `${first} ${letter.toLocaleUpperCase('tr-TR')}.` : parts[0].slice(0, REVIEW_NAME_MAX);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const validUuid = (s) => typeof s === 'string' && UUID_RE.test(s);

/**
 * Yorum formu. b: { orderNo, k, productId, rating, title, body, name }.
 * Dönüş: { value } ya da { error }. Sipariş/ürün sahipliği burada değil, veritabanında denetlenir (lib/reviews.js).
 */
export function validateReview(b, orderNoRe) {
  const rating = Number(b?.rating);
  const v = {
    orderNo: String(b?.orderNo ?? ''),
    key: typeof b?.k === 'string' ? b.k : '',
    productId: String(b?.productId ?? ''),
    rating,
    title: clean(b?.title, REVIEW_TITLE_MAX + 1),
    body: cleanText(b?.body, REVIEW_BODY_MAX + 1),
    name: clean(b?.name, REVIEW_NAME_MAX + 1),
  };
  if ((orderNoRe && !orderNoRe.test(v.orderNo)) || !validUuid(v.productId) || v.key.length > 64) return { error: 'Geçersiz istek.' };
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { error: 'Puan verin (1–5 yıldız).' };
  if (v.title.length > REVIEW_TITLE_MAX) return { error: `Başlık en fazla ${REVIEW_TITLE_MAX} karakter olabilir.` };
  if (v.body.length < REVIEW_BODY_MIN) return { error: `Yorumunuz en az ${REVIEW_BODY_MIN} karakter olmalı.` };
  if (v.body.length > REVIEW_BODY_MAX) return { error: `Yorumunuz en fazla ${REVIEW_BODY_MAX} karakter olabilir.` };
  if (v.name.length > REVIEW_NAME_MAX) return { error: `Görünen ad en fazla ${REVIEW_NAME_MAX} karakter olabilir.` };
  if (v.name && v.name.length < 2) return { error: 'Görünen ad en az 2 karakter olmalı (boş bırakırsanız adınız ve soyadınızın baş harfi kullanılır).' };
  if (hasContact(v.body) || hasContact(v.title) || hasContact(v.name)) {
    return { error: 'Yoruma web adresi, e-posta adresi ya da telefon numarası yazmayın; bu tür yorumlar yayınlanmaz.' };
  }
  return { value: v };
}

/** Satıcı yanıtı: boş = yanıtı kaldır; en çok 2000 karakter. */
export function cleanReply(v) {
  const a = cleanText(v, REVIEW_REPLY_MAX + 1);
  if (a.length > REVIEW_REPLY_MAX) return { error: `Yanıt en fazla ${REVIEW_REPLY_MAX} karakter olabilir.` };
  return { value: a || null };
}

/** Düzenleme hâlâ açık mı (ilk yazılıştan 30 gün)? */
export function canEditReview(createdAt, now = new Date()) {
  const t = new Date(createdAt).getTime();
  return Number.isFinite(t) && now.getTime() - t <= REVIEW_EDIT_DAYS * 86400000;
}

/** Ortalama puan (bir ondalık): sayfada, kartta ve JSON-LD'de aynı değer kullanılır. */
export function ratingValue(avg) {
  const n = Number(avg);
  if (!(n >= 1 && n <= 5)) return null;
  return Math.round(n * 10) / 10;
}
/** "4,6" (Türkçe ondalık). */
export const ratingText = (avg) => {
  const v = ratingValue(avg);
  return v === null ? '' : v.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
};
/** Ekran okuyucu metni: "5 üzerinden 4,6". */
export const ratingLabel = (avg) => `5 üzerinden ${ratingText(avg)}`;

const isoDate = (d) => {
  const t = new Date(d);
  return Number.isNaN(t.getTime()) ? undefined : t.toISOString().slice(0, 10);
};

/**
 * Product JSON-LD'ye eklenecek aggregateRating + review (en çok 5). Yayında yorum yoksa boş nesne.
 * stats: { count, avg } (products.review_count / review_avg); reviews: sayfada ilk görünen yayındaki yorumlar (en yeni önce).
 * Google kuralı: puan sayfada görünenle aynıdır (ratingValue bir ondalık).
 */
export function reviewJsonLd(stats, reviews = []) {
  const count = Number(stats?.count) || 0;
  const value = ratingValue(stats?.avg);
  if (count < 1 || value === null) return {};
  return {
    aggregateRating: { '@type': 'AggregateRating', ratingValue: value.toFixed(1), bestRating: '5', worstRating: '1', reviewCount: count },
    review: reviews.slice(0, REVIEW_LD_MAX).map((r) => ({
      '@type': 'Review',
      author: { '@type': 'Person', name: r.display_name },
      datePublished: isoDate(r.shown_at || r.created_at),
      ...(r.title ? { name: r.title } : {}),
      reviewBody: r.body,
      reviewRating: { '@type': 'Rating', ratingValue: String(r.rating), bestRating: '5', worstRating: '1' },
    })),
  };
}
