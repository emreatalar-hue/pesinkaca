// Sunucu tarafı koruma: sayfalar ve API uçları oturumu ve yönetici kurallarını buradan denetler.
import { cookies, headers } from 'next/headers';
import { many } from './db.js';
import { COOKIES, readSession } from './security.js';
import { getAccount, describeCustomer } from './accounts.js';
import { clientIp, inAllowlist, parseList } from './ip.js';
import { adminMfaRequired } from './admin-rules.js';
export { adminMfaRequired };

export async function requestIp() {
  return clientIp(await headers());
}

/** Yönetici paneli IP kuralları: ortam değişkeni (ADMIN_IP_ALLOWLIST) ve panelden girilen liste. İkisi de boşsa kısıtlama yoktur. */
export async function adminIpRules() {
  const fromEnv = parseList(process.env.ADMIN_IP_ALLOWLIST);
  const fromDb = (await many('SELECT rule FROM admin_ip_allowlist')).map((r) => r.rule);
  return [...fromEnv, ...fromDb];
}

export async function adminIpAllowed(ip) {
  const rules = await adminIpRules();
  if (!rules.length) return true;
  return Boolean(ip) && inAllowlist(ip, rules);
}

/** Giriş yapmış müşteri (ikinci adımı da geçmiş) ya da null. */
export async function currentCustomer() {
  const token = (await cookies()).get(COOKIES.customer)?.value;
  const session = await readSession('customer', token);
  if (!session?.mfa_passed) return null;
  const row = await getAccount('customer', session.subject_id);
  return row ? describeCustomer(row) : null;
}

/**
 * Yönetici oturumu. Dönen değer: { state, admin }
 *  - 'blocked': IP izin listesinde değil
 *  - 'anonymous': oturum yok
 *  - 'enroll': parola doğru ama iki adımlı doğrulama henüz kurulmamış (yalnız ADMIN_IKI_ADIM açıkken; kurulmadan panele girilemez)
 *  - 'verify': parola doğru, kod bekleniyor (yalnız ADMIN_IKI_ADIM açıkken)
 *  - 'ok': tam yetkili
 */
export async function adminState() {
  const ip = await requestIp();
  if (!(await adminIpAllowed(ip))) return { state: 'blocked', ip };
  const token = (await cookies()).get(COOKIES.admin)?.value;
  const session = await readSession('admin', token);
  if (!session) return { state: 'anonymous', ip };
  const admin = await getAccount('admin', session.subject_id);
  if (!admin) return { state: 'anonymous', ip };
  // İki adım kapalıyken parolayı geçmiş oturum yeterlidir (oturum yalnızca doğru parolayla açılır).
  if (!adminMfaRequired()) return { state: 'ok', admin, ip, session };
  if (!session.mfa_passed) return { state: admin.totp_enabled ? 'verify' : 'enroll', admin, ip, session };
  if (!admin.totp_enabled) return { state: 'enroll', admin, ip, session };
  return { state: 'ok', admin, ip, session };
}
