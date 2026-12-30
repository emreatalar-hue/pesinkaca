// Küçültülmüş (WebP) fotoğraf adresleri: hem sunucuda hem tarayıcıda çalışır (Node modülü içermez).
// Varyant adresi: /img/v/<genişlik>/<anahtar>
//   - yerel fotoğraf (/img/<kimlik>): anahtar = kimlik (ör. 0123456789abcdef01234567.jpg)
//   - dış fotoğraf (ürün verisindeki uzak adres): anahtar = "u" + base64url(adres).
// Dış fotoğraflar (sahibin mağazaları platincdn.com / atalarmakina / sualtiscooter / batiteknoloji ve batiteknoloji listesindeki
// üçüncü taraf adresler: cdn.pcbayi.com, cdn.cimri.io, cdn.shopify.com ...) ilk istekte sunucuya bir kez indirilip küçültülür ve
// IMAGE_DIR/variants altında saklanır; tarayıcı yalnız kendi adresimizden yükler (hotlink yok). Sunucu (app/img/v route)
// adresi ayrıca ürün verisinde birebir aratır ve alan adının genel (iç ağ olmayan) bir adrese çözüldüğünü denetler; olmayan adres
// için 404 döner ve kart/galeri asıl adrese düşer (açık vekil / SSRF yok). İndirilemezse asıl adrese yönlendirilir (eski davranış).

/** İzin verilen genişlikler (px). Başka genişlik istenirse 404. */
export const WIDTHS = [240, 400, 800, 1200];

/**
 * Sahibin kendi tedarikçi alan adları (bilgi amaçlı; feed ve testler kullanır). Varyant artık bu listeyle sınırlı değildir.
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
 * Varyant yoluyla kaynaktan HİÇ indirilmeyecek alan adları: Kadıoğlu kuralı (kadmec.com / nutmec.com fotoğrafları eşitlemede bir kez
 * indirilip /img/ altından sunulur), irhaltarim.com.tr (fotoğraflar inerken lib/photo-restyle.js ile düzenlenir; asıl hâli
 * gösterilmez) ve eski sucagarden.com.tr. Bu adresler ürün verisinde ham olarak bulunmaz; bulunsa da küçültülmez.
 */
const NO_VARIANT_HOST = /(?:^|\.)(?:kadmec\.com|nutmec\.com|irhaltarim\.com\.tr|sucagarden\.com\.tr|marintek\.store|sacarmakina\.com\.tr)$/i;

/**
 * Teklif ürünlerinin (dıştan takma motorlar, lib/sync/teklif.js) fotoğraflarının alındığı Türkiye distribütörü siteleri. Fotoğraflar
 * eşitlemeden sonra toplu (warmImages) bir kez iner ve /img/ altından sunulur (hotlink yok); tarayıcı kimliği değiştirilmez (ör. 403 veren
 * cdn.suzuki.com.tr fotoğrafları inmez, ürün fotoğraf gelene kadar gizli bekler; sahibin fotoğrafı public/teklif-foto/<SKU>/). Yalnız bu alan adları ve resim uzantılı yollar
 * indirilir (SSRF önlemi; her yönlendirme adımı da bu listeden geçer). data/marine-outboards.json'a yeni bir alan adından fotoğraf
 * eklenirse önce buraya yazılmalıdır (test/teklif.test.mjs katalogdaki her fotoğrafın izinli olduğunu denetler).
 */
export const TEKLIF_PHOTO_HOSTS = [
  // data/marine-outboards.json (2026-12-23): Honda Marine Türkiye, Yamaha (Burla; DigitalOcean Spaces kovası), Tohatsu Türkiye,
  // Parsun (NTMC), Suzuki Türkiye CDN.
  'hondamarineturkiye.com',
  'burla-live.fra1.cdn.digitaloceanspaces.com',
  'tohatsutr.com',
  'ntmc.com.tr',
  'cdn.suzuki.com.tr',
  'hondamarine.com.tr',
  'honda.com.tr',
  'yamaha-motor.com.tr',
  'yamahamarine.com.tr',
  'yamaha.com.tr',
  'suzuki.com.tr',
  'tohatsu.com.tr',
  'tohatsuturkiye.com',
  'parsun.com.tr',
  'parsunturkiye.com',
];
/** Katalogda görünse de bilerek alınmayan fotoğraf alan adları (Türkiye distribütörü değil; Emre'nin kararı: fotoğraflar Türkiye
 * distribütörlerinin sitelerinden). Bu adreslerdeki fotoğraflar atılır. */
export const TEKLIF_EXCLUDED_HOSTS = ['globalsuzuki.com'];
const TEKLIF_HOST_RE = new RegExp(`^(?:www\\.)?(?:${TEKLIF_PHOTO_HOSTS.map((h) => h.replace(/[.-]/g, (c) => `\\${c}`)).join('|')})$`, 'i');
/** Teklif fotoğrafı adresi mi (izin listesi kuralı lib/image-cache.js'te de "gösterildikçe indir" için kullanılır). */
export const isTeklifPhotoHost = (host) => TEKLIF_HOST_RE.test(String(host || ''));

/**
 * Yerel olarak saklanacak kaynaklar (eşitleme bir kez indirip /img/ altından sunar): kadmec.com fotoğrafları,
 * magaza.atalarmakina.com fotoğrafları (platincdn.com, arena.platinmarket.com), Suca ürünlerinin irhaltarim.com.tr fotoğrafları
 * ve daha önce indirilmiş sucagarden.com.tr fotoğrafları. lib/image-cache.js de bunu kullanır.
 */
const IMG_PATH = /\.(?:jpe?g|png|webp|gif)$/i;
const KARFO_IMAGE_SOURCES = [
  { host: /^static\.ticimax\.cloud$/i, path: (p) => /^\/1545\/uploads\/(?:urunresimleri\/buyuk|editoruploads)\/[^?#]{1,200}\.(?:jpe?g|png|webp|gif)$/i.test(p) && !p.includes('..') },
  { host: /^www\.krcsl\.com$/i, path: (p) => /^\/richcontents\/[^?#]{1,300}\.(?:jpe?g|png|webp|gif)$/i.test(p) && !p.includes('..') },
  { host: /^cdn\.nikoneurope\.com$/i, path: (p) => /^\/imported\/images\/[^?#]{1,300}\.(?:jpe?g|png|webp|gif)$/i.test(p) && !p.includes('..') },
  // DJI ve Polaroid'in kendi içerik CDN'leri (karfoshop açıklamalarında geçen biçimler).
  { host: /^www-cdn\.djiits\.com$/i, path: (p) => /^\/dps\/[0-9a-f]{32}(?:@origin)?\.(?:jpe?g|png|webp)$/i.test(p) },
  { host: /^cdn\.sanity\.io$/i, path: (p) => /^\/images\/ieogcuy1\/production\/[0-9a-f]{40}-\d{2,5}x\d{2,5}\.(?:jpe?g|png|webp)$/i.test(p) },
];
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
  // X-Cape ürünlerinin marintek.store fotoğrafları (/media/urun/<2>/<64 hex>-800.webp; lib/sync/marintek.js).
  { host: /^marintek\.store$/i, path: (p) => /^\/media\/urun\/[0-9a-f]{2}\/[0-9a-f]{64}-(?:200|400|800)\.webp$/.test(p) },
  // Saçar Makina ürün fotoğrafları (/idea/<xx>/<n>/myassets/products/<n>/<ad>.<uzantı>; lib/sync/sacar.js imageUrl). Gösterildikçe iner,
  // 30 sn aralıklı (robots.txt Crawl-delay; lib/image-cache.js).
  { host: /^www\.sacarmakina\.com\.tr$/i, path: (p) => /^\/idea\/[a-z0-9]{1,8}\/\d{1,6}\/myassets\/products\/\d{1,8}\/[^/]{1,200}\.(?:jpe?g|png|webp|gif)$/i.test(p) },
  // karfoshop.com ürün fotoğrafları (Ticimax deposu, mağaza 1545: ürün resimleri ve açıklama editörü yüklemeleri) ve açıklamalardaki
  // görsellerin kaynakları (distribütörün zengin içerik sunucusu krcsl.com, Nikon Avrupa, DJI ve Polaroid (sanity.io) CDN'leri). Gösterildikçe iner (lib/image-cache.js
  // KARFO_PREFIXES); hotlink yok. lib/sync/karfo.js descImages yalnız bu adresleri alır.
  ...KARFO_IMAGE_SOURCES,
  // dekamarine.com ürün fotoğrafları ve açıklama editörü yüklemeleri (Ticimax deposu, mağaza 59002; lib/sync/deka.js). Gösterildikçe iner
  // (DEKA_PREFIXES); hotlink yok.
  { host: /^static\.ticimax\.cloud$/i, path: (p) => /^\/59002\/uploads\/(?:urunresimleri\/buyuk|editoruploads)\/[^?#]{1,200}\.(?:jpe?g|png|webp|gif)$/i.test(p) && !p.includes('..') },
  // Teklif ürünlerinin distribütör fotoğrafları (TEKLIF_PHOTO_HOSTS; eşitlemede toplu iner, ürün ilk fotoğraf inene kadar gizli).
  { host: TEKLIF_HOST_RE, path: (p) => IMG_PATH.test(p) && !p.includes('..') && p.length <= 400 },
];
/** dekamarine.com kaynaklı fotoğraf adresleri (önek; lib/image-cache.js "gösterildikçe indir" listesi, lib/sync/deka.js açıklama görselleri). */
export const DEKA_PREFIXES = Object.freeze(['https://static.ticimax.cloud/59002/uploads/']);
/** karfoshop kaynaklı fotoğraf adresleri (önek; lib/image-cache.js "gösterildikçe indir" listesi). */
export const KARFO_PREFIXES = Object.freeze([
  'https://static.ticimax.cloud/1545/uploads/',
  'https://www.krcsl.com/richcontents/',
  'https://cdn.nikoneurope.com/imported/images/',
  'https://www-cdn.djiits.com/dps/',
  'https://cdn.sanity.io/images/ieogcuy1/',
]);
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

// Alan adı biçimi: en az bir nokta, harf/rakam/tire etiketleri; iç ağ adları (localhost, .local, .internal ...) değil.
const HOST_RE = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const INTERNAL_HOST = /(?:^|\.)(?:localhost|local|internal|intranet|lan|home|corp|localdomain|home\.arpa|in-addr\.arpa|ip6\.arpa)$/i;
const hostAllowed = (host) => {
  const h = String(host || '').toLowerCase();
  return HOST_RE.test(h) && !INTERNAL_HOST.test(h) && !NO_VARIANT_HOST.test(h) && !isTeklifPhotoHost(h);
};

/**
 * Dış adres varyant için uygun mu: https, varsayılan port, kimlik bilgisi yok, IP değil, genel alan adı, Kadıoğlu/irhaltarim
 * alan adı değil. (Sunucu ayrıca adresin ürün verisinde bulunduğunu ve alan adının genel IP'ye çözüldüğünü denetler.)
 */
export function isProxyableRemote(url) {
  const s = String(url || '');
  if (!s || s.length > MAX_URL) return false;
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' || u.port !== '' || u.username || u.password) return false;
    // IP adresleri (v4 / v6) kabul edilmez; yalnız alan adı.
    if (/^[\d.]+$/.test(u.hostname) || u.hostname.includes(':') || u.hostname.startsWith('[')) return false;
    // Kadıoğlu (kadmec.com) ve irhaltarim / sucagarden adresleri varyant yoluyla kaynaktan indirilmez (NO_VARIANT_HOST).
    // platincdn.com / magaza.atalarmakina.com / arena.platinmarket.com sahibin kendi mağazasıdır: Kadıoğlu ürünlerinin oradaki
    // fotoğrafları eşitlemede /img/ altına indirilir (isLocalSource), diğer ürünlerinkiler burada küçültülür.
    return hostAllowed(u.hostname);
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
