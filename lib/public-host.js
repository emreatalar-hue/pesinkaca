// Dış fotoğraf indirmelerinde SSRF önlemi: alan adı yalnız genel (iç ağ / döngü / bağlantı-yerel olmayan) IP adreslerine
// çözülüyorsa indirilir. Yalnız sunucuda kullanılır (node:dns). Sonuç kısa süre önbellekte tutulur.
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

// Genel internete ait olmayan aralıklar (RFC 6890 özel amaçlı adresler).
const blocked = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) blocked.addSubnet(net, prefix, 'ipv4');
for (const [net, prefix] of [
  ['::', 128], ['::1', 128], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64], ['2001::', 32],
  ['2001:2::', 48], ['2001:10::', 28], ['2001:20::', 28], ['2001:db8::', 32], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
]) blocked.addSubnet(net, prefix, 'ipv6');

/** IP adresi genel internete mi ait (özel / döngü / bağlantı-yerel / 6to4 / Teredo / ayrılmış değil)? */
export function isPublicAddress(ip) {
  const s = String(ip || '').toLowerCase();
  const kind = isIP(s);
  if (kind === 4) return !blocked.check(s, 'ipv4');
  if (kind !== 6) return false;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (mapped || /^::(?:ffff:)?[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(s) || /^::\d/.test(s)) return false; // IPv4 eşlemeli / uyumlu IPv6 kabul edilmez
  // (BlockList'e ::ffff:0:0/96 eklenmez: IPv4 sorgularını da eşlediği için tüm IPv4 adreslerini engellerdi.)
  return !blocked.check(s, 'ipv6');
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
