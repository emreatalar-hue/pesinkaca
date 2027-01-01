// Yönetim "Genel bakış" (Emre'nin isteği, 2027-01-01: "Her sitenin içinde ayrı olsun"): yalnız bu sitenin kendi verisi.
// Sipariş, ciro ve sepet ortalaması (bugün / bu hafta / bu ay, İstanbul), yapılacak işler, son 30 günün en çok satanları,
// satılıp stokta kalmayanlar, eşitleme sağlığı, yapay zekâ asistanı ve 30 günlük ciro. Başka siteye istek yapılmaz.
// Kişisel veri yoktur: müşteri adı, e-posta, telefon, adres, sipariş içeriği–kişi eşleşmesi okunmaz; yalnız sayılar ve ürün adları.
// Durum anlamları lib/order-status.js'ten (tek kaynak); burada sabit durum listesi yazılmaz.
import { one, many } from './db.js';
import { NOT_SOLD_STATUSES, RECEIPT_STATUSES, PAY_WAIT_FILTER, groupStatuses, adminLabel } from './order-status.js';
import { pekaEnabled, dailyLimitUsd, istanbulDate } from './peka-config.js';
import { daySummary, spendSummary } from './peka-store.js';

export const TZ = 'Europe/Istanbul';

const listSql = (list) => list.map((s) => { if (!/^[a-z-]+$/.test(s)) throw new Error('Geçersiz durum kodu'); return `'${s}'`; }).join(', ');

/** Bu sitenin kuralları (öbür sitedeki kopyada yalnız bu blok farklıdır). */
export const SITE = {
  // Ciroya ve sipariş sayısına girmeyen durumlar: iptal ve iade (lib/order-status.js NOT_SOLD_STATUSES).
  notSold: NOT_SOLD_STATUSES,
  // Tamamlanmamış kart ödemesi bu sitede yoktur (ödeme yalnız havale/EFT).
  extraSoldSql: 'true',
  // Tahsil edilen: ödemesi alınmış sipariş.
  paidSql: "o.payment_status = 'odendi'",
  soldText: 'İptal Edildi ve İade Edildi durumundaki siparişler sayılmaz; ödemesi henüz gelmemiş (havale bekleyen) siparişler sayılır. "Tahsil edilen" yalnız ödemesi alınmış siparişlerdir.',
  // Havale bekleyen: ödemesi alınmamış, ödeme ya da onay bekleyen durumlar (panel süzgeci ?grup=odeme).
  payWait: { sql: `o.status IN (${listSql(RECEIPT_STATUSES)}) AND o.payment_status <> 'odendi'`, href: `/admin/siparisler?grup=${PAY_WAIT_FILTER.id}`, label: 'havale ödemesi bekleyen', hint: '' },
  // Kargoya verilecek: ödemesi alınmış, hâlâ "Bekleyen Siparişler" grubunda (kargoya / teslime çıkmamış).
  // Panelde "ödenmiş + bekleyen" süzgeci yok: bağlantı Bekleyen Siparişler listesine gider, not bunu söyler.
  toShip: { sql: `o.status IN (${listSql(groupStatuses('bekleyen'))}) AND o.payment_status = 'odendi'`, href: '/admin/siparisler?grup=bekleyen', label: 'kargoya verilecek (ödemesi alınmış)', hint: '"Kargoya verilecek" bağlantısı bütün bekleyen siparişleri açar; ödemesi alınmamışlar da o listededir.' },
  // Son 30 günde (durumun son değiştiği zamana göre) iptal / iade edilen.
  cancelled: groupStatuses('iptal').map((code) => ({ key: code, label: adminLabel(code), sql: `o.status = ${listSql([code])}`, href: `/admin/siparisler?durum=${code}` })),
  // Tek kaynaklı tarama işleri (tablo yoksa atlanır).
  scans: [
    ['marintek', 'marintek.store'],
    ['sacar', 'Saçar Makina'],
    ['solarpanelim', 'solarpanelim.com'],
    ['karfo', 'karfoshop.com'],
    ['deka', 'dekamarine.com'],
  ],
  assistant: { name: 'PEKA', href: '/admin/peka', enabled: () => pekaEnabled(), limit: () => dailyLimitUsd(), day: daySummary, spend: spendSummary },
};

/** Satış sayılan sipariş (o takma adıyla). */
export const soldWhere = (site = SITE) => `(o.status NOT IN (${listSql(site.notSold)}) AND ${site.extraSoldSql})`;

// İstanbul günü / haftası (Pazartesi) / ayı başlangıcı; $1 = şimdi.
const local = `($1::timestamptz AT TIME ZONE '${TZ}')`;
const startOf = (unit) => `(date_trunc('${unit}', ${local}) AT TIME ZONE '${TZ}')`;

/** Bugün / bu hafta / bu ay: sipariş sayısı, ciro, tahsil edilen, sepet ortalaması. */
export async function periods(now = new Date(), site = SITE) {
  const r = await one(
    `SELECT ${['day', 'week', 'month']
      .map((u) => `count(*) FILTER (WHERE o.created_at >= ${startOf(u)})::int AS ${u}_n,
        coalesce(sum(o.total) FILTER (WHERE o.created_at >= ${startOf(u)}), 0)::float AS ${u}_sum,
        coalesce(sum(o.total) FILTER (WHERE o.created_at >= ${startOf(u)} AND ${site.paidSql}), 0)::float AS ${u}_paid`)
      .join(',\n')},
            to_char(${local}, 'YYYY-MM-DD') AS d_today, to_char(date_trunc('week', ${local}), 'YYYY-MM-DD') AS d_week, to_char(date_trunc('month', ${local}), 'YYYY-MM-DD') AS d_month
       FROM orders o WHERE ${soldWhere(site)} AND o.created_at >= ${startOf('month')} - interval '7 days' AND o.created_at <= $1::timestamptz`,
    [now]
  );
  const p = (u) => ({ orders: r[`${u}_n`], revenue: round2(r[`${u}_sum`]), paid: round2(r[`${u}_paid`]), avg: r[`${u}_n`] ? round2(r[`${u}_sum`] / r[`${u}_n`]) : 0 });
  // Dönem başı (İstanbul günü, YYYY-MM-DD) ve bugün: başlıktaki tarih aralığı için.
  const range = { from: { day: r.d_today, week: r.d_week, month: r.d_month }, to: r.d_today };
  return { today: { ...p('day'), from: range.from.day, to: range.to }, week: { ...p('week'), from: range.from.week, to: range.to }, month: { ...p('month'), from: range.from.month, to: range.to } };
}

const round2 = (n) => Math.round(Number(n || 0) * 100) / 100;

/** Son 30 İstanbul günü (bugün dahil): gün başına satış sayılan sipariş ve ciro; boş günler 0. */
export async function dailyRevenue(now = new Date(), site = SITE, days = 30) {
  // Önce pencere içindeki siparişler günlere toplanır (orders_created indeksiyle), sonra boş günler 0 ile doldurulur.
  const rows = await many(
    `WITH d AS (SELECT generate_series((${local})::date - ($2::int - 1), (${local})::date, interval '1 day')::date AS day),
          s AS (SELECT (o.created_at AT TIME ZONE '${TZ}')::date AS day, count(*)::int AS orders, sum(o.total) AS revenue
                  FROM orders o
                 WHERE o.created_at >= (((${local})::date - ($2::int - 1))::timestamp AT TIME ZONE '${TZ}') AND o.created_at <= $1::timestamptz AND ${soldWhere(site)}
                 GROUP BY 1)
     SELECT to_char(d.day, 'YYYY-MM-DD') AS day, coalesce(s.orders, 0)::int AS orders, coalesce(s.revenue, 0)::float AS revenue
       FROM d LEFT JOIN s ON s.day = d.day ORDER BY d.day`,
    [now, days]
  );
  return rows.map((r) => ({ day: r.day, orders: r.orders, revenue: round2(r.revenue) }));
}

/** Yapılacak işler: sayılar ve panel bağlantıları. */
export async function actions(now = new Date(), site = SITE) {
  const cancelCols = site.cancelled.map((c, i) => `count(*) FILTER (WHERE ${c.sql} AND o.updated_at > $1::timestamptz - interval '30 days')::int AS c${i}`).join(', ');
  const r = await one(
    `SELECT count(*) FILTER (WHERE ${site.payWait.sql})::int AS pay_wait,
            count(*) FILTER (WHERE ${site.toShip.sql})::int AS to_ship,
            ${cancelCols}
       FROM orders o`,
    [now]
  );
  const receipt = await one(`SELECT count(DISTINCT o.id)::int AS n FROM orders o JOIN order_receipts x ON x.order_id = o.id WHERE ${site.payWait.sql}`);
  return {
    payWait: { n: r.pay_wait, receipt: receipt.n, href: site.payWait.href, label: site.payWait.label, hint: site.payWait.hint },
    toShip: { n: r.to_ship, href: site.toShip.href, label: site.toShip.label, hint: site.toShip.hint },
    cancelled: site.cancelled.map((c, i) => ({ key: c.key, label: c.label, n: r[`c${i}`], href: c.href })),
  };
}

const shapeItem = (r) => ({
  name: r.pname || r.iname,
  sku: r.psku || r.sku,
  qty: r.qty,
  revenue: round2(r.revenue),
  orders: r.orders,
  slug: r.slug || null,
  inStock: r.in_stock === true && !r.admin_hidden,
  gone: !r.slug,
});

/** Son 30 günün en çok satan ürünleri (adet, sonra ciro) ve aynı dönemde satılıp şimdi stokta olmayanlar; toplama bir kez yapılır. */
export async function products(now = new Date(), site = SITE, limit = 10) {
  const rows = await many(
    `WITH k AS (
       SELECT oi.product_id AS pid, max(oi.name) AS iname, max(oi.sku) AS sku, sum(oi.quantity)::int AS qty,
              sum(oi.unit_price * oi.quantity)::float AS revenue, count(DISTINCT o.id)::int AS orders
         FROM orders o JOIN order_items oi ON oi.order_id = o.id
        WHERE o.created_at > $1::timestamptz - interval '30 days' AND o.created_at <= $1::timestamptz AND ${soldWhere(site)}
        GROUP BY oi.product_id, CASE WHEN oi.product_id IS NULL THEN oi.sku END),
     j AS (
       SELECT k.*, p.name AS pname, p.sku AS psku, p.slug, p.in_stock, p.admin_hidden, (p.id IS NULL OR NOT p.in_stock OR p.admin_hidden) AS oos
         FROM k LEFT JOIN products p ON p.id = k.pid)
     SELECT * FROM (SELECT j.*, 'top' AS list, row_number() OVER (ORDER BY qty DESC, revenue DESC, iname) AS rn FROM j) a WHERE rn <= $2
     UNION ALL
     SELECT * FROM (SELECT j.*, 'out' AS list, row_number() OVER (ORDER BY revenue DESC, iname) AS rn FROM j WHERE oos) b WHERE rn <= $2
     ORDER BY list DESC, rn`,
    [now, limit]
  );
  return { top: rows.filter((r) => r.list === 'top').map(shapeItem), outOfStock: rows.filter((r) => r.list === 'out').map(shapeItem) };
}

const exists = async (table) => Boolean((await one('SELECT to_regclass($1) AS t', [table]))?.t);

const SYNC_WINDOW = 500; // hatalı kaynağın son başarılı turu en çok son 500 turda aranır (birincil anahtar aralığı)

/** Eşitleme sağlığı: son genel eşitleme, son başarılı, hatalı kaynakların son başarılı turu, uyarı/hata satırı sayısı, tarama işleri. */
export async function syncHealth(site = SITE) {
  const last = await one(
    `SELECT id, started_at, finished_at, ok, coalesce(stats->'failed', '[]'::jsonb) AS failed,
            (SELECT count(*)::int FROM regexp_split_to_table(log, E'\\n') l WHERE l LIKE 'UYARI%') AS warnings,
            (SELECT count(*)::int FROM regexp_split_to_table(log, E'\\n') l WHERE l LIKE 'HATA%') AS errors
       FROM sync_runs ORDER BY id DESC LIMIT 1`
  );
  const lastOk = await one('SELECT finished_at AS at FROM sync_runs WHERE ok ORDER BY id DESC LIMIT 1');
  const sources = (Array.isArray(last?.failed) ? last.failed : []).slice(0, 20).map((x) => String(x).slice(0, 40));
  const failed = sources.length
    ? await many(
        `SELECT s.src AS source,
                (SELECT r.finished_at FROM sync_runs r
                  WHERE r.id > $2::bigint - ${SYNC_WINDOW} AND r.id <= $2::bigint AND r.finished_at IS NOT NULL AND NOT (coalesce(r.stats->'failed', '[]'::jsonb) ? s.src)
                  ORDER BY r.id DESC LIMIT 1) AS "lastOk"
           FROM unnest($1::text[]) WITH ORDINALITY AS s(src, n) ORDER BY s.n`,
        [sources, last.id]
      )
    : [];
  const scans = [];
  for (const [key, label] of site.scans) {
    if (!/^[a-z]+$/.test(key) || !(await exists(`${key}_scans`))) continue;
    const l = await one(`SELECT status, started_at, finished_at FROM ${key}_scans ORDER BY id DESC LIMIT 1`);
    const d = await one(`SELECT finished_at AS at FROM ${key}_scans WHERE status = 'done' ORDER BY id DESC LIMIT 1`);
    scans.push({ key, label, lastStatus: l?.status || null, lastAt: l?.finished_at || l?.started_at || null, lastDone: d?.at || null });
  }
  return {
    last: last ? { startedAt: last.started_at, finishedAt: last.finished_at, ok: last.ok, warnings: last.warnings, errors: last.errors } : null,
    lastOk: lastOk?.at || null,
    failed,
    window: SYNC_WINDOW,
    scans,
  };
}

/** Yapay zekâ asistanı: bugünkü konuşma ve harcama (kapalıysa yalnız durum). */
export async function assistant(now = new Date(), site = SITE) {
  const a = site.assistant;
  const enabled = a.enabled();
  const day = await a.day(istanbulDate(now));
  const spend = await a.spend(now);
  return { name: a.name, href: a.href, enabled, conversations: day.conversations, active: day.active, openSupport: day.openSupport, todayUsd: spend.today.usd, monthUsd: spend.month.usd, limitUsd: a.limit() };
}

/** Sayfanın bütün verisi. Bir bölüm okunamazsa yalnız o bölüm { error } olur. */
export async function overview(now = new Date(), site = SITE) {
  const safe = (p) => p.catch((err) => ({ error: String(err?.message || err).slice(0, 200) }));
  const [per, chart, act, prod, sync, ai] = await Promise.all([
    safe(periods(now, site)),
    safe(dailyRevenue(now, site)),
    safe(actions(now, site)),
    safe(products(now, site)),
    safe(syncHealth(site)),
    safe(assistant(now, site)),
  ]);
  return { at: now, periods: per, chart, actions: act, products: prod, sync, assistant: ai, soldText: site.soldText };
}
