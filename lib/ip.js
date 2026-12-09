// IP adresi çözümleme ve izin listesi (tek adres ya da CIDR). Yalnızca saf JavaScript: middleware içinde de çalışır.

function parseV4(text) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(text);
  if (!m) return null;
  let n = 0n;
  for (let i = 1; i <= 4; i++) {
    const part = Number(m[i]);
    if (part > 255) return null;
    n = (n << 8n) | BigInt(part);
  }
  return n;
}

function parseV6(text) {
  let s = text;
  const v4 = /(\d{1,3}(?:\.\d{1,3}){3})$/.exec(s);
  if (v4) {
    const n = parseV4(v4[1]);
    if (n === null) return null;
    s = s.slice(0, -v4[1].length) + (n >> 16n).toString(16) + ':' + (n & 0xffffn).toString(16);
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - head.length - tail.length;
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) return null;
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill('0'), ...tail];
  let n = 0n;
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/i.test(g)) return null;
    n = (n << 16n) | BigInt(parseInt(g, 16));
  }
  return n;
}

/** { family: 4|6, value: BigInt } ya da null. IPv4 eşlemeli IPv6 (::ffff:1.2.3.4) IPv4 sayılır. */
export function parseIp(input) {
  let text = String(input || '').trim().replace(/^\[|\]$/g, '');
  const zone = text.indexOf('%');
  if (zone > -1) text = text.slice(0, zone);
  const v4 = parseV4(text);
  if (v4 !== null) return { family: 4, value: v4 };
  if (!text.includes(':')) return null;
  const v6 = parseV6(text);
  if (v6 === null) return null;
  if (v6 >> 32n === 0xffffn) return { family: 4, value: v6 & 0xffffffffn };
  return { family: 6, value: v6 };
}

/** "203.0.113.5" ya da "203.0.113.0/24" biçimini doğrular; geçerliyse normalleştirilmiş kuralı döner. */
export function parseRule(rule) {
  const [addr, prefixText, extra] = String(rule || '').trim().split('/');
  if (extra !== undefined) return null;
  const ip = parseIp(addr);
  if (!ip) return null;
  const max = ip.family === 4 ? 32 : 128;
  const prefix = prefixText === undefined ? max : Number(prefixText);
  if (!/^\d+$/.test(prefixText ?? String(max)) || prefix < 0 || prefix > max) return null;
  return { family: ip.family, value: ip.value, prefix, max };
}

export function ipMatches(ipText, ruleText) {
  const ip = parseIp(ipText);
  const rule = parseRule(ruleText);
  if (!ip || !rule || ip.family !== rule.family) return false;
  const shift = BigInt(rule.max - rule.prefix);
  return ip.value >> shift === rule.value >> shift;
}

export function inAllowlist(ipText, rules) {
  return rules.some((rule) => ipMatches(ipText, rule));
}

export const parseList = (text) => String(text || '').split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);

/**
 * İstemci IP'si. Uygulama doğrudan internete açık değildir; önünde güvenilir vekil(ler) vardır
 * (Easypanel'de Traefik). X-Forwarded-For başlığının sağdan `hops`'uncu değeri güvenilir vekilin
 * yazdığı adrestir; soldaki değerleri istemci kendisi uydurabilir, o yüzden kullanılmaz.
 */
export function clientIp(headers, hops = Number(process.env.TRUSTED_PROXY_HOPS || 1)) {
  if (!hops || hops < 1) return null;
  const chain = String(headers.get('x-forwarded-for') || '').split(',').map((s) => s.trim()).filter(Boolean);
  let candidate = chain[chain.length - hops];
  if (!candidate) return null;
  // "1.2.3.4:5678" ve "[2001:db8::1]:5678" biçimlerindeki port atılır.
  candidate = candidate.replace(/^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/, '$1').replace(/^\[([^\]]+)\](?::\d+)?$/, '$1');
  return parseIp(candidate) ? candidate.toLowerCase() : null;
}
