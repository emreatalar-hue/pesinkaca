'use client';
import { useState } from 'react';
import { Group, Num, Result, Sel, Suggest, WaLink, WrongResult, useForm } from './ui.js';
import { FIDAN_URUN, augerFits, fidanHesap } from '@/lib/araclar/hesap.js';
import { tr } from '@/lib/araclar/sayi.js';
import { WA_GREETING } from '@/lib/contact.js';

const DEFS = { alan: { min: 0.01, max: 100000 }, ara: { min: 0.3, max: 30 }, uz: { min: 0.1, max: 30 }, pay: { min: 0, max: 60 }, yed: { min: 0, max: 50 } };
const UNITS = [{ v: '1000', label: 'Dönüm (dekar)' }, { v: '10000', label: 'Hektar' }, { v: '1', label: 'Metrekare' }];
const KOK = [{ v: 'tup', label: 'Tüplü fidan' }, { v: 'acik', label: 'Açık köklü fidan' }, { v: 'direk', label: 'Bağ veya çit direği' }];
const SOIL = [{ v: 'yum', label: 'Yumuşak veya tavlı' }, { v: 'sert', label: 'Sert veya taşlı' }];
const list = (c) => c.join(', ').replace(/, (\d+)$/, ' ve $1');

/** Burgu çapına göre çukur türü (ürün sayfasında): 150 mm ve altı direk, 250 mm ve üstü açık köklü fidan, diğerleri tüplü fidan. */
const kokFor = (c) => (!c?.length ? 'tup' : Math.max(...c) <= 150 ? 'direk' : Math.min(...c) >= 250 ? 'acik' : 'tup');

/** Fidan sayısı hesaplama. own.spec: { c (burgu çapları mm), g (HP), cift, makine }. */
export default function Fidan({ products = [], own = null, wa = '', all = null }) {
  const form = useForm(DEFS, { alan: '10', ara: '6', uz: '6', pay: '0', yed: '5' });
  const [birim, setBirim] = useState('1000');
  const [urun, setUrun] = useState('6x6');
  const [kok, setKok] = useState(kokFor(own?.spec?.c));
  const [toprak, setToprak] = useState('yum');
  const pick = (v) => {
    setUrun(v);
    if (v) { const [a, b] = v.split('x'); form.setMany({ ara: a, uz: b }); }
  };
  const num = (id) => ({ ...form, set: (i, v) => { form.set(i, v); if (i === 'ara' || i === 'uz') setUrun(''); } });
  const bad = form.bad(Object.keys(DEFS));
  const sert = toprak === 'sert';
  let body;
  let more = null;
  if (bad) body = <WrongResult />;
  else {
    const a = form.read('ara');
    const b = form.read('uz');
    const r = fidanHesap({ m2: form.read('alan') * Number(birim), a, b, pay: form.read('pay'), yed: form.read('yed'), kok, sert });
    const cap = r.c1 === r.c2 ? `${r.c1} mm` : `${r.c1}–${r.c2} mm`;
    const notes = [];
    if (sert) notes.push('Sert ve taşlı toprakta çift helezonlu, güçlü motorlu makineyi iki kişi kullanın ve taşa değince gazı kesin. Bu toprakta 300 mm ve üstü çap için 6,5–9 HP ağır hizmet makinesi, kayalık arazide kırıcı veya iş makinesi gerekir.');
    notes.push('Sonuç düz ve dikdörtgen arazi içindir; eğimli, girintili çıkıntılı veya parçalı arazide gerçek sayı biraz düşer.');
    let verdict = null;
    if (own) {
      const s = own.spec || { c: [] };
      if (!s.c.length) verdict = { ok: null, title: 'Bu ürünün burgu çapı adında yazmıyor.', text: `Bu çukurlar için ${cap} burgu uygundur; ürünün çapını açıklamasından ya da bize sorarak denetleyin.` };
      else {
        const okCap = s.c.some((c) => c >= r.c1 && c <= r.c2);
        const weak = sert && s.makine && ((s.g || 0) < 3 || (kok !== 'direk' && !s.cift));
        verdict = okCap
          ? { ok: weak ? null : true, title: weak ? 'Çap uygun, ama sert toprak için bu makine hafif kalabilir.' : `Bu ürünün ${list(s.c.filter((c) => c >= r.c1 && c <= r.c2))} mm burgusu bu çukurlara uyar.`, text: weak ? 'Sert ve taşlı toprakta en az 3 HP, çift helezonlu makine önerilir.' : `Önerilen burgu çapı ${cap}.` }
          : { ok: false, title: `Bu çukurlar için ${cap} burgu gerekir.`, text: `Bu ürünün burgu çapı ${list(s.c)} mm.` };
      }
    }
    const fit = products.filter((x) => x.id !== own?.id && augerFits(x.spec, r, { kok, sert })).slice(0, 4).map((x) => ({ ...x, fit: `Burgu çapı ${list(x.spec.c)} mm${x.spec.g ? `, ${tr(x.spec.g, 1)} HP` : ''}${x.spec.cift ? ', çift helezon' : ''}` }));
    const waText = `${WA_GREETING} ${tr(r.adet)} çukur için ${cap} toprak burgu makinesi${sert ? ' (toprak sert)' : ''} hakkında bilgi alabilir miyim?`;
    body = (
      <Result
        big={`${tr(r.adet)} ${r.ne}`}
        sub={r.adet ? `${tr(r.m2 / 1000, 2)} dönüme, ${tr(a, 2)} x ${tr(b, 2)} metre aralıkla` : 'Bu alan seçtiğiniz aralıkla bir taneye bile yetmiyor.'}
        verdict={verdict}
        rows={[['Dönüm başına', `${tr(r.donumBasi, 1)} ${r.ne}`], [`Yedek ${r.ne}`, `${tr(r.ye)} adet`], ['Sipariş edilecek toplam', `${tr(r.toplam)} ${r.ne}`], ['Açılacak çukur', `${tr(r.adet)} adet`], ['Burgu çapı', cap]]}
        notes={notes}
      />
    );
    more = (
      <Suggest
        title={kok === 'direk' ? 'Direk çukuru için burgu makineleri' : 'Bu çukurları açacak burgu makineleri'}
        note="Stokta olanlar, fiyatı düşük olandan başlayarak."
        rows={fit}
        empty={<>Bu çap ve toprak için uygun makineyi birlikte seçelim{wa ? <>: <WaLink wa={wa} text={waText} />.</> : '.'}</>}
        all={all}
      />
    );
  }
  return (
    <div className="pk-tool">
      <div className="pk-tool-in">
        <Group legend="Arazi ve dikim aralığı">
          <Num form={form} id="alan" label="Dikilecek alan" />
          <Sel label="Birim" value={birim} onChange={setBirim} options={UNITS} />
          <Sel wide label="Ürün" value={urun} onChange={pick} options={FIDAN_URUN} hint="Örnek aralıklardır; çeşit, anaç ve sulamaya göre değişir." />
          <Num form={num()} id="ara" label="Sıra arası" unit="m" />
          <Num form={num()} id="uz" label="Sıra üzeri" unit="m" />
        </Group>
        <Group legend="Pay ve yedek">
          <Num form={form} id="pay" label="Yol ve kenar için ayrılan" unit="%" hint="Traktör yolu ve sınır payı bırakacaksanız yazın." />
          <Num form={form} id="yed" label="Yedek" unit="%" hint="Tutmayan veya kırılanların yerine kullanılır." />
        </Group>
        <Group legend="Çukur">
          <Sel label="Ne için açılacak?" value={kok} onChange={setKok} options={KOK} />
          <Sel label="Toprak" value={toprak} onChange={setToprak} options={SOIL} />
        </Group>
      </div>
      <div className="pk-tool-out">{body}</div>
      {more}
    </div>
  );
}
