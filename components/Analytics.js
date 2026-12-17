'use client';
import { useEffect } from 'react';
import { useConsent } from './CookieConsent.js';
import { CONSENT_DEFAULT, activeTags, consentState, itemsValue, pageFields, isUntrackedPath, cookiesToClear, ADS_STORAGE_KEYS } from '@/lib/analytics.js';

// Google Analytics 4 + Google Ads (gtag.js), çerez onayına bağlı. Yalnız GA4_ID / GOOGLE_ADS_ID tanımlıysa app/layout.js bu
// bileşeni ekler; tanımlı değilse sayfada hiçbir Google kodu bulunmaz.
// - Onay verilmeden gtag.js yüklenmez ve Google'a hiçbir istek gitmez (Consent Mode v2 varsayılanı "denied" olarak kurulur,
//   ardından onaylanan kategoriler "granted" yapılır ve betik yüklenir).
// - Analiz onayı → yalnız GA4; pazarlama onayı → yalnız Google Ads. Onay geri alınırsa "denied" gönderilir ve olay gönderilmez.
// - Betik nonce ile eklenir (CSP: middleware.js, 'strict-dynamic').
// - Google'a giden adres temizlenir (lib/analytics.js cleanPageUrl): sorgu değişkenlerinden yalnız izin listesi kalır (sipariş
//   anahtarı k, parola belirteci t gitmez), sipariş yolu /siparis/[no] olur; url_passthrough kapalıdır. Hesap, giriş ve parola
//   sayfalarında (isUntrackedPath) gtag hiç yüklenmez ve olay gönderilmez.
// - Onay geri alınınca Google çerezleri (_ga*, _gcl_* …) ve _gcl_ls kaydı silinir.
// Olaylar track() ile gönderilir; onay henüz verilmemişse sayfa açık kaldıkça en çok 20 olay bekletilir, onay gelince gönderilir,
// reddedilirse atılır.

const st = { cfg: undefined, consent: null, loaded: false, tags: [], configured: new Set(), queue: [], page: null };

// Onayı olmayan (ya da geri alınan) kategorinin Google çerezleri bu alan adında ve üst alan adlarında silinir.
function clearGoogleStorage(consent) {
  try {
    const parts = window.location.hostname.split('.');
    const domains = [''];
    for (let i = 0; i < parts.length - 1; i++) domains.push(`; domain=.${parts.slice(i).join('.')}`);
    const names = document.cookie.split(';').map((c) => c.split('=')[0].trim()).filter(Boolean);
    for (const name of cookiesToClear(names, consent)) {
      for (const d of domains) document.cookie = `${name}=; Max-Age=0; path=/${d}`;
    }
    if (!consent?.marketing) for (const k of ADS_STORAGE_KEYS) window.localStorage.removeItem(k);
  } catch {
    /* çerez/depolama erişimi kapalı */
  }
}

function gtag() {
  // gtag.js "arguments" nesnesini bekler (dizi değil).
  // eslint-disable-next-line prefer-rest-params
  window.dataLayer.push(arguments);
}

function storageHas(key) {
  try {
    return Boolean(window.localStorage.getItem(key));
  } catch {
    return false;
  }
}
function storageSet(key) {
  try {
    window.localStorage.setItem(key, String(Date.now()));
  } catch {
    /* gizli sekme: tekrar gönderimi bu sayfada st.sent önler */
  }
}
const sentOnce = new Set();

function send({ name, params, once }) {
  if (once && (sentOnce.has(once) || storageHas(once))) return;
  gtag('event', name, { ...params, ...st.page, send_to: st.tags });
  // Google Ads satın alma dönüşümü: yalnız pazarlama onayıyla ve dönüşüm etiketi tanımlıysa.
  if (name === 'purchase' && st.cfg?.label && st.tags.includes(st.cfg.ads)) {
    gtag('event', 'conversion', { send_to: `${st.cfg.ads}/${st.cfg.label}`, value: params.value, currency: params.currency, transaction_id: params.transaction_id });
  }
  if (once) {
    sentOnce.add(once);
    storageSet(once);
  }
}

/**
 * Ölçüm olayı (GA4 önerilen olay adları: view_item, add_to_cart, begin_checkout, purchase). once: verilirse aynı anahtarla
 * bu tarayıcıda yalnız bir kez gönderilir (localStorage). Ölçüm kurulu değilse ya da onay yoksa hiçbir şey göndermez.
 */
export function track(name, params = {}, { once = '' } = {}) {
  if (typeof window === 'undefined' || st.cfg === null) return false;
  const ev = { name, params, once };
  if (st.loaded && st.tags.length) {
    send(ev);
    return true;
  }
  // Ayar ya da karar henüz bilinmiyor: kısa süre beklet. Reddedilmişse at.
  if ((st.cfg === undefined || !st.consent?.decided) && st.queue.length < 20) st.queue.push(ev);
  return false;
}

/** Ürünlü olay kısayolu: items (gaItem listesi) ve toplam tutar (TRY). */
export function trackItems(name, items, extra = {}, opts) {
  if (!items?.length) return false;
  return track(name, { currency: 'TRY', value: itemsValue(items), items, ...extra }, opts);
}

/** Sunucu sayfalarından olay: sayfa açılınca bir kez (ör. ürün sayfasında view_item, siparişte purchase). */
export function GaEvent({ name, items = null, params = {}, once = '' }) {
  useEffect(() => {
    if (items) trackItems(name, items, params, { once });
    else track(name, params, { once });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

export default function Analytics({ cfg, nonce = '' }) {
  const consent = useConsent();
  useEffect(() => {
    // Hesap/giriş/parola sayfalarında ölçüm yok: ayar yokmuş gibi davranılır (olaylar atılır, betik yüklenmez).
    const off = isUntrackedPath(window.location.pathname);
    st.cfg = cfg && !off ? cfg : null;
    st.consent = consent;
    st.page = pageFields(window.location, document.referrer);
    if (!cfg || off) {
      st.queue = [];
      return;
    }
    if (!consent.decided) return;
    const tags = activeTags(cfg, consent);
    if (!tags.length) {
      // Onay yok ya da geri alındı: bekleyen olaylar atılır; betik önceden yüklendiyse izinler "denied" yapılır.
      st.queue = [];
      st.tags = [];
      if (st.loaded) gtag('consent', 'update', consentState(consent));
      clearGoogleStorage(consent);
      return;
    }
    if (!st.loaded) {
      window.dataLayer = window.dataLayer || [];
      window.gtag = gtag;
      gtag('consent', 'default', CONSENT_DEFAULT);
      gtag('consent', 'update', consentState(consent));
      // Temiz adres tüm etiketlere (GA4 dl/dr, Google Ads url/ref) geçerli; reklam tıklama kimliği adreslere eklenmez.
      gtag('set', 'url_passthrough', false);
      gtag('set', 'ads_data_redaction', true);
      gtag('set', st.page);
      gtag('js', new Date());
      const s = document.createElement('script');
      s.async = true;
      s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(tags[0])}`;
      if (nonce) s.nonce = nonce;
      document.head.appendChild(s);
      st.loaded = true;
    } else {
      gtag('consent', 'update', consentState(consent));
    }
    for (const t of tags) {
      if (st.configured.has(t)) continue;
      gtag('config', t, { ...st.page });
      st.configured.add(t);
    }
    st.tags = tags;
    clearGoogleStorage(consent); // kısmi geri alma: ör. analiz kapatıldı, pazarlama açık
    const q = st.queue;
    st.queue = [];
    q.forEach(send);
  }, [cfg, consent, nonce]);
  return null;
}
