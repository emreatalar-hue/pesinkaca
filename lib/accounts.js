// Müşteri ve yönetici hesapları için ortak giriş ve iki adımlı doğrulama mantığı.
import { query, one, tx } from './db.js';
import { encrypt, decrypt, blindIndex, sha256 } from './crypto.js';
import { hashPassword, verifyPassword, fakeVerify, needsRehash } from './password.js';
import { generateSecret, verifyTotp, otpauthUri, generateBackupCodes, normalizeBackupCode } from './totp.js';

const TABLE = { customer: 'users', admin: 'admins' };
const MAX_FAILS = 5;
const LOCK_MINUTES = 15;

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
 * Parola denetimi. Hesap yoksa, kilitliyse ya da parola yanlışsa aynı sonucu (null) döner;
 * dışarıya hangisi olduğu söylenmez. 5 hatalı denemede hesap 15 dakika kilitlenir.
 */
export async function checkPassword(kind, login, password) {
  const row = await findAccount(kind, login);
  if (!row) {
    await fakeVerify(password);
    return null;
  }
  if (row.locked_until && new Date(row.locked_until) > new Date()) {
    await fakeVerify(password);
    return null;
  }
  if (!(await verifyPassword(password, row.password_hash))) {
    await registerFailure(kind, row.id);
    return null;
  }
  // İkinci adım istenecekse sayaç burada sıfırlanmaz; kod doğrulanınca sıfırlanır (bkz. clearFailures).
  if (!(kind === 'admin' || row.totp_enabled)) await clearFailures(kind, row.id);
  if (needsRehash(row.password_hash)) {
    await query(`UPDATE ${TABLE[kind]} SET password_hash = $2 WHERE id = $1`, [row.id, await hashPassword(password)]);
  }
  return row;
}

// Kilit süresi dolduktan sonraki ilk hata sayacı 1'den başlatır; aksi halde tek hata hesabı yeniden kilitlerdi.
export function registerFailure(kind, id) {
  return query(
    `UPDATE ${TABLE[kind]}
        SET failed_logins = CASE WHEN locked_until IS NOT NULL AND locked_until <= now() THEN 1 ELSE failed_logins + 1 END,
            locked_until = CASE WHEN (CASE WHEN locked_until IS NOT NULL AND locked_until <= now() THEN 1 ELSE failed_logins + 1 END) >= $2
                                THEN now() + make_interval(mins => $3) ELSE NULL END
      WHERE id = $1`,
    [id, MAX_FAILS, LOCK_MINUTES]
  );
}

export const clearFailures = (kind, id) => query(`UPDATE ${TABLE[kind]} SET failed_logins = 0, locked_until = NULL WHERE id = $1`, [id]);
export const isLocked = (row) => Boolean(row?.locked_until && new Date(row.locked_until) > new Date());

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
