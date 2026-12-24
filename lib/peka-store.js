// PEKA veritabanı işlemleri: konuşmalar, şifreli mesajlar, destek talepleri, günlük harcama, saklama süresi temizliği.
// Mesaj metinleri ve destek talebindeki kişisel veriler şifrelidir (lib/crypto.js, DATA_KEYS); şifre bağlamı konuşma kimliğine bağlıdır
// (şifreli metin başka bir konuşmaya kopyalanırsa çözülmez). Tarayıcıdaki konuşma belirtecinin yalnız SHA-256 özeti saklanır.
import { randomBytes } from 'node:crypto';
import { query, one, many } from './db.js';
import { encrypt, decrypt, encryptJson, decryptJson, randomToken, sha256 } from './crypto.js';
import { makeRef } from './peka-text.js';
import { istanbulDate, retentionDays, LIMITS } from './peka-config.js';

export const MSG_CTX = (convId) => `peka_messages.text:${convId}`;
export const FIRST_CTX = (convId) => `peka_conversations.first:${convId}`;
export const SUPPORT_CTX = 'peka_support.data';

const openText = (enc, ctx) => {
  try {
    return decrypt(enc, ctx);
  } catch {
    return '(çözülemedi)';
  }
};

/** Belirteçle konuşmayı bulur (yoksa null). */
export const findConversation = (token) => (token ? one('SELECT * FROM peka_conversations WHERE token_hash = $1', [sha256(token)]) : Promise.resolve(null));

/** Yeni konuşma: { conv, token } (belirteç yalnız bu yanıtta verilir). */
export async function createConversation(path = '') {
  for (let i = 0; i < 5; i++) {
    const token = randomToken(32);
    const ref = makeRef(randomBytes);
    const conv = await one(
      'INSERT INTO peka_conversations (token_hash, ref, page_path) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING *',
      [sha256(token), ref, path ? String(path).slice(0, 200) : null]
    );
    if (conv) return { conv, token };
  }
  throw new Error('Konuşma oluşturulamadı.');
}

/** Konuşmanın mesajları (eskiden yeniye), çözülmüş. limit: son N mesaj. */
export async function messagesOf(conv, limit = 200) {
  const rows = await many(
    'SELECT * FROM (SELECT id, role, text_enc, meta, created_at FROM peka_messages WHERE conversation_id = $1 ORDER BY id DESC LIMIT $2) t ORDER BY id',
    [conv.id, limit]
  );
  return rows.map((r) => ({ id: Number(r.id), role: r.role, text: openText(r.text_enc, MSG_CTX(conv.id)), meta: r.meta || {}, at: r.created_at }));
}

/** Mesaj ekler; konuşmanın sayaçlarını günceller. */
export async function addMessage(conv, role, text, { meta = {}, cost = null } = {}) {
  const usd = cost?.usd || 0;
  await query('INSERT INTO peka_messages (conversation_id, role, text_enc, meta, cost_usd) VALUES ($1, $2, $3, $4, $5)', [conv.id, role, encrypt(text, MSG_CTX(conv.id)), JSON.stringify(meta), usd]);
  const first = role === 'user' && !conv.first_enc ? encrypt(String(text).slice(0, 300), FIRST_CTX(conv.id)) : null;
  const r = await one(
    `UPDATE peka_conversations SET last_at = now(), message_count = message_count + 1, user_turns = user_turns + $2, cost_usd = cost_usd + $3,
            searches = searches + $4, fetches = fetches + $5, first_enc = coalesce(first_enc, $6)
      WHERE id = $1 RETURNING *`,
    [conv.id, role === 'user' ? 1 : 0, usd, cost?.searches || 0, cost?.fetches || 0, first]
  );
  if (r) Object.assign(conv, r);
  return conv;
}

export const markHandoff = (conv) => query('UPDATE peka_conversations SET handoff_at = coalesce(handoff_at, now()) WHERE id = $1', [conv.id]);
export const markBudgetHit = async (conv) => {
  await query('UPDATE peka_conversations SET budget_hit_at = now() WHERE id = $1', [conv.id]);
  await query('INSERT INTO peka_spend (day, budget_hits) VALUES ($1, 1) ON CONFLICT (day) DO UPDATE SET budget_hits = peka_spend.budget_hits + 1', [istanbulDate()]);
};

// ---------------------------------------------------------------- Harcama

/** Bir API çağrısının maliyetini bugünün kaydına ekler (İstanbul günü). */
export function addSpend(c, day = istanbulDate()) {
  return query(
    `INSERT INTO peka_spend (day, cost_usd, calls, input_tokens, output_tokens, cache_write, cache_read, searches, fetches)
     VALUES ($1, $2, 1, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (day) DO UPDATE SET cost_usd = peka_spend.cost_usd + EXCLUDED.cost_usd, calls = peka_spend.calls + 1,
       input_tokens = peka_spend.input_tokens + EXCLUDED.input_tokens, output_tokens = peka_spend.output_tokens + EXCLUDED.output_tokens,
       cache_write = peka_spend.cache_write + EXCLUDED.cache_write, cache_read = peka_spend.cache_read + EXCLUDED.cache_read,
       searches = peka_spend.searches + EXCLUDED.searches, fetches = peka_spend.fetches + EXCLUDED.fetches`,
    [day, c.usd || 0, c.input || 0, c.output || 0, c.cacheWrite || 0, c.cacheRead || 0, c.searches || 0, c.fetches || 0]
  );
}

export const spendOn = async (day = istanbulDate()) => Number((await one('SELECT cost_usd FROM peka_spend WHERE day = $1', [day]))?.cost_usd || 0);

/** Bugün ve bu ay (İstanbul) harcama. */
export async function spendSummary(now = new Date()) {
  const today = istanbulDate(now);
  const month = `${today.slice(0, 7)}-01`;
  const t = await one('SELECT * FROM peka_spend WHERE day = $1', [today]);
  const m = await one('SELECT coalesce(sum(cost_usd), 0) AS usd, coalesce(sum(calls), 0)::int AS calls, coalesce(sum(searches), 0)::int AS searches, coalesce(sum(budget_hits), 0)::int AS hits FROM peka_spend WHERE day >= $1 AND day <= $2', [month, today]);
  return {
    today: { usd: Number(t?.cost_usd || 0), calls: t?.calls || 0, searches: t?.searches || 0, budgetHits: t?.budget_hits || 0 },
    month: { usd: Number(m.usd), calls: m.calls, searches: m.searches, budgetHits: m.hits },
  };
}

// ---------------------------------------------------------------- Destek talebi

export async function createSupport(conv, v) {
  const data = { name: v.name, phone: v.phone || '', email: v.email || '', note: v.note || '' };
  const r = await one(
    'INSERT INTO peka_support (conversation_id, conv_ref, data_enc, consent_at) VALUES ($1, $2, $3, now()) RETURNING id, created_at',
    [conv.id, conv.ref, encryptJson(data, SUPPORT_CTX)]
  );
  await query('UPDATE peka_conversations SET support_at = coalesce(support_at, now()) WHERE id = $1', [conv.id]);
  return { id: Number(r.id), createdAt: r.created_at };
}

const openSupport = (enc) => {
  try {
    return decryptJson(enc, SUPPORT_CTX);
  } catch {
    return { name: '(bilgi çözülemedi)' };
  }
};

export async function adminSupport({ status = '' } = {}) {
  const rows = await many(
    `SELECT s.*, c.id AS cid FROM peka_support s LEFT JOIN peka_conversations c ON c.id = s.conversation_id
      WHERE ($1 = '' OR s.status = $1) ORDER BY (s.status = 'yeni') DESC, s.created_at DESC LIMIT 200`,
    [status]
  );
  return rows.map((r) => ({ id: Number(r.id), conversationId: r.cid ? Number(r.cid) : null, ref: r.conv_ref, status: r.status, createdAt: r.created_at, statusAt: r.status_at, consentAt: r.consent_at, notifiedAt: r.notified_at, data: openSupport(r.data_enc) }));
}

export const setSupportStatus = (id, status) => one('UPDATE peka_support SET status = $2, status_at = now() WHERE id = $1 RETURNING id, status', [id, status]);

export async function supportCounts() {
  const rows = await many('SELECT status, count(*)::int AS n FROM peka_support GROUP BY status');
  return Object.fromEntries([['yeni', 0], ['arandi', 0], ['kapandi', 0], ...rows.map((r) => [r.status, r.n])]);
}

// ---------------------------------------------------------------- Yönetim: konuşmalar

export const ADMIN_PAGE = 50;

/** Konuşma listesi. filtre: '' | 'destek' | 'temsilci' | 'butce'. ara: görüşme no (P-XXXXXX). */
export async function adminConversations({ page = 1, filter = '', ref = '' } = {}) {
  const where = [];
  const params = [];
  if (filter === 'destek') where.push('support_at IS NOT NULL');
  if (filter === 'temsilci') where.push('handoff_at IS NOT NULL');
  if (filter === 'butce') where.push('budget_hit_at IS NOT NULL');
  if (ref) {
    params.push(ref);
    where.push(`ref = $${params.length}`);
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = (await one(`SELECT count(*)::int AS n FROM peka_conversations ${w}`, params)).n;
  const pages = Math.max(1, Math.ceil(total / ADMIN_PAGE));
  const p = Math.min(Math.max(1, page), pages);
  const rows = await many(`SELECT * FROM peka_conversations ${w} ORDER BY last_at DESC LIMIT ${ADMIN_PAGE} OFFSET ${(p - 1) * ADMIN_PAGE}`, params);
  return {
    total,
    page: p,
    pages,
    rows: rows.map((r) => ({
      id: Number(r.id),
      ref: r.ref,
      createdAt: r.created_at,
      lastAt: r.last_at,
      messages: r.message_count,
      turns: r.user_turns,
      first: r.first_enc ? openText(r.first_enc, FIRST_CTX(r.id)) : '',
      support: Boolean(r.support_at),
      handoff: Boolean(r.handoff_at),
      budget: Boolean(r.budget_hit_at),
      cost: Number(r.cost_usd),
      searches: r.searches,
      path: r.page_path || '',
    })),
  };
}

/** Tek konuşma (yönetici): mesajlar çözülür. */
export async function adminConversation(id) {
  const conv = await one('SELECT * FROM peka_conversations WHERE id = $1', [id]);
  if (!conv) return null;
  const messages = await messagesOf(conv, 1000);
  const support = (await adminSupport()).filter((s) => s.conversationId === Number(conv.id));
  return { conv: { id: Number(conv.id), ref: conv.ref, createdAt: conv.created_at, lastAt: conv.last_at, cost: Number(conv.cost_usd), searches: conv.searches, fetches: conv.fetches, handoffAt: conv.handoff_at, supportAt: conv.support_at, budgetAt: conv.budget_hit_at, path: conv.page_path || '' }, messages, support };
}

// ---------------------------------------------------------------- Saklama süresi

/** Son mesajı saklama süresinden eski konuşmalar (mesajlarıyla) ve kapanışı süreden eski destek talepleri silinir. */
export async function purgeOld(days = retentionDays()) {
  const c = await query('DELETE FROM peka_conversations WHERE last_at < now() - make_interval(days => $1)', [days]);
  const s = await query("DELETE FROM peka_support WHERE status = 'kapandi' AND coalesce(status_at, created_at) < now() - make_interval(days => $1)", [days]);
  return { conversations: c.rowCount, support: s.rowCount };
}

// ---------------------------------------------------------------- Günlük özet (kişisel veri ve yazışma metni yok)

/** day (YYYY-MM-DD, İstanbul günü) için sayılar. */
export async function daySummary(day) {
  const range = [`${day} 00:00:00 Europe/Istanbul`, `${day} 23:59:59.999999 Europe/Istanbul`];
  const c = await one(
    `SELECT count(*)::int AS n, coalesce(sum(message_count), 0)::int AS msgs,
            count(*) FILTER (WHERE handoff_at IS NOT NULL)::int AS handoffs,
            count(*) FILTER (WHERE budget_hit_at IS NOT NULL)::int AS budget
       FROM peka_conversations WHERE created_at >= $1::timestamptz AND created_at <= $2::timestamptz`,
    range
  );
  const active = (await one('SELECT count(DISTINCT conversation_id)::int AS n FROM peka_messages WHERE created_at >= $1::timestamptz AND created_at <= $2::timestamptz', range)).n;
  const s = (await one('SELECT count(*)::int AS n FROM peka_support WHERE created_at >= $1::timestamptz AND created_at <= $2::timestamptz', range)).n;
  const open = (await one("SELECT count(*)::int AS n FROM peka_support WHERE status = 'yeni'")).n;
  const sp = await one('SELECT * FROM peka_spend WHERE day = $1', [day]);
  return { day, conversations: c.n, active, messages: c.msgs, handoffs: c.handoffs, budgetConversations: c.budget, support: s, openSupport: open, cost: Number(sp?.cost_usd || 0), calls: sp?.calls || 0, searches: sp?.searches || 0, budgetHits: sp?.budget_hits || 0 };
}

export { LIMITS };

/**
 * Yönetici: yazışmayı siler (KVKK silme talebi). Konuşma, mesajları (ON DELETE CASCADE) ve bağlı destek talepleri birlikte silinir.
 * Dönüş: { ref, support } ya da null (bulunamadı).
 */
export async function deleteConversation(id) {
  const conv = await one('SELECT id, ref FROM peka_conversations WHERE id = $1', [id]);
  if (!conv) return null;
  const s = await query('DELETE FROM peka_support WHERE conversation_id = $1', [conv.id]);
  await query('DELETE FROM peka_conversations WHERE id = $1', [conv.id]);
  return { ref: conv.ref, support: s.rowCount };
}

/** Katalogdaki marka adları (gizlemede ad sayılmasın; lib/peka-text.js setNeverNames). */
export const catalogBrands = async () => (await many("SELECT DISTINCT brand FROM products WHERE brand IS NOT NULL AND brand <> '' AND source <> 'replaced' LIMIT 5000")).map((r) => r.brand);
