// Kaynak sitelerin fotoğraflarını kendi sunucumuzdan sunar (hotlink yok).
// kadmec.com izni: fotoğraflar yalnızca bu sunucudan, XML'deki adreslerden indirilir ve bizde saklanır.
// Fotoğraf veritabanında (image_cache) tutulur; site /img/<kimlik> adresinden uzun süreli önbellekle sunar.
// İndirme eşitleme sırasında sırayla ve aralıklı yapılır (karşı sunucu zorlanmasın); henüz inmemiş bir fotoğraf
// ilk istendiğinde tek seferlik indirilir.
import { createHash } from 'node:crypto';
import { query, one, many } from './db.js';

/** Yerel olarak saklanacak kaynak alan adları. */
const HOSTS = /^(?:www\.)?kadmec\.com$/i;
const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };

export const isLocalSource = (url) => {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && HOSTS.test(u.hostname) && u.pathname.startsWith('/wp-content/uploads/');
  } catch {
    return false;
  }
};

/** Kaynak adresin yerel kimliği: adresin özetinden 24 hane + uzantı. */
export function imageId(url) {
  const ext = (String(url).toLowerCase().match(/\.(jpe?g|png|webp|gif)(?:\?|$)/)?.[1] || 'jpg').replace('jpeg', 'jpg');
  return `${createHash('sha256').update(String(url)).digest('hex').slice(0, 24)}.${ext}`;
}

/** Kaynak adresini sitede kullanılacak yerel adrese çevirir (izinli kaynak değilse adres olduğu gibi kalır). */
export const localUrl = (url) => (isLocalSource(url) ? `/img/${imageId(url)}` : url);

/** Yerel adreslerin kaynaklarını kaydeder; indirme warmImages ya da ilk istekte yapılır. */
export async function registerImages(urls) {
  const list = [...new Set(urls.filter(isLocalSource))];
  for (let i = 0; i < list.length; i += 200) {
    const part = list.slice(i, i + 200);
    await query(
      `INSERT INTO image_cache (id, url) SELECT * FROM unnest($1::text[], $2::text[]) ON CONFLICT (id) DO NOTHING`,
      [part.map(imageId), part]
    );
  }
  return list.length;
}

async function download(url) {
  const res = await fetch(url, {
    headers: { 'user-agent': 'pesinkaca-sync/1.0 (+https://pesinkaca.com)', accept: 'image/*' },
    signal: AbortSignal.timeout(30_000),
    redirect: 'follow',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!TYPES[type]) throw new Error(`beklenmeyen tür (${type || 'yok'})`);
  if (Number(res.headers.get('content-length')) > MAX_BYTES) throw new Error('dosya çok büyük');
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length || buf.length > MAX_BYTES) throw new Error('dosya boş ya da çok büyük');
  return { type, buf };
}

/** Bir kaydı indirip saklar. Başarısızlık sayılır; 3 başarısızlıktan sonra o adres bir daha denenmez. */
async function fetchOne(row) {
  try {
    const { type, buf } = await download(row.url);
    await query('UPDATE image_cache SET content_type=$2, bytes=$3, size=$4, fetched_at=now(), fail=0 WHERE id=$1', [row.id, type, buf, buf.length]);
    return { type, buf };
  } catch (err) {
    await query('UPDATE image_cache SET fail=fail+1, last_error=$2 WHERE id=$1', [row.id, String(err.message).slice(0, 200)]);
    return null;
  }
}

/** Henüz inmemiş fotoğrafları sırayla, aralıklı indirir. */
export async function warmImages({ limit = 500, delayMs = 400, log = () => {} } = {}) {
  const rows = await many('SELECT id, url FROM image_cache WHERE bytes IS NULL AND fail < 3 ORDER BY created_at LIMIT $1', [limit]);
  let ok = 0;
  for (const row of rows) {
    if (await fetchOne(row)) ok++;
    await new Promise((r) => setTimeout(r, delayMs));
  }
  if (rows.length) log(`fotoğraflar: ${ok}/${rows.length} fotoğraf indirildi ve yerel olarak saklandı.`);
  return ok;
}

// İlk istekte indirme: aynı anda en fazla 2 indirme, aynı fotoğraf için tek indirme.
let active = 0;
const waiting = [];
const inflight = new Map();
const slot = () => (active < 2 ? (active++, Promise.resolve()) : new Promise((r) => waiting.push(r)));
const release = () => (waiting.length ? waiting.shift()() : active--);

/** Sitedeki /img/<kimlik> isteği için fotoğrafı döndürür: { type, buf } ya da null. */
export async function getImage(id) {
  if (!/^[a-f0-9]{24}\.(jpg|png|webp|gif)$/.test(id)) return null;
  const row = await one('SELECT id, url, content_type, bytes, fail FROM image_cache WHERE id=$1', [id]);
  if (!row) return null;
  if (row.bytes) return { type: row.content_type, buf: row.bytes };
  if (row.fail >= 3 || !isLocalSource(row.url)) return null;
  if (!inflight.has(id)) {
    inflight.set(
      id,
      slot()
        .then(() => fetchOne(row))
        .finally(() => {
          release();
          inflight.delete(id);
        })
    );
  }
  return inflight.get(id);
}
