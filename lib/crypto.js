// Alan düzeyinde şifreleme (AES-256-GCM), arama için kör indeks (HMAC-SHA256) ve rastgele belirteçler.
// Anahtarlar veritabanında tutulmaz; yalnızca ortam değişkenlerinden okunur.
import { createCipheriv, createDecipheriv, createHmac, createHash, randomBytes, timingSafeEqual } from 'node:crypto';

let keyring = null;

// DATA_KEYS="k2:<base64 32 bayt>,k1:<base64 32 bayt>"  İlk anahtar yeni kayıtları şifreler; diğerleri eski kayıtları çözer.
function keys() {
  if (keyring) return keyring;
  const raw = process.env.DATA_KEYS || '';
  const list = raw.split(',').map((s) => s.trim()).filter(Boolean).map((entry) => {
    const i = entry.indexOf(':');
    const id = entry.slice(0, i);
    const key = Buffer.from(entry.slice(i + 1), 'base64');
    if (i < 1 || !/^[a-z0-9]+$/i.test(id) || key.length !== 32) {
      throw new Error('DATA_KEYS biçimi hatalı: "kimlik:base64(32 bayt)" olmalı.');
    }
    return { id, key };
  });
  if (!list.length) throw new Error('DATA_KEYS tanımlı değil.');
  keyring = { active: list[0], byId: new Map(list.map((k) => [k.id, k.key])) };
  return keyring;
}

function indexKey() {
  const key = Buffer.from(process.env.INDEX_KEY || '', 'base64');
  if (key.length !== 32) throw new Error('INDEX_KEY tanımlı değil ya da 32 bayt değil.');
  return key;
}

const b64 = (buf) => buf.toString('base64url');

/**
 * Metni şifreler. `context` (ör. "users.email") şifreli veriye bağlanır:
 * bir sütundaki şifreli değer başka bir sütuna kopyalanırsa çözülemez.
 */
export function encrypt(plaintext, context) {
  if (plaintext === null || plaintext === undefined) return null;
  const { active } = keys();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', active.key, iv, { authTagLength: 16 });
  cipher.setAAD(Buffer.from(String(context)));
  const ct = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  return ['v1', active.id, b64(iv), b64(ct), b64(cipher.getAuthTag())].join('.');
}

export function decrypt(payload, context) {
  if (payload === null || payload === undefined) return null;
  const parts = String(payload).split('.');
  if (parts.length !== 5 || parts[0] !== 'v1') throw new Error('Şifreli veri biçimi tanınmadı.');
  const key = keys().byId.get(parts[1]);
  if (!key) throw new Error(`Şifre çözme anahtarı bulunamadı: ${parts[1]}`);
  const iv = Buffer.from(parts[2], 'base64url');
  const tag = Buffer.from(parts[4], 'base64url');
  if (iv.length !== 12 || tag.length !== 16) throw new Error('Şifreli veri biçimi tanınmadı.');
  const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
  decipher.setAAD(Buffer.from(String(context)));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(Buffer.from(parts[3], 'base64url')), decipher.final()]).toString('utf8');
}

export const encryptJson = (value, context) => encrypt(JSON.stringify(value), context);
export const decryptJson = (payload, context) => (payload ? JSON.parse(decrypt(payload, context)) : null);

/** Şifreli tutulan bir alanı (ör. e-posta) açmadan aramak için tek yönlü, anahtarlı özet. */
export function blindIndex(value, context) {
  return createHmac('sha256', indexKey()).update(`${context}\n${String(value).trim().toLowerCase()}`).digest('hex');
}

export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const sha256 = (value) => createHash('sha256').update(String(value)).digest('hex');

export function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Yalnızca testler için: ortam değişkeni değiştiğinde anahtar önbelleğini sıfırlar. */
export function resetKeysForTests() {
  keyring = null;
}

/**
 * İkili veriyi (ör. havale dekontu) AES-256-GCM ile şifreler. Dönüş: { keyId, data } — data = iv(12) + etiket(16) + şifreli veri.
 * `context` şifreli veriye bağlanır (başka kayda taşınırsa çözülmez). Anahtar kimliği ayrı sütunda saklanır.
 */
export function encryptBuffer(buf, context) {
  const { active } = keys();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', active.key, iv, { authTagLength: 16 });
  cipher.setAAD(Buffer.from(String(context)));
  const ct = Buffer.concat([cipher.update(buf), cipher.final()]);
  return { keyId: active.id, data: Buffer.concat([iv, cipher.getAuthTag(), ct]) };
}

export function decryptBuffer(keyId, data, context) {
  const key = keys().byId.get(String(keyId));
  if (!key) throw new Error(`Şifre çözme anahtarı bulunamadı: ${keyId}`);
  const b = Buffer.from(data);
  if (b.length < 28) throw new Error('Şifreli veri biçimi tanınmadı.');
  const decipher = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12), { authTagLength: 16 });
  decipher.setAAD(Buffer.from(String(context)));
  decipher.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([decipher.update(b.subarray(28)), decipher.final()]);
}
