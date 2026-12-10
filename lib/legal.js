// Ön bilgilendirme formu ve mesafeli satış sözleşmesi için ortak satıcı bloğu.
import { sellerInfo } from './shop.js';

export function sellerLines() {
  const s = sellerInfo();
  const rows = [
    ['Unvan', s.title],
    ['Adres', s.address],
    ['Telefon', s.phone],
    ['E-posta', s.email],
    ['Vergi dairesi / no', [s.taxOffice, s.taxNo].filter(Boolean).join(' / ')],
    ['Ticaret sicil no', s.tradeRegistry],
    ['MERSİS no', s.mersis],
  ].filter(([, v]) => v);
  return { rows, complete: Boolean(s.title && s.address && s.phone && s.email) };
}
