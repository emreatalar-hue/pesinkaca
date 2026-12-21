// Sitede gösterilen tutar metinleri: sayı ile "TL" arasında bölünmez boşluk (dar ekranda "300 / TL" diye satır kırılmasın).
// Hesap ve e-posta/belge metinleri lib/format.js ve lib/shipping.js'teki asıllarını kullanır; bu modül yalnız sayfalar içindir.
import { priceText as rawPrice } from './format.js';
import * as S from './shipping.js';

/** "300 TL" → "300 TL" (bölünmez boşluk); "(+300 TL kargo)" da birlikte kalır. */
export const nbspTL = (s) => String(s ?? '').replace(/(\d) TL\b/g, '$1\u00a0TL').replace(/\(\+ (\d)/g, '(+$1');
export const priceText = (n) => nbspTL(rawPrice(n));
export const priceNote = (...a) => nbspTL(S.priceNote(...a));
export const thresholdText = (...a) => nbspTL(S.thresholdText(...a));
export const feeText = (...a) => nbspTL(S.feeText(...a));
export const autoFeeText = (...a) => nbspTL(S.autoFeeText(...a));
export const autoRuleSentence = (...a) => nbspTL(S.autoRuleSentence(...a));
export const lineShipLabel = (...a) => nbspTL(S.lineShipLabel(...a));
