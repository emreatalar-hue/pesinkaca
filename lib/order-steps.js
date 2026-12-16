// Sipariş sayfasındaki adım çizelgesi (saf modül; durum değerleri lib/shop-rules.js STATUS ile aynıdır).
export const ORDER_STEPS = ['Sipariş alındı', 'Ödeme alındı', 'Kargoda', 'Teslim edildi'];
const REACHED = { 'odeme-bekleniyor': 0, 'odeme-alindi': 1, kargoda: 2, 'teslim-edildi': 3 };

/** Dönüş: { cancelled: true } ya da { steps: [{ label, state: 'done' | 'current' | 'todo' }] }. Bilinmeyen durum: yalnız ilk adım. */
export function orderSteps(status) {
  if (status === 'iptal') return { cancelled: true, steps: [] };
  const at = REACHED[status] ?? 0;
  return { cancelled: false, steps: ORDER_STEPS.map((label, i) => ({ label, state: i < at ? 'done' : i === at ? 'current' : 'todo' })) };
}
