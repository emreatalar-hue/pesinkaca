// Google Analytics 4 ve Google Ads ölçümü (saf modül: sunucu, middleware, tarayıcı ve testler kullanır).
// Ortam değişkenleri: GA4_ID (G-…), GOOGLE_ADS_ID (AW-…), isteğe bağlı GOOGLE_ADS_PURCHASE_LABEL (dönüşüm etiketi).
// Değişkenler boşsa (ya da biçimi geçersizse) hiçbir Google kodu yüklenmez ve İçerik Güvenlik Politikası değişmez.
// Yükleme kuralı (components/Analytics.js): Google Consent Mode v2 varsayılanı "denied"; gtag.js yalnız kullanıcı çerez
// penceresinde analiz (GA4) ya da pazarlama (Google Ads) onayı verince yüklenir. Analiz onayı reklam için kullanılmaz.

const GA4_RE = /^G-[A-Z0-9]{4,20}$/;
const ADS_RE = /^AW-\d{6,15}$/;
const LABEL_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** Ortamdan ölçüm ayarı; hiçbiri geçerli değilse null. */
export function analyticsConfig(env = process.env) {
  const ga4 = String(env.GA4_ID || '').trim().toUpperCase();
  const ads = String(env.GOOGLE_ADS_ID || '').trim().toUpperCase();
  const label = String(env.GOOGLE_ADS_PURCHASE_LABEL || '').trim();
  const cfg = {
    ga4: GA4_RE.test(ga4) ? ga4 : '',
    ads: ADS_RE.test(ads) ? ads : '',
    label: '',
  };
  if (cfg.ads && LABEL_RE.test(label)) cfg.label = label;
  return cfg.ga4 || cfg.ads ? cfg : null;
}

/**
 * CSP'ye eklenecek Google alanları (resmi rehber: developers.google.com/tag-platform/security/guides/csp).
 * Betikler nonce + 'strict-dynamic' ile yüklenir; alan adları 'strict-dynamic' desteklemeyen eski tarayıcılar içindir.
 * img-src zaten "https:" içerir. Ayar yoksa tüm listeler boştur.
 */
export function googleCspSources(cfg) {
  if (!cfg) return { script: [], connect: [], frame: [] };
  const script = ['https://www.googletagmanager.com'];
  const connect = ['https://www.googletagmanager.com'];
  if (cfg.ga4) connect.push('https://*.google-analytics.com', 'https://*.analytics.google.com', 'https://www.google.com');
  if (cfg.ads) {
    script.push('https://www.googleadservices.com', 'https://www.google.com');
    connect.push('https://www.googleadservices.com', 'https://googleads.g.doubleclick.net', 'https://www.google.com', 'https://www.google.com.tr', 'https://pagead2.googlesyndication.com', 'https://ad.doubleclick.net');
  }
  const uniq = (a) => [...new Set(a)];
  return { script: uniq(script), connect: uniq(connect), frame: ['https://www.googletagmanager.com'] };
}

/** Consent Mode v2 güncellemesi: analiz → analytics_storage; pazarlama → ad_storage, ad_user_data, ad_personalization. */
export function consentState(consent) {
  const a = Boolean(consent?.decided && consent.analytics);
  const m = Boolean(consent?.decided && consent.marketing);
  const v = (x) => (x ? 'granted' : 'denied');
  return { analytics_storage: v(a), ad_storage: v(m), ad_user_data: v(m), ad_personalization: v(m) };
}
export const CONSENT_DEFAULT = Object.freeze({ analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', wait_for_update: 500 });

/** Onaya göre hangi etiketler yapılandırılır: GA4 yalnız analiz onayıyla, Google Ads yalnız pazarlama onayıyla. */
export function activeTags(cfg, consent) {
  if (!cfg || !consent?.decided) return [];
  return [cfg.ga4 && consent.analytics ? cfg.ga4 : '', cfg.ads && consent.marketing ? cfg.ads : ''].filter(Boolean);
}

/** GA4 ürün öğesi (items[]). */
export function gaItem({ sku, name, price, qty = 1, brand = '', category = '' }) {
  const item = { item_id: String(sku || ''), item_name: String(name || '').slice(0, 100), price: Math.round(Number(price || 0) * 100) / 100, quantity: Math.max(1, Math.floor(Number(qty) || 1)) };
  if (brand) item.item_brand = String(brand).slice(0, 100);
  if (category) item.item_category = String(category).slice(0, 100);
  return item;
}
/** Öğelerin toplam tutarı (TRY, kuruş yuvarlamalı). */
export const itemsValue = (items) => Math.round(items.reduce((s, i) => s + Math.round(i.price * 100) * i.quantity, 0)) / 100;

/** Aynı sipariş için purchase olayının bir kez gönderildiğini tutan tarayıcı anahtarı (localStorage). */
export const purchaseKey = (orderNo) => `pk_ga_tx_${String(orderNo || '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 40)}`;
// purchase olayı yalnız yeni siparişte (oluşturulduktan sonra bu süre içinde) gönderilir; eski sipariş başka cihazda açılınca gönderilmez.
export const PURCHASE_WINDOW_MS = 24 * 3600_000;
export const isFreshOrder = (createdAt, now = Date.now()) => {
  const t = new Date(createdAt || 0).getTime();
  return Number.isFinite(t) && t > 0 && now - t >= -5 * 60_000 && now - t < PURCHASE_WINDOW_MS;
};

// --- Adres temizliği: Google'a giden page_location / page_referrer (GA4 dl/dr, Google Ads url/ref) ---
// Sorgu değişkenlerinden yalnız sitenin kendi bilinen ve kişisel veri taşımayan süzgeçleri kalır (izin listesi); sipariş erişim
// anahtarı (k), parola yenileme belirteci (t), dekont sonucu ve bilinmeyen her değişken atılır.
export const SAFE_PARAMS = Object.freeze(['q', 'sayfa', 'marka', 'stok', 'sirala', 'fiyat', 'grup']);
// Hiç ölçüm yapılmayan yollar (gtag.js yüklenmez, olay gönderilmez): hesap, giriş, parola ve yönetim sayfaları.
const UNTRACKED = /^\/(sifre-yenile|sifremi-unuttum|hesap|giris|kayit|admin|bildirim)(\/|$)/;
export const isUntrackedPath = (path) => UNTRACKED.test(String(path || '/'));
// Kişiye özel yol parçaları genel şablona indirilir (sipariş numarası gerekmez).
const TEMPLATES = [[/^\/siparis\/[^/]+/, '/siparis/[no]']];

/** Ölçüme verilecek temiz adres. Site dışı adreslerden yalnız köken kalır; çözülemeyen adres boş döner. */
export function cleanPageUrl(href, origin) {
  let u;
  try {
    u = new URL(String(href || ''), origin || undefined);
  } catch {
    return '';
  }
  if (!/^https?:$/.test(u.protocol)) return '';
  if (origin && u.origin !== new URL(origin).origin) return `${u.origin}/`;
  let path = u.pathname;
  for (const [re, to] of TEMPLATES) path = path.replace(re, to);
  if (isUntrackedPath(path)) return `${u.origin}/`;
  const qs = new URLSearchParams();
  for (const [k, v] of u.searchParams) if (SAFE_PARAMS.includes(k)) qs.append(k, v.slice(0, 120));
  const s = qs.toString();
  return `${u.origin}${path}${s ? `?${s}` : ''}`;
}

/** gtag için sayfa alanları (config, set ve her olayda kullanılır). */
export function pageFields(loc, referrer) {
  const origin = loc?.origin || '';
  const page_location = cleanPageUrl(loc?.href, origin);
  const page_referrer = referrer ? cleanPageUrl(referrer, origin) : '';
  let page_path = '/';
  try {
    const p = new URL(page_location);
    page_path = p.pathname + p.search;
  } catch {
    /* boş */
  }
  return { page_location, page_referrer, page_path };
}

// Onay geri alınınca silinen Google çerezleri (birinci taraf) ve tarayıcı kayıtları.
export const GA_COOKIE_RE = /^(_ga(_.+)?|_gid|_gat(_.+)?|FPID|FPLC)$/; // analiz (GA4)
export const ADS_COOKIE_RE = /^(_gcl_[a-z]+|_gac_.+)$/; // pazarlama (Google Ads)
export const ADS_STORAGE_KEYS = ['_gcl_ls'];
/** Onayı olmayan kategorinin silinecek çerez adları. */
export function cookiesToClear(names, consent) {
  return names.filter((n) => (!consent?.analytics && GA_COOKIE_RE.test(n)) || (!consent?.marketing && ADS_COOKIE_RE.test(n)));
}
