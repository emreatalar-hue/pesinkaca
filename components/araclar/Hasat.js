'use client';
import { useState } from 'react';
import { Group, Num, Result, Sel, Suggest, WaLink, WrongResult, useForm } from './ui.js';
import { hasatHesap, hasatSira } from '@/lib/araclar/hesap.js';
import { tl, tr } from '@/lib/araclar/sayi.js';
import { WA_GREETING } from '@/lib/contact.js';

const DEFS = {
  agac: { min: 1, max: 1000000, int: true },
  kg: { min: 0.5, max: 500 },
  yev: { min: 1, max: 100000 },
  eekip: { min: 1, max: 500, int: true },
  ekg: { min: 10, max: 2000 },
  mekip: { min: 1, max: 500, int: true },
  saat: { min: 1, max: 16 },
  oran: { min: 10, max: 100 },
  gider: { min: 0, max: 50000 },
  ek: { min: 0, max: 10000000 },
  mfiyat: { min: 1, max: 10000000, optional: true },
  mkap: { min: 10, max: 2000, optional: true },
};
const BASE = ['agac', 'kg', 'yev', 'eekip', 'ekg', 'mekip', 'saat', 'oran', 'gider', 'ek'];
const money = (n) => (Number.isFinite(n) ? tr(n, 2) : '');
const cap = (s) => (s?.ks ? s.ks : s?.kg ? s.kg / 8 : null);

/** Zeytin hasadı kazanç hesabı. own: { id, name, price, spec: { ks, kg, a } }. */
export default function Hasat({ products = [], own = null, wa = '', all = null }) {
  const ownCap = cap(own?.spec);
  const form = useForm(DEFS, { agac: '200', kg: '25', yev: '2.000', eekip: '4', ekg: '160', mekip: '3', saat: '8', oran: '50', gider: '300', ek: '0', mfiyat: own ? money(own.price) : '', mkap: ownCap ? tr(ownCap, 1) : '' });
  // Kapasitesi okunan üründe "Bu ürün" seçili açılır; okunamayanda nötr başlar (kırmızı uyarı yok, ziyaretçi isterse seçer).
  const [sec, setSec] = useState(own && ownCap ? 'bu' : '');
  const manual = sec === 'bu' || sec === 'elle';
  const bad = form.bad([...BASE, ...(manual ? ['mfiyat', 'mkap'] : [])]);
  const options = [
    { v: '', label: 'En uygun makineyi bul' },
    ...(own ? [{ v: 'bu', label: `Bu ürün: ${own.name}` }] : []),
    ...products.filter((p) => p.id !== own?.id).map((p) => ({ v: `p${p.id}`, label: p.name })),
    { v: 'elle', label: 'Başka bir makine (fiyat ve kapasiteyi yazın)' },
  ];
  let body;
  let more = null;
  const empty = manual && (form.read('mfiyat') === null || form.read('mkap') === null);
  if (bad) body = <WrongResult />;
  else if (empty) body = <Result big="–" sub="Karşılaştırma için makinenin fiyatını ve saatlik kapasitesini yazın." />;
  else {
    const inp = { kg: form.read('agac') * form.read('kg'), yev: form.read('yev'), eEkip: form.read('eekip'), eKg: form.read('ekg'), mEkip: form.read('mekip'), saat: form.read('saat'), oran: form.read('oran') / 100, gider: form.read('gider'), ek: form.read('ek') };
    const hes = products.filter((p) => p.id !== own?.id).map((p) => ({ ...p, a: p.spec.a, ...hasatHesap(inp, { ks: p.spec.ks, kg: p.spec.kg, f: p.price }) })).sort(hasatSira);
    const man = manual ? { name: sec === 'bu' ? own.name : 'Yazdığınız makine', a: sec === 'bu' && own.spec?.a, ...hasatHesap(inp, { ks: form.read('mkap'), f: form.read('mfiyat') }) } : null;
    const s = man || (sec ? hes.find((p) => `p${p.id}` === sec) : hes[0]);
    const waText = `${WA_GREETING} Yaklaşık ${tr(inp.kg / 1000, 1)} ton zeytin için hasat makinesi hakkında bilgi alabilir miyim?`;
    if (!s) body = <Result big="–" sub={sec ? 'Karşılaştırma için makinenin fiyatını ve saatlik kapasitesini yazın.' : own ? 'Listede uygun makine yok; “Bu ürün”ü ya da “Başka bir makine”yi seçip fiyatını ve saatlik kapasitesini yazın.' : 'Listede uygun makine yok; “Başka bir makine”yi seçip fiyatını ve saatlik kapasitesini yazın.'} />;
    else {
      const kazanir = s.kaz > 0;
      const notes = [];
      const rows = [['Toplanacak ürün', `${tr(inp.kg / 1000, 2)} ton`], [`Elle: ${tr(s.eGun)} gün, ${tr(inp.eEkip)} kişi`, tl(s.eTop)], [`Makineyle: ${tr(s.gun)} gün, ${tr(inp.mEkip)} kişi`, tl(s.top)], ['Makine ve ek donanım', tl(s.bedel)]];
      if (kazanir) rows.push(['Kendini çıkarma süresi', s.sezon === 1 ? 'İlk hasatta' : `${tr(s.sezon)} hasat`]);
      else notes.push('Bu ürün miktarında ve ekiple makine işçilikten kazandırmıyor. Makineli ekibi küçültmeyi deneyin veya makineyi komşularla ortak kullanmayı düşünün.');
      if (s.sezon > 5) notes.push('Makine kendini ancak 5 hasattan sonra çıkarıyor. Almadan önce kiralama veya ortak kullanım seçeneğine de bakın.');
      if (s.a) notes.push('Bu makine aküyle çalışır. Akü ve şarj cihazı pakette yoksa fiyatlarını “Akü, yaygı ve ek donanım” alanına yazın.');
      notes.push('Sonuç yaklaşık değerdir; yalnız işçiliği karşılaştırır. Zeytinin değeri, makinenin ömrü ve ikinci el fiyatı hesaba girmez.');
      // Not: kapasite açıklamadan mı, fiyat ürünün fiyatı mı; ziyaretçi değiştirdiyse hesap yazdığı değerle yapılır.
      const fromText = ownCap && Math.abs(form.read('mkap') - ownCap) < 1e-6;
      const ownPrice = own && Math.abs(form.read('mfiyat') - Number(own.price)) < 0.005;
      const basis = sec === 'bu'
        ? [fromText ? `Saatlik kapasite açıklamasından: yaklaşık ${tr(ownCap, 1)} kg.` : null, !fromText && !ownPrice ? 'Hesap, yazdığınız fiyat ve saatlik kapasiteyle yapıldı.' : !fromText ? 'Hesap, yazdığınız saatlik kapasiteyle yapıldı.' : !ownPrice ? 'Hesap, yazdığınız fiyatla yapıldı.' : null].filter(Boolean).join(' ')
        : '';
      const verdict = sec === 'bu' ? { ok: kazanir, title: kazanir ? `Bu makine ${s.sezon === 1 ? 'ilk hasatta' : `${tr(s.sezon)} hasatta`} kendini çıkarır.` : 'Bu ürün miktarında bu makine işçilikten kazandırmıyor.', text: basis } : null;
      body = <Result big={kazanir ? tl(s.kaz) : s.kaz ? `${tl(-s.kaz)} ek gider` : 'Fark yok'} sub={`${kazanir ? 'hasat başına işçilik kazancı' : 'hasat başına'}, ${s.name} ile`} verdict={verdict} rows={rows} notes={notes} />;
    }
    const fit = hes.filter((p) => p.kaz > 0).slice(0, 4).map((p) => ({ ...p, fit: `${tr(p.gun)} günde biter; hasat başına yaklaşık ${tl(p.kaz)} işçilik kazancı` }));
    more = (
      <Suggest
        title="Kendini en çabuk çıkaran makineler"
        note="Stokta olanlar, kendini en çabuk çıkarandan başlayarak. Yalnız kapasitesi açıklamasında yazan modeller listelenir."
        rows={fit}
        empty={<>Zeytinliğinize uygun makineyi birlikte seçelim{wa ? <>: <WaLink wa={wa} text={waText} />.</> : '.'}</>}
        all={all}
      />
    );
  }
  return (
    <div className="pk-tool">
      <div className="pk-tool-in">
        <Group legend="Zeytinliğiniz">
          <Num form={form} id="agac" label="Ağaç sayısı" unit="ağaç" />
          <Num form={form} id="kg" label="Ağaç başına ürün" unit="kg" hint="Son birkaç yılın ortalamasını yazın." />
        </Group>
        <Group legend="Elle toplama">
          <Num form={form} id="yev" label="Bir kişinin yevmiyesi" unit="TL" hint="Örnek değerdir; kendi ödediğiniz tutarı yazın." />
          <Num form={form} id="eekip" label="Ekipteki kişi" unit="kişi" />
          <Num form={form} id="ekg" label="Bir kişinin günde topladığı" unit="kg" hint="Saatte 20 kg, günde 8 saat üzerinden." />
        </Group>
        <Group legend="Makineyle toplama">
          <Sel wide label="Makine" value={sec} onChange={setSec} options={options} />
          {manual && (
            <>
              <Num form={form} id="mfiyat" label="Makinenin fiyatı" unit="TL" />
              <Num form={form} id="mkap" label="Saatlik kapasitesi" unit="kg" hint={sec === 'bu' && ownCap && Math.abs(form.read('mkap') - ownCap) < 1e-6 ? 'Ürün açıklamasından; aralık verilmişse ortası.' : 'Üreticinin verdiği değer; aralık verilmişse ortasını yazın.'} />
            </>
          )}
          <Num form={form} id="mekip" label="Ekipteki kişi" unit="kişi" hint="Makineyi kullanan ve yaygı taşıyanlar." />
          <Num form={form} id="saat" label="Günlük çalışma süresi" unit="saat" />
          <Num form={form} id="oran" label="Kapasitenin gerçekleşen kısmı" unit="%" hint="Yaygı taşıma ve ağaç değiştirme zaman alır." />
          <Num form={form} id="gider" label="Günlük yakıt ve bakım" unit="TL" hint="Örnek değerdir." />
          <Num form={form} id="ek" label="Akü, yaygı ve ek donanım" unit="TL" hint="Makineyle birlikte alacaklarınız." />
        </Group>
      </div>
      <div className="pk-tool-out">{body}</div>
      {more}
    </div>
  );
}
