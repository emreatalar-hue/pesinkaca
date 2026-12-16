// Müşteri ve yönetici hesapları için ortak giriş ve iki adımlı doğrulama mantığı.
import { query, one, tx } from './db.js';
import { encrypt, decrypt, blindIndex, sha256 } from './crypto.js';
import { hashPassword, verifyPassword, fakeVerify, needsRehash } from './password.js';
import { adminMfaRequired } from './admin-rules.js';
import { generateSecret, verifyTotp, otpauthUri, generateBackupCodes, normalizeBackupCode } from './totp.js';
import { IP_RULE, accountRule, lockKey, accountLockKey } from './login-lock.js';

const TABLE = { customer: 'users', admin: 'admins' };

export const normalizeEmail = (email) => String(email || '').trim().toLowerCase();
export const validEmail = (email) => /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(email) && email.length <= 254;

export async function createCustomer({ email, password, name }) {
  const e = normalizeEmail(email);
  const row = await one(
    `INSERT INTO users (email_enc, email_bidx, name_enc, password_hash) VALUES ($1, $2, $3, $4)
     ON CONFLICT (email_bidx) DO NOTHING RETURNING id`,
    [encrypt(e, 'users.email'), blindIndex(e, 'users.email'), encrypt(String(name || '').slice(0, 120), 'users.name'), await hashPassword(password)]
  );
  return row?.id ?? null; // null: bu e-posta zaten kayıtlı
}

export async function createAdmin({ username, password }) {
  const row = await one('INSERT INTO admins (username, password_hash) VALUES ($1, $2) ON CONFLICT (username) DO NOTHING RETURNING id', [String(username).trim().toLowerCase(), await hashPassword(password)]);
  return row?.id ?? null;
}

export function findAccount(kind, login) {
  return kind === 'admin'
    ? one('SELECT * FROM admins WHERE username = $1', [String(login || '').trim().toLowerCase()])
    : one('SELECT * FROM users WHERE email_bidx = $1', [blindIndex(normalizeEmail(login), 'users.email')]);
}

export const getAccount = (kind, id) => one(`SELECT * FROM ${TABLE[kind]} WHERE id = $1`, [id]);

export function describeCustomer(row) {
  return { id: row.id, email: decrypt(row.email_enc, 'users.email'), name: row.name_enc ? decrypt(row.name_enc, 'users.name') : '', totpEnabled: row.totp_enabled };
}

/**
 * Giriş kilidi deposu (veritabanı): anahtar hesap + istemci adresi ya da hesap geneli (bkz. lib/login-lock.js).
 * rule.window dakikalık pencerede rule.max hatada rule.lock dakika kilit; pencere ilk hatayla başlar.
 */
export const dbLockStore = {
  async isLocked(key) {
    return Boolean((await one('SELECT locked_until > now() AS locked FROM login_locks WHERE key = $1', [key]))?.locked);
  },
  async registerFailure(key, rule = IP_RULE) {
    const restart = 'login_locks.window_start < now() - make_interval(mins => $3) OR (login_locks.locked_until IS NOT NULL AND login_locks.locked_until <= now())';
    await query(
      `INSERT INTO login_locks (key, fails, locked_until, window_start, updated_at)
       VALUES ($1, 1, CASE WHEN 1 >= $2 THEN now() + make_interval(mins => $4) END, now(), now())
       ON CONFLICT (key) DO UPDATE SET
         fails = CASE WHEN ${restart} THEN 1 ELSE login_locks.fails + 1 END,
         locked_until = CASE WHEN (CASE WHEN ${restart} THEN 1 ELSE login_locks.fails + 1 END) >= $2 THEN now() + make_interval(mins => $4) END,
         window_start = CASE WHEN ${restart} THEN now() ELSE login_locks.window_start END,
         updated_at = now()`,
      [key, rule.max, rule.window, rule.lock]
    );
    if (Math.random() < 0.01) query("DELETE FROM login_locks WHERE updated_at < now() - interval '1 day'").catch(() => {});
  },
  async clear(key) {
    await query('DELETE FROM login_locks WHERE key = $1', [key]);
  },
};

/**
 * Parola denetimi. Hesap yoksa, kilitliyse ya da parola yanlışsa aynı sonucu (null) döner; dışarıya hangisi olduğu söylenmez.
 * - Hesap + adres: aynı adresten 5 hatalı denemede hesap o adres için 15 dakika kilitlenir; başka adresler etkilenmez.
 * - Hesap geneli (adresten bağımsız, dağıtık denemeye karşı): müşteride 1 saatte toplam 30, yöneticide 15 dakikada
 *   toplam 10 hatada hesap 15 dakika kilitlenir (bkz. lib/login-lock.js ACCOUNT_RULE / ADMIN_ACCOUNT_RULE).
 *   Kilitliyken doğru parola da kabul edilmez; yanıt yine aynıdır (hesabın varlığı sızmaz).
 * deps: testler için (hesap arama ve kilit deposu).
 */
export async function checkPassword(kind, login, password, ip = null, { find = findAccount, locks = dbLockStore } = {}) {
  const row = await find(kind, login);
  if (!row) {
    await fakeVerify(password);
    return null;
  }
  const key = lockKey(kind, row.id, ip);
  const accountKey = accountLockKey(kind, row.id);
  if ((await locks.isLocked(key)) || (await locks.isLocked(accountKey))) {
    await fakeVerify(password);
    return null;
  }
  if (!(await verifyPassword(password, row.password_hash))) {
    await locks.registerFailure(key, IP_RULE);
    await locks.registerFailure(accountKey, accountRule(kind));
    return null;
  }
  // İkinci adım istenecekse sayaç burada sıfırlanmaz; kod doğrulanınca sıfırlanır (bkz. clearFailures).
  // Hesap geneli sayaç başarılı girişte sıfırlanmaz: süren bir dağıtık denemeye yeni hak açılmasın (süresi dolunca kendiliğinden düşer).
  const secondStep = kind === 'admin' ? adminMfaRequired() : Boolean(row.totp_enabled);
  if (!secondStep) await locks.clear(key);
  if (needsRehash(row.password_hash)) {
    await query(`UPDATE ${TABLE[kind]} SET password_hash = $2 WHERE id = $1`, [row.id, await hashPassword(password)]);
  }
  return row;
}

/** Hatalı deneme (parola ya da ikinci adım): hesap + adres sayacını artırır. */
export const registerFailure = (kind, id, ip, locks = dbLockStore) => locks.registerFailure(lockKey(kind, id, ip), IP_RULE);
export const clearFailures = (kind, id, ip, locks = dbLockStore) => locks.clear(lockKey(kind, id, ip));
/** Hesap bu adres için ya da hesap genelinde kilitli mi? */
export const isLocked = async (kind, id, ip, locks = dbLockStore) => (await locks.isLocked(lockKey(kind, id, ip))) || (await locks.isLocked(accountLockKey(kind, id)));

/** Doğrulama uygulaması kurulumunu başlatır; gizli anahtar kod doğrulanana kadar "beklemede" tutulur. */
export async function startTotpSetup(kind, id, accountLabel) {
  const secret = generateSecret();
  await query(`UPDATE ${TABLE[kind]} SET totp_pending_enc = $2 WHERE id = $1`, [id, encrypt(secret, `${TABLE[kind]}.totp`)]);
  return { secret, uri: otpauthUri(secret, accountLabel) };
}

/** Kurulumu tamamlar ve yedek kodları (yalnızca bir kez gösterilmek üzere) döner. Kod yanlışsa null. */
export async function enableTotp(kind, id, code) {
  const row = await getAccount(kind, id);
  if (!row?.totp_pending_enc) return null;
  const secret = decrypt(row.totp_pending_enc, `${TABLE[kind]}.totp`);
  const step = verifyTotp(secret, code);
  if (step === null) return null;
  const codes = generateBackupCodes();
  await tx(async (c) => {
    await c.query(`UPDATE ${TABLE[kind]} SET totp_enabled = true, totp_secret_enc = $2, totp_pending_enc = NULL, totp_last_step = $3 WHERE id = $1`, [id, encrypt(secret, `${TABLE[kind]}.totp`), step]);
    await c.query('DELETE FROM backup_codes WHERE kind = $1 AND subject_id = $2', [kind, id]);
    for (const bc of codes) {
      await c.query('INSERT INTO backup_codes (kind, subject_id, code_hash) VALUES ($1, $2, $3)', [kind, id, sha256(normalizeBackupCode(bc))]);
    }
  });
  return codes;
}

/** İkinci adım: 6 haneli kod ya da tek kullanımlık yedek kod. */
export async function verifySecondFactor(kind, row, code) {
  if (!row.totp_enabled || !row.totp_secret_enc) return false;
  const input = String(code || '').trim();
  if (/^\d{6}$/.test(input.replace(/\s/g, ''))) {
    const step = verifyTotp(decrypt(row.totp_secret_enc, `${TABLE[kind]}.totp`), input, { lastStep: row.totp_last_step });
    if (step === null) return false;
    // Koşul, aynı kodla eşzamanlı iki isteğin ikisinin de kabul edilmesini önler.
    const updated = await query(`UPDATE ${TABLE[kind]} SET totp_last_step = $2 WHERE id = $1 AND totp_last_step < $2`, [row.id, step]);
    return updated.rowCount === 1;
  }
  const normalized = normalizeBackupCode(input);
  if (normalized.length !== 10) return false;
  const used = await query('UPDATE backup_codes SET used_at = now() WHERE kind = $1 AND subject_id = $2 AND code_hash = $3 AND used_at IS NULL', [kind, row.id, sha256(normalized)]);
  return used.rowCount === 1;
}

export async function disableTotp(kind, id) {
  await tx(async (c) => {
    await c.query(`UPDATE ${TABLE[kind]} SET totp_enabled = false, totp_secret_enc = NULL, totp_pending_enc = NULL, totp_last_step = 0 WHERE id = $1`, [id]);
    await c.query('DELETE FROM backup_codes WHERE kind = $1 AND subject_id = $2', [kind, id]);
  });
}
