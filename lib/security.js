// Oturumlar, hız sınırı, denetim kaydı ve istek doğrulama yardımcıları.
import { query, one } from './db.js';
import { randomToken, sha256 } from './crypto.js';

const PROD = process.env.NODE_ENV === 'production';

// Üretimde "__Host-" öneki: çerez yalnızca HTTPS'te, yalnızca bu alan adında ve "/" yolunda geçerlidir.
export const COOKIES = {
  customer: PROD ? '__Host-pk_s' : 'pk_s',
  admin: PROD ? '__Host-pk_a' : 'pk_a',
};

const TTL = {
  customer: { full: 30 * 24 * 3600, pending: 600, idle: 30 * 24 * 3600 },
  admin: { full: 12 * 3600, pending: 600, idle: 30 * 60 }, // yönetici: 12 saat, 30 dk hareketsizlikte kapanır
};

export function cookieOptions(kind, maxAge) {
  return { httpOnly: true, secure: PROD, sameSite: kind === 'admin' ? 'strict' : 'lax', path: '/', maxAge };
}

export async function createSession(kind, subjectId, { mfaPassed, ip, userAgent }) {
  const token = randomToken(32);
  const ttl = mfaPassed ? TTL[kind].full : TTL[kind].pending;
  await query(
    `INSERT INTO sessions (token_hash, kind, subject_id, mfa_passed, ip, user_agent, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, now() + make_interval(secs => $7))`,
    [sha256(token), kind, subjectId, mfaPassed, ip, String(userAgent || '').slice(0, 300), ttl]
  );
  return { token, maxAge: ttl };
}

/** Geçerli oturumu döner; süresi ya da hareketsizlik süresi dolmuşsa siler ve null döner. */
export async function readSession(kind, token) {
  if (!token || token.length > 200) return null;
  const row = await one(
    `SELECT id, subject_id, mfa_passed, ip, last_seen, expires_at,
            (expires_at < now() OR last_seen < now() - make_interval(secs => $3)) AS expired
       FROM sessions WHERE token_hash = $1 AND kind = $2`,
    [sha256(token), kind, TTL[kind].idle]
  );
  if (!row) return null;
  if (row.expired) {
    await query('DELETE FROM sessions WHERE id = $1', [row.id]);
    return null;
  }
  if (Date.now() - new Date(row.last_seen).getTime() > 60_000) {
    await query('UPDATE sessions SET last_seen = now() WHERE id = $1', [row.id]);
  }
  return row;
}

export const destroySession = (kind, token) => (token ? query('DELETE FROM sessions WHERE token_hash = $1 AND kind = $2', [sha256(token), kind]) : null);
export const destroyAllSessions = (kind, subjectId) => query('DELETE FROM sessions WHERE kind = $1 AND subject_id = $2', [kind, subjectId]);

/** Sabit pencereli hız sınırı. Sınır aşılmışsa false döner. */
export async function rateLimit(key, limit, windowSeconds) {
  const row = await one(
    `INSERT INTO rate_limits (key, window_start, count)
     VALUES ($1, to_timestamp(floor(extract(epoch FROM now()) / $2) * $2), 1)
     ON CONFLICT (key, window_start) DO UPDATE SET count = rate_limits.count + 1
     RETURNING count`,
    [key, windowSeconds]
  );
  if (Math.random() < 0.01) query("DELETE FROM rate_limits WHERE window_start < now() - interval '1 day'").catch(() => {});
  return row.count <= limit;
}

export function audit(action, { kind = null, id = null, ip = null, meta = {} } = {}) {
  return query('INSERT INTO audit_log (actor_kind, actor_id, action, ip, meta) VALUES ($1, $2, $3, $4, $5)', [kind, id, action, ip, JSON.stringify(meta)]).catch(() => {});
}

/**
 * CSRF önlemi: durum değiştiren isteklerde Origin başlığı sitenin kendi adresi olmalıdır.
 * (Çerezler ayrıca SameSite ile korunur; bu ikinci katmandır.)
 */
export function sameOrigin(request) {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  const allowed = new Set([process.env.APP_URL, `https://${request.headers.get('host')}`, !PROD ? `http://${request.headers.get('host')}` : null].filter(Boolean).map((u) => u.replace(/\/$/, '')));
  return allowed.has(origin.replace(/\/$/, ''));
}

/** Gövde okunurken boyut sınırı uygulanır; büyük gövde belleğe alınmadan kesilir. */
export async function readJson(request, maxBytes = 20_000) {
  if (Number(request.headers.get('content-length') || 0) > maxBytes) throw new Error('İstek çok büyük.');
  const reader = request.body?.getReader();
  const chunks = [];
  let size = 0;
  if (reader) {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maxBytes) {
        await reader.cancel();
        throw new Error('İstek çok büyük.');
      }
      chunks.push(value);
    }
  }
  const data = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Geçersiz istek.');
  return data;
}
