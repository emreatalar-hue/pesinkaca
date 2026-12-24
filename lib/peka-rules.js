// PEKA istek doğrulamaları (saf modül; veritabanına dokunmaz, testler doğrudan kullanır).
import { normalizePhone } from './shop-rules.js';
import { normalizeEmail, validEmail } from './engage-rules.js';
import { LIMITS } from './peka-config.js';

export const SUPPORT_NOTE_MAX = 1000;
export const SUPPORT_STATUSES = Object.freeze({ yeni: 'Yeni', arandi: 'Arandı', kapandi: 'Kapandı' });
export const validSupportStatus = (s) => typeof s === 'string' && Object.hasOwn(SUPPORT_STATUSES, s);

const oneLine = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const multiLine = (v, max) =>
  String(v ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
const hasLink = (s) => /(https?:\/\/|www\.)/i.test(s);

/** Tarayıcıdaki konuşma belirteci: 43 karakter base64url (32 bayt). */
export const validConvToken = (t) => typeof t === 'string' && /^[A-Za-z0-9_-]{43}$/.test(t);

/** Müşteri mesajı. Dönüş: { value: { text, path } } ya da { error }. */
export function validateMessage(b) {
  const raw = String(b?.text ?? '');
  const text = multiLine(raw, LIMITS.messageChars + 1);
  if (!text) return { error: 'Mesajınızı yazın.' };
  if (text.length > LIMITS.messageChars) return { error: `Mesajınız en fazla ${LIMITS.messageChars} karakter olabilir.` };
  if (b?.cid !== undefined && b?.cid !== null && b?.cid !== '' && !validConvToken(b.cid)) return { error: 'Konuşma bulunamadı. "Yeni konuşma" ile yeniden başlayın.' };
  // Müşterinin bulunduğu sayfa (yalnız site içi yol; sorgu dizesi atılır — erişim anahtarı vb. saklanmasın).
  const p = String(b?.path ?? '').split(/[?#]/)[0];
  const path = /^\/[A-Za-z0-9/_.-]{0,200}$/.test(p) && !p.startsWith('//') ? p : '';
  return { value: { text, cid: b?.cid || null, path } };
}

/**
 * Sohbet içi destek formu: ad zorunlu, telefon ya da e-postadan en az biri, kısa not (isteğe bağlı), KVKK onay kutusu ZORUNLU
 * (kvkk === true; ürün fiyat teklifi formundaki kuralla aynı). Dönüş: { value } ya da { error }.
 */
export function validateSupport(b) {
  const rawPhone = String(b?.phone ?? '').trim();
  const rawEmail = String(b?.email ?? '').trim();
  const v = {
    cid: b?.cid,
    name: oneLine(b?.name, 120),
    phone: rawPhone ? normalizePhone(rawPhone) : '',
    email: normalizeEmail(rawEmail),
    note: multiLine(b?.note, SUPPORT_NOTE_MAX + 1),
  };
  if (v.cid !== undefined && v.cid !== null && v.cid !== '' && !validConvToken(v.cid)) return { error: 'Konuşma bulunamadı. Sayfayı yenileyip tekrar deneyin.' };
  if (!v.cid) v.cid = null;
  if (v.name.length < 3) return { error: 'Adınızı ve soyadınızı yazın.' };
  if (hasLink(v.name)) return { error: 'Ad alanına web adresi yazmayın.' };
  if (!rawPhone && !rawEmail) return { error: 'Size dönüş yapabilmemiz için telefon numaranızı ya da e-posta adresinizi yazın.' };
  if (rawPhone && !v.phone) return { error: 'Geçerli bir telefon numarası yazın (ör. 0532 123 45 67).' };
  if (rawEmail && !validEmail(v.email)) return { error: 'Geçerli bir e-posta adresi yazın.' };
  if (v.note.length > SUPPORT_NOTE_MAX) return { error: `Notunuz en fazla ${SUPPORT_NOTE_MAX} karakter olabilir.` };
  if (b?.kvkk !== true) return { error: 'Devam etmek için KVKK aydınlatma metnini okuyup onay kutusunu işaretleyin.' };
  if (!rawEmail) v.email = '';
  return { value: v };
}
