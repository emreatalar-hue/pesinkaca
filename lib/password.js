// Parolalar scrypt ile özetlenir; düz ya da geri çözülebilir biçimde hiçbir yerde tutulmaz.
import { scrypt, randomBytes, timingSafeEqual } from 'node:crypto';

const PARAMS = { N: 32768, r: 8, p: 1, keylen: 32 };

function derive(password, salt, { N, r, p, keylen }) {
  return new Promise((resolve, reject) => {
    scrypt(String(password).normalize('NFKC'), salt, keylen, { N, r, p, maxmem: 256 * N * r }, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await derive(password, salt, PARAMS);
  return ['scrypt', PARAMS.N, PARAMS.r, PARAMS.p, salt.toString('base64url'), key.toString('base64url')].join('$');
}

export async function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const expected = Buffer.from(parts[5], 'base64url');
  const key = await derive(password, Buffer.from(parts[4], 'base64url'), { N: +parts[1], r: +parts[2], p: +parts[3], keylen: expected.length });
  return key.length === expected.length && timingSafeEqual(key, expected);
}

export function needsRehash(stored) {
  const parts = String(stored || '').split('$');
  return parts[0] !== 'scrypt' || +parts[1] < PARAMS.N;
}

// Kullanıcı bulunamadığında da aynı süre harcansın diye (hesap var/yok ayrımı zamanlamadan anlaşılmasın).
let dummy;
export async function fakeVerify(password) {
  dummy ||= await hashPassword(randomBytes(12).toString('hex'));
  await verifyPassword(password, dummy);
  return false;
}

const COMMON = new Set(['1234567890', 'password123', 'qwertyuiop', '12345678910', 'sifre12345', 'parola1234', 'qwerty12345', '0123456789']);

/** Parola kuralı: uzunluk esas alınır. Sorun varsa Türkçe hata metni, yoksa null döner. */
export function passwordProblem(password, { min = 10 } = {}) {
  const p = String(password || '');
  if (p.length < min) return `Parola en az ${min} karakter olmalı.`;
  if (p.length > 200) return 'Parola en fazla 200 karakter olabilir.';
  if (COMMON.has(p.toLowerCase()) || /^(.)\1+$/.test(p)) return 'Bu parola çok yaygın; başka bir parola seçin.';
  return null;
}
