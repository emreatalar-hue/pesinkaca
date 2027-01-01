// Arama motoru ve yapay zekâ tarayıcılarının ziyaret sayısı: gün × tarayıcı × sayfa türü. Saf modül (veritabanına dokunmaz).
// proxy.js her istekte yalnız bellekteki sayacı artırır; instrumentation.js dakikada bir toplu yazar (lib/crawler-store.js).
// Kayıtta yalnız gün, tarayıcı adı, sayfa türü ve sayı vardır: IP, adres, tarayıcı kimliği metni ya da başka veri tutulmaz.
// Tarayıcı yalnız user-agent bilgisinden tanınır (IP doğrulaması yok): kendini tarayıcı gibi tanıtan başka yazılımlar da sayılır.

export const CRAWLERS = Object.freeze(['Googlebot', 'Bingbot', 'OAI-SearchBot', 'ChatGPT-User', 'GPTBot', 'PerplexityBot', 'ClaudeBot', 'Applebot', 'YandexBot']);
export const PAGE_KINDS = Object.freeze([['urun', 'Ürün'], ['kategori', 'Kategori'], ['rehber', 'Rehber'], ['diger', 'Diğer']]);
export const CRAWLER_KEEP_DAYS = 90;

const BY_KEY = new Map(CRAWLERS.map((n) => [n.toLowerCase(), n]));
// Başka tarayıcıların "like Googlebot" gibi benzetmeleri sayılmasın diye ad, sürüm ("/2.1") ile birlikte aranır.
const UA_RE = new RegExp(`\\b(${CRAWLERS.join('|')})/`, 'i');

/** user-agent → tarayıcı adı; listede yoksa ''. */
export function crawlerName(ua) {
  const m = UA_RE.exec(String(ua || '').slice(0, 400));
  return m ? BY_KEY.get(m[1].toLowerCase()) : '';
}

/** Adres → sayfa türü; sayfa olmayan istekler (görsel, betik, API, yönetim) için ''. robots.txt, site haritası ve besleme "diğer"dir. */
export function pageKind(pathname) {
  const p = String(pathname || '/');
  if (/^\/(?:_next|img|api|admin)(?:\/|$)/.test(p)) return '';
  if (/^\/urun\/[^/]/.test(p)) return 'urun';
  if (/^\/kategori\/[^/]/.test(p)) return 'kategori';
  if (/^\/rehber(?:\/|$)/.test(p)) return 'rehber';
  return /\.(?!txt$|xml$)[a-z0-9]{2,5}$/i.test(p) ? '' : 'diger';
}

const istanbulDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' });
export const crawlDay = (at = new Date()) => istanbulDay.format(at);

// proxy.js ile sunucunun geri kalanı ayrı paketlerdir; sayaç aynı süreçteki ortak nesnede durur. Anahtar sayısı sınırlıdır
// (gün × 9 tarayıcı × 4 tür), bellek büyümez.
const counts = () => (globalThis.__pkCrawls ??= new Map());

/** İsteği sayar. Tarayıcı değilse ya da sayfa değilse hiçbir şey yapmaz; asla hata vermez. */
export function countCrawl(ua, pathname, method = 'GET', at = new Date()) {
  try {
    if (method !== 'GET') return;
    const bot = crawlerName(ua);
    const kind = bot && pageKind(pathname);
    if (!kind) return;
    const key = `${crawlDay(at)}|${bot}|${kind}`;
    const map = counts();
    map.set(key, (map.get(key) || 0) + 1);
  } catch {
    /* sayım isteği etkilemez */
  }
}

/** Birikmiş sayıları alır ve sayacı boşaltır: [{ day, bot, kind, hits }]. */
export function takeCrawls() {
  const map = counts();
  const rows = [...map].map(([key, hits]) => {
    const [day, bot, kind] = key.split('|');
    return { day, bot, kind, hits };
  });
  map.clear();
  return rows;
}

/** Yazılamayan sayıları sayaca geri koyar (sonraki turda yeniden denenir); saklama süresinden eski günler atılır. */
export function returnCrawls(rows, at = new Date()) {
  const oldest = crawlDay(new Date(at.getTime() - CRAWLER_KEEP_DAYS * 86_400_000));
  const map = counts();
  for (const r of rows) {
    if (r.day < oldest) continue;
    const key = `${r.day}|${r.bot}|${r.kind}`;
    map.set(key, (map.get(key) || 0) + r.hits);
  }
}
