// Sipariş durum geçişleri: yönetici panelindeki düğmeler ve sunucu denetimi aynı tabloyu kullanır.
export const NEXT = {
  'odeme-bekleniyor': [['odeme-alindi', 'Ödeme alındı'], ['iptal', 'İptal et']],
  'odeme-alindi': [['kargoda', 'Kargoya verildi'], ['odeme-bekleniyor', "Ödeme bekleniyor'a geri al"], ['iptal', 'İptal et']],
  kargoda: [['teslim-edildi', 'Teslim edildi'], ['iptal', 'İptal et']],
  'teslim-edildi': [],
  iptal: [['odeme-bekleniyor', 'Yeniden aç']],
};
export const canMove = (from, to) => Boolean(NEXT[from]?.some(([s]) => s === to));
