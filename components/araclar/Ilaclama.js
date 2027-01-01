'use client';
import { useState } from 'react';
import { Choice, Group, Num, Result, Sel, Suggest, WaLink, WrongResult, useForm } from './ui.js';
import { ilacHesap, litreDonum } from '@/lib/araclar/hesap.js';
import { sayi, tr } from '@/lib/araclar/sayi.js';
import { WA_GREETING } from '@/lib/contact.js';

const DEFS = {
  agac: { min: 1, max: 1000000, int: true },
  lt: { min: 0.05, max: 200 },
  alan: { min: 0.1, max: 100000 },
  ltd: { min: 0.5, max: 500 },
  depo: { min: 1, max: 10000 },
  doz: { min: 0.01, max: 100000, optional: true },
  aalan: { min: 0.05, max: 100000 },
  p1: null, p2: null, o1: null, o2: null, o3: null,
};
const TITLES = {
  ta: 'Traktöre takılan ağaç ilaçlama makineleri',
  to: 'Traktöre bağlanan ot ve tarla ilaçlama makineleri',
  agac: 'Bu işe uygun ilaçlama makineleri',
  tarla: 'Traktörsüz ot ilaçlama makineleri',
};
const fmtSu = (x) => `${tr(x, x < 10 ? 2 : 1)} litre`;

/** İlaçlama ayarı. own.spec: { cls, depo }. */
export default function Ilaclama({ products = [], own = null, wa = '', all = null }) {
  const s = own?.spec || {};
  const form = useForm(DEFS, { agac: '100', lt: '5', alan: '10', ltd: '20', depo: s.depo ? String(s.depo).replace('.', ',') : '200', doz: '', aalan: '5', p1: '50', p2: '10', o1: '11', o2: '6', o3: '8' });
  const [mod, setMod] = useState(s.cls === 'to' || s.cls === 'ot' ? 'tarla' : 'agac');
  const [trk, setTrk] = useState(s.cls === 'ta' || s.cls === 'to' ? 'var' : 'yok');
  const [tur, setTur] = useState('yuz');
  const [birim, setBirim] = useState('ml');
  const agac = mod === 'agac';
  const alanGerek = agac && tur === 'donum';
  const ids = [...(agac ? ['agac', 'lt', ...(alanGerek ? ['aalan'] : [])] : ['alan', 'ltd']), 'depo', 'doz'];
  // Ölçüm yardımcısı ana sonucu etkilemez; yalnız "Bu değeri kullan" ile alana yazılır.
  const olc = agac ? sayi(form.vals.p1) / sayi(form.vals.p2) : litreDonum(sayi(form.vals.o1), sayi(form.vals.o2), sayi(form.vals.o3));
  const olcTxt = tr(olc, olc < 10 ? 2 : 1);
  const hedef = agac ? 'lt' : 'ltd';
  const olcOk = olc > 0 && Number.isFinite(olc) && sayi(olcTxt) >= DEFS[hedef].min && sayi(olcTxt) <= DEFS[hedef].max;
  const bad = form.bad(ids);
  let body;
  let more = null;
  if (bad) body = <WrongResult />;
  else {
    const su = agac ? form.read('agac') * form.read('lt') : form.read('alan') * form.read('ltd');
    const alan = agac ? (alanGerek ? form.read('aalan') : 0) : form.read('alan');
    const depo = form.read('depo');
    const doz = form.read('doz') || 0;
    const r = ilacHesap({ su, depo, doz, tur, alan });
    const m = (x) => (x >= 1000 ? `${tr(x / 1000, 2)} ${birim === 'ml' ? 'litre' : 'kg'}` : `${tr(x, x < 10 ? 2 : x < 100 ? 1 : 0)} ${birim === 'ml' ? 'ml' : 'gram'}`);
    const rows = [['Toplam su', fmtSu(su)]];
    if (r.tam) rows.push(['Tam dolu depo', `${tr(r.tam)} x ${tr(depo, 1)} litre`]);
    if (r.kal) rows.push([r.tam ? 'Son depoya konacak su' : 'Depoya konacak su', fmtSu(r.kal)]);
    const notes = [];
    if (doz) {
      if (r.tam) rows.push(['Tam depoya ilaç', m(r.tamIlac)]);
      if (r.kal) rows.push([r.tam ? 'Son depoya ilaç' : 'Depoya ilaç', m(r.sonIlac)]);
      rows.push(['Toplam ilaç', m(r.topDoz)]);
    } else notes.push('İlaç miktarını görmek için etiketteki dozu yazın. Bu araç doz önermez.');
    notes.push('Etiketteki dozu aşmayın. Son ilaçlama ile hasat arasında en az etikette yazan süre kadar bekleyin. Eldiven, gözlük, maske ve kapalı giysi kullanın; rüzgârda ilaçlamayın.');
    const verdict = own && s.depo
      ? (Math.abs(depo - s.depo) < 1e-6
        ? { ok: null, title: `Bu ürünün ${tr(s.depo, 1)} litrelik deposuyla hesaplandı.`, text: 'Başka bir depo hacmiyle denemek için “Depo hacmi” alanını değiştirin.' }
        : { ok: null, title: 'Hesap, yazdığınız depo hacmiyle yapıldı.', text: `Bu ürünün deposu ${tr(s.depo, 1)} litredir.` })
      : null;
    const want = trk === 'var' ? (agac ? ['ta'] : ['to']) : agac ? ['mo', ...(su <= 150 ? ['ak'] : []), ...(su <= 50 ? ['el'] : [])] : ['ot'];
    const fit = products.filter((x) => x.id !== own?.id && want.includes(x.spec.cls)).slice(0, 4);
    const waText = `${WA_GREETING} ${agac ? `${tr(form.read('agac'))} ağaç` : `${tr(alan, 1)} dönüm`} için ${trk === 'var' ? 'traktörle kullanılacak' : 'traktörsüz'} ilaçlama makinesi hakkında bilgi alabilir miyim?`;
    body = <Result big={`${tr(r.sayac)} depo`} sub={`${tr(depo, 1)} litrelik depoyla, toplam ${fmtSu(su)} su`} verdict={verdict} rows={rows} notes={notes} />;
    more = (
      <Suggest
        title={trk === 'var' ? TITLES[agac ? 'ta' : 'to'] : TITLES[mod]}
        note="Stokta olanlar, fiyatı düşük olandan başlayarak."
        rows={fit}
        empty={<>Bu iş için uygun makineyi birlikte seçelim{wa ? <>: <WaLink wa={wa} text={waText} />.</> : '.'}</>}
        all={all}
      />
    );
  }
  return (
    <div className="pk-tool">
      <div className="pk-tool-in">
        <Group legend="Ne ilaçlayacaksınız?">
          <div className="pk-tool-field is-wide">
            <Choice label="İlaçlanacak yer" value={mod} onChange={setMod} options={[{ v: 'agac', label: 'Ağaç ve bağ' }, { v: 'tarla', label: 'Tarla veya yabancı ot' }]} />
          </div>
          {agac ? (
            <>
              <Num form={form} id="agac" label="Ağaç veya omca sayısı" unit="adet" />
              <Num form={form} id="lt" label="Ağaç başına su" unit="litre" hint="Örnek değerdir; ölçmek için aşağıya bakın." />
            </>
          ) : (
            <>
              <Num form={form} id="alan" label="İlaçlanacak alan" unit="dönüm" />
              <Num form={form} id="ltd" label="Dönüme atılan su" unit="litre" hint="Örnek değerdir; ölçmek için aşağıya bakın." />
            </>
          )}
          <details className="pk-tool-more is-wide">
            <summary>Ne kadar su attığınızı ölçün</summary>
            <div className="pk-tool-grid">
              {agac ? (
                <>
                  <Num form={form} id="p1" label="Denemede harcanan su" unit="litre" hint="Depoya ölçülü temiz su koyup normal hızınızla çalışın." />
                  <Num form={form} id="p2" label="Islattığınız ağaç sayısı" unit="adet" />
                </>
              ) : (
                <>
                  <Num form={form} id="o1" label="Bütün memelerden 1 dakikada çıkan su" unit="litre" hint="Temiz suyla kaplara toplayıp ölçün." />
                  <Num form={form} id="o2" label="İlerleme hızı" unit="km/saat" hint="100 metreyi 60 saniyede geçiyorsanız 6 km/saattir." />
                  <Num form={form} id="o3" label="İş genişliği" unit="m" />
                </>
              )}
            </div>
            <p className="pk-tool-help">
              {olcOk ? <>Sizin ölçümünüz: <strong>{agac ? 'ağaç başına' : 'dönüme'} {olcTxt} litre</strong></> : olc > 0 && Number.isFinite(olc) ? `Ölçüm ${agac ? 'ağaç başına' : 'dönüme'} ${tr(olc, 3)} litre çıkıyor; bu, beklenen aralığın dışında. Ölçtüğünüz değerleri denetleyin.` : 'Ölçtüğünüz değerleri yazın.'}
            </p>
            {olcOk && <button type="button" className="pk-btn pk-tool-use" onClick={() => form.set(hedef, olcTxt)}>Bu değeri kullan</button>}
          </details>
        </Group>
        <Group legend="Depo ve ilaç">
          <Num form={form} id="depo" label="Depo hacmi" unit="litre" />
          <Sel label="Traktör ve ilaç tankı" value={trk} onChange={setTrk} options={[{ v: 'yok', label: 'Yok' }, { v: 'var', label: 'Var' }]} />
          <Sel label="Etiket dozu nasıl veriyor?" value={tur} onChange={setTur} options={[{ v: 'yuz', label: '100 litre suya' }, { v: 'donum', label: 'Dönüme (dekara)' }]} />
          <Sel label="Doz birimi" value={birim} onChange={setBirim} options={[{ v: 'ml', label: 'ml (cc)' }, { v: 'g', label: 'gram' }]} />
          <Num form={form} id="doz" label="Etiketteki doz" unit={birim === 'ml' ? 'ml' : 'g'} hint="Ruhsatlı ilacın etiketinden, ürününüze ait satırdan okuyun." />
          {alanGerek && <Num form={form} id="aalan" label="Bahçenin alanı" unit="dönüm" hint="Doz dönüme verildiği için gerekir." />}
        </Group>
      </div>
      <div className="pk-tool-out">{body}</div>
      {more}
    </div>
  );
}
