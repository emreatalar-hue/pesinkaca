'use client';
import { useEffect, useRef, useState } from 'react';
import { REMIND_CONSENT_VERSION, REMIND_CONSENT_LABEL, REMIND_CONSENT_DETAIL, REMIND_HOURS, REMIND_KEEP_DAYS, validRemindToken } from '@/lib/cart-share-rules.js';

// Ödeme sayfası: terk edilen sepet hatırlatması için AÇIK RIZA kutusu (varsayılan işaretsiz; işaretli gelmez).
// Kutu işaretsizken sunucuya hiçbir istek gitmez. İşaretlenip geçerli e-posta yazılınca (kısa bekleme sonrası) sepet
// (ürün kodu + adet) ve e-posta kaydedilir; kutu kaldırılınca kayıt silinir. Tarayıcıda yalnız rastgele bir belirteç
// tutulur (pk_remind_v1): kaydı güncellemek / silmek için.
const KEY = 'pk_remind_v1';
const EMAIL_RE = /^[^\s@,;:"<>()[\]\\]{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,24}$/i;

function newToken() {
  const b = new Uint8Array(24);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function readState() {
  try {
    const v = JSON.parse(window.localStorage.getItem(KEY) || 'null');
    return v && validRemindToken(v.t) ? v : null;
  } catch {
    return null;
  }
}
function writeState(v) {
  try {
    if (v) window.localStorage.setItem(KEY, JSON.stringify(v));
    else window.localStorage.removeItem(KEY);
  } catch {
    /* gizli sekme */
  }
}
async function send(data) {
  try {
    const res = await fetch('/api/shop/remind', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
    return await res.json();
  } catch {
    return { ok: false, error: 'Sunucuya ulaşılamadı.' };
  }
}

export default function CartRemind({ enabled, email, items }) {
  const [on, setOn] = useState(false);
  const [prior, setPrior] = useState(false); // daha önce kaydedilmiş (bu tarayıcıdan) bir hatırlatma var
  const [status, setStatus] = useState(''); // '' | 'saving' | 'saved' | hata metni
  const saved = useRef('');
  const onRef = useRef(false);
  onRef.current = on;
  useEffect(() => {
    const s = readState();
    if (s?.on && Date.now() - Number(s.at || 0) < REMIND_KEEP_DAYS * 86400000) setPrior(true);
    else if (s?.on) writeState(null);
  }, []);
  // Sipariş verildi (sepet boşaldı): sunucudaki kayıt sipariş ucunda silinir; tarayıcıdaki belirteç de silinir.
  useEffect(() => {
    if (!items.length) writeState(null);
  }, [items.length]);
  const mail = String(email || '').trim();
  const valid = EMAIL_RE.test(mail);
  const cart = items.map((x) => ({ sku: x.sku, qty: x.qty }));
  const sig = JSON.stringify([mail, cart]);
  useEffect(() => {
    if (!enabled || !on || !valid || !cart.length || saved.current === sig) return;
    const t = setTimeout(async () => {
      const s = readState();
      const token = s?.t || newToken();
      setStatus('saving');
      const r = await send({ op: 'save', token, email: mail, items: cart, consent: true, version: REMIND_CONSENT_VERSION });
      if (r.ok && !onRef.current) {
        // Kayıt sürerken kutu kaldırıldı: kayıt hemen silinir.
        await send({ op: 'cancel', token });
        return;
      }
      if (r.ok) {
        saved.current = sig;
        writeState({ t: token, on: true, at: Date.now() });
        setStatus('saved');
      } else setStatus(r.error || 'Hatırlatma kaydedilemedi.');
    }, 2500); // yazım sırasında ara (geçerli görünen ama yarım) adreslerin kaydedilmemesi için
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, on, valid, sig]);

  async function cancel() {
    const s = readState();
    saved.current = '';
    setStatus('');
    setPrior(false);
    if (s?.t) {
      writeState(null); // yerel durum her durumda temizlenir
      const r = await send({ op: 'cancel', token: s.t });
      if (!r.ok && !r.removed && r.error && !onRef.current) setStatus(r.error);
    }
  }
  if (!enabled) return null;
  return (
    <div className="pk-remind">
      <label className="pk-check pk-remind-check">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => {
            const v = e.target.checked;
            setOn(v);
            if (v) setPrior(false);
            else cancel();
          }}
        />
        <span>
          {REMIND_CONSENT_LABEL} <small>{REMIND_CONSENT_DETAIL} Ayrıntılar: <a href="/kvkk#sepet-hatirlatma" target="_blank">KVKK aydınlatma metni</a>.</small>
        </span>
      </label>
      {on && !valid && <p className="pk-meta">Hatırlatma için yukarıya geçerli bir e-posta adresi yazın.</p>}
      {on && status === 'saving' && <p className="pk-meta" role="status">Kaydediliyor…</p>}
      {on && status === 'saved' && <p className="pk-meta" role="status">Tamam: siparişi {REMIND_HOURS} saat içinde tamamlamazsanız sepetinizi bir kez e-postayla hatırlatacağız.</p>}
      {on && status && status !== 'saving' && status !== 'saved' && <p className="pk-error" role="alert">{status}</p>}
      {!on && status && status !== 'saving' && status !== 'saved' && <p className="pk-meta" role="status">{status}</p>}
      {!on && prior && (
        <p className="pk-meta">
          Bu tarayıcıdan daha önce sepet hatırlatması istediniz. <button type="button" className="pk-link" onClick={cancel}>Hatırlatmayı iptal et</button>
        </p>
      )}
    </div>
  );
}
