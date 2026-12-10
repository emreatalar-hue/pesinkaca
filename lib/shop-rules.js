// Sepet ve sipariş formu kuralları (veritabanına dokunmaz; birim testleri bunu doğrular).
import { randomInt } from 'node:crypto';
import { SELLER, BANK_ACCOUNTS } from './seller-config.js';

export const MAX_LINES = 20;
export const MAX_QTY = 10;
export const PAY_DAYS = Math.min(30, Math.max(1, Math.floor(Number(process.env.HAVALE_SURE_GUN)) || 3));

/** Sipariş durumları: yönetici panelindeki sıra da budur. */
export const STATUS = {
  'odeme-bekleniyor': 'Ödeme bekleniyor',
  'odeme-alindi': 'Ödeme alındı, hazırlanıyor',
  kargoda: 'Kargoya verildi',
  'teslim-edildi': 'Teslim edildi',
  iptal: 'İptal edildi',
};

/** İstemciden gelen sepet: [{ sku, qty }]. Geçersiz satırlar atılır, aynı ürün birleştirilir. */
export function normalizeCart(items) {
  if (!Array.isArray(items)) return [];
  const map = new Map();
  for (const it of items.slice(0, 100)) {
    const sku = typeof it?.sku === 'string' ? it.sku.trim() : '';
    const qty = Math.floor(Number(it?.qty));
    if (!sku || sku.length > 80 || !Number.isFinite(qty) || qty < 1) continue;
    map.set(sku, Math.min(MAX_QTY, (map.get(sku) || 0) + qty));
  }
  return [...map].slice(0, MAX_LINES).map(([sku, qty]) => ({ sku, qty }));
}

const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** Telefonu 05XXXXXXXXX biçimine getirir; Türkiye cep ve sabit numaraları kabul edilir. */
export function normalizePhone(v) {
  let d = String(v ?? '').replace(/\D/g, '');
  if (d.startsWith('0090') && d.length === 14) d = d.slice(4);
  if (d.startsWith('90') && d.length === 12) d = d.slice(2);
  if (d.length === 10) d = '0' + d;
  return /^0[2-5]\d{9}$/.test(d) ? d : null;
}

/** Ödeme formunu doğrular. Dönüş: { value } ya da { error } */
export function validateCustomer(b) {
  const v = {
    name: clean(b.name, 120),
    phone: normalizePhone(b.phone),
    email: clean(b.email, 160).toLowerCase(),
    city: clean(b.city, 40),
    district: clean(b.district, 60),
    address: clean(b.address, 400),
    note: clean(b.note, 500),
    invoice: b.invoice === 'kurumsal' ? 'kurumsal' : 'bireysel',
    company: clean(b.company, 160),
    taxOffice: clean(b.taxOffice, 80),
    taxNo: String(b.taxNo ?? '').replace(/\D/g, ''),
  };
  if (v.name.length < 3 || !v.name.includes(' ')) return { error: 'Adınızı ve soyadınızı yazın.' };
  if (!v.phone) return { error: 'Geçerli bir telefon numarası yazın (ör. 0532 123 45 67).' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.email)) return { error: 'Geçerli bir e-posta adresi yazın.' };
  if (v.city.length < 2) return { error: 'İl seçin ya da yazın.' };
  if (v.district.length < 2) return { error: 'İlçeyi yazın.' };
  if (v.address.length < 10) return { error: 'Teslimat adresini mahalle, sokak ve numarayla birlikte yazın.' };
  if (v.invoice === 'kurumsal') {
    if (v.company.length < 2) return { error: 'Fatura için firma unvanını yazın.' };
    if (v.taxOffice.length < 2) return { error: 'Vergi dairesini yazın.' };
    if (!/^\d{10,11}$/.test(v.taxNo)) return { error: 'Vergi numarası 10, T.C. kimlik numarası 11 haneli olmalıdır.' };
  } else {
    v.company = v.taxOffice = v.taxNo = '';
  }
  if (b.consent !== true) return { error: 'Siparişi tamamlamak için ön bilgilendirme formunu ve mesafeli satış sözleşmesini onaylayın.' };
  return { value: v };
}

/** PK-YYMMDD-XXXXX biçiminde sipariş numarası (havale açıklamasına yazılır). */
export function newOrderNo(now = new Date()) {
  const ist = new Date(now.toLocaleString('en-US', { timeZone: 'Europe/Istanbul' }));
  const d = `${String(ist.getFullYear()).slice(2)}${String(ist.getMonth() + 1).padStart(2, '0')}${String(ist.getDate()).padStart(2, '0')}`;
  return `PK-${d}-${String(randomInt(0, 100000)).padStart(5, '0')}`;
}

export const ORDER_NO_RE = /^PK-\d{6}-\d{5}$/;

/** BANKA_HESAPLARI: "Banka adı|Hesap sahibi|IBAN" kayıtları, birden fazlaysa ";" ile ayrılır. */
export function parseBankAccounts(raw) {
  if (raw === undefined) {
    // Ortam değişkeni geçerli bir hesap içeriyorsa o, yoksa seller-config.js'deki hesaplar kullanılır.
    const fromEnv = parseBankAccounts(process.env.BANKA_HESAPLARI || '');
    return fromEnv.length ? fromEnv : parseBankAccounts(BANK_ACCOUNTS);
  }
  return String(raw || '')
    .split(';')
    .map((s) => s.split('|').map((x) => x.trim()))
    .filter((p) => p.length === 3 && p.every(Boolean))
    .map(([bank, holder, iban]) => ({ bank, holder, iban: iban.replace(/\s+/g, '').toUpperCase().replace(/(.{4})/g, '$1 ').trim() }))
    .filter((a) => /^TR\d{2}( ?\d{4}){5} ?\d{2}$/.test(a.iban) && ibanChecksumOk(a.iban));
}

/** IBAN mod-97 denetimi: ortam değişkenine yanlış yazılmış bir hane müşteriye gösterilmez. */
export function ibanChecksumOk(iban) {
  const t = String(iban).replace(/\s+/g, '').toUpperCase();
  const r = (t.slice(4) + t.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let m = 0;
  for (const d of r) m = (m * 10 + Number(d)) % 97;
  return m === 1;
}

/** Ortamda BANKA_HESAPLARI yazılmış ama hiçbir geçerli hesap içermiyorsa true (yönetici panelinde uyarı gösterilir). */
export const bankEnvInvalid = () => Boolean(process.env.BANKA_HESAPLARI) && parseBankAccounts(process.env.BANKA_HESAPLARI).length === 0;

/** Sipariş alımı için banka hesabı ve satıcı bilgileri tanımlı olmalıdır. */
export function ordersOpen() {
  const e = process.env;
  const d = e.SATICI_UNVAN ? {} : SELLER; // satıcı bilgisi ya tamamen ortamdan ya tamamen varsayılandan gelir
  const s = { title: e.SATICI_UNVAN || d.title, address: e.SATICI_ADRES || d.address, phone: e.SATICI_TELEFON || d.phone, email: e.SATICI_EPOSTA || d.email };
  return parseBankAccounts().length > 0 && Boolean(s.title && s.address && s.phone && s.email);
}
