// Sepet ve sipariş formu kuralları (veritabanına dokunmaz; birim testleri bunu doğrular).
import { randomInt } from 'node:crypto';
import { SELLER } from './seller-config.js';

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

// Teslimat adresi ve fatura alanlarının kuralları: ödeme formu (validateCustomer) ile hesaptaki kayıtlı adres / fatura
// bilgisi (validateSavedAddress / validateSavedInvoice) aynı temizleme ve aynı hata metinlerini kullanır.
const ADDRESS_CHECKS = {
  name: (v) => (v.name.length < 3 || !v.name.includes(' ') ? 'Adınızı ve soyadınızı yazın.' : ''),
  phone: (v) => (!v.phone ? 'Geçerli bir telefon numarası yazın (ör. 0532 123 45 67).' : ''),
  city: (v) => (v.city.length < 2 ? 'İl seçin ya da yazın.' : ''),
  district: (v) => (v.district.length < 2 ? 'İlçeyi yazın.' : ''),
  address: (v) => (v.address.length < 10 ? 'Teslimat adresini mahalle, sokak ve numarayla birlikte yazın.' : ''),
};
const cleanAddressFields = (b) => ({ name: clean(b.name, 120), phone: normalizePhone(b.phone), city: clean(b.city, 40), district: clean(b.district, 60), address: clean(b.address, 400) });
const cleanInvoiceFields = (b) => ({ invoice: b.invoice === 'kurumsal' ? 'kurumsal' : 'bireysel', company: clean(b.company, 160), taxOffice: clean(b.taxOffice, 80), taxNo: String(b.taxNo ?? '').replace(/\D/g, '') });
function invoiceError(v) {
  if (v.invoice !== 'kurumsal') return '';
  if (v.company.length < 2) return 'Fatura için firma unvanını yazın.';
  if (v.taxOffice.length < 2) return 'Vergi dairesini yazın.';
  if (!/^\d{10,11}$/.test(v.taxNo)) return 'Vergi numarası 10, T.C. kimlik numarası 11 haneli olmalıdır.';
  return '';
}
const firstError = (v, keys) => keys.map((k) => ADDRESS_CHECKS[k](v)).find(Boolean) || '';

/** Ödeme formunu doğrular. Dönüş: { value } ya da { error } */
export function validateCustomer(b) {
  const a = cleanAddressFields(b);
  const inv = cleanInvoiceFields(b);
  const v = {
    name: a.name,
    phone: a.phone,
    email: clean(b.email, 160).toLowerCase(),
    city: a.city,
    district: a.district,
    address: a.address,
    note: clean(b.note, 500),
    ...inv,
  };
  const early = firstError(v, ['name', 'phone']);
  if (early) return { error: early };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.email)) return { error: 'Geçerli bir e-posta adresi yazın.' };
  const late = firstError(v, ['city', 'district', 'address']) || invoiceError(v);
  if (late) return { error: late };
  if (v.invoice !== 'kurumsal') v.company = v.taxOffice = v.taxNo = '';
  if (b.consent !== true) return { error: 'Siparişi tamamlamak için ön bilgilendirme formunu ve mesafeli satış sözleşmesini onaylayın.' };
  return { value: v };
}

/** Hesapta kayıtlı teslimat adresi: ödeme formundaki ad soyad, telefon, il, ilçe ve açık adres kurallarıyla aynı. */
export function validateSavedAddress(b = {}) {
  const v = cleanAddressFields(b || {});
  const error = firstError(v, ['name', 'phone', 'city', 'district', 'address']);
  return error ? { error } : { value: v };
}

/** Hesapta kayıtlı fatura bilgisi: ödeme formundaki bireysel / kurumsal kurallarıyla aynı (bireyselde vergi alanları boş). */
export function validateSavedInvoice(b = {}) {
  const v = cleanInvoiceFields(b || {});
  const error = invoiceError(v);
  if (error) return { error };
  if (v.invoice !== 'kurumsal') v.company = v.taxOffice = v.taxNo = '';
  return { value: v };
}

/**
 * Ödeme adımındaki sözleşme önizlemesi için müşteri bilgisi: validateCustomer ile aynı temizleme, ama hata vermez
 * (eksik alanlar boş kalır). Geçerli bir form için çıktısı validateCustomer(...).value ile aynıdır; böylece
 * önizlenen metin sipariş anında yeniden üretilen metinle birebir eşleşir.
 */
export function previewCustomer(b = {}) {
  const invoice = b.invoice === 'kurumsal' ? 'kurumsal' : 'bireysel';
  const k = invoice === 'kurumsal';
  return {
    name: clean(b.name, 120),
    phone: normalizePhone(b.phone) || clean(b.phone, 20),
    email: clean(b.email, 160).toLowerCase(),
    city: clean(b.city, 40),
    district: clean(b.district, 60),
    address: clean(b.address, 400),
    note: clean(b.note, 500),
    invoice,
    company: k ? clean(b.company, 160) : '',
    taxOffice: k ? clean(b.taxOffice, 80) : '',
    taxNo: k ? String(b.taxNo ?? '').replace(/\D/g, '') : '',
  };
}

/** PK-YYMMDD-XXXXX biçiminde sipariş numarası (havale açıklamasına yazılır). */
export function newOrderNo(now = new Date()) {
  const ist = new Date(now.toLocaleString('en-US', { timeZone: 'Europe/Istanbul' }));
  const d = `${String(ist.getFullYear()).slice(2)}${String(ist.getMonth() + 1).padStart(2, '0')}${String(ist.getDate()).padStart(2, '0')}`;
  return `PK-${d}-${String(randomInt(0, 100000)).padStart(5, '0')}`;
}

export const ORDER_NO_RE = /^PK-\d{6}-\d{5}$/;

/** Hesap bilgisi gösterilemediğinde sipariş sayfasında ve e-postada IBAN yerine yazılan uyarı. */
export const BANK_UNAVAILABLE_TEXT = 'Banka hesap bilgisi şu an gösterilemiyor; lütfen WhatsApp/telefon ile iletişime geçin.';

/** TR IBAN biçimi: TR + 24 hane (boşluklar yok sayılır). */
export const isTrIbanFormat = (iban) => /^TR\d{24}$/.test(String(iban || '').replace(/\s+/g, '').toUpperCase());

/**
 * BANKA_HESAPLARI: "Banka adı|Hesap sahibi|IBAN" kayıtları, birden fazlaysa ";" ile ayrılır.
 * Hesaplar yalnız ortam değişkeninden okunur (kodda yedek hesap yoktur). Biçimi bozuk ya da mod-97 denetimi
 * tutmayan satırlar atılır. Argümansız çağrılırsa process.env.BANKA_HESAPLARI okunur.
 */
export function parseBankAccounts(raw = process.env.BANKA_HESAPLARI) {
  return String(raw || '')
    .split(';')
    .map((s) => s.split('|').map((x) => x.trim()))
    .filter((p) => p.length === 3 && p.every(Boolean))
    .filter(([, , iban]) => isTrIbanFormat(iban) && ibanChecksumOk(iban))
    .map(([bank, holder, iban]) => ({ bank, holder, iban: iban.replace(/\s+/g, '').toUpperCase().replace(/(.{4})/g, '$1 ').trim() }));
}

/** IBAN mod-97 denetimi: ortam değişkenine yanlış yazılmış bir hane müşteriye gösterilmez. */
export function ibanChecksumOk(iban) {
  const t = String(iban || '').replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{1,30}$/.test(t)) return false;
  const r = (t.slice(4) + t.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let m = 0;
  for (const d of r) m = (m * 10 + Number(d)) % 97;
  return m === 1;
}

let bankWarned = false;
/**
 * Havale hesaplarının durumu. Hiç hata atmaz: { accounts, missing, reason ('yok' | 'gecersiz' | ''), dropped }.
 * missing ise IBAN gösterilmez, BANK_UNAVAILABLE_TEXT gösterilir; sunucu günlüğüne bir kez uyarı yazılır.
 */
export function bankStatus(raw = process.env.BANKA_HESAPLARI, warn = (m) => console.warn(m)) {
  let accounts = [];
  let total = 0;
  try {
    total = String(raw || '').split(';').filter((s) => s.trim()).length;
    accounts = parseBankAccounts(raw);
  } catch {
    accounts = [];
  }
  const missing = accounts.length === 0;
  const reason = missing ? (String(raw || '').trim() ? 'gecersiz' : 'yok') : '';
  const dropped = Math.max(0, total - accounts.length);
  if ((missing || dropped) && !bankWarned) {
    bankWarned = true;
    try {
      warn(
        missing
          ? `UYARI: BANKA_HESAPLARI ${reason === 'yok' ? 'tanımlı değil' : 'geçerli hesap içermiyor'}; müşterilere IBAN gösterilmiyor.`
          : `UYARI: BANKA_HESAPLARI içinde ${dropped} geçersiz satır atıldı (biçim ya da IBAN denetim hanesi hatalı).`
      );
    } catch {
      /* günlük yazılamazsa akış sürer */
    }
  }
  return { accounts, missing, reason, dropped };
}
/** Testler için: "bir kez uyarı" bayrağını sıfırlar. */
export const resetBankWarning = () => {
  bankWarned = false;
};

/** Ortamda BANKA_HESAPLARI yazılmış ama hiçbir geçerli hesap içermiyorsa true (yönetici panelinde uyarı gösterilir). */
export const bankEnvInvalid = () => bankStatus().reason === 'gecersiz';

/** Sipariş alımı için satıcı bilgileri tanımlı olmalıdır. Banka hesabı eksikse sipariş yine alınır; sayfada IBAN yerine uyarı görünür. */
export function ordersOpen() {
  const e = process.env;
  const d = e.SATICI_UNVAN ? {} : SELLER; // satıcı bilgisi ya tamamen ortamdan ya tamamen varsayılandan gelir
  const s = { title: e.SATICI_UNVAN || d.title, address: e.SATICI_ADRES || d.address, phone: e.SATICI_TELEFON || d.phone, email: e.SATICI_EPOSTA || d.email };
  return Boolean(s.title && s.address && s.phone && s.email);
}
