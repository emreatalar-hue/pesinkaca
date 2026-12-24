// Sipariş bildirimi e-posta metni ve Bizimhesap isteği (veritabanına bağlı olmayan saf işlevler).
import { sha256 } from './crypto.js';
import { shownCode } from './quote-only.js';
import { STATUS, bankStatus, BANK_UNAVAILABLE_TEXT } from './shop-rules.js';
import { priceText } from './format.js';
import { splitDiscount } from './engage-rules.js';

const r2 = (n) => Math.round(n * 100) / 100;
export const vatRate = () => {
  const v = Number(process.env.KDV_ORANI ?? 20);
  return Number.isFinite(v) && v >= 0 && v <= 50 ? v : 20;
};

/** Yönetim panelinde siparişin açıldığı adres (panelde sipariş numarasıyla arama). */
export const adminOrderUrl = (site, orderNo) => `${String(site || '').replace(/\/$/, '')}/admin/siparisler?no=${encodeURIComponent(orderNo)}`;

/**
 * Satıcıya giden yeni sipariş bildiriminin metni. Müşterinin kişisel verileri (ad, telefon, e-posta, adres, vergi bilgisi,
 * müşteri notu) e-postaya YAZILMAZ: e-posta kutuları şifreli değildir ve iletilebilir. Bu bilgiler yalnız yönetim panelindedir.
 * İkinci parametre (müşteri) bu yüzden kullanılmaz; çağıranlar { o, c, items } verebilir.
 */
export function orderMailText({ o, items }, site = process.env.APP_URL || 'https://pesinkaca.com', bank = bankStatus()) {
  const when = new Date(o.created_at).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' });
  const lines = items.map((i) => `- ${i.name} (Kod: ${shownCode(i)}) · ${i.quantity} adet × ${priceText(i.unit_price)} = ${priceText(Number(i.unit_price) * i.quantity)}`);
  return [
    `Yeni sipariş: ${o.order_no}`,
    `Tarih: ${when}`,
    `Ödeme: Havale / EFT · Durum: ${STATUS[o.status] || o.status}`,
    ...(Number(o.discount) > 0 || Number(o.shipping) > 0
      ? [`Ara toplam: ${priceText(o.subtotal ?? Number(o.total) + Number(o.discount || 0) - Number(o.shipping || 0))}`]
      : []),
    ...(Number(o.discount) > 0 ? [`Kupon indirimi${o.coupon_code ? ` (${o.coupon_code})` : ''}: -${priceText(o.discount)}`] : []),
    ...(Number(o.shipping) > 0 ? [`Kargo: +${priceText(o.shipping)} (müşteriden alınan kargo ücreti; kargo firması ürün tedarikçisine göre DHL / Yurtiçi / Aras / Lojistik)`] : []),
    Number(o.shipping) > 0 ? `Toplam (KDV ve kargo dahil): ${priceText(o.total)}` : `Toplam (kargo ve KDV dahil): ${priceText(o.total)}`,
    '',
    'Ürünler',
    ...lines,
    '',
    'Müşteri ve teslimat bilgileri güvenlik nedeniyle e-postaya yazılmaz; yönetim panelinde görebilirsiniz:',
    adminOrderUrl(site, o.order_no),
    '',
    'Havale hesapları',
    ...(bank.missing ? [`UYARI: ${BANK_UNAVAILABLE_TEXT} (BANKA_HESAPLARI eksik ya da geçersiz.)`] : bank.accounts.map((b) => `- ${b.bank} · ${b.holder} · ${b.iban}`)),
  ].join('\n');
}

/** Satıcıya "dekont yüklendi" bildirimi: yalnız sipariş no, tutar, dosya türü/boyutu ve panel bağlantısı (müşteri bilgisi yok). */
export function receiptMailText(order, n, fileText, site = process.env.APP_URL || 'https://pesinkaca.com') {
  return [
    `${order.order_no} numaralı sipariş için müşteri havale dekontu yükledi (${n}. dekont).`,
    `Sipariş tutarı: ${priceText(order.total)}`,
    `Dosya: ${fileText}`,
    '',
    'Dekont güvenlik nedeniyle e-postaya eklenmez; yönetim panelinden açabilirsiniz:',
    adminOrderUrl(site, order.order_no),
    '',
    'Ödemeyi banka hesabında doğruladıktan sonra siparişi "Ödeme alındı" olarak işaretleyin.',
  ].join('\n');
}

/** Bizimhesap'ta kargo hizmet satırının ürün kodu (gerekirse BIZIMHESAP_KARGO_KODU ile değiştirilir). */
const SHIPPING_ITEM_ID = String(process.env.BIZIMHESAP_KARGO_KODU || 'KARGO').slice(0, 40);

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
  // Kargo ücreti (varsa) ayrı hizmet satırı olarak eklenir; indirim kargoya dağıtılmaz. Belge toplamı = sipariş toplamı.
  const shipKurus = Math.round(Number(o.shipping || 0) * 100);
  if (shipKurus > 0) {
    const total = shipKurus / 100;
    const unitPrice = r2(total / k);
    details.push({ productId: SHIPPING_ITEM_ID, productName: 'Kargo ücreti', taxRate: rate, quantity: 1, unitPrice, grossPrice: unitPrice, discount: 0, net: unitPrice, tax: r2(total - unitPrice), total });
  }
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

