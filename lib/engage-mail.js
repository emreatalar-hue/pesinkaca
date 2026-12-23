// Soru-cevap, stok/fiyat bildirimi ve teklif talebi e-posta metinleri (veritabanına bağlı olmayan saf işlevler).
import { priceText } from './format.js';
import { shownCode } from './quote-only.js';
import { priceNote, isAutoPart } from './shipping.js';

const site = () => (process.env.APP_URL || 'https://pesinkaca.com').replace(/\/$/, '');
const when = (d) => new Date(d).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' });

/** Yeni ürün sorusu: destek adresine. */
export function questionAdminMail(q, base = site()) {
  return {
    subject: `Yeni ürün sorusu · ${q.product_name}`.slice(0, 180),
    text: [
      `Ürün: ${q.product_name} (Kod: ${shownCode(q.sku)})`,
      `${base}/urun/${q.slug}`,
      `Tarih: ${when(q.created_at)}`,
      `Soran: ${q.display_name || '(ad yazılmadı)'}`,
      '',
      'Soru',
      q.question,
      '',
      `Cevaplamak ve yayınlamak için: ${base}/admin`,
      'Soru, siz cevaplayıp yayınlayana kadar sitede görünmez.',
    ].join('\n'),
  };
}

/** Sorunun cevaplandığını soran kişiye bildirir. */
export function questionAnsweredMail(q, base = site()) {
  return {
    subject: `Sorunuz cevaplandı · ${q.product_name}`.slice(0, 180),
    text: [
      'Merhaba,',
      '',
      `pesinkaca.com'da "${q.product_name}" ürünü hakkında sorduğunuz soru cevaplandı.`,
      '',
      'Sorunuz',
      q.question,
      '',
      'Cevabımız',
      q.answer,
      '',
      `Ürün sayfası: ${base}/urun/${q.slug}`,
      '',
      'Bu e-posta yalnızca sorunuzun cevabını bildirmek için bir kez gönderildi; e-posta adresiniz kayıtlarımızdan silindi.',
    ].join('\n'),
  };
}

/** Stok ya da fiyat bildirimi. `token`: kaydı silmek için yeni iptal belirteci. */
export function alertMail(a, token, base = site()) {
  const link = `${base}/urun/${a.slug}`;
  const cancel = `${base}/bildirim/iptal?t=${encodeURIComponent(token)}`;
  const stok = a.kind === 'stok';
  return {
    subject: (stok ? `Stoğa geldi · ${a.name}` : `Fiyatı düştü · ${a.name} · ${priceText(a.price)}`).slice(0, 180),
    text: [
      'Merhaba,',
      '',
      stok
        ? `Haber vermemizi istediğiniz "${a.name}" ürünü yeniden stokta. Güncel fiyat: ${priceText(a.price)} (${priceNote(a.price, { auto: isAutoPart(a) })}).`
        : `Takip ettiğiniz "${a.name}" ürününün fiyatı düştü. Güncel fiyat: ${priceText(a.price)} (${priceNote(a.price, { auto: isAutoPart(a) })}).`,
      '',
      `Ürün sayfası: ${link}`,
      '',
      'Stok ve fiyatlar sık güncellenir; sipariş anındaki fiyat geçerlidir.',
      'Bu bildirim bir kez gönderildi. Kaydınızı hemen silmek isterseniz:',
      cancel,
    ].join('\n'),
  };
}

/** Kurumsal teklif talebi: destek adresine. */
export function quoteRequestMail(r, d, base = site()) {
  return {
    subject: `Kurumsal teklif talebi · ${d?.company || '-'}${r.product_name ? ` · ${r.product_name}` : ''}`.slice(0, 180),
    text: [
      `Tarih: ${when(r.created_at)}`,
      r.product_name ? `Ürün: ${r.product_name}${r.slug ? ` · ${base}/urun/${r.slug}` : ''}` : 'Ürün: (belirtilmedi)',
      `Adet: ${r.quantity}`,
      '',
      d
        ? [`Firma: ${d.company}`, `Yetkili: ${d.name}`, `Telefon: ${d.phone}`, `E-posta: ${d.email}`, d.note ? `Not: ${d.note}` : null].filter(Boolean).join('\n')
        : 'İletişim bilgisi çözülemedi; yönetim panelinden bakın.',
      '',
      `Yönetim paneli: ${base}/admin`,
    ].join('\n'),
  };
}

/**
 * Ürün fiyat teklifi talebi (fiyatı gösterilmeyen ürün): destek adresine. Satıcı bildirim kuralı: müşterinin kişisel verisi (ad, telefon,
 * e-posta, mesaj) e-postada YOKTUR; yalnız talep no, tarih, ürün ve yönetim paneli bağlantısı. Bilgiler panelde şifre çözülerek görülür.
 */
export function productQuoteMail(r, base = site()) {
  return {
    subject: `Yeni fiyat teklifi talebi #${r.id}${r.product_name ? ` · ${r.product_name}` : ''}`.slice(0, 180),
    text: [
      `Talep no: ${r.id}`,
      `Tarih: ${when(r.created_at)}`,
      r.product_name ? `Ürün: ${r.product_name}${r.product_sku ? ` (Kod: ${r.product_sku})` : ''}` : 'Ürün: (belirtilmedi)',
      r.slug ? `Ürün sayfası: ${base}/urun/${r.slug}` : null,
      '',
      'Müşterinin iletişim bilgileri güvenlik gereği e-postada yer almaz.',
      `Talebi görmek ve durumunu güncellemek için: ${base}/admin/teklifler?no=${r.id}`,
    ]
      .filter((x) => x !== null)
      .join('\n'),
  };
}
