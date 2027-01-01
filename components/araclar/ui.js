'use client';
// Hesaplama araçlarının ortak form ve sonuç parçaları (app/globals.css ".pk-tool" bölümü).
import { useEffect, useId, useState } from 'react';
import { Card } from '../Vitrin.js';
import { check } from '@/lib/araclar/sayi.js';
import { waHref } from '@/lib/contact.js';

/**
 * Alan durumu: değerler yazıldığı gibi (metin) tutulur, okunurken denetlenir. defs: { id: { min, max, int, optional } }.
 * read(id) → sayı ya da NaN; err(id) → uyarı metni; bad → en az bir alan hatalı mı.
 */
export function useForm(defs, initial) {
  const [vals, setVals] = useState(initial);
  const set = (id, v) => setVals((s) => ({ ...s, [id]: v }));
  const res = {};
  for (const [id, f] of Object.entries(defs)) res[id] = f ? check(vals[id], f) : { v: vals[id], err: '' };
  return {
    vals,
    set,
    setMany: (o) => setVals((s) => ({ ...s, ...o })),
    read: (id) => res[id]?.v,
    err: (id) => res[id]?.err || '',
    bad: (ids) => ids.some((id) => res[id]?.err),
  };
}

/** Sayı alanı: metin kutusu (ondalık klavye), birim eki, yardım notu, hata notu. */
export function Num({ form, id, label, unit, hint, wide = false, disabled = false }) {
  const uid = useId();
  const err = disabled ? '' : form.err(id);
  const desc = [err && `${uid}-e`, hint && `${uid}-n`].filter(Boolean).join(' ') || undefined;
  return (
    <div className={`pk-tool-field${wide ? ' is-wide' : ''}`}>
      <label htmlFor={`${uid}-i`}>{label}</label>
      <div className="pk-tool-input">
        <input id={`${uid}-i`} type="text" inputMode="decimal" autoComplete="off" value={form.vals[id] ?? ''} disabled={disabled} aria-invalid={err ? 'true' : undefined} aria-describedby={desc} onChange={(e) => form.set(id, e.target.value)} />
        {unit && <span aria-hidden="true">{unit}</span>}
      </div>
      {err && <p className="pk-tool-err" id={`${uid}-e`}>{err}</p>}
      {hint && <small id={`${uid}-n`}>{hint}</small>}
    </div>
  );
}

/** Seçim kutusu. options: [{ v, label }]. */
export function Sel({ value, onChange, label, options, hint, wide = false }) {
  const uid = useId();
  return (
    <div className={`pk-tool-field${wide ? ' is-wide' : ''}`}>
      <label htmlFor={`${uid}-s`}>{label}</label>
      <select id={`${uid}-s`} value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={hint ? `${uid}-n` : undefined}>
        {options.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
      </select>
      {hint && <small id={`${uid}-n`}>{hint}</small>}
    </div>
  );
}

/** Seçenek düğmeleri (radyo). */
export function Choice({ value, onChange, options, label }) {
  const uid = useId();
  return (
    <div className="pk-tool-choice" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <label key={o.v}>
          <input type="radio" name={uid} value={o.v} checked={value === o.v} onChange={() => onChange(o.v)} />
          <span>{o.label}</span>
        </label>
      ))}
    </div>
  );
}

export function Group({ legend, children, note }) {
  return (
    <fieldset className="pk-tool-set">
      <legend>{legend}</legend>
      {note && <p className="pk-tool-help">{note}</p>}
      <div className="pk-tool-grid">{children}</div>
    </fieldset>
  );
}

/** Ekran okuyucuya sonuç, yazım bittikten kısa süre sonra bir kez okunur. */
function useAnnounce(text) {
  const [said, setSaid] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setSaid(text), 800);
    return () => clearTimeout(t);
  }, [text]);
  return said;
}

/**
 * Sonuç kutusu. big: ana sonuç, sub: açıklaması, rows: [[ad, değer]], notes: uyarılar, verdict: { ok, title, text } (ürün sayfasında
 * "bu ürün yeter mi").
 */
export function Result({ big, sub, rows = [], notes = [], verdict = null, children = null }) {
  const said = useAnnounce(`${big} ${sub}${verdict ? `. ${verdict.title}` : ''}`);
  return (
    <section className="pk-tool-result" aria-label="Sonuç">
      <h2 className="pk-tool-rh">Sonuç</h2>
      <p className="pk-tool-big"><strong>{big}</strong><span>{sub}</span></p>
      {verdict && (
        <div className={`pk-tool-verdict ${verdict.ok === true ? 'is-ok' : verdict.ok === false ? 'is-no' : 'is-info'}`}>
          <strong>{verdict.title}</strong>
          {verdict.text && <p>{verdict.text}</p>}
        </div>
      )}
      {rows.length > 0 && (
        <dl className="pk-tool-rows">
          {rows.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}
        </dl>
      )}
      {notes.length > 0 && <div className="pk-tool-notes">{notes.map((n) => <p key={n}>{n}</p>)}</div>}
      {children}
      <p className="pk-sr" role="status">{said}</p>
    </section>
  );
}

export const WrongResult = () => <Result big="–" sub="Sonuç için işaretli alanları düzeltin." />;

/** WhatsApp bağlantısı: "Merhaba Peşinkaça! … hakkında bilgi alabilir miyim?" kalıbı (lib/contact.js). */
export function WaLink({ wa, text, children = "WhatsApp'tan sorun" }) {
  const href = wa ? waHref(wa, text) : '';
  return href ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a> : null;
}

/** Uygun modeller: en çok 4 kart; liste boşsa açıklama. */
export function Suggest({ title, note, rows, empty, all }) {
  return (
    <section className="pk-tool-products" aria-label={title}>
      <h2>{rows.length ? title : 'Uygun modeller'}</h2>
      {rows.length ? <p className="pk-meta">{note}</p> : empty ? <p className="pk-meta">{empty}</p> : null}
      {rows.length > 0 && (
        <ul className="pk-grid pk-tool-cards">
          {rows.map((r) => (
            <Card key={r.id} p={r} label={r.gl || ''}>
              {r.fit && <p className="pk-tool-fit">{r.fit}</p>}
              <a className="pk-btn" href={`/urun/${r.slug}`}>Ürünü incele</a>
            </Card>
          ))}
        </ul>
      )}
      {all && <p className="pk-tool-all"><a href={all.href}>{all.label}</a></p>}
    </section>
  );
}
