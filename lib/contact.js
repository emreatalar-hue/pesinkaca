// İletişim bağlantıları: telefon (tel:) ve WhatsApp (wa.me) adresleri.
export const telHref = (n) => `tel:${String(n || '').replace(/[^\d+]/g, '')}`;
export const waHref = (n, text = '') => {
  let digits = String(n || '').replace(/\D/g, '');
  // wa.me ülke kodu ister: yurt içi yazımı (0532…, 532…) 90 ile başlat.
  if (/^0\d{10}$/.test(digits)) digits = '9' + digits;
  else if (/^5\d{9}$/.test(digits)) digits = '90' + digits;
  return digits ? `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ''}` : '';
};
