// Giriş kilidi: hatalı denemeler hesap + istemci adresi (IPv4 adresi, IPv6 /64 ağı) başına sayılır.
// Böylece başka bir adresten yapılan denemeler hesabın sahibini kilitleyemez; aynı adresten kaba kuvvet ise kilitlenir.
// (Adres başına genel hız sınırı ayrıca lib/authflow.js'de uygulanır.) Bu dosya veritabanına bağlanmaz.
import { parseIp } from './ip.js';

export const MAX_FAILS = 5;
export const LOCK_MINUTES = 15;
// Kurallar: max hatalı deneme, window dakika içinde (pencere ilk hatayla başlar), lock dakika kilit.
export const IP_RULE = { max: MAX_FAILS, window: LOCK_MINUTES, lock: LOCK_MINUTES }; // hesap + adres
// Hesap geneli eşik (farklı adreslerden dağıtık denemeye karşı; pencere ilk hatayla başlar):
// - Müşteri: 1 saatte toplam 30 hata → hesap 15 dk geçici kilit.
// - Yönetici: 15 dakikada toplam 10 hata → hesap 15 dk geçici kilit. Yöneticide iki adımlı doğrulama varsayılan olarak
//   kapalı olduğundan (ADMIN_IKI_ADIM) eşik daha düşüktür; kilitliyken doğru parola da kabul edilmez.
//   Konsoldan parola yenilemek (scripts/admin-password.mjs) kilitleri temizler.
export const ACCOUNT_RULE = { max: 30, window: 60, lock: 15 };
export const ADMIN_ACCOUNT_RULE = { max: 10, window: 15, lock: 15 };
export const accountRule = (kind) => (kind === 'admin' ? ADMIN_ACCOUNT_RULE : ACCOUNT_RULE);

/** Kilit kapsamı: IPv4 için adresin kendisi, IPv6 için ilk 64 bit (aynı bağlantının adresleri); okunamazsa 'bilinmiyor'. */
export function ipScope(ip) {
  const parsed = parseIp(ip);
  if (!parsed) return 'bilinmiyor';
  if (parsed.family === 4) {
    const v = Number(parsed.value);
    return [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255].join('.');
  }
  const net = (parsed.value >> 64n).toString(16).padStart(16, '0');
  return `${net.match(/.{4}/g).join(':')}::/64`;
}

export const lockKey = (kind, accountId, ip) => `${kind}:${accountId}:${ipScope(ip)}`;
export const accountLockKey = (kind, accountId) => `${kind}:${accountId}:hesap`;

/**
 * Bellekte kilit deposu (testler için; üretimde lib/accounts.js veritabanı deposunu kullanır).
 * Arayüz: isLocked(key), registerFailure(key, rule), clear(key) — hepsi Promise döner.
 */
export function memoryLockStore({ now = Date.now } = {}) {
  const map = new Map(); // key → { fails, lockedUntil, windowStart }
  return {
    async isLocked(key) {
      const r = map.get(key);
      return Boolean(r?.lockedUntil && r.lockedUntil > now());
    },
    async registerFailure(key, rule = IP_RULE) {
      const r = map.get(key);
      const t = now();
      // Pencere dolmuşsa ya da kilit bitmişse sayaç 1'den başlar (veritabanı deposuyla aynı kural).
      const restart = !r || r.windowStart < t - rule.window * 60_000 || (r.lockedUntil && r.lockedUntil <= t);
      const fails = restart ? 1 : r.fails + 1;
      map.set(key, { fails, lockedUntil: fails >= rule.max ? t + rule.lock * 60_000 : null, windowStart: restart ? t : r.windowStart });
    },
    async clear(key) {
      map.delete(key);
    },
  };
}
