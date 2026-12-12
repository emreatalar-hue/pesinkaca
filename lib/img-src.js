// Küçültülmüş (WebP) fotoğraf adresleri: hem sunucuda hem tarayıcıda çalışır (Node modülü içermez).
// Varyant adresi: /img/v/<genişlik>/<anahtar>
//   - yerel fotoğraf (/img/<kimlik>): anahtar = kimlik (ör. 0123456789abcdef01234567.jpg)
//   - dış fotoğraf (tedarikçi adresi): anahtar = "u" + base64url(adres); yalnız aşağıdaki tedarikçi alan adları.
// Sunucu (lib/image-variants.js) dış adresi ayrıca ürün verisinde birebir aratır; listede olmayan adres için varyant
// üretilmez ve kart/galeri asıl adresi olduğu gibi kullanır (açık vekil / SSRF yok).

/** İzin verilen genişlikler (px). Başka genişlik istenirse 404. */
export const WIDTHS = [240, 400, 800, 1200];

/**
 * Tedarikçi fotoğraf alan adları (alt alan adları dahil). Yeni kaynak eklenince buraya eklenir.
 * kadmec.com / nutmec.com bilerek yoktur: Kadıoğlu kuralı gereği o fotoğraflar eşitlemede bir kez indirilip /img/ altından
 * sunulur; varyant yolu onları kaynaktan yeniden indirmemelidir (sunucu ayrıca isLocalSource adreslerini reddeder).
 */
export const REMOTE_HOSTS = [
  'sualtiscooter.com',
  'atalarmakina.com',
  'platincdn.com',
  'platinmarket.com',
  'batiteknoloji.com',
  'solardepo.com',
  'dalle.com.tr',
];


/**
 * Yerel olarak saklanacak kaynaklar (eşitleme bir kez indirip /img/ altından sunar): kadmec.com fotoğrafları,
 * magaza.atalarmakina.com fotoğrafları (platincdn.com, arena.platinmarket.com), Suca ürünlerinin irhaltarim.com.tr fotoğrafları
 * ve daha önce indirilmiş sucagarden.com.tr fotoğrafları. lib/image-cache.js de bunu kullanır.
 */
const IMG_PATH = /\.(?:jpe?g|png|webp|gif)$/i;
const SOURCES = [
  { host: /^(?:www\.)?kadmec\.com$/i, path: (p) => p.startsWith('/wp-content/uploads/') },
  { host: /^(?:www\.)?platincdn\.com$/i, path: (p) => IMG_PATH.test(p) },
  { host: /^magaza\.atalarmakina\.com$/i, path: (p) => IMG_PATH.test(p) },
  // Listede iç içe adreslerden düzeltilen biçim (lib/sync/images.js): https://arena.platinmarket.com/img/Y.jpg
  { host: /^arena\.platinmarket\.com$/i, path: (p) => IMG_PATH.test(p) },
  // sucagarden.com.tr (Suca'nın eski kaynağı): yeni fotoğraf alınmaz; daha önce indirilip ürünlerde kalan fotoğraflar sunulmaya
  // (ve haftalık koşullu denetimle tazelenmeye) devam etsin diye listede durur.
  { host: /^(?:www\.)?sucagarden\.com\.tr$/i, path: (p) => p.startsWith('/wp-content/uploads/') && IMG_PATH.test(p) },
  // Suca ürünlerinin irhaltarim.com.tr galeri fotoğrafları (/Images/Urun/<ad>.webp; lib/sync/irhal.js).
  { host: /^www\.irhaltarim\.com\.tr$/i, path: (p) => /^\/images\/urun\/[a-z0-9_-]+\.(?:webp|jpe?g|png)$/i.test(p) },
];
export const isLocalSource = (url) => {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.port === '' && !u.username && !u.password && SOURCES.some((x) => x.host.test(u.hostname) && x.path(u.pathname));
  } catch {
    return false;
  }
};

const LOCAL_RE = /^\/img\/([a-f0-9]{24}\.(?:jpg|png|webp|gif))$/;
export const LOCAL_ID_RE = /^[a-f0-9]{24}\.(?:jpg|png|webp|gif)$/;
const MAX_URL = 1024;

const hostAllowed = (host) => {
  const h = String(host || '').toLowerCase();
  return REMOTE_HOSTS.some((d) => h === d || h.endsWith(`.${d}`));
};

/** Dış adres varyant için uygun mu: https, varsayılan port, kimlik bilgisi yok, IP değil, izinli alan adı. */
export function isProxyableRemote(url) {
  const s = String(url || '');
  if (!s || s.length > MAX_URL) return false;
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' || u.port !== '' || u.username || u.password) return false;
    // IP adresleri (v4 / v6) kabul edilmez; yalnız alan adı.
    if (/^[\d.]+$/.test(u.hostname) || u.hostname.includes(':') || u.hostname.startsWith('[')) return false;
    // Yerel saklanan kaynaklar (isLocalSource) varyant yoluyla kaynaktan indirilmez; sunucu da reddeder.
    return hostAllowed(u.hostname) && !isLocalSource(s);
  } catch {
    return false;
  }
}

function b64urlEncode(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(s) {
  if (!/^[A-Za-z0-9_-]+$/.test(s)) return null;
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** Fotoğraf adresinin varyant anahtarı; varyantı olamayacak adres için null. */
export function variantKey(src) {
  const s = String(src || '');
  const local = LOCAL_RE.exec(s);
  if (local) return local[1];
  if (isProxyableRemote(s)) return `u${b64urlEncode(s)}`;
  return null;
}

/** Varyant anahtarını çözer: { kind: 'local', id } | { kind: 'remote', url } | null. */
export function parseVariantKey(key) {
  const k = String(key || '');
  if (LOCAL_ID_RE.test(k)) return { kind: 'local', id: k };
  if (k.length > 2 + Math.ceil((MAX_URL * 4) / 3) || k[0] !== 'u') return null;
  const url = b64urlDecode(k.slice(1));
  // Gidiş-dönüş aynı olmalı (tek bir adres tek bir anahtar; önbellek anahtarı çoğaltılamaz).
  if (!url || !isProxyableRemote(url) || b64urlEncode(url) !== k.slice(1)) return null;
  return { kind: 'remote', url };
}

export const isWidth = (w) => WIDTHS.includes(Number(w)) && String(Number(w)) === String(w);

/** Belirli genişlikteki varyant adresi; varyant yoksa null. */
export function variantSrc(src, w) {
  const key = variantKey(src);
  return key && WIDTHS.includes(w) ? `/img/v/${w}/${key}` : null;
}

/**
 * <img> için { src, srcSet } üretir. Varyant olamayan adres olduğu gibi döner (srcSet yok).
 * src, listedeki en büyük genişliğin bir altındaki (ya da tek) varyanttır; srcset desteklemeyen tarayıcılar için.
 */
export function responsive(src, widths = WIDTHS) {
  const list = widths.filter((w) => WIDTHS.includes(w)).sort((a, b) => a - b);
  const key = list.length ? variantKey(src) : null;
  if (!key) return { src, srcSet: undefined };
  const at = (w) => `/img/v/${w}/${key}`;
  return { src: at(list[Math.max(0, list.length - 2)]), srcSet: list.map((w) => `${at(w)} ${w}w`).join(', ') };
}
