// IBAN QR kodu: sunucuda `qrcode` paketiyle üretilir, sayfaya satır içi SVG olarak yazılır (dış servis kullanılmaz).
// Yalnız IBAN metni (boşluksuz, ör. TR120006...) kodlanır: mobil bankacılık uygulamalarının çoğu bunu okur ve kod küçük kalır.
import QRCode from 'qrcode';
import { qrPath, compactIban } from './pay-rules.js';

const cache = new Map();

/** { size, d } (SVG viewBox boyutu ve yol) ya da üretilemezse null. */
export function ibanQr(iban) {
  const text = compactIban(iban);
  if (!text) return null;
  if (cache.has(text)) return cache.get(text);
  let out = null;
  try {
    const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
    out = qrPath({ size: qr.modules.size, data: qr.modules.data }, 4);
  } catch {
    out = null; // QR üretilemezse kart QR'sız gösterilir
  }
  if (cache.size > 50) cache.clear();
  cache.set(text, out);
  return out;
}
