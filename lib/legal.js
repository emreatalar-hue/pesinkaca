// Ön bilgilendirme formu, mesafeli satış sözleşmesi ve KVKK sayfası için ortak satıcı bloğu (kaynak: lib/legal-docs.js).
import { sellerInfo } from './shop.js';
import { sellerRows } from './legal-docs.js';

export function sellerLines() {
  return sellerRows(sellerInfo());
}
