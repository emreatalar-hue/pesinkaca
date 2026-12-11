// Sipariş bildirimi e-posta metni ve Bizimhesap isteği (veritabanına bağlı olmayan saf işlevler).
import { sha256 } from './crypto.js';
import { STATUS, bankStatus, BANK_UNAVAILABLE_TEXT } from './shop-rules.js';
import { priceText } from './format.js';
import { splitDiscount } from './engage-rules.js';

const r2 = (n) => Math.round(n * 100) / 100;
export const vatRate = () => {
  const v = Number(process.env.KDV_ORANI ?? 20);
  return Number.isFinite(v) && v >= 0 && v <= 50 ? v : 20;
};

/** Bildirim e-postasının metni. */
export function orderMailText({ o, c, items }, site = process.env.APP_URL || 'https://pesinkaca.com', bank = bankStatus()) {
  const when = new Date(o.created_at).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' });
  const lines = items.map((i) => `- ${i.name} (Kod: ${i.sku}) · ${i.quantity} adet × ${priceText(i.unit_price)} = ${priceText(Number(i.unit_price) * i.quantity)}`);
  const cust = c
    ? [
        `Ad soyad: ${c.name}`,
        `Telefon: ${c.phone}`,
        `E-posta: ${c.email}`,
        `Teslimat adresi: ${c.address}, ${c.district} / ${c.city}`,
        c.invoice === 'kurumsal' ? `Fatura: Kurumsal · ${c.company} · ${c.taxOffice} VD · ${c.taxNo}` : 'Fatura: Bireysel (teslimat adresine)',
        c.note ? `Müşteri notu: ${c.note}` : null,
      ]
    : ['Müşteri bilgisi çözülemedi; yönetim panelinden bakın.'];
  return [
    `Yeni sipariş: ${o.order_no}`,
    `Tarih: ${when}`,
    `Ödeme: Havale / EFT · Durum: ${STATUS[o.status] || o.status}`,
    ...(Number(o.discount) > 0
      ? [`Ara toplam: ${priceText(o.subtotal ?? Number(o.total) + Number(o.discount))}`, `Kupon indirimi${o.coupon_code ? ` (${o.coupon_code})` : ''}: -${priceText(o.discount)}`]
      : []),
    `Toplam (kargo ve KDV dahil): ${priceText(o.total)}`,
    '',
    'Ürünler',
    ...lines,
    '',
    'Müşteri',
    ...cust.filter(Boolean),
    '',
    'Havale hesapları',
    ...(bank.missing ? [`UYARI: ${BANK_UNAVAILABLE_TEXT} (BANKA_HESAPLARI eksik ya da geçersiz.)`] : bank.accounts.map((b) => `- ${b.bank} · ${b.holder} · ${b.iban}`)),
    '',
    `Yönetim paneli: ${site}/admin`,
  ].join('\n');
}

/**
 * Bizimhesap "addinvoice" isteği. Fiyatlar KDV dahildir; net ve KDV tutarı KDV_ORANI'na göre ayrılır.
 * Kupon indirimi satırlara KDV dahil tutarları oranında (kuruş kuruş) dağıtılır; satır ve belge toplamı sipariş toplamına eşit kalır.
 */
export function bizimhesapPayload({ o, c, items }, firmId, rate = vatRate()) {
  const k = 1 + rate / 100;
  const lineKurus = items.map((i) => Math.round(Number(i.unit_price) * 100) * i.quantity);
  const discKurus = splitDiscount(lineKurus, Math.round(Number(o.discount || 0) * 100));
  const details = items.map((i, n) => {
    // Belge kuralı: grossPrice = adet × unitPrice, net = gross − indirim, total = net + KDV. Satır toplamı sitedeki KDV dahil
    // tutara eşit kalsın diye kuruş farkı KDV tutarına yansır. İndirim KDV hariç tutardır.
    const unitPrice = r2(Number(i.unit_price) / k);
    const gross = r2(unitPrice * i.quantity);
    const total = (lineKurus[n] - discKurus[n]) / 100;
    const net = discKurus[n] ? Math.min(gross, r2(total / k)) : gross;
    return {
      productId: i.sku,
      productName: i.name,
      taxRate: rate,
      quantity: i.quantity,
      unitPrice,
      grossPrice: gross,
      discount: r2(gross - net),
      net,
      tax: r2(total - net),
      total,
    };
  });
  const sum = (f) => r2(details.reduce((s, d) => s + d[f], 0));
  const date = new Date(o.paid_at || o.created_at).toISOString();
  const kurumsal = c?.invoice === 'kurumsal';
  return {
    firmId,
    invoiceNo: o.order_no,
    invoiceType: 3,
    note: [`pesinkaca.com siparişi ${o.order_no}`, Number(o.discount) > 0 && o.coupon_code ? `Kupon ${o.coupon_code}` : null, c?.note].filter(Boolean).join(' · ').slice(0, 250),
    dates: { invoiceDate: date, dueDate: date, deliveryDate: date },
    customer: {
      // Aynı müşteri Bizimhesap'ta tek cari olarak açılsın diye vergi no ya da e-postadan türetilmiş sabit kimlik.
      customerId: kurumsal ? c.taxNo : `PK${sha256(String(c?.email || o.id)).slice(0, 14)}`,
      title: (kurumsal ? c.company : c?.name) || o.order_no,
      address: c ? `${c.address}, ${c.district} / ${c.city}` : '',
      taxOffice: kurumsal ? c.taxOffice : '',
      taxNo: kurumsal ? c.taxNo : '',
      email: c?.email || '',
      phone: c?.phone || '',
    },
    amounts: { currency: 'TL', gross: sum('grossPrice'), discount: sum('discount'), net: sum('net'), tax: sum('tax'), total: sum('total') },
    details,
  };
}

