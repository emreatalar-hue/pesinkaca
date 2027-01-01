'use client';
import { useState } from 'react';
import { Choice, Group, Num, Result, Sel, Suggest, WaLink, WrongResult, useForm } from './ui.js';
import { BAR_M, HYD_MARGIN, PIPES, SUCTION_MAX, dalgicFits, hidroforHesap, hydDefaults, hydFits, hydPressureAt, hydSuction, pumpDefaults, pumpFits, pumpHeadAt, pumpSuction, suDebi, suHesap } from '@/lib/araclar/hesap.js';
import { asagi, tr, yukari } from '@/lib/araclar/sayi.js';
import { WA_GREETING } from '@/lib/contact.js';
import { sade } from '@/lib/araclar/urun.js';

const DEFS = {
  donum: { min: 0.1, max: 1000 },
  ton: { min: 1, max: 200 },
  saat: { min: 0.5, max: 24 },
  debi: { min: 0.05, max: 500 },
  emis: { min: 0, max: 100 },
  derin: { min: 0, max: 400 },
  cik: { min: 0, max: 300 },
  boy: { min: 1, max: 5000 },
  bar: { min: 0, max: 10 },
  // Hidrofor
  n: { min: 1, max: 50, int: true },
  lpm: { min: 0.5, max: 100 },
  yuk: { min: 0, max: 60 },
  hbar: { min: 0.3, max: 8 },
  hemis: { min: 0, max: 9 },
};
const USE = [
  { v: '0', label: 'Salma veya depo doldurma' },
  { v: '1,5', label: 'Damla sulama' },
  { v: '3', label: 'Yağmurlama' },
];
const KINDS = [
  { v: 'yuzey', label: 'Su motoru' },
  { v: 'dalgic', label: 'Dalgıç pompa' },
  { v: 'hidrofor', label: 'Hidrofor' },
];
const KIND_NAME = { yuzey: 'su motoru', dalgic: 'dalgıç pompa', hidrofor: 'hidrofor' };
const KIND_HELP = {
  yuzey: 'Su motoru yüzeyde durur, suyu emiş hortumuyla çeker; su en çok 7 metre aşağıda olmalı.',
  dalgic: 'Dalgıç pompa kuyunun ya da deponun içine indirilir, suyu yukarı iter; 7 metreden derin kuyular için.',
  hidrofor: 'Hidrofor evde, bağ evinde, teknede ya da karavanda musluklara basınçlı su verir.',
};

/**
 * Su motoru seçici: yüzey su motoru (motopomp), dalgıç pompa ve hidrofor (basınçlı su). products: öneri listesi
 * (lib/araclar/katalog.js; spec.tip 'yuzey' | 'dalgic' { q, h, e } ya da 'hidrofor' { lpm, bar, prime }), own: ürün sayfasındaki ürün
 * { id, name, kind, spec } (spec okunamadıysa null), wa: WhatsApp numarası, all: kategori bağlantısı.
 */
export default function SuMotoru({ products = [], own = null, wa = '', all = null }) {
  const ownKind = own ? own.kind || own.spec?.tip || 'yuzey' : null;
  const [tip, setTip] = useState(ownKind || 'yuzey');
  // Ürün sayfasında debisi okunan motorda "Debiyi biliyorum" ile başlanır: gereken debi motorun en yüksek debisinin yarısı, boru bu
  // debide suyu 1,5 m/sn ile taşıyan (en az motorun ağzı kadar) çap. Ziyaretçi kendi değerlerini yazınca sonuç ona göre değişir.
  const def = own && ownKind !== 'hidrofor' ? pumpDefaults(own.spec) : { debi: null, pipe: 4 };
  // Tekne / karavan (12–24 V, tatlı su grubu) hidroforunda: çıkışta ~1 bar, 1 m yükseklik, çıkış başına en çok 4 L/dk ve
  // pompanın en yüksek akışının %80'ine sığan çıkış sayısıyla başlanır (hydDefaults). Ev tipi varsayılanlar: 2 × 6 L/dk, 1,5 bar, 3 m.
  const boat = Boolean(own && ownKind === 'hidrofor' && (own.boat || own.spec?.dc));
  const hd = boat ? hydDefaults(own.spec) : null;
  // Kirli su / drenaj dalgıç pompası: su seviyesi genelde birkaç metre (bodrum, çukur, depo).
  const drain = Boolean(own && /kirli su|drenaj|pis su|camur/.test(sade(own.name)));
  const form = useForm(DEFS, {
    donum: '5', ton: '20', saat: '6', debi: def.debi ? tr(def.debi, 1) : '20', emis: '4', derin: drain ? '3' : '30',
    cik: ownKind === 'dalgic' ? '2' : '8', boy: ownKind === 'dalgic' ? (drain ? '20' : '60') : '100', bar: '0',
    n: boat ? String(hd.n) : '2', lpm: boat ? tr(hd.lpm, 1) : '6', yuk: boat ? '1' : '3', hbar: boat ? '1' : '1,5', hemis: '0,5',
  });
  const [mod, setMod] = useState(def.debi ? 'debi' : 'alan');
  const [pipe, setPipe] = useState(String(def.pipe));
  const [use, setUse] = useState('0');
  const hyd = tip === 'hidrofor';
  const dal = tip === 'dalgic';
  const ids = hyd ? ['n', 'lpm', 'yuk', 'hbar', 'hemis'] : [...(mod === 'alan' ? ['donum', 'ton', 'saat'] : ['debi']), dal ? 'derin' : 'emis', 'cik', 'boy', 'bar'];
  const bad = form.bad(ids);
  const p = PIPES[Number(pipe)] || PIPES[4];
  const others = products.filter((x) => x.id !== own?.id);
  // Ürün başka türdeyse (ör. hidrofor sayfasında "Su motoru" seçildi) karşılaştırma yapılmaz.
  const otherKind = own && ownKind !== tip ? { ok: null, title: `Bu ürün bir ${KIND_NAME[ownKind]}.`, text: `Bu ürünle karşılaştırmak için yukarıdan “${KINDS.find((k) => k.v === ownKind).label}” seçin.` } : null;
  let body;
  let more = null;
  if (bad) body = <WrongResult />;
  else if (hyd) {
    const r = hidroforHesap({ n: form.read('n'), lpm: form.read('lpm'), yuk: form.read('yuk'), bar: form.read('hbar') });
    const emis = form.read('hemis');
    const notes = [
      'Hidroforda iki değere bakın: en yüksek akış (L/dk) ve kapanma basıncı (bar ya da psi; 14,5 psi = 1 bar). İkisi aynı anda elde edilmez. Araç, pompanın sizin akışınızda vereceği basıncı tahmin eder: 12/24 V diyaframlı (tekne, karavan) pompada basınç en yüksek akışın %60\'ına kadar kapanma basıncına yakın kalır, sonra yarısına kadar düşer; 220 V santrifüj hidroforda akışla hızla düşer.',
      'Küçük bir basınç (akümülatör) tankı pompanın sık çalışıp durmasını önler ve akışı düzgünleştirir.',
    ];
    if (emis > 1.5) notes.push('Su deposu pompanın epey altında. Kendinden emişli modellerde bile emiş hortumunu kısa tutun; kuyudan çekmek için dalgıç pompa seçin.');
    notes.push('Sonuç yaklaşık değerdir; üreticinin akış-basınç tablosu varsa onu esas alın.');
    let verdict = otherKind;
    if (own && !otherKind) {
      const s = own.spec;
      if (!s) verdict = { ok: null, title: 'Bu hidroforun akışı açıklamasında net okunamadı.', text: 'Etiketteki akışı (L/dk) ve kapanma basıncını yukarıdaki sonuçla karşılaştırın ya da bize sorun.' };
      else if (r.Q >= s.lpm) verdict = { ok: false, title: 'Bu hidrofor bu kadar çıkışa yetmez.', text: `Dakikada en çok ${tr(s.lpm, 1)} litre verir; aynı anda ${tr(r.Q, 1)} litre gerekiyor.` };
      else if (emis > hydSuction(s)) verdict = { ok: false, title: 'Bu hidrofor bu derinlikten emmez.', text: `Kendinden emişi ${Number.isFinite(s.prime) ? `en çok ${tr(s.prime, 1)} metre` : 'açıklamasında yazmıyor; güvenli sınır 1,5 metre sayıldı'}.` };
      else if (!s.bar) verdict = { ok: null, title: 'Kapanma basıncı açıklamasında net okunamadı.', text: `En yüksek akışı dakikada ${tr(s.lpm, 1)} litre. Dakikada ${tr(r.Q, 1)} litrede en az ${tr(r.P, 1)} bar vermesi gerekir; etiketteki akış-basınç tablosuyla karşılaştırın.` };
      else {
        const pAt = hydPressureAt(s, r.Q);
        const txt = `Dakikada ${tr(r.Q, 1)} litrede tahmini ${tr(Math.max(0, pAt), 1)} bar verir; gereken ${tr(r.P, 1)} bar.`;
        // Basınç açığı %30'un içindeyse kesin "yetmez" denmez: tahmin yaklaşık, üreticinin akış-basınç tablosu esas.
        verdict = pAt >= r.P - 1e-9
          ? { ok: true, title: 'Bu hidrofor bu işe yeter.', text: txt }
          : pAt >= r.P * (1 - HYD_MARGIN)
            ? { ok: null, title: 'Sınırda: üreticinin akış-basınç tablosuna bakın.', text: `${txt} Daha az çıkışı aynı anda açarsanız ya da çıkışta daha düşük basınçla yetinirseniz yetebilir.` }
            : { ok: false, title: 'Bu hidrofor bu işe yetmez.', text: txt };
      }
    }
    const fit = others.filter((x) => x.spec.tip === 'hidrofor' && hydFits(x.spec, r, emis)).slice(0, 4).map((x) => ({ ...x, fit: `En çok dakikada ${tr(x.spec.lpm, 1)} litre ve ${tr(x.spec.bar, 1)} bar; sizin akışınızda tahmini ${tr(hydPressureAt(x.spec, r.Q), 1)} bar${x.spec.dc ? '; 12/24 V (akü ile çalışır)' : ''}` }));
    const waText = `${WA_GREETING} Dakikada ${tr(r.Q, 1)} litrede ${tr(r.P, 1)} bar verecek hidrofor hakkında bilgi alabilir miyim?`;
    body = (
      <Result
        big={`${tr(r.P, 1)} bar`}
        sub={`gereken basınç, dakikada ${tr(r.Q, 1)} litre akışta`}
        verdict={verdict}
        rows={[
          ['Aynı anda çıkan su', `dakikada ${tr(r.Q, 1)} litre`],
          ['Çıkışta istenen basınç', `${tr(form.read('hbar'), 1)} bar`],
          ['Yükseklik karşılığı', `${tr(form.read('yuk') / BAR_M, 2)} bar`],
          ['Güvenlik payı', '%15'],
        ]}
        notes={notes}
      />
    );
    more = (
      <Suggest
        title={own ? 'Bu işe yeten diğer hidroforlar' : 'Bu işe yeten hidroforlar'}
        note={`Stokta olanlar, fiyatı düşük olandan başlayarak. Yalnız akışı ve basıncı açıklamasında yazan modeller listelenir.${fit.some((x) => x.spec.dc) ? ' 12/24 V pompalar tekne ve karavan içindir; akü ya da adaptörle çalışır.' : ''}`}
        rows={fit}
        empty={<>Akışı ve basıncı açıklamasında yazan stoktaki hidroforlar arasında bu işe yeten yok. Bize danışın{wa ? <>: <WaLink wa={wa} text={waText} />.</> : '.'}</>}
        all={null}
      />
    );
  } else {
    const Q = mod === 'alan' ? suDebi(form.read('donum'), form.read('ton'), form.read('saat')) : form.read('debi');
    // Dalgıç pompada yük, pompa çalışırken ölçülen su seviyesinden sayılır; emiş sınırı yoktur.
    const emis = dal ? form.read('derin') : form.read('emis');
    const r = suHesap({ Q, emis, cik: form.read('cik'), boy: form.read('boy'), ic: p.ic, bar: form.read('bar') });
    const deep = !dal && emis > SUCTION_MAX;
    const notes = [];
    if (deep) notes.push('Su, pompadan 7 metreden daha derinde. Yüzeye konan su motoru bu derinlikten güvenle çekemez; dalgıç pompa gerekir. Kuyunun içine benzinli motor indirmeyin, egzoz gazı öldürür.');
    else if (!dal && emis > 6) notes.push('Emiş derinliği sınıra yakın. Emiş hortumunu kısa ve kalın tutun, ek yerlerinin hava almadığını denetleyin.');
    if (dal) notes.push('Dalgıç pompada emiş sınırı yoktur; yük, pompa çalışırken ölçülen (dinamik) su seviyesinden sayılır. Pompayı bu seviyenin en az 2 metre altına indirin ve kuyu çapına sığdığını denetleyin.');
    if (r.hiz > 2) notes.push(`Su bu boruda saniyede ${tr(r.hiz, 1)} metre akıyor. 2 metrenin üstünde sürtünme hızla artar; ${p.ic > 90 ? 'çalışma süresini uzatmayı' : 'bir büyük boru çapını'} deneyin.`);
    if (r.H > 60) notes.push('Bu yükseklikte boruda yüksek basınç oluşur. Borunun ve ek parçaların basınç sınıfını (PN) denetleyin.');
    notes.push('Sonuç yaklaşık değerdir ve ön seçim içindir; üreticinin pompa eğrisi varsa onu esas alın.');
    let verdict = otherKind;
    if (own && !otherKind) {
      const s = own.spec;
      const what = KIND_NAME[tip];
      if (!s) verdict = { ok: null, title: `Bu ${what} için debi ve basma yüksekliği açıklamasında net okunamadı.`, text: 'Etiketteki en yüksek debi ve basma yüksekliğini yukarıdaki sonuçla karşılaştırın ya da bize sorun.' };
      else if (!dal && (deep || emis > pumpSuction(s))) verdict = { ok: false, title: 'Bu motor bu derinlikten çekemez.', text: `Bu su motoru güvenle en çok ${tr(pumpSuction(s), 1)} metre derinlikten çeker.` };
      else if (Q >= s.q) verdict = { ok: false, title: `Bu ${what} bu debiyi veremez.`, text: `En çok saatte ${tr(s.q, 1)} ton verir; sizin ihtiyacınız saatte ${tr(Q, 1)} ton.` };
      else {
        const hAt = pumpHeadAt(s, Q);
        verdict = hAt >= r.H
          ? { ok: true, title: `Bu ${what} bu işe yeter.`, text: `Saatte ${tr(Q, 1)} tonda tahmini ${tr(asagi(hAt))} metre basar; gereken ${tr(yukari(r.H))} metre.` }
          : { ok: false, title: `Bu ${what} bu işe yetmez.`, text: `Saatte ${tr(Q, 1)} tonda tahmini ${tr(asagi(hAt))} metre basar; gereken ${tr(yukari(r.H))} metre.` };
      }
    }
    // Öneriler türe göre: derin kuyuda yüzey motoru değil dalgıç pompa.
    const wantDal = dal || deep;
    const fit = others
      .filter((x) => (wantDal ? x.spec.tip === 'dalgic' && dalgicFits(x.spec, r) : x.spec.tip === 'yuzey' && pumpFits(x.spec, r, emis)))
      .slice(0, 4)
      .map((x) => ({ ...x, fit: `En çok saatte ${tr(x.spec.q, 1)} ton ve ${tr(x.spec.h)} m; sizin debinizde tahmini ${tr(asagi(pumpHeadAt(x.spec, Q)))} m basar.` }));
    const waText = wantDal
      ? `${WA_GREETING} Su seviyesi ${tr(emis, 1)} m derinde; saatte ${tr(Q, 1)} ton suyu ${tr(yukari(r.H))} metre basacak dalgıç pompa hakkında bilgi alabilir miyim?`
      : `${WA_GREETING} Saatte ${tr(Q, 1)} ton suyu ${tr(yukari(r.H))} metre basacak su motoru hakkında bilgi alabilir miyim?`;
    body = (
      <Result
        big={`${tr(yukari(r.H))} metre`}
        sub={`toplam basma yüksekliği, saatte ${tr(Q, 1)} ton suyla`}
        verdict={verdict}
        rows={[
          ['Gereken debi', `saatte ${tr(Q, 1)} ton`],
          ['Su seviyesinden çıkışa yükseklik', `${tr(r.statik, 1)} m`],
          [`Boru kaybı (${p.ad}, ${tr(form.read('boy'), 1)} m)`, `${tr(r.surt, 1)} m`],
          ['Çıkış basıncı', `${tr(r.basinc, 1)} m`],
          ['Güvenlik payı', '%15'],
          ['Suyun borudaki hızı', `${tr(r.hiz, 1)} m/sn`],
        ]}
        notes={notes}
      />
    );
    const noun = wantDal ? 'dalgıç pompalar' : 'su motorları';
    more = (
      <Suggest
        title={deep ? 'Bu derinlik için dalgıç pompalar' : own ? `Bu işe yeten diğer ${noun}` : `Bu işe yeten ${noun}`}
        note="Stokta olanlar, fiyatı düşük olandan başlayarak. Yalnız debisi ve basma yüksekliği açıklamasında yazan modeller listelenir."
        rows={fit}
        empty={<>{wantDal ? 'Bu derinlik ve debi için dalgıç pompa seçimine yardım edelim' : 'Değerleri açıklamasında okunabilen stoktaki su motorları arasında bu işe tek başına yeten model yok. Boru çapını büyütün, sulama süresini uzatın ya da bize danışın'}{wa ? <>: <WaLink wa={wa} text={waText} />.</> : '.'}</>}
        all={wantDal ? null : all}
      />
    );
  }
  return (
    <div className="pk-tool">
      <div className="pk-tool-in">
        <Group legend="Hangi pompa?">
          <div className="pk-tool-field is-wide">
            <Choice label="Pompa türü" value={tip} onChange={setTip} options={KINDS} />
            <small>{KIND_HELP[tip]}</small>
          </div>
        </Group>
        {hyd ? (
          <>
            <Group legend="Aynı anda kaç çıkış açık olacak?">
              <Num form={form} id="n" label="Aynı anda açık musluk ve duş" unit="adet" />
              <Num form={form} id="lpm" label="Bir çıkışın akışı" unit="L/dk" hint={boat ? 'Teknede ve karavanda musluk ve duş 3–4 litre; evde musluk 4–6, duş 6–9 litre.' : 'Evde musluk 4–6, duş 6–9 litre; teknede ve karavanda 3–4 litre.'} />
            </Group>
            <Group legend="Basınç ve yükseklik">
              <Num form={form} id="hbar" label="Çıkışta istenen basınç" unit="bar" hint="Teknede ve karavanda yaklaşık 1 bar yeter; evde rahat akış için 1,5–2,5 bar." />
              <Num form={form} id="yuk" label="Pompadan en yüksek çıkışa yükseklik" unit="m" hint="Aynı seviyedeyse 0 yazın." />
              <Num form={form} id="hemis" label="Su deposu pompadan kaç metre aşağıda?" unit="m" hint="Depo pompayla aynı seviyede ya da yukarıdaysa 0 yazın." />
            </Group>
          </>
        ) : (
          <>
            <Group legend="Ne kadar su gerekiyor?">
              <div className="pk-tool-field is-wide">
                <Choice label="Su miktarı" value={mod} onChange={setMod} options={[{ v: 'alan', label: 'Dönümden hesapla' }, { v: 'debi', label: 'Debiyi biliyorum' }]} />
              </div>
              {mod === 'alan' ? (
                <>
                  <Num form={form} id="donum" label="Bir günde sulanacak alan" unit="dönüm" />
                  <Num form={form} id="ton" label="Dönüme verilecek su" unit="ton" hint="10 ton, dönüme 10 mm yağmur demektir." />
                  <Num form={form} id="saat" label="Günlük çalışma süresi" unit="saat" />
                </>
              ) : (
                <Num form={form} id="debi" label="Gereken debi" unit="ton/saat" hint={own && ownKind === tip && def.debi && form.vals.debi === tr(def.debi, 1) ? `Örnek: bu ${KIND_NAME[ownKind]} için en yüksek debinin yarısı. Kendi ihtiyacınızı yazın; 1 ton/saat, 1 m³/saat ile aynıdır.` : '1 ton/saat, 1 m³/saat ile aynıdır.'} />
              )}
            </Group>
            <Group legend="Su nereden nereye gidecek?">
              {dal
                ? <Num form={form} id="derin" label="Pompa çalışırken su seviyesi kaç metre derinde?" unit="m" hint="Dinamik su seviyesi; kuyu raporunda yazar. Depoda 0 yazın." />
                : <Num form={form} id="emis" label="Su yüzeyi pompadan kaç metre aşağıda?" unit="m" hint="Kuyuda, su seviyesi en düşükken ölçün." />}
              <Num form={form} id="cik" label={dal ? 'Suyun çıktığı yer kuyu ağzından kaç metre yüksekte?' : 'Suyun çıktığı yer pompadan kaç metre yüksekte?'} unit="m" hint="Düz arazide 0 yazın." />
              <Num form={form} id="boy" label={dal ? 'Borunun toplam uzunluğu (kuyu içi dahil)' : 'Borunun toplam uzunluğu'} unit="m" />
              <Sel label="Boru çapı" value={pipe} onChange={setPipe} options={PIPES.map((x, i) => ({ v: String(i), label: x.label }))} hint={own && ownKind === tip && def.debi && pipe === String(def.pipe) ? `Polietilen (PE) boru için dış çap; bu ${KIND_NAME[ownKind]} için debisine ve ağzına göre seçildi.` : 'Polietilen (PE) boru için dış çap.'} />
            </Group>
            <Group legend="Suyu nasıl vereceksiniz?">
              <Sel label="Kullanım" value={use} onChange={(v) => { setUse(v); form.set('bar', v); }} options={USE} />
              <Num form={form} id="bar" label="Çıkışta istenen basınç" unit="bar" hint="Başlığın veya damla hattının etiketinde yazar." />
            </Group>
          </>
        )}
      </div>
      <div className="pk-tool-out">{body}</div>
      {more}
    </div>
  );
}
