// Sipariş durum geçişleri: yönetici panelindeki liste ve sunucu denetimi aynı kuralı kullanır (tek kaynak: lib/order-status.js).
import { STATUS_CODES, ADMIN_LABELS, nextStatuses, canMove, moveProblem, mailKindFor } from './order-status.js';

export { canMove, nextStatuses, moveProblem, mailKindFor };
/** Ödemesi alınmış bir siparişin her durumdan gidebileceği durumlar: { durum: [[hedef, panel adı], …] }. */
export const NEXT = Object.fromEntries(STATUS_CODES.map((s) => [s, nextStatuses(s, 'odendi').map((t) => [t, ADMIN_LABELS[t]])]));
