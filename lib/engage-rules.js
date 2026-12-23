// Ürün soruları, stok/fiyat bildirimi, kurumsal teklif ve kupon kuralları (veritabanına dokunmaz; birim testleri bunu doğrular).
import { normalizePhone } from './shop-rules.js';
import { priceText } from './format.js';

export const QUESTION_MIN = 10;
export const QUESTION_MAX = 500;
export const NAME_MAX = 40;
export const ANSWER_MAX = 2000;
export const ALERT_DAYS = 180;
export const PRICE_DROP_PCT = 1;
export const COUPON_MAX_PCT = 50;

// Tek satırlık alan: denetim karakterleri, "<" ve ">" atılır, boşluklar sadeleşir.
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
// Çok satırlı alan: satır sonları korunur (en fazla bir boş satır), diğer denetim karakterleri atılır.
const cleanText = (v, max) =>
  String(v ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f<>]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
const hasLink = (s) => /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|xyz|ru|info|top|site|online|shop)\b)/i.test(s);

export const normalizeEmail = (v) => String(v ?? '').trim().toLowerCase();
export const validEmail = (e) => typeof e === 'string' && e.length <= 254 && /^[^\s@<>,;:"()[\]\\]{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,24}$/i.test(e);

/** Ürün adresi (slug) biçimi: ürün sayfasındaki denetimle aynı. */
export const validSlug = (s) => typeof s === 'string' && /^[a-z0-9-]{1,160}$/.test(s);

/** Ürün sorusu formu. Dönüş: { value } ya da { error } */
export function validateQuestion(b) {
  const v = {
    name: clean(b.name, NAME_MAX),
    email: normalizeEmail(b.email),
    question: cleanText(b.question, QUESTION_MAX + 1),
    slug: String(b.slug ?? ''),
  };
  if (!validSlug(v.slug)) return { error: 'Ürün bulunamadı.' };
  if (!validEmail(v.email)) return { error: 'Geçerli bir e-posta adresi yazın. Cevaplandığında size haber vermek için kullanılır.' };
  if (v.question.length < QUESTION_MIN) return { error: `Sorunuz en az ${QUESTION_MIN} karakter olmalı.` };
  if (v.question.length > QUESTION_MAX) return { error: `Sorunuz en fazla ${QUESTION_MAX} karakter olabilir.` };
  if (hasLink(v.question) || hasLink(v.name)) return { error: 'Soruya ya da ada web adresi veya e-posta adresi yazmayın; cevap e-posta ile size ayrıca bildirilir.' };
  return { value: v };
}

/** Yönetici cevabı: 2–2000 karakter. */
export function cleanAnswer(v) {
  const a = cleanText(v, ANSWER_MAX + 1);
  if (a.length < 2) return { error: 'Cevap yazın.' };
  if (a.length > ANSWER_MAX) return { error: `Cevap en fazla ${ANSWER_MAX} karakter olabilir.` };
  return { value: a };
}

/** Stok / fiyat bildirimi formu. Bildirim türü (stok|fiyat) istemciden alınmaz; ürünün stok durumundan belirlenir. */
export function validateAlert(b) {
  const v = { email: normalizeEmail(b.email), slug: String(b.slug ?? '') };
  if (!validSlug(v.slug)) return { error: 'Ürün bulunamadı.' };
  if (!validEmail(v.email)) return { error: 'Geçerli bir e-posta adresi yazın.' };
  return { value: v };
}

export const alertKindFor = (inStock) => (inStock ? 'fiyat' : 'stok');

/** Fiyat bildirimi: güncel fiyat, kayıttaki fiyattan en az %1 düşükse true (kuruş hassasiyetiyle). */
export function priceDropped(current, atSignup, pct = PRICE_DROP_PCT) {
  const now = Math.round(Number(current) * 100);
  const then = Math.round(Number(atSignup) * 100);
  if (!(now > 0) || !(then > 0)) return false;
  return now * 100 <= then * (100 - pct);
}

/** Bildirim iptal belirteci (base64url, 32 bayt → 43 karakter). */
export const validToken = (t) => typeof t === 'string' && /^[A-Za-z0-9_-]{32,64}$/.test(t);

/** Kurumsal teklif formu. */
export function validateQuoteRequest(b) {
  const qty = Math.floor(Number(b.quantity));
  const v = {
    company: clean(b.company, 160),
    name: clean(b.name, 120),
    phone: normalizePhone(b.phone),
    email: normalizeEmail(b.email),
    quantity: qty,
    note: cleanText(b.note, 1000),
    slug: b.slug ? String(b.slug) : '',
  };
  if (v.slug && !validSlug(v.slug)) v.slug = '';
  if (v.company.length < 2) return { error: 'Firma adını yazın.' };
  if (v.name.length < 3) return { error: 'Yetkili kişinin adını ve soyadını yazın.' };
  if (!v.phone) return { error: 'Geçerli bir telefon numarası yazın (ör. 0532 123 45 67).' };
  if (!validEmail(v.email)) return { error: 'Geçerli bir e-posta adresi yazın.' };
  if (!Number.isSafeInteger(qty) || qty < 1 || qty > 100000) return { error: 'Adet 1 ile 100.000 arasında olmalı.' };
  return { value: v };
}

/**
 * Ürün fiyat teklifi formu (fiyatı gösterilmeyen ürünler, lib/quote-only.js). Ad zorunlu; telefon ya da e-postadan en az biri; mesaj
 * isteğe bağlı (en çok 1000); KVKK aydınlatma metni onay kutusu zorunlu (yalnız bu form). Dönüş: { value } ya da { error }.
 */
export const QUOTE_MSG_MAX = 1000;
export function validateProductQuote(b) {
  const rawPhone = String(b.phone ?? '').trim();
  const rawEmail = String(b.email ?? '').trim();
  const v = {
    name: clean(b.name, 120),
    phone: rawPhone ? normalizePhone(rawPhone) : '',
    email: normalizeEmail(rawEmail),
    message: cleanText(b.message, QUOTE_MSG_MAX + 1),
    slug: String(b.slug ?? ''),
  };
  if (!validSlug(v.slug)) return { error: 'Ürün bulunamadı.' };
  if (v.name.length < 3) return { error: 'Adınızı ve soyadınızı yazın.' };
  if (hasLink(v.name)) return { error: 'Ad alanına web adresi yazmayın.' };
  if (!rawPhone && !rawEmail) return { error: 'Size ulaşabilmemiz için telefon numaranızı ya da e-posta adresinizi yazın.' };
  if (rawPhone && !v.phone) return { error: 'Geçerli bir telefon numarası yazın (ör. 0532 123 45 67).' };
  if (rawEmail && !validEmail(v.email)) return { error: 'Geçerli bir e-posta adresi yazın.' };
  if (v.message.length > QUOTE_MSG_MAX) return { error: `Mesajınız en fazla ${QUOTE_MSG_MAX} karakter olabilir.` };
  // KVKK onay kutusu (yalnız bu form; Emre'nin kararı, 2026-12-23): işaretlenmeden talep alınmaz, onay zamanı talepte saklanır.
  if (b.kvkk !== true) return { error: 'Devam etmek için KVKK aydınlatma metnini okuyup onay kutusunu işaretleyin.' };
  if (!rawEmail) v.email = '';
  return { value: v };
}

/** Yönetici: teklif talebi durumları (eski 'islendi' = kapandı). */
export const QUOTE_STATUSES = Object.freeze({ yeni: 'Yeni', arandi: 'Arandı', kapandi: 'Kapandı' });
export const validQuoteStatus = (s) => typeof s === 'string' && Object.hasOwn(QUOTE_STATUSES, s);

// ---------------------------------------------------------------- Kuponlar

const TR_MAP = { ı: 'I', i: 'I', İ: 'I', ş: 'S', Ş: 'S', ğ: 'G', Ğ: 'G', ü: 'U', Ü: 'U', ö: 'O', Ö: 'O', ç: 'C', Ç: 'C' };
/** Kupon kodu: büyük harf, yalnızca A-Z, 0-9 ve "-" (3–30 karakter). Türkçe harfler karşılığına çevrilir. Geçersizse null. */
export function normalizeCouponCode(v) {
  const s = String(v ?? '').trim().replace(/[ıiİşŞğĞüÜöÖçÇ]/g, (c) => TR_MAP[c]).toUpperCase().replace(/\s+/g, '');
  return /^[A-Z0-9-]{3,30}$/.test(s) ? s : null;
}

/**
 * Kupon indirimi. `c`: veritabanı satırı (kind, value, min_total, starts_at, ends_at, max_uses, used_count, active).
 * Dönüş: { subtotal, discount, total } (TL, kuruşa yuvarlı) ya da { error }.
 * Yüzde indirim en fazla %50'dir; indirim ara toplamı aşamaz.
 */
export function couponDiscount(c, subtotal, now = new Date()) {
  if (!c || !c.active) return { error: 'Kupon kodu geçersiz.' };
  if (c.starts_at && now < new Date(c.starts_at)) return { error: 'Bu kupon henüz kullanıma açılmadı.' };
  if (c.ends_at && now >= new Date(c.ends_at)) return { error: 'Bu kuponun süresi doldu.' };
  if (c.max_uses !== null && c.max_uses !== undefined && Number(c.used_count) >= Number(c.max_uses)) return { error: 'Bu kuponun kullanım hakkı doldu.' };
  const sub = Math.round(Number(subtotal) * 100);
  if (!(sub > 0)) return { error: 'Kupon kodu geçersiz.' };
  const min = Math.round(Number(c.min_total || 0) * 100);
  if (sub < min) return { error: `Bu kupon ${priceText(min / 100)} ve üzeri siparişlerde geçerlidir.` };
  const value = Number(c.value);
  if (!(value > 0)) return { error: 'Kupon kodu geçersiz.' };
  let d;
  if (c.kind === 'yuzde') d = Math.round((sub * Math.min(COUPON_MAX_PCT, value)) / 100);
  else if (c.kind === 'tutar') d = Math.round(value * 100);
  else return { error: 'Kupon kodu geçersiz.' };
  d = Math.max(0, Math.min(d, sub));
  return { subtotal: sub / 100, discount: d / 100, total: (sub - d) / 100 };
}

/** "2026-12-31T23:59" (tarayıcının datetime-local alanı) İstanbul saati kabul edilir (Türkiye'de yaz saati yok: +03:00). */
export function parseIstanbulLocal(s) {
  if (s === undefined || s === null || s === '') return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(s))) return undefined;
  const d = new Date(`${s}:00+03:00`);
  return Number.isFinite(d.getTime()) ? d : undefined;
}

/** Yönetici kupon formu. */
export function validateCouponInput(b) {
  const code = normalizeCouponCode(b.code);
  const kind = b.kind === 'tutar' ? 'tutar' : b.kind === 'yuzde' ? 'yuzde' : null;
  const num = (x) => (x === '' || x === null || x === undefined ? null : Number(String(x).replace(',', '.')));
  const value = num(b.value);
  const minTotal = num(b.minTotal) ?? 0;
  const maxUses = num(b.maxUses);
  const startsAt = parseIstanbulLocal(b.startsAt);
  const endsAt = parseIstanbulLocal(b.endsAt);
  if (!code) return { error: 'Kupon kodu 3–30 karakter olmalı; yalnızca harf, rakam ve "-" kullanın.' };
  if (!kind) return { error: 'İndirim türünü seçin.' };
  if (kind === 'yuzde' && !(Number.isFinite(value) && value >= 1 && value <= COUPON_MAX_PCT)) return { error: `Yüzde indirim 1 ile ${COUPON_MAX_PCT} arasında olmalı.` };
  if (kind === 'tutar' && !(Number.isFinite(value) && value >= 1 && value <= 1_000_000)) return { error: 'İndirim tutarı 1 ile 1.000.000 TL arasında olmalı.' };
  if (!(Number.isFinite(minTotal) && minTotal >= 0 && minTotal <= 10_000_000)) return { error: 'En az sepet tutarı geçersiz.' };
  if (maxUses !== null && !(Number.isSafeInteger(maxUses) && maxUses >= 1 && maxUses <= 1_000_000)) return { error: 'Kullanım sınırı 1 ile 1.000.000 arasında bir tam sayı olmalı (sınırsız için boş bırakın).' };
  if (startsAt === undefined || endsAt === undefined) return { error: 'Tarih biçimi geçersiz.' };
  if (startsAt && endsAt && endsAt <= startsAt) return { error: 'Bitiş tarihi başlangıçtan sonra olmalı.' };
  return { value: { code, kind, value: Math.round(value * 100) / 100, minTotal: Math.round(minTotal * 100) / 100, maxUses, startsAt, endsAt } };
}

/**
 * İndirimi satırlara KDV dahil tutarları oranında dağıtır (kuruş, en büyük kalan yöntemi).
 * Dönüş: her satır için kuruş cinsinden indirim; toplamı tam olarak indirime eşittir.
 */
export function splitDiscount(lineTotalsKurus, discountKurus) {
  const sum = lineTotalsKurus.reduce((s, x) => s + x, 0);
  const d = Math.max(0, Math.min(Math.round(discountKurus), sum));
  if (!sum || !d) return lineTotalsKurus.map(() => 0);
  const raw = lineTotalsKurus.map((x) => (x * d) / sum);
  const out = raw.map(Math.floor);
  let rest = d - out.reduce((s, x) => s + x, 0);
  const order = raw.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) {
    if (!rest) break;
    if (out[i] < lineTotalsKurus[i]) {
      out[i]++;
      rest--;
    }
  }
  return out;
}
