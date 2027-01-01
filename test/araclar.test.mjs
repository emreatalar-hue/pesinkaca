// Hesaplama araçları (lib/araclar): formüller (bilinen değerler), ürün → araç eşlemesi ve ürün bilgisinden değer okuma.
// Çalıştırma: node --test test/araclar.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const H = await import('../lib/araclar/hesap.js');
const U = await import('../lib/araclar/urun.js');
const S = await import('../lib/araclar/sayi.js');
const T = await import('../lib/araclar/tools.js');
const K = await import('../lib/araclar/katalog.js');
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const near = (a, b, eps = 0.01) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);

test('sayı okuma ve yazma', () => {
  assert.equal(S.sayi('2,5'), 2.5);
  assert.equal(S.sayi('2.5'), 2.5);
  assert.equal(S.sayi('1.500'), 1500);
  assert.equal(S.sayi('12.000,75'), 12000.75);
  assert.equal(S.sayi(' 7 '), 7);
  assert.ok(Number.isNaN(S.sayi('')));
  assert.ok(Number.isNaN(S.sayi('abc')));
  assert.ok(Number.isNaN(S.sayi('1,2,3')));
  assert.equal(S.tr(1234.5, 1), '1.234,5');
  assert.equal(S.tl(12345.6), '12.346\u00a0TL');
  assert.deepEqual(S.check('5', { min: 1, max: 10 }), { v: 5, err: '' });
  assert.match(S.check('0', { min: 1, max: 10 }).err, /1 ile 10 arasında bir sayı/);
  assert.match(S.check('2,5', { min: 1, max: 10, int: true }).err, /tam sayı/);
  assert.deepEqual(S.check('', { min: 1, max: 10, optional: true }), { v: null, err: '' });
  assert.equal(S.yukari(8.0000000001), 8);
  assert.equal(S.asagi(399.9999999999), 400);
});

test('su motoru: örnek 5 dönüm × 20 ton / 6 saat, 4 + 8 m, 75 mm × 100 m ≈ 18 m', () => {
  const Q = H.suDebi(5, 20, 6);
  near(Q, 16.667, 0.001);
  const r = H.suHesap({ Q, emis: 4, cik: 8, boy: 100, ic: 66, bar: 0 });
  near(r.surt, 3.32, 0.02); // Hazen-Williams, C = 140, %10 ek parça
  near(r.hiz, 1.35, 0.01);
  assert.equal(S.yukari(r.H), 18);
  // 1,5 bar damla: + 15,3 m × 1,15
  const d = H.suHesap({ Q, emis: 4, cik: 8, boy: 100, ic: 66, bar: 1.5 });
  near(d.H - r.H, 1.5 * 10.2 * 1.15, 0.001);
  // Çap büyüyünce sürtünme düşer
  assert.ok(H.suHesap({ Q, emis: 4, cik: 8, boy: 100, ic: 79.2, bar: 0 }).surt < r.surt / 2);
  // Pompa eğrisi: 32 m³/h, 30 m pompa 16,7 m³/h'te ≈ 21,9 m basar
  const p = { q: 32, h: 30, e: 8 };
  near(H.pumpHeadAt(p, Q), 21.86, 0.02);
  assert.equal(H.pumpSuction(p), 7, 'emiş en çok 7 m sayılır');
  assert.equal(H.pumpSuction({ q: 1, h: 1, e: null }), 6, 'yazmıyorsa 6 m');
  assert.equal(H.pumpFits(p, r, 4), true);
  assert.equal(H.pumpFits(p, r, 7.5), false, 'derin kuyu');
  assert.equal(H.pumpFits({ q: 16, h: 100 }, r, 4), false, 'debi yetmez');
  assert.equal(H.pumpFits({ q: 20, h: 30 }, r, 4), false, 'bu debide 9 m basar');
});

test('su motoru: ürün sayfası başlangıç değerleri (debinin yarısı, uygun boru)', () => {
  const d = H.pumpDefaults({ q: 32, h: 30, e: 8, inc: 2 });
  assert.equal(d.debi, 16);
  assert.ok(H.PIPES[d.pipe].ic >= 55.4, 'en az 2 inç ağız');
  assert.ok(H.pipeSpeed(d.debi, H.PIPES[d.pipe].ic) <= 1.5);
  // Varsayılan yük (4 + 8 m, 100 m boru) ile küçük motor hemen "yetmez" demez
  const r = H.suHesap({ Q: d.debi, emis: 4, cik: 8, boy: 100, ic: H.PIPES[d.pipe].ic, bar: 0 });
  assert.equal(H.pumpFits({ q: 32, h: 30, e: 8 }, r, 4), true);
  // Büyük ihtiyaçta dürüst sonuç
  assert.equal(H.pumpFits({ q: 32, h: 30, e: 8 }, H.suHesap({ Q: 30, emis: 4, cik: 8, boy: 100, ic: 66, bar: 0 }), 4), false);
  assert.deepEqual(H.pumpDefaults(null), { debi: null, pipe: 4 });
  assert.equal(H.pumpDefaults({ q: 96, h: 25, inc: 4 }).pipe, 6);
  assert.equal(H.pipeFor(500), H.PIPES.length - 1);
  assert.equal(H.FIDAN_URUN.at(-1).label, 'Kendi aralığım');
});

test('dalgıç pompa ve hidrofor formülleri', () => {
  // Dalgıç: emiş sınırı yok, yük dinamik su seviyesinden
  const r = H.suHesap({ Q: 5, emis: 30, cik: 2, boy: 60, ic: 44, bar: 0 });
  assert.ok(r.H > 32 * 1.15);
  assert.equal(H.dalgicFits({ q: 10, h: 80 }, r), true, '30 m derinlik dalgıçta sorun değil');
  assert.equal(H.pumpFits({ q: 10, h: 80, e: 7 }, r, 30), false, 'yüzey motoru 30 m çekemez');
  assert.equal(H.dalgicFits({ q: 10, h: 40 }, r), false, '5 m³/saatte 30 m basar, yetmez');
  assert.equal(H.dalgicFits({ q: 4, h: 200 }, r), false, 'debi yetmez');
  // Hidrofor: 2 çıkış × 6 L/dk, 3 m yükseklik, 1,5 bar
  const h = H.hidroforHesap({ n: 2, lpm: 6, yuk: 3, bar: 1.5 });
  assert.equal(h.Q, 12);
  assert.equal(h.Qneed, undefined, 'ayrı akış payı yok: eğri denetimi');
  near(h.P, (1.5 + 3 / 10.2) * 1.15, 1e-9);
  const tooflo = { lpm: 11.3, bar: 3.1, prime: 1.8 };
  assert.equal(H.hydFits(tooflo, h, 0.5), false, 'akış yetmez');
  const one = H.hidroforHesap({ n: 1, lpm: 6, yuk: 3, bar: 1.5 });
  assert.equal(H.hydFits(tooflo, one, 0.5), true);
  assert.equal(H.hydFits(tooflo, one, 2), false, 'kendinden emiş 1,8 m');
  assert.equal(H.hydFits({ lpm: 11.3, bar: 1.7 }, H.hidroforHesap({ n: 1, lpm: 6, yuk: 3, bar: 2 }), 0), false, 'basınç yetmez');
  assert.equal(H.hydSuction({ lpm: 10, bar: 2 }), 1.5, 'yazmıyorsa 1,5 m');
  // Eğri: P(Q) = bar · (1 − (Q / lpm)²); gerçek pompalar (açıklamalardan okunan değerler)
  const parMax3 = { lpm: 11, bar: 25 / 14.5, prime: 2 };
  const vetus20 = { lpm: 20, bar: 4.2 };
  near(H.hydPressureAt(tooflo, 6), 3.1 * (1 - (6 / 11.3) ** 2), 1e-9);
  near(H.hydPressureAt(vetus20, 12), 4.2 * 0.64, 1e-9);
  // 2 çıkış × 6 L/dk, 1,5 bar + 3 m → 2,06 bar gerekir: yalnız Vetus WP 20 (12 L/dk'da ~2,69 bar)
  assert.equal(H.hydFits(vetus20, h, 0), true);
  assert.equal(H.hydFits(parMax3, h, 0), false, 'en yüksek akışın üstünde');
  // Tek çıkış: Tooflo 6 L/dk'da ~2,23 bar ≥ 2,06 → yeter; PAR-Max 3 ~1,21 bar → yetmez
  assert.equal(H.hydFits(parMax3, one, 0), false);
  // Sınırda pompa: akışı ve basıncı ayrı ayrı yetse de eğride yetmez (eski ayrı denetim "yeter" derdi)
  const edge = { lpm: 13, bar: 2.2 };
  const need = H.hidroforHesap({ n: 2, lpm: 5, yuk: 0, bar: 1.8 }); // 10 L/dk, 2,07 bar
  assert.ok(edge.lpm >= need.Q * 1.2 && edge.bar >= need.P, 'eski kurala göre yeterdi');
  assert.equal(H.hydFits(edge, need, 0), false);
  // Düşük basınçlı tekne kullanımı: 1 bar, 0 m → PAR-Max 3 yeter
  assert.equal(H.hydFits(parMax3, H.hidroforHesap({ n: 1, lpm: 6, yuk: 0, bar: 1 }), 0), true);
});

test('hidrofor: diyaframlı (12/24 V) eğri ve gerçek tekne pompaları', () => {
  // Açıklamalardan okunan değerler (pesinkaca.com, 2027-01-01)
  const P = {
    parMax1: { lpm: 3.8, bar: 35 / 14.5, dc: true },
    parMax3: { lpm: 11, bar: 25 / 14.5, dc: true },
    hd4: { lpm: 15, bar: 40 / 14.5, dc: true },
    hd5: { lpm: 18.9, bar: 40 / 14.5, dc: true },
    hd6: { lpm: 22.7, bar: 40 / 14.5, dc: true },
    osculati3: { lpm: 3, bar: 2.45, dc: true },
  };
  // Diyaframlı: %60'a kadar düz, en yüksek akışta yarısı
  near(H.hydPressureAt(P.parMax3, 6.6), P.parMax3.bar, 1e-9);
  near(H.hydPressureAt(P.parMax3, 10.999999), P.parMax3.bar * 0.5, 1e-5);
  assert.equal(H.hydPressureAt(P.parMax3, 11), 0);
  // Santrifüj (220 V) parabol aynen
  near(H.hydPressureAt({ lpm: 40, bar: 4 }, 20), 3, 1e-9);
  // Tekne varsayılanları: 1 bar, 1 m, çıkış başına en çok 4 L/dk
  const boat = (n, lpm = 4) => H.hidroforHesap({ n, lpm, yuk: 1, bar: 1 });
  assert.equal(H.hydFits(P.parMax3, boat(2), 0), true, 'PAR-Max 3: 2 çıkış');
  for (const [k, n] of [['hd4', 3], ['hd5', 4], ['hd6', 5]]) assert.equal(H.hydFits(P[k], boat(n), 0), true, `${k}: ${n} çıkış`);
  assert.equal(H.hydFits(P.hd4, boat(4), 0), false, 'HD4: 16 L/dk en yüksek akışı aşar');
  // Küçük pompalar tek çıkışta (varsayılan akış pompaya göre: %80'i, 4 L/dk'yı aşmaz)
  for (const k of ['parMax1', 'osculati3']) {
    const d = H.hydDefaults(P[k]);
    assert.equal(d.n, 1, k);
    assert.ok(d.lpm <= 0.8 * P[k].lpm && d.lpm <= 4, k);
    assert.equal(H.hydFits(P[k], boat(1, d.lpm), 0), true, k);
  }
  assert.deepEqual(H.hydDefaults(P.parMax3), { n: 2, lpm: 4 });
  assert.deepEqual(H.hydDefaults(P.hd6), { n: 4, lpm: 4 });
  assert.deepEqual(H.hydDefaults(null), { n: 1, lpm: 4 });
  // Küçük pompa çok çıkışa yetmez
  assert.equal(H.hydFits(P.parMax1, boat(4), 0), false);
  assert.equal(H.hydFits(P.parMax3, boat(4), 0), false);
  // Ev tipi değerlerde (2 × 6 L/dk, 1,5 bar, 3 m) PAR-Max 3 yine yetmez (12 L/dk > 11)
  assert.equal(H.hydFits(P.parMax3, H.hidroforHesap({ n: 2, lpm: 6, yuk: 3, bar: 1.5 }), 0), false);
  assert.equal(H.HYD_MARGIN, 0.3);
});

test('jeneratör: örnek 750 W hidrofor + 150 buzdolabı + 100 lamba + 150 TV ≈ 4 kVA', () => {
  const r = H.jenHesap([
    { ad: 'hidrofor', a: 1, w: 750, motor: true },
    { ad: 'buzdolabı', a: 1, w: 150, motor: true },
    { ad: 'aydınlatma', a: 1, w: 100, motor: false },
    { ad: 'televizyon', a: 1, w: 150, motor: false },
  ]);
  assert.equal(r.top, 1150);
  assert.equal(r.kalkis, 2650);
  assert.equal(r.enkAd, 'hidrofor');
  near(r.kva, 3.975, 1e-9);
  assert.equal(r.yuk, 4);
  assert.equal(r.tri, false);
  // Motorsuz yük: kalkış payı yok, 2.000 W ısıtıcı → 2000 / 800 × 1,2 = 3 kVA
  const h = H.jenHesap([{ ad: 'ısıtıcı', a: 1, w: 2000, motor: false }]);
  assert.equal(h.kalkis, 2000);
  near(h.kva, 3, 1e-9);
  // Adet: 3 × 100 W lamba
  assert.equal(H.jenHesap([{ ad: 'lamba', a: 3, w: 100 }]).top, 300);
});

test('jeneratör: trifaze — 380 V yükün üçte biri her faza eklenir (önizlemedeki eksik düzeltildi)', () => {
  // 3 kW 380 V pompa + üç 2 kW 220 V ısıtıcı: her faz 2000 + 1000 + kalkış 2000 = 5000 W → 3 × 5000 = 15000 = toplam kalkış
  const a = H.jenHesap([{ ad: 'pompa', a: 1, w: 3000, motor: true, f3: true }, { ad: 'ısıtıcı', a: 3, w: 2000 }]);
  assert.equal(a.tri, true);
  assert.equal(a.enYuklu, 5000);
  near(a.kva, 22.5, 1e-9);
  // Tek büyük 220 V yük trifazede fazı belirler: 750 W 380 V + 4 kW 220 V ısıtıcı → faz 4000 + 250 + 500 = 4750 W
  const b = H.jenHesap([{ ad: 'pompa', a: 1, w: 750, motor: true, f3: true }, { ad: 'ısıtıcı', a: 1, w: 4000 }]);
  assert.equal(b.enYuklu, 4750);
  assert.equal(b.fazBelirledi, true);
  near(b.kva, (3 * 4750) / 800 * 1.2, 1e-9);
  // Önizlemedeki hesap 380 V payını eklemeseydi faz 4000 W olurdu: düzeltilmiş sonuç daha büyük.
  assert.ok(b.kva > (3 * 4000) / 800 * 1.2);
  assert.equal(H.genFits({ s: 22, t: 3 }, b), true);
  assert.equal(H.genFits({ s: 22, t: 1 }, b), false, 'trifaze gerekir');
  assert.equal(H.genFits({ s: 10, t: 3 }, b), false);
});

test('fidan: 10 dönüm 5 × 5 = 400 fidan; tablo değerleri; burgu çapı', () => {
  const r = H.fidanHesap({ m2: 10000, a: 5, b: 5, pay: 0, yed: 5, kok: 'tup', sert: false });
  assert.deepEqual([r.adet, r.ye, r.toplam, r.donumBasi, r.c1, r.c2, r.ne], [400, 20, 420, 40, 200, 200, 'fidan']);
  // Sayfadaki tablo (1 dönüm / 10 dönüm)
  for (const [a, b, one, ten] of [[3, 1.5, 222, 2222], [4, 4, 62, 625], [6, 5, 33, 333], [6, 6, 27, 277], [7, 7, 20, 204], [8, 8, 15, 156], [10, 10, 10, 100]]) {
    assert.equal(H.fidanHesap({ m2: 1000, a, b, pay: 0, yed: 0, kok: 'tup' }).adet, one, `${a}x${b}`);
    assert.equal(H.fidanHesap({ m2: 10000, a, b, pay: 0, yed: 0, kok: 'tup' }).adet, ten, `${a}x${b}`);
  }
  // Yol payı %10 → 360; yedek yukarı yuvarlanır
  const p = H.fidanHesap({ m2: 10000, a: 5, b: 5, pay: 10, yed: 3, kok: 'acik', sert: true });
  assert.equal(p.adet, 360);
  assert.equal(p.ye, 11);
  assert.deepEqual([p.c1, p.c2], [250, 250]);
  assert.deepEqual(H.burguCap('acik', false), [250, 300]);
  assert.deepEqual(H.burguCap('direk', true), [100, 150]);
  const d = H.fidanHesap({ m2: 1000, a: 3, b: 2, pay: 0, yed: 0, kok: 'direk' });
  assert.equal(d.ne, 'direk');
  // Burgu uygunluğu
  const r2 = { c1: 250, c2: 300 };
  assert.equal(H.augerFits({ c: [300], g: 3.1, cift: true }, r2, { kok: 'acik', sert: true }), true);
  assert.equal(H.augerFits({ c: [300], g: 2.2, cift: true }, r2, { kok: 'acik', sert: true }), false, 'sert toprakta 3 HP altı');
  assert.equal(H.augerFits({ c: [300], g: 4, cift: false }, r2, { kok: 'acik', sert: true }), false, 'sert toprakta tek helezon');
  assert.equal(H.augerFits({ c: [200], g: 4, cift: true }, r2, { kok: 'acik', sert: false }), false, 'çap dışı');
});

test('ilaçlama: 100 ağaç × 5 L, 200 L depo, 100 L suya 50 ml', () => {
  const r = H.ilacHesap({ su: 500, depo: 200, doz: 50, tur: 'yuz' });
  assert.deepEqual([r.tam, r.kal, r.sayac, r.topDoz, r.tamIlac, r.sonIlac], [2, 100, 3, 250, 100, 50]);
  // Dönüme doz: 5 dönüm × 80 ml = 400 ml; 400 L su, 200 L depo → iki tam depo, depoya 200 ml
  const d = H.ilacHesap({ su: 400, depo: 200, doz: 80, tur: 'donum', alan: 5 });
  assert.deepEqual([d.tam, d.kal, d.sayac, d.topDoz, d.tamIlac], [2, 0, 2, 400, 200]);
  // Doz yazılmadıysa ilaç yok
  assert.equal(H.ilacHesap({ su: 50, depo: 200 }).topDoz, 0);
  assert.equal(H.ilacHesap({ su: 50, depo: 200 }).sayac, 1);
  // Kalibrasyon: 60 × 11 L/dk ÷ 6 km/saat ÷ 8 m = 13,75 L/dönüm
  near(H.litreDonum(11, 6, 8), 13.75, 1e-9);
});

test('hasat: örnek 5 ton, 4 kişi × 2.000 TL, günde 3 ton makine %50 → 38.800 TL fark', () => {
  const inp = { kg: 5000, yev: 2000, eEkip: 4, eKg: 160, mEkip: 3, saat: 8, oran: 0.5, gider: 300, ek: 0 };
  const r = H.hasatHesap(inp, { kg: 3000, f: 34216 });
  assert.deepEqual([r.eGun, r.eTop, r.gk, r.gun, r.top, r.kaz, r.sezon], [8, 64000, 1500, 4, 25200, 38800, 1]);
  // Saatlik kapasite: 165 kg/saat × 8 × 0,5 = 660 kg/gün → 8 gün
  const a = H.hasatHesap(inp, { ks: 165, f: 37350 });
  assert.equal(a.gk, 660);
  assert.equal(a.gun, 8);
  assert.equal(a.kaz, 64000 - 8 * (3 * 2000 + 300));
  assert.equal(a.sezon, Math.ceil(37350 / a.kaz));
  // Kazandırmayan makine sonda
  const bad = H.hasatHesap({ ...inp, mEkip: 4 }, { ks: 20, f: 1000 });
  assert.ok(bad.kaz < 0);
  const list = [{ ...bad, id: 'x' }, { ...a, id: 'a' }, { ...r, id: 'r' }].sort(H.hasatSira);
  assert.deepEqual(list.map((x) => x.id), ['r', 'a', 'x']);
});

test('ürün → araç eşlemesi', () => {
  const f = (name, group_slug, subgroup) => U.toolFor({ name, group_slug, subgroup });
  assert.equal(f('Garden Pro WP-20 Benzinli Su Motoru 2 Parmak', 'guc-urunleri', 'su-motoru'), 'su');
  assert.equal(f('GoldMoto GM4BPT Benzinli Çamur Su Pompası 4"', 'guc-urunleri', 'su-motoru'), 'su');
  assert.equal(f('PANTEC 1500W DC POMPA', 'guc-urunleri', 'su-motoru'), null, 'DC solar pompa');
  assert.equal(f('GF-8088 Çift Motorlu Tekne-Yat-Karavan Sintine Pompa 12 V', 'guc-urunleri', 'su-motoru'), null);
  assert.equal(f('Su Pompası Çarkı', 'guc-urunleri', 'su-motoru'), null, 'yedek parça');
  assert.equal(f('Garden Pro WP-20 Benzinli Su Motoru', 'tekne-tatli-su', 'diger'), null, 'kapsam dışı kategori');
  assert.equal(f('Goldmoto GM10BJ Benzinli Marşlı Monofaze Jeneratör 10 Kva', 'guc-urunleri', 'benzinli-jenerator'), 'jen');
  assert.equal(f('GoldMoto GM17KTDJ Dizel Jeneratör 17 Kva Trifaze', 'guc-urunleri', 'dizel-jenerator'), 'jen');
  assert.equal(f('Jeneratör Yakıt Tankı', 'guc-urunleri', 'jenerator'), null, 'yedek parça sözcüğü yoksa da');
  assert.equal(f('Jeneratör Karbüratörü', 'guc-urunleri', 'jenerator'), null);
  assert.equal(f('Çift Yataklı Alternatör 10 kVA', 'guc-urunleri', 'alternator'), null);
  assert.equal(f('Çift Yataklı Alternatör 10 kVA', 'guc-urunleri', 'jenerator'), null);
  assert.equal(f('GoldMoto GM10BJ Jeneratör Alternatörü', 'guc-urunleri', 'jenerator'), null);
  assert.equal(f('GoldMoto 7 kVA NSM Alternatörlü Monofaze Benzinli Jeneratör', 'guc-urunleri', 'benzinli-jenerator'), 'jen');
  assert.equal(f('Jeneratör Alternatörü 5 kVA', 'guc-urunleri', 'jenerator'), null);
  assert.equal(f("GoldMoto GM7BJE 6,6 kVA AVR'li Monofaze Benzinli Jeneratör", 'guc-urunleri', 'benzinli-jenerator'), 'jen', "AVR'li jeneratör parça değil");
  assert.equal(f('Jeneratör AVR Kartı', 'guc-urunleri', 'jenerator'), null);
  // Tekne jeneratörleri
  assert.equal(f('WhisperPower Piccolo Serisi Marin Jeneratörler (1555005B)', 'tekne-jenerator', 'diger'), 'jen');
  for (const n of ['Whisper Power Montaj Tabanı - Jeneratör M-SC 6/8', 'Whisper Power PTO Kit - Model 13 diş - SAE-B, Jeneratör M-SQ 20/25', 'Whisper Power Jeneratörler için Yedek Parça Setleri - Model A-Kit (1555148B)', 'Whisper Power Aksesuarlar ve opsiyonlar - Model 25 mm (1555095)']) assert.equal(f(n, 'tekne-jenerator', 'diger'), null, n);
  // Dalgıç pompa ve hidrofor (tekne tatlı su grubu dahil)
  assert.equal(f('Tooflo Hidrofor', 'tekne-tatli-su', 'hidrofor'), 'su');
  assert.equal(f('Jabsco 52520-1000 12V Tanklı hidrofor', 'tekne-tatli-su', 'hidrofor'), 'su');
  assert.equal(f('TMC Dalgıç Karavan Pompası 12V 100GPH 1,9M Kablolu', 'tekne-tatli-su', 'hidrofor'), 'su');
  // Karavan / tank içi 12–24 V dalgıç pompa derin kuyu pompası değil: hidrofor gibi hesaplanır
  for (const n of ['TMC dalgıç - karavan pompası', 'TMC dalgıç - karavan pompası 12V100GPH', 'TMC Dalgıç-Karavan Pompası 100GPH 24V 1,9M Kablolu', 'Tank İçi Dalgıç Pompa 12 V']) assert.equal(U.pumpKind(n), 'hidrofor', n);
  assert.equal(U.pumpKind('Dalgıç Pompa 1,5 HP 20 Kademe'), 'dalgic');
  assert.equal(f('Jabsco Membranlı Tanklı Hidrofor 12V', 'tekne-tatli-su', 'hidrofor'), 'su', 'membranlı hidrofor seti');
  assert.equal(f('Hidrofor Membranı', 'tekne-tatli-su', 'hidrofor'), null, 'yedek membran');
  assert.equal(f('Genleşme Tankı 2 L', 'tekne-tatli-su', 'hidrofor'), null);
  assert.equal(f('Tooflo Hidrofor', 'tekne-tatli-su', 'musluk'), null, 'tatlı su grubunda yalnız hidrofor, pompa ve plastik tank alt kategorileri');
  assert.equal(f('Osculati Hidrofor 12V', 'tekne-tatli-su', 'plastik-su-tanklari'), 'su');
  assert.equal(f('Nuova Rade Hidrofor Switch Max. 40psi', 'tekne-tatli-su', 'hidrofor'), null, 'basınç anahtarı');
  assert.equal(f('TMC marin hidrofor için basınç otomatiği', 'tekne-tatli-su', 'hidrofor'), null);
  assert.equal(f('Tatlı Su Tankı 60 L', 'tekne-tatli-su', 'tank'), null);
  assert.equal(f('Dalgıç Pompa 1,5 HP 20 Kademe', 'bahce', 'pompa'), 'su');
  assert.equal(U.pumpKind('Tooflo Hidrofor'), 'hidrofor');
  assert.equal(U.pumpKind('Derin Kuyu Dalgıç Pompası 2 HP'), 'dalgic');
  assert.equal(U.pumpKind('Garden Pro WP-20 Benzinli Su Motoru'), 'yuzey');
  assert.equal(f('Tomking EA52P Toprak Burgu Makinası 200 mm', 'ot-toprak', 'toprak-burgu'), 'fidan');
  assert.equal(f('Garden Pro Çift Helezonlu Toprak Burgu Ucu 300 mm', 'ot-toprak', 'toprak-burgu'), 'fidan');
  assert.equal(f('Galvaniz Toprak Burgusu Uzatmalı Sondaj Aleti Çap 15 cm', 'ot-toprak', 'toprak-burgu'), null);
  assert.equal(f('Gardenpro GP200E Elektrikli İlaçlama Makinası 200 Lt', 'ilaclama', 'motorlu'), 'ilac');
  assert.equal(f('Şapka Tipi Sinek Tuzağı (720 ADET)', 'ilaclama', 'diger'), null);
  assert.equal(f('Elektrojet ES1 Otomatik İlaç Kesme Sensörü', 'ilaclama', 'aparat'), null);
  assert.equal(f('Atrax V4 Pro Teleskopik Zeytin Silkme Makinesi (240cm)', 'hasat', 'zeytin-hasat'), 'hasat');
  assert.equal(f('Kadıoğlu Vibrope Halatlı Ağaç Silkme Hasat Makinesi', 'hasat', 'silkeleme'), 'hasat');
  assert.equal(f('Zeytin Hasat Yaygısı 6x12', 'hasat', 'yaygi'), null);
  assert.equal(f('Baseh Yerden Zeytin Toplama Kirpi', 'hasat', 'zeytin-hasat'), null);
  assert.equal(f('Samsung Galaxy', 'elektronik', 'telefon'), null);
  assert.equal(U.toolFor(null), null);
});

test('su motoru değerleri: açıklamadan debi, basma, emiş, ağız', () => {
  const P = (name, description_html, attrs = {}) => U.pumpSpecs({ name, description_html, attrs });
  assert.deepEqual(
    P('Dakkin FP20 6,5 HP Benzinli Su Motoru 2 İnç (Saatte 30 m³)', '<ul><li>Debi: Saatte 30 m³ (dakikada yaklaşık 500 litre)</li><li>Emme derinliği: En fazla 7 metre</li><li>Basma yüksekliği: En fazla 32 metre</li></ul>'),
    { q: 30, h: 32, e: 7, inc: 2 }
  );
  // Liste satırları birleşik yazılsa da emiş değeri basma sayılmaz
  assert.equal(P('X Su Motoru', 'Emme derinliği: en fazla 7 metre basma yüksekliği: en fazla 32 metre. Debi: saatte 30 m³').h, 32);
  assert.deepEqual(P('Garden Pro WP-40CI Yüksek Basınçlı Döküm Su Motoru 60 mt-90 Ton/saat', '<p>Basma yüksekliği: 60 m Su emme derinliği: 7 m Maksimum debi: 90 ton/saat</p>'), { q: 90, h: 60, e: 7, inc: null });
  assert.deepEqual(P('Goldmoto GM2BP Benzinli Su Motoru', '<p>Basma kapasitesi saatte 36 ton</p><p>Basma yüksekliği 26 metre, emme derinliği 8 metre</p>'), { q: 36, h: 26, e: 8, inc: null });
  assert.equal(P('Datsu DBYP 50C-2 Yüksek Basınçlı Su Motoru 110 mt', 'basma yükü: 110 m Su emme derinliği: 7 m Maksimum debi: 22 m3/s').q, 22);
  // Yalnız L/dk: 500 L/dk = 30 m³/saat
  assert.equal(P('Y Su Motoru', 'Debi 500 lt/dk. Basma yüksekliği 25 m').q, 30);
  // Akla yatmayan değer (500 m³/h) ve çelişen değerler okunmaz
  assert.equal(P('Honda WH20 Benzinli Su Motoru', 'Maksimum basma yüksekliği: 50 metre Debi: 500 m³/h'), null);
  assert.equal(P('Z Su Motoru', 'Debi: saatte 30 m³. Debi: saatte 45 m³. Basma yüksekliği 30 m'), null);
  // Birimsiz debi okunmaz
  assert.equal(P('Gardenpro WP-30CI Su Motoru 13 Hp 80 mt', 'Maksimum debi: 40 Yağ kapasitesi 0,6'), null);
  assert.equal(P('GoldMoto Honda WB30 Benzinli Su Pompası 3 Parmak', 'saatte 60 ton. Basma yüksekliği 26 metre').inc, 3);
  assert.equal(P('Gardenpro WP-20 Benzinli Su Motoru 2x2', 'saatte 32 m3, basma yüksekliği 30 m').inc, 2);
  // Özellik tablosu da okunur
  assert.deepEqual(P('Q Su Motoru', '', { Debi: ['25 m³/saat'], 'Basma yüksekliği': ['20 m'] }), { q: 25, h: 20, e: null, inc: null });
});

test('hidrofor ve dalgıç değerleri', () => {
  const Y = (name, description_html = '', attrs = {}) => U.specsFor('su', { name, description_html, attrs });
  assert.deepEqual(Y('Tooflo Hidrofor', 'Kendinden emiş: Dikey olarak 180 cm yüksekliğe kadar kendinden emiş yapabilir. Akış hızı: 11.3 L/dakika Maksimum basınç: 45 Psi - 3.1 Bar'), { tip: 'hidrofor', lpm: 11.3, bar: 45 / 14.5, prime: 1.8, dc: false });
  const j = Y('Jabsco 52520-1000 12V Tanklı hidrofor', "Basınç anahtarı: 1,4 bar'da (20 psi) devreye girer, 2,8 bar'da (40 psi) devreden çıkar. Kendinden emiş: 3 metreye kadar. Akış: 4.8 GL/Dakika (18 L/Dakika)");
  assert.deepEqual(j, { tip: 'hidrofor', lpm: 18, bar: 2.8, prime: 3, dc: true }, 'kapanma basıncı, devreye girme değil; 12V → diyaframlı');
  const par = Y('Jabsco PAR-Max 3 Hidrofor', "Dakikada 11 litreye kadar akış sağlar. Kendinden emişli yapısı sayesinde 2-3 m'ye kadar emiş yapabilir. Akış: 2,9 GL/Dakika (11 L/Dakika) Kapatma basıncı: 25 psi (1,7 bar)");
  assert.equal(par.lpm, 11);
  near(par.bar, 25 / 14.5, 0.001);
  assert.equal(par.prime, 2, 'aralıkta küçük değer');
  assert.deepEqual(Y('Vetus WP hidrofor - Volt 12V, Kapasite (L/Dakika) 20', 'Kapasite: 20 L/dakika Basınç: 4.2 bar'), { tip: 'hidrofor', lpm: 20, bar: 4.2, prime: null, dc: true });
  assert.deepEqual(Y('Nuova Rade Hidrofor 12V. 12,5 L/Dak.', 'Gerilim: 12 V'), { tip: 'hidrofor', lpm: 12.5, bar: null, prime: null, dc: true });
  assert.equal(Y('X Hidrofor', 'Akış: 10 L/dk. Basınç (bar): 2.1').bar, 2.1);
  assert.equal(Y('X Hidrofor', "Akış: 10 L/dk. Pompa 2,8 bar (40 psi) değerinde devreden çıkar.").bar, 2.8);
  near(Y('X Hidrofor', 'Akış: 10 L/dk. Basınç anahtarı 15-25 psi').bar, 25 / 14.5, 1e-9);
  assert.equal(Y('X Hidrofor', 'Akış: 10 L/dk. Basınç anahtarı: 1,4-2,8 bar devreden çıkar').bar, 2.8);
  // GPM / GL/Dakika, "45 psi max", "Bar: 0,5-1,1"
  near(Y('X Hidrofor', 'Akış: 2,9 GL/Dakika').lpm, 2.9 * 3.785, 1e-9);
  near(Y('X Hidrofor', 'Flow 3.0 GPM, 45 psi max').bar, 45 / 14.5, 1e-9);
  near(Y('X Hidrofor', 'Flow 3.0 GPM').lpm, 3 * 3.785, 1e-9);
  assert.equal(Y('Tellarini AUTO MINI 12 Hidrofor', 'Volt: 12V Bar: 0.5-1.1 Kapasite 15 L/dk').bar, 1.1);
  // Diyaframlı mı: 12/24 V, "Volt", tekne tatlı su grubu
  assert.equal(Y('X Hidrofor', 'Akış 10 L/dk, 24 Volt').dc, true);
  assert.equal(Y('X Hidrofor 220 V', 'Akış 40 L/dk').dc, false);
  assert.equal(U.specsFor('su', { name: 'X Hidrofor', description_html: 'Akış 10 L/dk', group_slug: 'tekne-tatli-su' }).dc, true);
  assert.equal(U.pumpKind('TMC Dalgıç Pompa 12 Volt'), 'hidrofor');
  assert.equal(U.pumpKind('TMC Dalgıç Pompa 24 Volt Kablolu'), 'hidrofor');
  assert.equal(Y('TMC Dalgıç Karavan Pompası 12V', 'ayrıntılı tanıtımı hazırlanıyor'), null, 'okunamayan karavan pompası');
  assert.equal(U.suggestable('su', { tip: 'hidrofor', lpm: 12.5, bar: null }), false, 'basıncı okunmayan hidrofor önerilmez');
  assert.equal(U.suggestable('su', { tip: 'hidrofor', lpm: 11.3, bar: 3.1 }), true);
  // Dalgıç: GPH ve basma yüksekliği
  const d = Y('X Dalgıç Pompa 0,5 HP', 'Debi: 1100 GPH. Maksimum basma yüksekliği: 5 m');
  assert.equal(d.tip, 'dalgic');
  near(d.q, (1100 * 3.785) / 1000, 0.001);
  assert.equal(d.h, 5);
  // Tekne jeneratörü: özellik tablosundaki güç (pik değil)
  assert.equal(U.genSpecs({ name: 'WhisperPower Piccolo 5', attrs: { 'Çıkış gücü': ['4,2 kVA'], 'Maksimum güç': ['5 kVA'] } }).s, 4.2);
  assert.equal(U.genSpecs({ name: 'WhisperPower Piccolo 5', attrs: { Güç: ['3,6 kW'] } }).s, 3.6);
  assert.equal(U.genSpecs({ name: 'WhisperPower Piccolo 5', attrs: { 'Pik güç': ['5 kVA'] } }).s, null);
});

test('jeneratör değerleri: sürekli güç, faz, yakıt', () => {
  const G = (name, description_html = '') => U.genSpecs({ name, description_html });
  assert.equal(G('X 5 kVA Jeneratör', 'Sanayi tipi mekanik kumanda. 3 kVA').s, null, '"anma" kelime içinde aranmaz');
  assert.equal(G('X 5 kVA Jeneratör', 'Anma gücü: 4,5 kVA').s, 4.5);
  assert.deepEqual(G('Goldmoto GM10BJ Benzinli Marşlı Monofaze Jeneratör 10 Kva', "Cos φ 0,8'de en yüksek 10 kVA, sürekli 9 kVA Cos φ 1'de en yüksek 8 kW, sürekli 7,2 kW Monofaze"), { s: 9, max: 10, t: 1, y: 'Benzinli' });
  assert.deepEqual(G('GoldMoto GM17KTDJ Dizel Jeneratör 17 Kva Trifaze Marşlı Kabinli', "Kosinüs 0.8'e göre sürekli çıkış gücü: 15 kVA Kosinüs 1'e göre sürekli çıkış gücü: 12.5 kW"), { s: 15, max: 17, t: 3, y: 'Dizel' });
  // Yalnız kW: güvenli tarafta kW = kVA
  assert.equal(G('Dakkin LT3900EB 3 kW Marşlı Monofaze Benzinli Jeneratör', 'Sürekli güç: 2,8 kW Maksimum güç: 3,0 kW').s, 2.8);
  // Sürekli güç yazmıyorsa null (adındaki kVA en yüksek güçtür)
  const n = G('GoldMoto GM12DJ 10kVA Monofaze Marşlı Dizel Jeneratör', '10 kVA gücünde monofaze bir dizel jeneratördür.');
  assert.equal(n.s, null);
  assert.equal(n.max, 10);
  assert.equal(G('DJI Benzinli Jeneratör D9000I 7200w', 'DC çıkış: 7200 W').t, null);
  const d = G('Dakkin FG13700LE-1 10 kW Marşlı Trifaze ve Monofaze Benzinli Jeneratör', 'Sürekli güç: 9 kW');
  assert.equal(d.t, 3);
  assert.equal(d.dual, true);
  // Çelişen sürekli güçler okunmaz
  assert.equal(G('X 5 kVA Jeneratör', 'Sürekli güç: 4 kVA. Sürekli güç: 4,5 kVA').s, null);
});

test('burgu, ilaçlama ve hasat değerleri', () => {
  const A = (name) => U.augerSpecs({ name });
  assert.deepEqual(A('Dakkin GD590 Benzinli Toprak Burgu Makinesi Seti (10, 15 ve 20 cm Burgu Uçlu)'), { c: [100, 150, 200], g: null, cift: false, makine: true });
  assert.deepEqual(A('Tomking EA144P Çift Helezonlu 4 Zamanlı Toprak Burgu Makinası 300 mm 4 Hp'), { c: [300], g: 4, cift: true, makine: true });
  assert.deepEqual(A('Garden Pro GP-490A Toprak Burgu Makinası 100 mm + 30 cm Uzatma').c, [100], 'uzatma çap değil');
  assert.deepEqual(A('Dakkin Toprak Burgu Ucu 20 cm x 80 cm (GD590 Toprak Burgu Makinesi İçin)'), { c: [200], g: null, cift: false, makine: false });
  assert.deepEqual(A('Tomking EA52C Benzinli Toprak Burgu Makinası 200-250 mm - Hediyeli').c, [200, 250]);
  assert.deepEqual(A('Bitki Ekim-Dikim için Matkap Burgu Ucu 200x75 mm').c, [], 'ölçü çarpımı okunmaz');
  assert.equal(A('Garden Pro Toprak Burgu Makinası Motoru 2.2 Hp').makine, false);
  const Sp = (name) => U.sprayerSpecs({ name });
  assert.deepEqual(Sp('Volpi ELITE TECH Akülü Sırt İlaçlama Pompası 16 Litre (8 Bar)'), { cls: 'ak', depo: 16 });
  assert.deepEqual(Sp('Gardenpro GP200E Elektrikli İlaçlama Makinası 200 Lt + 100 mt Hortum'), { cls: 'mo', depo: 200 });
  assert.deepEqual(Sp('Kadıoğlu Elektrojet 2JET LITE İlaçlama Cihazı (2 Jet 2 Kol)'), { cls: 'ta', depo: null });
  assert.deepEqual(Sp('Kadıoğlu NANO600 Bağ Bahçe Ot İlaçlama Makinesi (600 Litre)'), { cls: 'to', depo: 600 });
  assert.equal(Sp('Volpi Micronizer M3000 Tasarruflu Ot İlaçlama Makinesi').cls, 'ot');
  assert.equal(Sp('Başar 18 Litre Mekanik Kollu Sırt Tipi İlaçlama Pompası').cls, 'el');
  assert.equal(Sp('Gardenpro Tetikli İlaçlama Tabancası Uzun Tip').cls, null);
  for (const n of ['Gardenpro GP-D22 Elektrikli Yüksek Basınçlı İlaçlama Pompası', 'Gardenpro GP-768 Elektrikli Yüksek Basınçlı İlaçlama Pompası', 'Baco / Gardenpro 768E Elektrikli İlaçlama Makina Pompası', 'Volpi Dinamica Sırt Tipi Akülü Kükürt ve Toz İlaçlama Makinesi']) assert.equal(Sp(n).cls, null, n);
  assert.equal(Sp('Dakkin HY16L Akülü Sırt İlaçlama Pompası 16 Litre').cls, 'ak');
  assert.equal(Sp('Taşınabilir Mobil Akülü İlaçlama Pompası 12v 12 Ah').cls, null, 'deposuz 12 V pompa');
  assert.equal(Sp('GreenGarden Taşınabilir Çift Pompalı Akülü İlaçlama Pompası 12v 12 Ah').cls, null);
  assert.equal(Sp('Greengarden Ultra 3 Nozullu ULV İlaçlama ve Dezenfektan Makinası 4 Lt').cls, null, 'ULV sisleme makinesi ot makinesi değil');
  assert.equal(Sp('GreenGarden Micro ULV Akülü Ot İlaçlama Makinası').cls, 'ot');
  assert.equal(Sp('Pulmic Fenix Hood 35 Susuz Yüksek Tasarruflu ULV Ot İlaçlama Makinesi').cls, 'ot');
  assert.equal(Sp('Lityum Akülü Taşınabilir İlaçlama Makinası 24v 5600 mAh').cls, 'ak');
  const Hv = (name, description_html = '') => U.harvestSpecs({ name, description_html });
  assert.deepEqual(Hv('Atrax V4 Pro Zeytin Hasat Makinesi', 'Toplama kapasitesi: Saatte 130-200 kg'), { ks: 165, kg: null, a: false });
  assert.deepEqual(Hv('Baseh Teleskopik Şanzımanlı Zeytin Hasat Makinası 3.1 Hp', 'Günde ortalama 3 ton hasat yapılabilir'), { ks: null, kg: 3000, a: false });
  assert.deepEqual(Hv('Forza FRZ2400 Sırt Bataryalı Zeytin Hasat Makinesi 750W', 'Verim: 145-190 kg/saat çırpma'), { ks: 167.5, kg: null, a: true });
  assert.equal(Hv('Pars Olive Akülü Zeytin Hasat Makinası', 'saatte 70 ila 110 kg, koşullara göre 160 kg’a kadar').ks, 90);
  assert.deepEqual(Hv('Cifarelli SC 605 Zeytin Silkeleme Makinası', 'Ağırlık: 11,3 kg'), { ks: null, kg: null, a: false });
  assert.equal(U.suggestable('hasat', { ks: null, kg: null }), false);
  assert.equal(U.suggestable('fidan', A('Dakkin Toprak Burgu Ucu 20 cm x 80 cm')), false, 'uç önerilmez');
});

test('öneri listesi: yalnız araca uyan ve değerleri okunan ürünler, fiyata göre', () => {
  const rows = [
    { id: 1, sku: 'A', slug: 'a', name: 'GoldMoto GM3BP Benzinli Su Pompası', price: '12000', group_slug: 'guc-urunleri', subgroup: 'su-motoru', d: 'Basma kapasitesi saatte 60 ton. Basma yüksekliği 30 metre, emme derinliği 7 metre' },
    { id: 2, sku: 'B', slug: 'b', name: 'GoldMoto GM2BP Benzinli Su Motoru', price: '9000', group_slug: 'guc-urunleri', subgroup: 'su-motoru', d: 'saatte 36 ton, basma yüksekliği 26 metre' },
    { id: 3, sku: 'C', slug: 'c', name: 'Honda WH20 Su Motoru', price: '5000', group_slug: 'guc-urunleri', subgroup: 'su-motoru', d: 'Debi: 500 m³/h' },
    { id: 4, sku: 'D', slug: 'd', name: 'Pompa Çarkı', price: '100', group_slug: 'guc-urunleri', subgroup: 'su-motoru', d: '' },
  ];
  rows.push({ ...rows[0], id: 5, sku: 'E', slug: 'e', price: '12500', name: 'GoldMoto GM3BP Benzinli Su Pompası' });
  const out = K.pickToolRows('su', rows);
  assert.deepEqual(out.map((r) => r.id), [2, 1], 'aynı ad bir kez, ucuzu');
  assert.deepEqual(out[0].spec, { q: 36, h: 26, e: null, inc: null, tip: 'yuzey' });
  assert.equal(out[0].price, 9000);
  assert.equal(out[0].gl, 'Motor, Jeneratör ve Güç Ürünleri');
  assert.equal(out[0].inStock, true);
});

test('katalog: önce ad ve kategori, sonra yalnız uyanların açıklaması (fiyat sırasıyla kesilmez)', async () => {
  const calls = [];
  const many = [{ id: 'a', name: 'Garden Pro WP-20 Benzinli Su Motoru', group_slug: 'guc-urunleri', subgroup: 'su-motoru' }];
  for (let i = 0; i < 900; i++) many.push({ id: `x${i}`, name: 'Pirinç Fitting 1/2"', group_slug: 'tekne-tatli-su', subgroup: 'hidrofor' });
  many.push({ id: 'b', name: 'Vetus WP hidrofor 20 L/dk', group_slug: 'tekne-tatli-su', subgroup: 'hidrofor' });
  const query = async (sql, params) => {
    calls.push({ sql, params });
    if (calls.length === 1) return many;
    return [
      { id: 'a', sku: 'A', slug: 'a', name: 'Garden Pro WP-20 Benzinli Su Motoru', price: '9000', group_slug: 'guc-urunleri', subgroup: 'su-motoru', d: 'saatte 32 m3, basma yüksekliği 30 m' },
      { id: 'b', sku: 'B', slug: 'b', name: 'Vetus WP hidrofor 20 L/dk', price: '950000', group_slug: 'tekne-tatli-su', subgroup: 'hidrofor', d: 'Kapasite: 20 L/dakika Basınç: 4.2 bar' },
    ];
  };
  const out = await K.loadToolRows('su', query);
  assert.deepEqual(out.map((r) => r.id), ['a', 'b'], 'pahalı ürün düşmez');
  assert.doesNotMatch(calls[0].sql, /description_html|LIMIT/);
  assert.deepEqual(calls[1].params[2], ['a', 'b'], 'yalnız adı uyanların açıklaması okunur');
  assert.deepEqual(U.TOOL_SCOPES.su.filter(([g]) => g === 'tekne-tatli-su').map(([, s]) => s), ['hidrofor', 'pompa', 'plastik-su-tanklari']);
});

test('araç sayfaları, site haritası, alt bilgi ve ürün sayfası bağlantıları', () => {
  assert.deepEqual(T.TOOLS.map((t) => t.slug), ['su-motoru-secici', 'jenerator-gucu-hesaplama', 'fidan-sayisi-hesaplama', 'ilaclama-ayari', 'zeytin-hasat-kazanc-hesabi']);
  assert.equal(T.toolBySlug('ilaclama-ayari').key, 'ilac');
  assert.equal(T.toolBySlug('yakit-karisimi'), null, 'yakıt karışımı aracı yok (Emre reddetti)');
  for (const t of T.TOOLS) {
    assert.ok(t.description.length >= 110 && t.description.length <= 160, `${t.slug} açıklama ${t.description.length}`);
    assert.ok(t.seoTitle.length <= 45, t.seoTitle);
    assert.match(t.icon, /^\/araclar\/[a-z]+\.webp$/);
    readFileSync(new URL(`../public${t.icon}`, import.meta.url));
  }
  assert.match(read('app/sitemap.js'), /TOOLS\.map/);
  assert.match(read('app/layout.js'), /href="\/araclar">Hesaplama araçları/);
  assert.match(read('components/MobileMenu.js'), /href="\/araclar">Hesaplama araçları/);
  const page = read('app/urun/[slug]/page.js');
  assert.match(page, /toolOwn\.spec && suggestable\(toolKey, toolOwn\.spec\) && toolKey !== 'ilac'/, 'söz yalnız değer okunduysa');
  // Hasat: kapasitesi okunmayan üründe araç hata durumunda açılmaz
  const hasat = read('components/araclar/Hasat.js');
  assert.match(hasat, /useState\(own && ownCap \? 'bu' : ''\)/);
  assert.match(hasat, /mkap: \{ min: 10, max: 2000, optional: true \}/);
  assert.match(hasat, /const fromText = ownCap && Math\.abs\(form\.read\('mkap'\) - ownCap\) < 1e-6/);
  assert.match(hasat, /'Hesap, yazdığınız fiyatla yapıldı\.'/);
  assert.match(hasat, /Listede uygun makine yok; “Başka bir makine”yi seçip/);
  assert.match(page, /kind: pumpKind\(p\.name\) \|\| 'yuzey'/);
  // Su motoru aracı: öneriler türe göre (derin kuyuda dalgıç)
  const su = read('components/araclar/SuMotoru.js');
  assert.match(su, /wantDal \? x\.spec\.tip === 'dalgic' && dalgicFits\(x\.spec, r\) : x\.spec\.tip === 'yuzey' && pumpFits/);
  assert.match(su, /x\.spec\.tip === 'hidrofor' && hydFits/);
  assert.match(su, /const hd = boat \? hydDefaults\(own\.spec\) : null/);
  assert.match(su, /yuk: boat \? '1' : '3', hbar: boat \? '1' : '1,5'/);
  assert.match(su, /derin: drain \? '3' : '30'/);
  assert.match(su, /pAt >= r\.P \* \(1 - HYD_MARGIN\)/, 'sınırda sonucu');
  assert.match(page, /boat: p\.group_slug === 'tekne-tatli-su'/);
  assert.match(su, /own && ownKind === tip && def\.debi && form\.vals\.debi/);
  assert.match(hasat, /“Bu ürün”ü ya da “Başka bir makine”yi/);
  assert.match(read('next.config.mjs'), /\(\?!oneri\$\|araclar\/\(\?:su\|jen\|fidan\|ilac\|hasat\)\$\)/);
  assert.match(page, /toolFor\(p\)/);
  assert.match(page, /<ToolSlot /);
  // Ürün sayfasına araç kodu doğrudan girmez: yalnız React.lazy yükleyicisi.
  const slot = read('components/araclar/ToolSlot.js');
  assert.match(slot, /lazy\(\(\) => import\('\.\/SuMotoru\.js'\)\)/);
  assert.doesNotMatch(page, /components\/araclar\/(SuMotoru|Jenerator|Fidan|Ilaclama|Hasat)/);
  // Dış betik ya da çerçeve yok (CSP)
  for (const f of ['SuMotoru', 'Jenerator', 'Fidan', 'Ilaclama', 'Hasat', 'ui', 'ToolSlot']) assert.doesNotMatch(read(`components/araclar/${f}.js`), /<iframe|<script|https?:\/\/(?!wa\.me)/, f);
  // WhatsApp metinleri Emre'nin kalıbıyla
  for (const f of ['SuMotoru', 'Jenerator', 'Fidan', 'Ilaclama', 'Hasat']) {
    const src = read(`components/araclar/${f}.js`);
    assert.match(src, /`\$\{WA_GREETING\} /, f);
    assert.equal(src.match(/`\$\{WA_GREETING\} /g).length, src.match(/hakkında bilgi alabilir miyim\?`/g).length, f);
  }
});

test('ilaçlama: ürün deposu notu yalnız depo değişmemişken', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../components/araclar/Ilaclama.js', import.meta.url), 'utf8');
  assert.match(src, /Math\.abs\(depo - s\.depo\) < 1e-6/);
  assert.match(src, /Hesap, yazdığınız depo hacmiyle yapıldı\./);
});
