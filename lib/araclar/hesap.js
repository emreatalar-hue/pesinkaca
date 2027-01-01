// Hesaplama araçlarının formülleri (saf modül; testler test/araclar.test.mjs). Agro Makine önizlemesindeki araçlardan
// aktarıldı (Emre'nin isteği, 2027-01-01); düzeltmeler dosyada ve CLAUDE.md'de not edilmiştir.
import { asagi, yukari } from './sayi.js';

// ---------------------------------------------------------------------------------------------------------------------------
// Su motoru seçici
// ---------------------------------------------------------------------------------------------------------------------------

/** PE (polietilen) boru: dış çap → iç çap (PN10 et kalınlığı). */
export const PIPES = Object.freeze([
  { ic: 28, ad: '32 mm', label: '32 mm (1 inç)' },
  { ic: 35.2, ad: '40 mm', label: '40 mm (1¼ inç)' },
  { ic: 44, ad: '50 mm', label: '50 mm (1½ inç)' },
  { ic: 55.4, ad: '63 mm', label: '63 mm (2 inç)' },
  { ic: 66, ad: '75 mm', label: '75 mm (2½ inç)' },
  { ic: 79.2, ad: '90 mm', label: '90 mm (3 inç)' },
  { ic: 96.8, ad: '110 mm', label: '110 mm (4 inç)' },
]);
export const HW_C = 140; // Hazen-Williams pürüzlülük katsayısı, plastik boru
export const FITTING = 1.1; // dirsek, vana ve ek parçalar için boru kaybına %10
export const SU_PAY = 1.15; // toplam basma yüksekliğine %15 güvenlik payı
export const BAR_M = 10.2; // 1 bar ≈ 10,2 metre su sütunu
export const SUCTION_MAX = 7; // yüzey pompaları için güvenli emiş sınırı (m)
export const SUCTION_DEFAULT = 6; // emiş derinliği açıklamada yazmıyorsa varsayılan (m)

/** Gereken debi (m³/saat = ton/saat): bir günde sulanacak dönüm × dönüme ton ÷ günlük çalışma saati. */
export const suDebi = (donum, ton, saat) => (donum * ton) / saat;

/**
 * Toplam basma yüksekliği. Q: m³/saat, emis / cik: m, boy: boru uzunluğu m, ic: iç çap mm, bar: çıkış basıncı.
 * Boru kaybı Hazen-Williams (SI): hf = 10,67 · L · q^1,852 / (C^1,852 · d^4,8704), q m³/sn, d m.
 */
export function suHesap({ Q, emis, cik, boy, ic, bar }) {
  const q = Q / 3600;
  const d = ic / 1000;
  const hiz = q / ((Math.PI * d * d) / 4);
  const surt = (FITTING * 10.67 * boy * q ** 1.852) / (HW_C ** 1.852 * d ** 4.8704);
  const basinc = bar * BAR_M;
  const H = (emis + cik + surt + basinc) * SU_PAY;
  return { Q, hiz, surt, basinc, statik: emis + cik, H };
}

/**
 * Pompanın Q debisinde tahmini basma yüksekliği. Etiketteki en yüksek basma (kapalı vana, p.h) ve en yüksek debi (p.q) aynı anda
 * elde edilmez; santrifüj pompa eğrisi parabolle yaklaşık alınır: H(Q) = h · (1 − (Q / q)²).
 */
export const pumpHeadAt = (p, Q) => p.h * (1 - (Q / p.q) ** 2);
/** Güvenli emiş derinliği: açıklamadaki değer (en çok 7 m); yazmıyorsa 6 m. */
export const pumpSuction = (p) => Math.min(Number.isFinite(p.e) ? p.e : SUCTION_DEFAULT, SUCTION_MAX);
/** Suyun borudaki hızı (m/sn): Q m³/saat, ic iç çap mm. */
export const pipeSpeed = (Q, ic) => Q / 3600 / ((Math.PI * (ic / 1000) ** 2) / 4);
/** Bu debide suyu en çok 1,5 m/sn ile taşıyan en küçük boru (PIPES sırası), en az `min` sırası (pompanın ağzı). */
export function pipeFor(Q, min = 0) {
  for (let i = Math.max(0, min); i < PIPES.length; i++) if (pipeSpeed(Q, PIPES[i].ic) <= 1.5) return i;
  return PIPES.length - 1;
}
// Ürün sayfasında ilk açılışta gereken debi, pompanın en yüksek debisinin bu payı (eğride en yüksek basmanın %75'i kalır).
export const PUMP_DEMO_SHARE = 0.5;
/** Pompa ağzı (inç) → aynı çaptaki PE boru sırası. */
export const PIPE_FOR_INCH = Object.freeze({ 1: 0, 1.5: 2, 2: 3, 3: 5, 4: 6 });
/** Ürün sayfası başlangıç değerleri: { debi (m³/saat, 0,5'e yuvarlı) | null, pipe (PIPES sırası) }. */
export function pumpDefaults(spec) {
  const min = spec?.inc && PIPE_FOR_INCH[spec.inc] !== undefined ? PIPE_FOR_INCH[spec.inc] : 0;
  if (!spec?.q) return { debi: null, pipe: min || 4 };
  const debi = Math.max(0.5, Math.round(spec.q * PUMP_DEMO_SHARE * 2) / 2);
  return { debi, pipe: pipeFor(debi, min) };
}

/** Dalgıç pompa: emiş sınırı yoktur (pompa suyun içindedir); yalnız debi ve o debideki basma yüksekliği. */
export const dalgicFits = (p, r) => r.Q < p.q && pumpHeadAt(p, r.Q) >= r.H;

// Hidrofor (basınçlı su pompası, ev / bağ evi / tekne / karavan): aynı anda açık çıkışların akışı ve çıkışta istenen basınç.
export const HYD_PAY = 1.15; // boru, ek parça ve vana kaybı için basınca %15 pay
export const HYD_PRIME_DEFAULT = 1.5; // kendinden emiş yazmıyorsa güvenli sayılan emiş (m)
/**
 * n: aynı anda açık çıkış, lpm: bir çıkışın akışı (L/dk), yuk: pompadan en yüksek çıkışa yükseklik (m), bar: çıkışta istenen basınç.
 * Gereken akış = n × lpm; pompanın bu akışta vermesi gereken basınç = (bar + yükseklik ÷ 10,2) × 1,15.
 */
export function hidroforHesap({ n, lpm, yuk, bar }) {
  return { Q: n * lpm, P: (bar + yuk / BAR_M) * HYD_PAY };
}
/**
 * Hidroforun Q akışındaki tahmini basıncı. Katalogdaki en yüksek akış (s.lpm) ile kapanma basıncı (s.bar) aynı anda elde edilmez.
 * - Diyaframlı (hacimsel, 12/24 V tekne/karavan) pompa (s.dc): basınç en yüksek akışın %60'ına kadar yaklaşık kapanma basıncında
 *   kalır, sonra en yüksek akışta kapanma basıncının yarısına doğrusal iner.
 * - Santrifüj (220/380 V) hidrofor: parabol, P(Q) = bar · (1 − (Q / lpm)²).
 * Q en yüksek akışı aşarsa 0.
 */
export const HYD_FLAT = 0.6;
export const HYD_END = 0.5;
export function hydPressureAt(s, Q) {
  if (Q >= s.lpm) return 0;
  if (!s.dc) return s.bar * (1 - (Q / s.lpm) ** 2);
  const knee = HYD_FLAT * s.lpm;
  return Q <= knee ? s.bar : s.bar * (1 - ((1 - HYD_END) * (Q - knee)) / (s.lpm - knee));
}
export const hydSuction = (s) => (Number.isFinite(s.prime) ? s.prime : HYD_PRIME_DEFAULT);
/** Hidrofor bu işe yeter mi: akış en yüksek akıştan küçük, o akıştaki basınç gerekenden büyük ve emiş (depo pompanın altındaysa) yeter. */
export const hydFits = (s, r, emis = 0) => r.Q < s.lpm && hydPressureAt(s, r.Q) >= r.P - 1e-9 && emis <= hydSuction(s);
/** Basınç açığı bu oranın içindeyse sonuç "sınırda" sayılır (kesin "yetmez" yerine üretici tablosuna bakılması önerilir). */
export const HYD_MARGIN = 0.3;
/** Tekne/karavan hidroforunda ürün sayfası başlangıç değerleri: çıkış başına akış (en çok 4 L/dk) ve en yüksek akışın %80'ine sığan çıkış sayısı. */
export function hydDefaults(s) {
  if (!s?.lpm) return { n: 1, lpm: 4 };
  const use = 0.8 * s.lpm;
  const lpm = use >= 4 ? 4 : Math.max(0.5, Math.floor(use * 2) / 2);
  return { n: Math.max(1, Math.min(10, Math.floor(use / lpm + 1e-9))), lpm };
}

/** Pompa bu işe yeter mi: emiş derinliği, debi ve o debideki basma yüksekliği. */
export const pumpFits = (p, r, emis) => pumpSuction(p) >= emis && r.Q < p.q && pumpHeadAt(p, r.Q) >= r.H;

// ---------------------------------------------------------------------------------------------------------------------------
// Jeneratör gücü
// ---------------------------------------------------------------------------------------------------------------------------

export const JEN_PF = 0.8; // güç katsayısı: W ÷ 800 = kVA
export const JEN_PAY = 1.2; // %20 güvenlik payı
export const SURGE = 3; // motorlu cihaz kalkışta çalışma gücünün yaklaşık 3 katını çeker (ek 2 kat)

/** Hazır cihaz listesi (yaklaşık değerler; kullanıcı etiketteki watt değerini yazabilir). */
export const DEVICES = Object.freeze([
  { id: 'ay', ad: 'Aydınlatma', alt: 'LED lambalar, toplam', w: 100, motor: false, on: true },
  { id: 'tv', ad: 'Televizyon ve modem', w: 150, motor: false, on: true },
  { id: 'bz', ad: 'Buzdolabı', w: 150, motor: true, on: true },
  { id: 'kb', ad: 'Kombi', w: 150, motor: true },
  { id: 'hd', ad: 'Hidrofor', alt: '1 HP yaklaşık 750 W', w: 750, motor: true, on: true },
  { id: 'dp', ad: 'Dalgıç pompa', alt: '2 HP yaklaşık 1.500 W', w: 1500, motor: true, faz: true },
  { id: 'sg', ad: 'Süt sağım makinesi', w: 750, motor: true, faz: true },
  { id: 'kl', ad: 'Klima', w: 1200, motor: true },
  { id: 'ea', ad: 'El aletleri', alt: 'Matkap, taşlama', w: 1000, motor: true },
  { id: 'is', ad: 'Elektrikli ısıtıcı veya ocak', w: 2000, motor: false },
  { id: 'bs', ad: 'Başka bir cihaz', w: 1000, motor: true, faz: true, tur: true },
]);

/**
 * Gereken en az sürekli güç (kVA). list: [{ ad, a (adet), w (watt, bir cihazın), motor, f3 (380 V) }].
 * 1) Çalışma güçleri toplanır; en büyük motorlu cihazın kalkışı için 2 × watt eklenir (aynı anda tek motor kalkar).
 * 2) 380 V cihaz varsa jeneratör trifazedir: 220 V cihazlar fazlara dengeli dağıtılır (büyükten küçüğe, en az yüklü faza);
 *    her faz = o fazın 220 V yükü + 380 V yükün üçte biri + kalkış payı (o fazdaki en büyük 220 V motorun 2 katı ya da en büyük
 *    380 V motorun 2 katının üçte biri, hangisi büyükse). Trifaze jeneratörün bir fazı toplam gücün üçte birini verir: en yüklü
 *    fazın 3 katı toplamdan büyükse sonucu o belirler.
 *    (Düzeltme: önizlemedeki hesap en yüklü faza 380 V yükün payını eklemiyordu.)
 * 3) W ÷ 800 (0,8 güç katsayısı) = kVA; üzerine %20 pay.
 */
export function jenHesap(list) {
  let top = 0;
  let enk = 0;
  let enkAd = '';
  let tri = false;
  let r380 = 0;
  let m380 = 0;
  const tek = [];
  for (const d of list) {
    const a = Math.max(0, Math.round(d.a));
    top += a * d.w;
    if (d.motor && d.w > enk) { enk = d.w; enkAd = d.ad; }
    if (d.f3) {
      tri = true;
      r380 += a * d.w;
      if (d.motor) m380 = Math.max(m380, d.w);
    } else for (let i = 0; i < a; i++) tek.push([d.w, d.motor]);
  }
  const kalkis = top + (SURGE - 1) * enk;
  const ham = (kalkis / (1000 * JEN_PF)) * JEN_PAY;
  let enYuklu = 0;
  let fazKva = 0;
  if (tri) {
    const faz = [[0, 0], [0, 0], [0, 0]]; // [220 V yük, fazdaki en büyük 220 V motor]
    tek.sort((p, q) => q[0] * (q[1] ? SURGE : 1) - p[0] * (p[1] ? SURGE : 1)).forEach(([w, m]) => {
      const f = faz.reduce((p, q) => (q[0] + 2 * q[1] < p[0] + 2 * p[1] ? q : p));
      f[0] += w;
      if (m) f[1] = Math.max(f[1], w);
    });
    enYuklu = Math.max(...faz.map(([w, m]) => w + r380 / 3 + Math.max((SURGE - 1) * m, ((SURGE - 1) * m380) / 3)));
    fazKva = ((3 * enYuklu) / (1000 * JEN_PF)) * JEN_PAY;
  }
  const kva = Math.max(ham, fazKva);
  return { top, enk, enkAd, kalkis, tri, enYuklu, fazBelirledi: fazKva > ham, kva, yuk: yukari(kva * 10) / 10 };
}

/** Jeneratör bu yükü taşır mı: sürekli güç (kVA) ≥ gereken; 380 V gerekiyorsa trifaze olmalı. */
export const genFits = (g, r) => g.s >= r.kva - 1e-9 && (!r.tri || g.t === 3);

// ---------------------------------------------------------------------------------------------------------------------------
// Fidan sayısı
// ---------------------------------------------------------------------------------------------------------------------------

export const FIDAN_URUN = Object.freeze([
  { v: '6x6', label: 'Zeytin, 6 x 6 m' },
  { v: '8x8', label: 'Ceviz, 8 x 8 m' },
  { v: '6x5', label: 'Badem, 6 x 5 m' },
  { v: '5x5', label: 'Fındık, 5 x 5 m' },
  { v: '3x1,5', label: 'Bağ, 3 x 1,5 m' },
  { v: '', label: 'Kendi aralığım' },
]);
/** Çukur çapı (mm): tüplü fidan 200, açık köklü 250–300 (sert toprakta 250), bağ/çit direği 100–150. */
export const burguCap = (kok, sert) => ({ tup: [200, 200], acik: [250, sert ? 250 : 300], direk: [100, 150] }[kok] || [200, 200]);

/** m2: dikilecek alan (m²), a × b: sıra arası × sıra üzeri (m), pay: yol/kenar %, yed: yedek %. */
export function fidanHesap({ m2, a, b, pay, yed, kok, sert }) {
  const net = m2 * (1 - pay / 100);
  const adet = asagi(net / (a * b));
  const ye = Math.max(0, yukari((adet * yed) / 100));
  const [c1, c2] = burguCap(kok, sert);
  return { m2, adet, ye, toplam: adet + ye, donumBasi: 1000 / (a * b), c1, c2, ne: kok === 'direk' ? 'direk' : 'fidan' };
}
/** Burgu makinesi bu çukura uyar mı: çaplarından biri aralıkta; sert toprakta ≥3 HP ve (direk değilse) çift helezon. */
export const augerFits = (p, r, { kok, sert }) => (p.c || []).some((c) => c >= r.c1 && c <= r.c2) && (!sert || ((p.g || 0) >= 3 && (kok === 'direk' || p.cift)));

// ---------------------------------------------------------------------------------------------------------------------------
// İlaçlama ayarı
// ---------------------------------------------------------------------------------------------------------------------------

/** Tarlada dönüme atılan su (litre): 60 × dakikadaki su (L) ÷ hız (km/saat) ÷ iş genişliği (m). */
export const litreDonum = (dk, hiz, gen) => (60 * dk) / (hiz * gen);

/**
 * su: toplam su (L), depo: depo hacmi (L), doz: etiket dozu (ml ya da g; 0 = yazılmadı), tur: 'yuz' (100 L suya) | 'donum',
 * alan: dönüm (tur 'donum' ise gerekir).
 */
export function ilacHesap({ su, depo, doz = 0, tur = 'yuz', alan = 0 }) {
  const tam = asagi(su / depo);
  const artan = su - tam * depo;
  const kal = artan > 1e-6 ? artan : 0;
  const sayac = tam + (kal ? 1 : 0);
  const topDoz = doz ? (tur === 'yuz' ? (doz * su) / 100 : doz * alan) : 0;
  const lt = su > 0 ? topDoz / su : 0;
  return { su, depo, tam, kal, sayac, topDoz, tamIlac: lt * depo, sonIlac: lt * kal };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Hasat makinesi kazancı
// ---------------------------------------------------------------------------------------------------------------------------

/** Makinenin günlük gerçekleşen kapasitesi (kg): saatlik (ks) ya da 8 saatlik günlük (kg) kapasite × saat × oran. */
export const makineGunluk = (m, saat, oran) => (m.ks ? m.ks * saat : (m.kg * saat) / 8) * oran;

/**
 * kg: toplanacak ürün; elle: yevmiye × kişi; gün sayıları yukarı yuvarlanır (yevmiye tam gün ödenir).
 * m: { ks | kg, f (fiyat) }. Dönüş: makineli gün, tutar, hasat başına kazanç ve kendini çıkarma (hasat sayısı).
 */
export function hasatHesap({ kg, yev, eEkip, eKg, mEkip, saat, oran, gider, ek = 0 }, m) {
  const eGun = yukari(kg / (eKg * eEkip));
  const eTop = eGun * eEkip * yev;
  const gk = makineGunluk(m, saat, oran);
  const gun = yukari(kg / gk);
  const top = gun * (mEkip * yev + gider);
  const kaz = eTop - top;
  const bedel = (m.f || 0) + ek;
  return { eGun, eTop, gk, gun, top, kaz, bedel, sezon: kaz > 0 ? yukari(bedel / kaz) : 0 };
}

/** Kendini en çabuk çıkaranlar önce; eşitlikte ilk hasatta daha çok kazandıran; kazandırmayanlar sonda. */
export const hasatSira = (a, b) => (b.kaz > 0) - (a.kaz > 0) || (a.kaz > 0 ? a.sezon - b.sezon || b.kaz - b.bedel - (a.kaz - a.bedel) : b.kaz - a.kaz);
