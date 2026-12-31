// İletişim bağlantıları: telefon (tel:) ve WhatsApp (wa.me) adresleri.
export const telHref = (n) => `tel:${String(n || '').replace(/[^\d+]/g, '')}`;
export const waHref = (n, text = '') => {
  let digits = String(n || '').replace(/\D/g, '');
  // wa.me ülke kodu ister: yurt içi yazımı (0532…, 532…) 90 ile başlat.
  if (/^0\d{10}$/.test(digits)) digits = '9' + digits;
  else if (/^5\d{9}$/.test(digits)) digits = '90' + digits;
  return digits ? `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ''}` : '';
};
/** Adres için Google Haritalar arama bağlantısı (gömülü harita yok: İçerik Güvenlik Politikası frame-src 'none'). */
export const mapsHref = (address) => {
  const q = String(address || '').replace(/\s+/g, ' ').trim();
  return q ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(/türkiye/i.test(q) ? q : `${q}, Türkiye`)}` : '';
};
/** WhatsApp açılış metni (Emre'nin kalıbı, 2026-12-31): "Merhaba Pesinkaça! <ürün adı> hakkında bilgi alabilir miyim?" */
export const WA_GREETING = 'Merhaba Pesinkaça!';
export const waProductText = (p) => `${WA_GREETING} ${String(p?.name || '').trim()} hakkında bilgi alabilir miyim?`;
export const waGeneralText = `${WA_GREETING} Bilgi alabilir miyim?`;
