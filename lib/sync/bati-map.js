// batiteknoloji.com ürün türü (product_type) yolunu sitedeki vitrin grubuna çevirir.
export function batiGroup(path) {
  const p = path.map((x) => x.toLocaleLowerCase('tr-TR'));
  const all = p.join(' > ');
  const top = p[0] || '';
  const has = (re) => re.test(all);
  if (has(/yedek par/)) return 'yedek-parca';
  if (top === 'denizcilik') return has(/scooter/) ? 'su-alti-scooter' : has(/kamera|drone/) ? 'su-alti-kamera' : has(/(^|[\s>])bot/) && !has(/motor/) ? 'sisme-bot' : 'deniz-motoru';
  if (top === 'tarım') {
    if (has(/ilaçlama/)) return 'ilaclama';
    if (has(/hasat/)) return 'hasat';
    if (has(/budama/)) return 'budama';
    if (has(/gıda/)) return 'gida-isleme';
    if (has(/tırpan|çapa|toprak|otla/)) return 'ot-toprak';
    return 'tarim';
  }
  if (top === 'bahçe') return has(/budama/) ? 'budama' : 'bahce';
  if (top === 'enerji') return has(/motor|jeneratör/) ? 'guc-urunleri' : 'enerji-sistemleri';
  if (top === 'ev & mutfak') return has(/kurutma/) ? 'kurutma' : has(/(^|[\s>])pres/) ? 'meyve-pres' : 'gida-isleme';
  if (top === 'hayvancılık') return 'hayvancilik';
  if (top === 'yapı & market') return 'yapi-market';
  if (top === 'elektronik') {
    if (has(/bilgisayar|çevre birim|soğutma|yazılım|projeksiyon/)) return 'bilgisayar';
    if (has(/ağ ürün|ağ \(network\)/)) return 'ag-urunleri';
    if (has(/cctv|güvenlik|geçiş kontrol|interkom/)) return 'guvenlik-sistemleri';
    if (has(/tüketim malzeme|baskı|barkod/)) return 'yazici-sarf';
    return 'elektronik';
  }
  if (top === 'ev aletleri') return 'elektronik';
  return 'aksesuar';
}
