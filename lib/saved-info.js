// Üyenin kayıtlı teslimat adresleri (en çok 5, biri varsayılan) ve fatura bilgisi.
// Alanlar tek bir şifreli JSON olarak saklanır (DATA_KEYS, AES-256-GCM); şifreleme bağlamı kullanıcı kimliğine bağlıdır:
// bir satır başka kullanıcıya kopyalanırsa çözülemez. Doğrulama ödeme formuyla aynıdır (lib/shop-rules.js).
// Her sorgu oturumdaki kullanıcının kimliğiyle sınırlıdır; tüm SQL parametrelidir.
import { many, one, query, tx } from './db.js';
import { encryptJson, decryptJson } from './crypto.js';
import { validateSavedAddress, validateSavedInvoice } from './shop-rules.js';

export const ADDRESS_MAX = 5;
export const ADDRESS_FULL_TEXT = `En çok ${ADDRESS_MAX} adres kaydedebilirsiniz. Yeni adres eklemek için birini silin.`;
const addrCtx = (userId) => `customer_addresses.data:${userId}`;
const invCtx = (userId) => `customer_invoices.data:${userId}`;

const safeOpen = (payload, ctx) => {
  try {
    return decryptJson(payload, ctx);
  } catch {
    return null; // çözülemeyen satır gösterilmez (ör. anahtar değişimi)
  }
};

/** Kullanıcının adresleri: varsayılan önce, sonra eklenme sırası. Dönüş: [{ id, isDefault, name, phone, city, district, address }] */
export async function listAddresses(userId) {
  const rows = await many('SELECT id, data_enc, is_default FROM customer_addresses WHERE user_id = $1 ORDER BY is_default DESC, id LIMIT $2', [userId, ADDRESS_MAX + 5]);
  return rows.map((r) => {
    const d = safeOpen(r.data_enc, addrCtx(userId));
    return d ? { id: String(r.id), isDefault: r.is_default, name: d.name, phone: d.phone, city: d.city, district: d.district, address: d.address } : null;
  }).filter(Boolean);
}

const sameAddress = (a, b) => ['name', 'phone', 'city', 'district', 'address'].every((k) => String(a[k] || '').toLocaleLowerCase('tr-TR') === String(b[k] || '').toLocaleLowerCase('tr-TR'));
const validId = (id) => /^\d{1,18}$/.test(String(id ?? ''));

/**
 * Adres ekler ya da (id verilirse) günceller. makeDefault: varsayılan yap (ilk adres her zaman varsayılandır).
 * Dönüş: { ok, id, duplicate? } | { error }. Aynı adres zaten kayıtlıysa yeniden eklenmez.
 */
export async function saveAddress(userId, input, { id = null, makeDefault = false } = {}) {
  const v = validateSavedAddress(input);
  if (v.error) return { error: v.error };
  if (id !== null && !validId(id)) return { error: 'Adres bulunamadı.' };
  return tx(async (c) => {
    // Kullanıcının satırları kilitlenir: eşzamanlı iki ekleme sınırı aşamaz.
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`addr:${userId}`]);
    const rows = (await c.query('SELECT id, data_enc, is_default FROM customer_addresses WHERE user_id = $1 ORDER BY id', [userId])).rows;
    if (id !== null && !rows.some((r) => String(r.id) === String(id))) return { error: 'Adres bulunamadı.' };
    if (id === null) {
      const dup = rows.find((r) => {
        const d = safeOpen(r.data_enc, addrCtx(userId));
        return d && sameAddress(d, v.value);
      });
      if (dup) {
        if (makeDefault && !dup.is_default) await setDefault(c, userId, dup.id);
        return { ok: true, id: String(dup.id), duplicate: true };
      }
      if (rows.length >= ADDRESS_MAX) return { error: ADDRESS_FULL_TEXT, full: true };
    }
    const enc = encryptJson(v.value, addrCtx(userId));
    let rowId = id;
    if (id === null) {
      const first = rows.length === 0;
      rowId = (await c.query('INSERT INTO customer_addresses (user_id, data_enc, is_default) VALUES ($1, $2, false) RETURNING id', [userId, enc])).rows[0].id;
      if (first || makeDefault) await setDefault(c, userId, rowId);
    } else {
      await c.query('UPDATE customer_addresses SET data_enc = $3, updated_at = now() WHERE id = $1 AND user_id = $2', [id, userId, enc]);
      if (makeDefault) await setDefault(c, userId, id);
    }
    return { ok: true, id: String(rowId) };
  });
}

async function setDefault(c, userId, id) {
  await c.query('UPDATE customer_addresses SET is_default = false WHERE user_id = $1 AND is_default AND id <> $2', [userId, id]);
  return c.query('UPDATE customer_addresses SET is_default = true, updated_at = now() WHERE user_id = $1 AND id = $2', [userId, id]);
}

export async function makeDefaultAddress(userId, id) {
  if (!validId(id)) return { error: 'Adres bulunamadı.' };
  return tx(async (c) => {
    const r = await c.query('SELECT 1 FROM customer_addresses WHERE user_id = $1 AND id = $2', [userId, id]);
    if (!r.rowCount) return { error: 'Adres bulunamadı.' };
    await setDefault(c, userId, id);
    return { ok: true };
  });
}

/** Siler; silinen varsayılansa en eski adres varsayılan olur. */
export async function deleteAddress(userId, id) {
  if (!validId(id)) return { error: 'Adres bulunamadı.' };
  return tx(async (c) => {
    const r = await c.query('DELETE FROM customer_addresses WHERE user_id = $1 AND id = $2 RETURNING is_default', [userId, id]);
    if (!r.rowCount) return { error: 'Adres bulunamadı.' };
    if (r.rows[0].is_default) {
      await c.query('UPDATE customer_addresses SET is_default = true WHERE id = (SELECT id FROM customer_addresses WHERE user_id = $1 ORDER BY id LIMIT 1)', [userId]);
    }
    return { ok: true };
  });
}

/** Fatura bilgisi ya da null. Dönüş: { invoice: 'bireysel'|'kurumsal', company, taxOffice, taxNo } */
export async function getInvoice(userId) {
  const r = await one('SELECT data_enc FROM customer_invoices WHERE user_id = $1', [userId]);
  const d = r ? safeOpen(r.data_enc, invCtx(userId)) : null;
  return d ? { invoice: d.invoice === 'kurumsal' ? 'kurumsal' : 'bireysel', company: d.company || '', taxOffice: d.taxOffice || '', taxNo: d.taxNo || '' } : null;
}

export async function saveInvoice(userId, input) {
  const v = validateSavedInvoice(input);
  if (v.error) return { error: v.error };
  await query(
    `INSERT INTO customer_invoices (user_id, data_enc) VALUES ($1, $2)
     ON CONFLICT (user_id) DO UPDATE SET data_enc = EXCLUDED.data_enc, updated_at = now()`,
    [userId, encryptJson(v.value, invCtx(userId))]
  );
  return { ok: true };
}

export async function deleteInvoice(userId) {
  await query('DELETE FROM customer_invoices WHERE user_id = $1', [userId]);
  return { ok: true };
}
