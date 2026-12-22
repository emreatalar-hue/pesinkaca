'use client';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { FAV_MAX, cleanFavIds, toggleFav } from '@/lib/favorite-rules.js';
import { renameList } from '@/lib/rename-rules.js';

// Favoriler. Misafirde liste tarayıcıda (localStorage, en çok FAV_MAX ürün kimliği); üyede hesapta (/api/hesap/favori*).
// Giriş yapılmışsa tarayıcıdaki liste ilk açılışta hesaba birleştirilir ve tarayıcıdan silinir.
// Sayfadaki tüm kalp düğmeleri tek bir ortak kaydı dinler (her kart ayrı istek/dinleyici açmaz).
const KEY = 'pk_fav_v1';
const EMPTY = [];

let state = { ids: EMPTY, member: false, ready: false };
let started = false;
const listeners = new Set();
const notify = () => listeners.forEach((fn) => fn());
const set = (patch) => {
  state = { ...state, ...patch };
  notify();
};

function readLocal() {
  try {
    return cleanFavIds(JSON.parse(window.localStorage.getItem(KEY) || '[]'));
  } catch {
    return EMPTY;
  }
}
function writeLocal(list) {
  try {
    if (list.length) window.localStorage.setItem(KEY, JSON.stringify(list));
    else window.localStorage.removeItem(KEY);
  } catch {
    /* gizli sekme vb.: liste yalnız bu sayfa açıkken tutulur */
  }
}

async function api(action, data) {
  try {
    const res = await fetch(`/api/hesap/${action}`, data === undefined ? { credentials: 'same-origin' } : { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
    return await res.json();
  } catch {
    return { ok: false, error: 'Sunucuya ulaşılamadı.' };
  }
}

/**
 * Yerine yeni ürün eklenmiş ürünlerin eski kimlikleri (sunucunun "renamed" çiftleri): misafir listesinde yerinde yeni kimlikle değişir
 * (sıra korunur, tekrar atılır). Üyede liste hesapta zaten taşınmıştır.
 */
export function renameFavorites(pairs) {
  if (state.member) return;
  const r = renameList(state.ids, pairs);
  if (!r.changed) return;
  const ids = cleanFavIds(r.list);
  writeLocal(ids);
  set({ ids });
}

/** Başlıktaki bağlantı bir kez çağırır: member = sunucunun gördüğü oturum durumu. */
function start(member) {
  if (started) return;
  started = true;
  if (!member) {
    set({ ids: readLocal(), member: false, ready: true });
    // Oturumda bir kez: eski kimlikli favoriler (yerine yeni ürün eklenmiş) yeni ürüne çevrilir; kalp yeni ürün sayfasında dolu görünür.
    try {
      if (state.ids.length && !window.sessionStorage.getItem('pk_fav_rn')) {
        window.sessionStorage.setItem('pk_fav_rn', '1');
        api('favori-urunler', { ids: state.ids }).then((r) => r?.ok && r.renamed?.length && renameFavorites(r.renamed));
      }
    } catch {
      /* gizli sekme vb. */
    }
    window.addEventListener('storage', (e) => {
      if (!state.member && (!e.key || e.key === KEY)) set({ ids: readLocal() });
    });
    return;
  }
  set({ member: true });
  const local = readLocal();
  const p = local.length ? api('favori-ekle', { ids: local }) : api('favori');
  p.then((r) => {
    if (r.ok && Array.isArray(r.ids)) {
      if (local.length) writeLocal(EMPTY); // hesaba birleştirildi
      set({ ids: cleanFavIds(r.ids), ready: true });
    } else if (r.ok && r.member === false) {
      // Oturum bu arada kapanmış: misafir düzenine dön.
      set({ ids: readLocal(), member: false, ready: true });
    } else {
      set({ ready: true });
    }
  });
}

function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const getSnapshot = () => state;
const SERVER = { ids: EMPTY, member: false, ready: false };
const getServerSnapshot = () => SERVER;

export function useFavorites(member) {
  const s = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  useEffect(() => {
    if (member !== undefined) start(member);
  }, [member]);
  /** Ekler ya da çıkarır. Dönüş: { on, full } (liste doluysa eklenmez). */
  const toggle = useCallback(async (id) => {
    const r = toggleFav(state.ids, id);
    if (r.full) return { on: false, full: true };
    const before = state.ids;
    set({ ids: r.list });
    if (!state.member) {
      writeLocal(r.list);
      return { on: r.on, full: false };
    }
    const res = await api(r.on ? 'favori-ekle' : 'favori-cikar', { id });
    if (res.ok && Array.isArray(res.ids)) {
      const ids = cleanFavIds(res.ids);
      set({ ids });
      // Sunucu eklemediyse (ör. hesapta liste dolu) durum geri döner.
      return { on: ids.includes(String(id).toLowerCase()), full: r.on && !ids.includes(String(id).toLowerCase()) };
    }
    set({ ids: before });
    return { on: !r.on, full: false, error: res.error || 'Favoriler kaydedilemedi.' };
  }, []);
  return { ...s, toggle };
}

const Heart = ({ on }) => (
  <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" className="pk-fav-ico">
    <path d="M12 20.5s-7.5-4.6-9.3-9.2C1.5 8.2 3.4 4.5 7 4.5c2.1 0 3.6 1.2 5 3 1.4-1.8 2.9-3 5-3 3.6 0 5.5 3.7 4.3 6.8-1.8 4.6-9.3 9.2-9.3 9.2Z" fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" />
  </svg>
);

/**
 * Kalp düğmesi. Erişilebilir ad sabittir ("Favorilere ekle: <ürün>"), durum aria-pressed ile bildirilir; görünür ipucu
 * (title) ve durum iletisi eklendi / çıkarıldı / liste dolu bilgisini verir. inline: ürün sayfasındaki metinli görünüm.
 */
export function FavToggle({ id, name = '', inline = false }) {
  const { ids, toggle } = useFavorites();
  const [msg, setMsg] = useState('');
  const [warn, setWarn] = useState(false);
  useEffect(() => {
    if (!msg) return undefined;
    const t = setTimeout(() => setMsg(''), 3000);
    return () => clearTimeout(t);
  }, [msg]);
  if (!id) return null;
  const on = ids.includes(String(id).toLowerCase());
  const click = async () => {
    const r = await toggle(id);
    setWarn(Boolean(r.error || r.full));
    setMsg(r.error ? r.error : r.full ? `Favorilere en çok ${FAV_MAX} ürün eklenebilir.` : r.on ? 'Favorilere eklendi.' : 'Favorilerden çıkarıldı.');
  };
  const label = `Favorilere ekle${name ? `: ${name}` : ''}`;
  if (inline) {
    return (
      <p className="pk-meta pk-b2b pk-fav-line">
        <button type="button" className={`pk-link pk-fav-inline ${on ? 'is-on' : ''}`} aria-pressed={on} onClick={click}>
          <Heart on={on} /> Favorilere ekle
        </button>
        {on && <> · <span aria-hidden="true">Favorilerinizde</span> · <a href="/favoriler">Favorilerim</a></>}
        <span className={warn && msg ? 'pk-fav-msg' : 'pk-sr'} role="status">{msg && warn ? ` · ${msg}` : msg}</span>
      </p>
    );
  }
  return (
    <>
      <button type="button" className={`pk-fav-tg ${on ? 'is-on' : ''}`} aria-label={label} aria-pressed={on} title={on ? 'Favorilerden çıkar' : 'Favorilere ekle'} onClick={click}>
        <Heart on={on} />
      </button>
      <span className={warn && msg ? 'pk-fav-msg pk-fav-msg-card' : 'pk-sr'} role="status">{msg}</span>
    </>
  );
}

/** Başlıkta "Favoriler" bağlantısı ve sayaç. member/initial: sunucunun gördüğü oturum ve üyenin favori sayısı. */
export function FavLink({ member = false, initial = 0 }) {
  const { ids, ready } = useFavorites(member);
  const count = ready ? ids.length : member ? initial : 0;
  return (
    <a href="/favoriler" className="pk-favlink">
      <svg className="pk-hdr-ico" aria-hidden="true" viewBox="0 0 24 24" width="24" height="24"><path d="M12 20.5s-7.5-4.6-9.3-9.2C1.5 8.2 3.4 4.5 7 4.5c2.1 0 3.6 1.2 5 3 1.4-1.8 2.9-3 5-3 3.6 0 5.5 3.7 4.3 6.8-1.8 4.6-9.3 9.2-9.3 9.2Z" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" /></svg>
      <span className="pk-hdr-lbl">Favoriler</span>{count > 0 && <span className="pk-badge" aria-label={`${count} favori ürün`}>{count}</span>}
    </a>
  );
}

/** Mobil menüdeki "Favoriler" satırının sayacı. */
export function FavCount() {
  const { ids, ready } = useFavorites();
  return ready && ids.length > 0 ? <small>{ids.length}<span className="pk-sr"> favori ürün</span></small> : null;
}
