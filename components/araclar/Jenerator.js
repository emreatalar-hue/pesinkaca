'use client';
import { useState } from 'react';
import { Group, Result, Sel, Suggest, WaLink, WrongResult, useForm } from './ui.js';
import { DEVICES, genFits, jenHesap } from '@/lib/araclar/hesap.js';
import { tr, yukari } from '@/lib/araclar/sayi.js';
import { WA_GREETING } from '@/lib/contact.js';

const DEFS = Object.fromEntries(DEVICES.flatMap((d) => [[`${d.id}-a`, { min: 1, max: 50, int: true }], [`${d.id}-w`, { min: 1, max: 50000 }]]));
const INITIAL = Object.fromEntries(DEVICES.flatMap((d) => [[`${d.id}-a`, '1'], [`${d.id}-w`, String(d.w)]]));
const FUELS = [{ v: '', label: 'Fark etmez' }, { v: 'Benzinli', label: 'Benzinli' }, { v: 'Dizel', label: 'Dizel' }];
const low = (s) => s.toLocaleLowerCase('tr-TR');

/** Jeneratör gücü hesaplama. own.spec: { s (sürekli kVA), max, t (faz), y (yakıt) }. */
export default function Jenerator({ products = [], own = null, wa = '', all = null }) {
  const form = useForm(DEFS, INITIAL);
  const [on, setOn] = useState(() => Object.fromEntries(DEVICES.map((d) => [d.id, Boolean(d.on)])));
  const [faz, setFaz] = useState(() => Object.fromEntries(DEVICES.map((d) => [d.id, '1'])));
  const [motorlu, setMotorlu] = useState('1');
  const [yakit, setYakit] = useState(own?.spec?.y || '');
  const act = DEVICES.filter((d) => on[d.id]);
  const bad = form.bad(act.flatMap((d) => [`${d.id}-a`, `${d.id}-w`]));
  let body;
  let more = null;
  if (bad) body = <WrongResult />;
  else if (!act.length) body = <Result big="–" sub="En az bir cihaz işaretleyin." />;
  else {
    const r = jenHesap(act.map((d) => ({ ad: low(d.ad), a: form.read(`${d.id}-a`), w: form.read(`${d.id}-w`), motor: d.tur ? motorlu === '1' : d.motor, f3: d.faz && faz[d.id] === '3' })));
    const notes = [];
    if (r.tri) notes.push('380 V cihaz seçtiğiniz için trifaze jeneratör gerekir. 220 V cihazları üç faza dengeli dağıttırın; tek faz, toplam gücün yaklaşık üçte birini verir.');
    if (r.fazBelirledi) notes.push('Bu sonucu, en çok yüklenen faz belirledi.');
    notes.push('Sonuç yaklaşık değerdir. Büyük trifaze motorlarda ve kaynak makinelerinde son kararı elektrikçinizle verin.');
    const rows = r.fazBelirledi
      ? [['Cihazların çalışma gücü', `${tr(r.top)} W`], ['En yüklü faz, kalkışla', `${tr(r.enYuklu)} W`], ['Üç faza göre karşılığı', `${tr(3 * r.enYuklu)} W`], ['kVA karşılığı (800’e bölünür)', `${tr((3 * r.enYuklu) / 800, 1)} kVA`], ['Güvenlik payı', '%20']]
      : [['Cihazların çalışma gücü', `${tr(r.top)} W`], r.enk ? [`Kalkış payı (${r.enkAd})`, `${tr(2 * r.enk)} W`] : ['Kalkış payı', 'Motorlu cihaz yok'], ['Kalkış anındaki toplam', `${tr(r.kalkis)} W`], ['kVA karşılığı (800’e bölünür)', `${tr(r.kalkis / 800, 1)} kVA`], ['Güvenlik payı', '%20']];
    let verdict = null;
    if (own) {
      const s = own.spec || {};
      if (!s.s) verdict = { ok: null, title: 'Bu jeneratörün sürekli gücü açıklamasında net okunamadı.', text: `${s.max ? `Adında ya da açıklamasında en yüksek güç ${tr(s.max, 1)} kVA yazıyor; sürekli güç bundan düşüktür. ` : ''}Etiketteki sürekli (nominal) gücü yukarıdaki sonuçla karşılaştırın.` };
      else if (r.tri && s.t === 1) verdict = { ok: false, title: 'Bu jeneratör monofazedir.', text: '380 V cihazlar için trifaze jeneratör gerekir.' };
      else if (r.tri && !s.t) verdict = { ok: null, title: 'Bu jeneratörün faz bilgisi açıklamasında net okunamadı.', text: '380 V cihazlar için trifaze jeneratör gerekir.' };
      else if (!r.tri && s.dual) verdict = { ok: null, title: 'Bu jeneratör hem trifaze hem monofaze çıkış verir.', text: `Sürekli gücü ${tr(s.s, 1)} kVA; 220 V çıkıştan alınabilecek gücü etiketinden denetleyin. Gereken ${tr(r.yuk, 1)} kVA.` };
      else if (!r.tri && s.t === 3) {
        const one = s.s / 3;
        verdict = one >= r.kva - 1e-9
          ? { ok: true, title: 'Bu jeneratör bu yükü taşır.', text: `Trifaze jeneratörün 220 V çıkışından yaklaşık üçte biri (${tr(one, 1)} kVA) alınır; gereken ${tr(r.yuk, 1)} kVA.` }
          : { ok: false, title: 'Bu yük için bu trifaze jeneratörün bir fazı yetmez.', text: `Trifaze jeneratörün 220 V çıkışından yaklaşık üçte biri (${tr(one, 1)} kVA) alınır; gereken ${tr(r.yuk, 1)} kVA. 220 V cihazlar için monofaze jeneratör daha uygundur.` };
      } else verdict = s.s >= r.kva - 1e-9
        ? { ok: true, title: 'Bu jeneratör bu yükü taşır.', text: `Sürekli gücü ${tr(s.s, 1)} kVA; gereken ${tr(r.yuk, 1)} kVA.` }
        : { ok: false, title: 'Bu jeneratör bu yük için küçük kalır.', text: `Sürekli gücü ${tr(s.s, 1)} kVA; gereken ${tr(r.yuk, 1)} kVA.` };
    }
    const t = r.tri ? 3 : 1;
    const uy = products.filter((x) => x.id !== own?.id && x.spec.t === t && !(t === 1 && x.spec.dual) && genFits(x.spec, r));
    const fit = uy.filter((x) => !yakit || x.spec.y === yakit).slice(0, 4).map((x) => ({ ...x, fit: `Sürekli ${tr(x.spec.s, 1)} kVA${x.spec.y ? `, ${low(x.spec.y)}` : ''}, ${t === 3 ? 'trifaze' : 'monofaze'}` }));
    const waText = `${WA_GREETING} Yaklaşık ${tr(yukari(r.kva))} kVA ${r.tri ? 'trifaze' : 'monofaze'} jeneratör hakkında bilgi alabilir miyim?`;
    body = <Result big={`${tr(r.yuk, 1)} kVA`} sub={`en az sürekli güç, ${r.tri ? 'trifaze' : 'monofaze'}`} verdict={verdict} rows={rows} notes={notes} />;
    more = (
      <Suggest
        title={own ? 'Bu yükü taşıyan diğer jeneratörler' : 'Bu yükü taşıyan jeneratörler'}
        note="Stokta olanlar, fiyatı düşük olandan başlayarak. Yalnız sürekli gücü açıklamasında yazan modeller listelenir."
        rows={fit}
        empty={uy.length && yakit
          ? `Sürekli gücü açıklamasında yazan ${low(yakit)} modeller arasında bu güçte olan yok. Yakıtı “Fark etmez” yapın ya da bütün modellere bakın.`
          : <>Sürekli gücü açıklamasında yazan stoktaki jeneratörler arasında bu yüke yeten yok. Bütün modellere bakın ya da bize danışın{wa ? <>: <WaLink wa={wa} text={waText} />.</> : '.'}</>}
        all={all}
      />
    );
  }
  return (
    <div className="pk-tool">
      <div className="pk-tool-in">
        <fieldset className="pk-tool-set">
          <legend>Aynı anda hangileri çalışacak?</legend>
          <p className="pk-tool-help">Hazır değerler yaklaşıktır. Doğru sonuç için cihazın etiketindeki watt değerini yazın.</p>
          <ul className="pk-tool-devices">
            {DEVICES.map((d) => (
              <li key={d.id} className={on[d.id] ? 'is-on' : ''}>
                <label className="pk-tool-dev">
                  <input type="checkbox" checked={on[d.id]} onChange={(e) => setOn((s) => ({ ...s, [d.id]: e.target.checked }))} />
                  <span>{d.ad}{d.alt && <small>{d.alt}</small>}</span>
                </label>
                {on[d.id] && (
                  <div className="pk-tool-devf">
                    <DevNum form={form} id={`${d.id}-a`} label="Adet" name={d.ad} />
                    <DevNum form={form} id={`${d.id}-w`} label="Watt" name={d.ad} />
                    {d.faz && (
                      <label className="pk-tool-mini">Faz
                        <select value={faz[d.id]} onChange={(e) => setFaz((s) => ({ ...s, [d.id]: e.target.value }))} aria-label={`${d.ad}: faz`}>
                          <option value="1">220 V</option>
                          <option value="3">380 V</option>
                        </select>
                      </label>
                    )}
                    {d.tur && (
                      <label className="pk-tool-mini">Türü
                        <select value={motorlu} onChange={(e) => setMotorlu(e.target.value)} aria-label={`${d.ad}: türü`}>
                          <option value="1">Motorlu</option>
                          <option value="0">Motorsuz</option>
                        </select>
                      </label>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </fieldset>
        <Group legend="Yakıt">
          <Sel label="Tercihiniz" value={yakit} onChange={setYakit} options={FUELS} hint="Ara sıra kullanım için benzinli, her gün uzun çalışma için dizel uygundur." />
        </Group>
      </div>
      <div className="pk-tool-out">{body}</div>
      {more}
    </div>
  );
}

function DevNum({ form, id, label, name }) {
  const err = form.err(id);
  return (
    <label className="pk-tool-mini">{label}
      <input type="text" inputMode="decimal" autoComplete="off" value={form.vals[id]} onChange={(e) => form.set(id, e.target.value)} aria-label={`${name}: ${label.toLocaleLowerCase('tr-TR')}`} aria-invalid={err ? 'true' : undefined} />
      {err && <span className="pk-tool-err">{err}</span>}
    </label>
  );
}
