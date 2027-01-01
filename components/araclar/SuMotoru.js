'use client';
import { useState } from 'react';
import { Choice, Group, Num, Result, Sel, Suggest, WaLink, WrongResult, useForm } from './ui.js';
import { PIPES, SUCTION_MAX, pumpDefaults, pumpFits, pumpHeadAt, pumpSuction, suDebi, suHesap } from '@/lib/araclar/hesap.js';
import { asagi, tr, yukari } from '@/lib/araclar/sayi.js';
import { WA_GREETING } from '@/lib/contact.js';

const DEFS = {
  donum: { min: 0.1, max: 1000 },
  ton: { min: 1, max: 200 },
  saat: { min: 0.5, max: 24 },
  debi: { min: 0.5, max: 500 },
  emis: { min: 0, max: 100 },
  cik: { min: 0, max: 300 },
  boy: { min: 1, max: 5000 },
  bar: { min: 0, max: 10 },
};
const USE = [
  { v: '0', label: 'Salma veya depo doldurma' },
  { v: '1,5', label: 'Damla sulama' },
  { v: '3', label: 'Yağmurlama' },
];

/**
 * Su motoru seçici. products: öneri listesi (lib/araclar/katalog.js; spec { q, h, e }), own: ürün sayfasındaki ürün
 * { id, name, spec } (spec okunamadıysa null), wa: WhatsApp numarası, all: kategori bağlantısı.
 */
export default function SuMotoru({ products = [], own = null, wa = '', all = null }) {
  // Ürün sayfasında debisi okunan motorda "Debiyi biliyorum" ile başlanır: gereken debi motorun en yüksek debisinin yarısı, boru bu
  // debide suyu 1,5 m/sn ile taşıyan (en az motorun ağzı kadar) çap. Ziyaretçi kendi değerlerini yazınca sonuç ona göre değişir.
  const def = own ? pumpDefaults(own.spec) : { debi: null, pipe: 4 };
  const form = useForm(DEFS, { donum: '5', ton: '20', saat: '6', debi: def.debi ? tr(def.debi, 1) : '20', emis: '4', cik: '8', boy: '100', bar: '0' });
  const [mod, setMod] = useState(def.debi ? 'debi' : 'alan');
  const [pipe, setPipe] = useState(String(def.pipe));
  const [use, setUse] = useState('0');
  const ids = [...(mod === 'alan' ? ['donum', 'ton', 'saat'] : ['debi']), 'emis', 'cik', 'boy', 'bar'];
  const bad = form.bad(ids);
  const p = PIPES[Number(pipe)] || PIPES[4];
  let body;
  let more = null;
  if (bad) body = <WrongResult />;
  else {
    const Q = mod === 'alan' ? suDebi(form.read('donum'), form.read('ton'), form.read('saat')) : form.read('debi');
    const emis = form.read('emis');
    const r = suHesap({ Q, emis, cik: form.read('cik'), boy: form.read('boy'), ic: p.ic, bar: form.read('bar') });
    const notes = [];
    if (emis > SUCTION_MAX) notes.push('Su, pompadan 7 metreden daha derinde. Yüzeye konan su motoru bu derinlikten güvenle çekemez; dalgıç pompa gerekir. Kuyunun içine benzinli motor indirmeyin, egzoz gazı öldürür.');
    else if (emis > 6) notes.push('Emiş derinliği sınıra yakın. Emiş hortumunu kısa ve kalın tutun, ek yerlerinin hava almadığını denetleyin.');
    if (r.hiz > 2) notes.push(`Su bu boruda saniyede ${tr(r.hiz, 1)} metre akıyor. 2 metrenin üstünde sürtünme hızla artar; ${p.ic > 90 ? 'sulama süresini uzatmayı' : 'bir büyük boru çapını'} deneyin.`);
    if (r.H > 60) notes.push('Bu yükseklikte boruda yüksek basınç oluşur. Borunun ve ek parçaların basınç sınıfını (PN) denetleyin.');
    notes.push('Sonuç yaklaşık değerdir ve ön seçim içindir; üreticinin pompa eğrisi varsa onu esas alın.');
    let verdict = null;
    if (own) {
      const s = own.spec;
      if (!s) verdict = { ok: null, title: 'Bu ürünün debi ve basma yüksekliği açıklamasında net okunamadı.', text: 'Etiketteki en yüksek debi ve basma yüksekliğini yukarıdaki sonuçla karşılaştırın ya da bize sorun.' };
      else if (emis > SUCTION_MAX || emis > pumpSuction(s)) verdict = { ok: false, title: 'Bu motor bu derinlikten çekemez.', text: `Bu su motoru güvenle en çok ${tr(pumpSuction(s), 1)} metre derinlikten çeker.` };
      else if (Q >= s.q) verdict = { ok: false, title: 'Bu motor bu debiyi veremez.', text: `Bu su motoru en çok saatte ${tr(s.q, 1)} ton verir; sizin ihtiyacınız saatte ${tr(Q, 1)} ton.` };
      else {
        const hAt = pumpHeadAt(s, Q);
        verdict = hAt >= r.H
          ? { ok: true, title: 'Bu su motoru bu işe yeter.', text: `Saatte ${tr(Q, 1)} tonda tahmini ${tr(asagi(hAt))} metre basar; gereken ${tr(yukari(r.H))} metre.` }
          : { ok: false, title: 'Bu su motoru bu işe yetmez.', text: `Saatte ${tr(Q, 1)} tonda tahmini ${tr(asagi(hAt))} metre basar; gereken ${tr(yukari(r.H))} metre.` };
      }
    }
    const fit = emis > SUCTION_MAX ? [] : products.filter((x) => x.id !== own?.id && pumpFits(x.spec, r, emis)).slice(0, 4).map((x) => ({ ...x, fit: `En çok saatte ${tr(x.spec.q, 1)} ton ve ${tr(x.spec.h)} m; sizin debinizde tahmini ${tr(asagi(pumpHeadAt(x.spec, Q)))} m basar.` }));
    const waText = emis > SUCTION_MAX
      ? `${WA_GREETING} Su seviyesi ${tr(emis, 1)} m derinde; saatte ${tr(Q, 1)} ton su için dalgıç pompa hakkında bilgi alabilir miyim?`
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
    more = (
        <Suggest
          title={own ? 'Bu işe yeten diğer su motorları' : 'Bu işe yeten su motorları'}
          note="Stokta olanlar, fiyatı düşük olandan başlayarak."
          rows={fit}
          empty={<>{emis > SUCTION_MAX ? 'Bu derinlik için dalgıç pompa seçimine yardım edelim' : 'Değerleri açıklamasında okunabilen stoktaki su motorları arasında bu işe tek başına yeten model yok. Boru çapını büyütün, sulama süresini uzatın ya da bize danışın'}{wa ? <>: <WaLink wa={wa} text={waText} />.</> : '.'}</>}
          all={all}
        />
    );
  }
  return (
    <div className="pk-tool">
      <div className="pk-tool-in">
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
            <Num form={form} id="debi" label="Gereken debi" unit="ton/saat" hint={own && def.debi && form.vals.debi === tr(def.debi, 1) ? `Örnek: bu motorun en yüksek debisinin yarısı. Kendi ihtiyacınızı yazın; 1 ton/saat, 1 m³/saat ile aynıdır.` : '1 ton/saat, 1 m³/saat ile aynıdır.'} />
          )}
        </Group>
        <Group legend="Su nereden nereye gidecek?">
          <Num form={form} id="emis" label="Su yüzeyi pompadan kaç metre aşağıda?" unit="m" hint="Kuyuda, su seviyesi en düşükken ölçün." />
          <Num form={form} id="cik" label="Suyun çıktığı yer pompadan kaç metre yüksekte?" unit="m" hint="Düz arazide 0 yazın." />
          <Num form={form} id="boy" label="Borunun toplam uzunluğu" unit="m" />
          <Sel label="Boru çapı" value={pipe} onChange={setPipe} options={PIPES.map((x, i) => ({ v: String(i), label: x.label }))} hint={own && pipe === String(def.pipe) ? 'Polietilen (PE) boru için dış çap; bu motorun debisine ve ağzına göre seçildi.' : 'Polietilen (PE) boru için dış çap.'} />
        </Group>
        <Group legend="Suyu nasıl vereceksiniz?">
          <Sel label="Sulama şekli" value={use} onChange={(v) => { setUse(v); form.set('bar', v); }} options={USE} />
          <Num form={form} id="bar" label="Çıkışta istenen basınç" unit="bar" hint="Başlığın veya damla hattının etiketinde yazar." />
        </Group>
      </div>
      <div className="pk-tool-out">{body}</div>
      {more}
    </div>
  );
}
