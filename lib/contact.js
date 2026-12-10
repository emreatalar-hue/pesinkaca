// İletişim bağlantıları: telefon (tel:) ve WhatsApp (wa.me) adresleri.
export const telHref = (n) => `tel:${String(n || '').replace(/[^\d+]/g, '')}`;
export const waHref = (n, text = '') => {
  const digits = String(n || '').replace(/\D/g, '');
  return digits ? `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ''}` : '';
};
