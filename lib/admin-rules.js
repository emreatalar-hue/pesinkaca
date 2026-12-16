// Yönetim paneli girdi kuralları (saf modül; istemci ve sunucu ortak kullanır, testler doğrudan çağırır).

/** "12.500", "12500", "12.500,90" ve "12500.90" yazımlarını kabul eder. Boş: null (kaynak fiyatı). Geçersiz: NaN. */
export function parseTl(input) {
  let s = String(input ?? '').replace(/\s|TL|₺/gi, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (!/^\d+\.\d{1,2}$/.test(s)) s = s.replace(/\./g, '');
  return /^\d+(\.\d{1,2})?$/.test(s) ? Number(s) : NaN;
}

export const MAX_ADMIN_PRICE = 99_999_999;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ürün düzenleme isteği: { id, price: number|null, stock: boolean|null, hidden: boolean }. */
export function validateProductInput(body) {
  const b = body || {};
  if (typeof b.id !== 'string' || !UUID_RE.test(b.id)) return { error: 'Geçersiz istek.' };
  let price = null;
  if (b.price !== null && b.price !== undefined && b.price !== '') {
    const n = typeof b.price === 'number' ? b.price : NaN;
    if (!Number.isFinite(n) || n <= 0 || n > MAX_ADMIN_PRICE || Number(n.toFixed(2)) !== n) return { error: 'Fiyat 0\'dan büyük, en çok iki ondalıklı bir sayı olmalı.' };
    price = n;
  }
  if (!(b.stock === null || b.stock === undefined || typeof b.stock === 'boolean')) return { error: 'Geçersiz stok seçimi.' };
  if (typeof b.hidden !== 'boolean') return { error: 'Geçersiz istek.' };
  return { value: { id: b.id, price, stock: b.stock ?? null, hidden: b.hidden } };
}

/** Yönetici parolası değişikliği isteğinin biçim denetimi (parola gücü ayrıca passwordProblem ile denetlenir). */
export function validatePasswordChange(body, { needCode = true } = {}) {
  const b = body || {};
  const current = typeof b.current === 'string' ? b.current : '';
  const next = typeof b.next === 'string' ? b.next : '';
  const code = typeof b.code === 'string' ? b.code.trim() : '';
  if (!current || !next || (needCode && !code)) return { error: 'Tüm alanları doldurun.' };
  if (current === next) return { error: 'Yeni parola eskisinden farklı olmalı.' };
  return { value: { current, next, code } };
}

/**
 * Yöneticide iki adımlı doğrulama: Emre'nin isteğiyle (2026-12-16) varsayılan olarak kapalı.
 * Yeniden açmak için Easypanel ortamına ADMIN_IKI_ADIM=acik yazın.
 */
export function adminMfaRequired(env = process.env) {
  return /^(acik|açık|1|true|evet)$/i.test(String(env.ADMIN_IKI_ADIM || '').trim());
}
