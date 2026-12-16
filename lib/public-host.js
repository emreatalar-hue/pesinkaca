// Dış fotoğraf indirmelerinde SSRF önlemi: alan adı yalnız genel (iç ağ / döngü / bağlantı-yerel olmayan) IP adreslerine
// çözülüyorsa indirilir. Yalnız sunucuda kullanılır (node:dns). Sonuç kısa süre önbellekte tutulur.
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

function v4Private(ip) {
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = p;
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 || // yerel ağ, döngü, çok noktaya yayın / ayrılmış
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    (a === 169 && b === 254) || // bağlantı-yerel (bulut üst veri adresi dahil)
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && p[2] === 0) ||
    (a === 198 && (b === 18 || b === 19))
  );
}

/** IP adresi genel internete mi ait (özel / döngü / bağlantı-yerel / ayrılmış değil)? */
export function isPublicAddress(ip) {
  const s = String(ip || '').toLowerCase();
  const kind = isIP(s);
  if (kind === 4) return !v4Private(s);
  if (kind !== 6) return false;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (mapped) return !v4Private(mapped[1]);
  if (s === '::' || s === '::1') return false;
  const first = parseInt(s.split(':')[0] || '0', 16);
  if ((first & 0xfe00) === 0xfc00) return false; // fc00::/7 benzersiz yerel
  if ((first & 0xffc0) === 0xfe80) return false; // fe80::/10 bağlantı-yerel
  if ((first & 0xff00) === 0xff00) return false; // çok noktaya yayın
  if (s.startsWith('64:ff9b:') || s.startsWith('2001:db8:') || s.startsWith('::')) return false;
  return true;
}

const cache = new Map(); // host -> { ok, until }
const TTL_MS = 10 * 60 * 1000;

/** Alan adının tüm adresleri genel mi? lookupImpl: testler için. Çözülemezse false. */
export async function resolvesPublic(host, { lookupImpl = lookup } = {}) {
  const h = String(host || '').toLowerCase();
  if (!h || isIP(h)) return false;
  const c = cache.get(h);
  if (c && c.until > Date.now()) return c.ok;
  let ok = false;
  try {
    const list = await lookupImpl(h, { all: true, verbatim: true });
    ok = Array.isArray(list) && list.length > 0 && list.every((x) => isPublicAddress(x.address));
  } catch {
    ok = false;
  }
  if (cache.size > 2000) cache.clear();
  cache.set(h, { ok, until: Date.now() + TTL_MS });
  return ok;
}
