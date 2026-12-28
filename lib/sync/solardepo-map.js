// Fiyatı solardepo.com'dan alınan ürünler: sitedeki ürün kodu → solardepo.com ürün adresi.
// Eşleşme ürün koduna ya da (kodlar farklıysa) marka, güç/kapasite ve modele göre elle yapılmıştır.
// Paket ürünler değil, tek ürün sayfaları kullanılır. Listede olmayan ürünlerin fiyatı kendi kaynağından gelir.
// Bilerek eklenmeyenler: SLRTSU200024 (UPS inverter; solardepo'daki P2000 farklı ürün), PNTBAT512100LTY
// (solardepo'daki R5-5A kaset tipi modül, aynı ürün olduğu doğrulanamadı), PNTSRC40003803FSLR (solardepo'daki 380 V sayfası
// 220 V modele yönleniyor). Güneş panelleri bilerek eşlenmez. Soleron modifiye sinüs/UPS inverterleri ve şarj kontrol
// cihazları solardepo.com'da yok. Lexron solardepo.com'da satılmıyor.
// Stok bu eşlemeden alınmaz: solardepo.com'da tükenmiş görünen ürün sitede kendi kaynağının stoğuyla satılmaya devam eder.
// solarpanelim.com'la eşleşen ürünlerde (lib/sync/solarpanelim*.js; Emre'nin kararı 2026-12-28) fiyat solarpanelim'den gelir; buradaki fiyat
// yalnız solarpanelim o ürünü listelemiyorsa (ya da SOLARPANELIM=0 iken) kullanılır.
export default {
  SLRBAT512314LTY: 'soleron-51-2v-314ah-lifepo4-lityum-aku-16-kwh',
  SLRBAT256200LTY: 'soleron-lityum-aku-25.6v-200ah-lifepo4-batarya-aku',
  SLRBAT256150LTY: 'soleron-25.6v-150ah-lifepo4-lityum-aku-3.84-kwh',
  SLRBAT256100LTY: 'soleron-25.6v-100ah-lifepo4-lityum-aku-2.56-kwh',
  SLRBAT128200LTY: 'soleron-12.8v-200ah-lifepo4-lityum-aku-2.56-kwh',
  PNTBAT128150LTY: 'soleron-12.8v-150ah-lifepo4-lityum-aku-1.92-kwh',
  PNTBAT128100LTY: 'soleron-12.8v-100ah-lifepo4-lityum-aku-1.28-kwh',
  SLRBAT12200JL: 'soleron-12v-200ah-nano-karbon-jel-aku-deep-cycle-24-kwh',
  PNTBAT12150JL: 'jel-aku-150ah-12v-ithal-derin-dongu-pantec',
  PNTPMP0210DC: 'pantec-24-volt-210-watt-dc-solar-dalgic-pompa-max.80-metre-max.1.8-ton-su',
  PNTPMP0750DC: 'pantec-72-volt-750-watt-dc-solar-dalgic-pompa-max.95-metre-max.4.5-ton-su',
  PNTPMP1300DCCLK: 'pantec-96-volt-1300-watt-dc-solar-dalgic-pompa-max.140-metre-max.4-ton-su',
  PNTPMP1500DC: 'pantec-110-volt-1500-watt-dc-solar-dalgic-pompa-max.95-metre-max.6-ton-su',
  PNTPMP1500DCCLK: 'pantec-110-volt-1500-watt-dc-solar-dalgic-pompa-max.203-metre-max.4.5-ton-su',
  PNTPMP1500DCY: 'pantec-110-volt-1500-watt-dc-solar-havuz-pompasi-max.17-metre-max.55-ton-su',
  PNTPMP2200DCCLK: 'pantec-2200-watt-ac-dc-solar-dalgic-pompa-max.150-metre-max.11-ton-su',
  PNTSRC550003803FSLR: 'pantec-55kw-75hp-trifaze-mppt-dalgic-pompa-surucusu-380v-solar-pompa-inverteri',
  PNTSRC450003803FSLR: 'pantec-45kw-60hp-trifaze-mppt-dalgic-pompa-surucusu-380v-solar-pompa-inverteri',
  PNTSRC300003803FSLR: 'pantec-30kw-40hp-trifaze-mppt-dalgic-pompa-surucusu-380v-solar-pompa-inverteri',
  PNTSRC220003803FSLR: 'pantec-22kw-30hp-trifaze-mppt-dalgic-pompa-surucusu-380v-solar-pompa-inverteri',
  PNTSRC150003803FSLR: 'pantec-15kw-20hp-trifaze-mppt-dalgic-pompa-surucusu-380v-solar-pompa-inverteri',
  PNTSRC110003803FSLR: 'pantec-11kw-14hp-trifaze-mppt-dalgic-pompa-surucusu-380v-solar-pompa-inverteri',
  PNTSRC75003803FSLR: 'pantec-7.5kw-10hp-trifaze-mppt-dalgic-pompa-surucusu-380v-solar-pompa-inverteri',
  PNTSRC55003803FSLR: 'pantec-5.5kw-7.5hp-trifaze-mppt-dalgic-pompa-surucusu-380v-solar-pompa-inverteri',
  PNTSRC40002203FSLR: 'pantec-4kw-5hp-monofaze-mppt-dalgic-pompa-surucusu-220v-solar-pompa-inverteri',
  PNTNVR1100048MPPT: 'pantec-11kw-yuksek-voltaj-tam-sinus-akilli-inverter-48v-150a-mppt-sarjli-inverter-wifi',
  PNTNVR620048MPPT: 'pantec-6.2kw-yuksek-voltaj-tam-sinus-akilli-inverter-48v-100a-mppt-sarjli-inverter-wifi',
  PNTNVR400024MPPT: 'pantec-4kw-yuksek-voltaj-tam-sinus-akilli-inverter-24v-100a-mppt-sarjli-inverter-wifi',
  PNTNVR300024MPPT: 'pantec-3kw-yuksek-voltaj-tam-sinus-akilli-inverter-24v-100a-mppt-sarjli-inverter-wifi',
  PNTNVR160012MPPT: 'pantec-1.6kw-yuksek-voltaj-tam-sinus-akilli-inverter-12v-100a-mppt-sarjli-inverter',
  PNTSRC22002203FSLR: 'pantec-2.2kw-3hp-monofaze-mppt-dalgic-pompa-surucusu-220v-solar-pompa-inverteri',
  SLRBAT12100JL: 'soleron-12v-100ah-nano-karbon-jel-aku-deep-cycle-12-kwh',
  SLRTS60012: 'soleron-600w-12v-tam-sinus-inverter-karavantekne-ve-kamp',
  SLRTS100012: 'soleron-1000w-12v-tam-sinus-inverter-karavantekne-ve-kamp',
  SLRTS200012: 'soleron-2000w-12v-tam-sinus-inverter-karavantekne-ve-bag-evi',
  SLRTS300012: 'soleron-3000w-12v-tam-sinus-inverter-karavantekne-ve-bag-evi',
};
