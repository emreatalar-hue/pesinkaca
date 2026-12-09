// İki adımlı doğrulama: TOTP (RFC 6238, SHA-1, 6 hane, 30 sn) ve tek kullanımlık yedek kodlar.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text) {
  const clean = String(text).toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out = [];
  for (const ch of clean) {
    value = (value << 5) | ALPHABET.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export const generateSecret = () => base32Encode(randomBytes(20));

export function hotp(secret, counter) {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac('sha1', base32Decode(secret)).update(buf).digest();
  const offset = mac[mac.length - 1] & 15;
  const code = (mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(code).padStart(6, '0');
}

export const currentStep = (now = Date.now()) => Math.floor(now / 30_000);

/**
 * Kodu doğrular. Saat kayması için bir önceki ve bir sonraki adım da kabul edilir.
 * Aynı kodun ikinci kez kullanılmasını önlemek için `lastStep` (son kabul edilen adım) verilir;
 * başarılıysa yeni adım numarası, değilse null döner. Çağıran taraf dönen adımı kaydetmelidir.
 */
export function verifyTotp(secret, code, { lastStep = 0, now = Date.now(), window = 1 } = {}) {
  const input = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(input)) return null;
  const step = currentStep(now);
  let matched = null;
  for (let delta = -window; delta <= window; delta++) {
    const candidate = step + delta;
    const ok = timingSafeEqual(Buffer.from(hotp(secret, candidate)), Buffer.from(input));
    if (ok && candidate > Number(lastStep)) matched = candidate;
  }
  return matched;
}

export function otpauthUri(secret, account, issuer = 'pesinkaca.com') {
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

/** 10 adet yedek kod; "ABCDE-FGHJK" biçiminde. Veritabanına yalnızca özetleri yazılır. */
export function generateBackupCodes(count = 10) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: count }, () => {
    const bytes = randomBytes(10);
    const raw = Array.from(bytes, (b) => chars[b % chars.length]).join('');
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
}

export const normalizeBackupCode = (code) => String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
