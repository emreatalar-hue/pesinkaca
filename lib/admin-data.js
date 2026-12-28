// Yönetim paneli sorguları (yalnız sunucuda; sayfalar requireAdminPage ile korunur).
import { many, one, query } from './db.js';
import { decrypt, blindIndex } from './crypto.js';
import { normalizeEmail } from './accounts.js';
import { NOT_SOLD_STATUSES, sqlList } from './order-status.js';

export const PAGE_SIZE = 50;

/** ILIKE araması için % _ \ kaçışlanır. */
export const likeText = (s) => `%${String(s).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export const pageOf = (v) => {
  const n = Number.parseInt(String(v ?? '1'), 10);
  return Number.isSafeInteger(n) && n > 0 && n < 100000 ? n : 1;
};

export const PRODUCT_FILTERS = {
  stok: { stokta: 'p.in_stock', tukendi: 'NOT p.in_stock' },
  durum: {
    gizli: 'p.admin_hidden',
    bekleyen: 'NOT p.admin_hidden AND coalesce(p.hold_pending, p.pending)',
    yayinda: 'NOT p.pending',
    elle: '(p.admin_price IS NOT NULL OR p.admin_stock IS NOT NULL OR p.admin_hidden)',
  },
};

/** Ürün listesi: arama (ad/kod), kaynak, kategori, stok ve durum süzgeçleri; 50'lik sayfa. */
export async function adminProducts({ q, source, group, stok, durum, page = 1 }) {
  const where = [];
  const params = [];
  const add = (sql, v) => {
    params.push(v);
    where.push(sql.replace('?', `$${params.length}`));
  };
  const text = String(q || '').trim().slice(0, 80);
  if (text) {
    params.push(likeText(text));
    // Eski kodla (kodu Saçar koduna çevrilen ürün, sku_aliases) de bulunur.
    where.push(`(p.name ILIKE $${params.length} OR p.sku ILIKE $${params.length} OR p.id IN (SELECT product_id FROM sku_aliases WHERE old_sku ILIKE $${params.length}))`);
  }
  if (source) add('p.source = ?', String(source).slice(0, 30));
  // Yerine Saçar ürünü eklenip kaldırılan eski ürünler (source 'replaced') listede ve sayılarda görünmez (yalnız açıkça istenirse).
  if (source !== 'replaced') where.push("p.source <> 'replaced'");
  if (group) add('p.group_slug = ?', String(group).slice(0, 80));
  if (PRODUCT_FILTERS.stok[stok]) where.push(PRODUCT_FILTERS.stok[stok]);
  if (PRODUCT_FILTERS.durum[durum]) where.push(PRODUCT_FILTERS.durum[durum]);
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = (await one(`SELECT count(*)::int AS n FROM products p ${w}`, params)).n;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const p = Math.min(pageOf(page), pages);
  const rows = await many(
    `SELECT p.id, p.sku, p.slug, p.source, p.name, p.brand, p.group_slug, c.name AS group_name, p.thumb, p.price, p.in_stock, p.pending,
            p.admin_price, p.admin_stock, p.admin_hidden, p.admin_changed_at, coalesce(p.source_price, p.price) AS source_price,
            coalesce(p.source_in_stock, p.in_stock) AS source_in_stock, coalesce(p.hold_pending, p.pending) AS hold_pending, p.rewritten, p.synced_at
       FROM products p LEFT JOIN categories c ON c.slug = p.group_slug ${w}
      ORDER BY p.admin_changed_at DESC NULLS LAST, p.name
      LIMIT ${PAGE_SIZE} OFFSET ${(p - 1) * PAGE_SIZE}`,
    params
  );
  return { rows, total, page: p, pages };
}

// Yerine Saçar ürünü eklenip kaldırılan eski ürünler (source 'replaced') kaynak listesinde ve sayılarda yer almaz.
export const productSources = async () => (await many("SELECT source, count(*)::int AS n FROM products WHERE source <> 'replaced' GROUP BY source ORDER BY source"));

/** Kategoriler: ürün, stokta ve sitede görünen ürün sayıları. */
export const categoryCounts = () =>
  many(`SELECT c.slug, c.name, count(p.id)::int AS total, count(p.id) FILTER (WHERE p.in_stock AND NOT p.pending AND p.price > 0)::int AS live,
               count(p.id) FILTER (WHERE p.admin_hidden)::int AS hidden
          FROM categories c LEFT JOIN products p ON p.group_slug = c.slug AND p.source <> 'replaced' GROUP BY c.slug, c.name, c.position ORDER BY c.position, c.name`);

/** Yönetici ürün düzenlemesi: yalnız admin_* sütunları yazılır (tetikleyici etkin fiyat/stok/görünürlüğü hesaplar). */
export function updateProductAdmin(id, { price, stock, hidden }) {
  return one(
    `UPDATE products SET admin_price = $2, admin_stock = $3, admin_hidden = $4, admin_changed_at = now(), updated_at = now()
      WHERE id = $1 RETURNING id, sku, price, in_stock, pending, admin_price, admin_stock, admin_hidden, coalesce(source_price, price) AS source_price`,
    [id, price, stock, hidden]
  );
}

const open = (v, ctx) => {
  if (!v) return '';
  try {
    return decrypt(v, ctx);
  } catch {
    return '(çözülemedi)';
  }
};

/** Müşteri listesi: yalnız istenen sayfanın satırları çözülür. E-posta araması tam eşleşmedir (anahtarlı özet). */
export async function adminCustomers({ email, page = 1 }) {
  const e = normalizeEmail(email);
  const params = [];
  let w = '';
  if (e) {
    params.push(blindIndex(e, 'users.email'));
    w = 'WHERE u.email_bidx = $1';
  }
  const total = (await one(`SELECT count(*)::int AS n FROM users u ${w}`, params)).n;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const p = Math.min(pageOf(page), pages);
  const rows = await many(
    `SELECT u.id, u.email_enc, u.name_enc, u.phone_enc, u.totp_enabled, u.created_at,
            count(o.id)::int AS orders, coalesce(sum(o.total) FILTER (WHERE o.status NOT IN (${sqlList(NOT_SOLD_STATUSES)})), 0) AS spent, max(o.created_at) AS last_order
       FROM users u LEFT JOIN orders o ON o.user_id = u.id ${w}
      GROUP BY u.id ORDER BY u.created_at DESC LIMIT ${PAGE_SIZE} OFFSET ${(p - 1) * PAGE_SIZE}`,
    params
  );
  return {
    total,
    page: p,
    pages,
    rows: rows.map((r) => ({
      id: r.id,
      email: open(r.email_enc, 'users.email'),
      name: open(r.name_enc, 'users.name'),
      totp: r.totp_enabled,
      createdAt: r.created_at,
      orders: r.orders,
      spent: Number(r.spent),
      lastOrder: r.last_order,
    })),
  };
}

/** Denetim kaydı (sayfalı). meta yalnız yönetici ekranında gösterilir. */
export async function auditPage(page = 1) {
  const total = (await one('SELECT count(*)::int AS n FROM audit_log')).n;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const p = Math.min(pageOf(page), pages);
  const rows = await many(`SELECT at, actor_kind, action, ip, meta FROM audit_log ORDER BY id DESC LIMIT ${PAGE_SIZE} OFFSET ${(p - 1) * PAGE_SIZE}`);
  return { rows, total, page: p, pages };
}

/** Yöneticinin açık oturumları (süresi geçmemiş). */
export const adminSessions = (adminId) =>
  many("SELECT id, mfa_passed, ip, user_agent, created_at, last_seen FROM sessions WHERE kind = 'admin' AND subject_id = $1 AND expires_at > now() ORDER BY last_seen DESC", [adminId]);

export const closeOtherAdminSessions = (adminId, keepId) => query("DELETE FROM sessions WHERE kind = 'admin' AND subject_id = $1 AND id <> $2", [adminId, keepId]);
