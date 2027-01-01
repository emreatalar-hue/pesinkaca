// Yönetim "Genel bakış" (lib/genel-bakis.js, app/admin/genel-bakis): yalnız bu sitenin verisi, yönetici denetiminden sonra,
// kişisel veri yok, İstanbul günü/haftası/ayı sınırları, iptal ve iade ciroya girmez.
// Çalıştırma: node --test test/genel-bakis.test.mjs (TEST_DATABASE_URL varsa gerçek PostgreSQL ile toplama sorguları da).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('genel bakış: sayfa yönetici denetiminden sonra okur, menüde ve özet sayfasında bağlantısı var', () => {
  const page = read('app/admin/genel-bakis/page.js');
  assert.match(page, /const st = await requireAdminPage\(\);/);
  assert.ok(page.indexOf('requireAdminPage()') < page.indexOf('overview('), 'veri denetimden sonra okunur');
  assert.match(page, /ADMIN_META/);
  assert.match(read('components/AdminNav.js'), /\['genel', '\/admin\/genel-bakis', 'Genel bakış'\]/);
  const home = read('app/admin/page.js');
  assert.match(home, /href="\/admin\/genel-bakis"/);
  assert.ok(home.indexOf('requireAdminPage()') < home.indexOf('periods(new Date())'));
});

test('genel bakış: başka siteye istek yok, kişisel veri sütunu okunmaz, sabit durum listesi yok', () => {
  const lib = read('lib/genel-bakis.js');
  const view = read('components/GenelBakis.js');
  for (const src of [lib, view]) {
    assert.doesNotMatch(src, /\bfetch\(|PANEL_TOKEN|PANEL_SITES/);
    assert.doesNotMatch(src, /customer_enc|email_bidx|user_id|access_hash|order_no|tracking|\bip\b/);
  }
  // Durum anlamları lib/order-status.js'ten; burada yalnız iptal/iade süzgeç bağlantısı kodları geçer.
  assert.match(lib, /from '\.\/order-status\.js'/);
  assert.doesNotMatch(lib, /'odeme-bekleniyor'|'kargoda'|'teslim-edildi'/);
});

test('genel bakış: tutarlar sitenin biçimiyle, dönem başlığı, tarama durumu', async () => {
  const view = read('components/GenelBakis.js');
  assert.match(view, /import \{ priceText \} from '@\/lib\/ui-money\.js'/);
  assert.match(view, /import \{ usdText \} from '@\/lib\/peka-config\.js'/);
  assert.doesNotMatch(view, /const tl =|toLocaleString\('tr-TR', \{ minimumFractionDigits/);
  assert.match(view, /pk-gb-label">Ciro</);
  const { priceText } = await import('../lib/ui-money.js');
  assert.equal(priceText(5807.3), '5.807,30\u00a0TL');
  assert.equal(priceText(1000), '1.000\u00a0TL');
  const M = await import('../lib/genel-bakis-metin.js');
  assert.equal(M.periodTitle('today', { from: '2027-01-02', to: '2027-01-02' }), 'Bugün (2 Ocak)');
  assert.equal(M.periodTitle('week', { from: '2026-12-28', to: '2027-01-02' }), 'Bu hafta (28 Aralık – 2 Ocak)');
  assert.equal(M.periodTitle('week', { from: '2027-01-04', to: '2027-01-04' }), 'Bu hafta (4 Ocak)');
  assert.equal(M.periodTitle('month', { from: '2027-01-01', to: '2027-01-02' }), "Bu ay (1 Ocak'tan)");
  assert.equal(M.periodTitle('month', { from: '2027-04-01', to: '2027-04-09' }), "Bu ay (1 Nisan'dan)");
  assert.equal(M.periodTitle('month', { from: '2027-09-01', to: '2027-09-09' }), "Bu ay (1 Eylül'den)");
  assert.deepEqual(M.scanStatus('paused'), { text: 'yarıda, sürdürülecek', bad: false });
  assert.deepEqual(M.scanStatus('invalid'), { text: 'geçersiz', bad: true });
  assert.deepEqual(M.scanStatus('failed'), { text: 'geçersiz', bad: true });
  assert.deepEqual(M.scanStatus('done'), { text: 'geçerli', bad: false });
  assert.deepEqual(M.scanStatus('running'), { text: 'sürüyor', bad: false });
});

// --- Gerçek veritabanı --------------------------------------------------------------------------------------------------------
const dbUrl = process.env.TEST_DATABASE_URL;
const FORBIDDEN_KEYS = ['email', 'phone', 'telefon', 'address', 'adres', 'customer', 'customer_enc', 'fullName', 'ad_soyad', 'tracking', 'order_no', 'orderNo', 'user_id', 'userId', 'ip', 'access_hash', 'note'];
const keysOf = (v, out = new Set()) => {
  if (Array.isArray(v)) v.forEach((x) => keysOf(x, out));
  else if (v && typeof v === 'object' && !(v instanceof Date)) for (const [k, x] of Object.entries(v)) out.add(k), keysOf(x, out);
  return out;
};

test('genel bakış: toplama sorguları (gerçek PostgreSQL)', { skip: !dbUrl && 'TEST_DATABASE_URL yok' }, async () => {
  // Ayrı şema: diğer test dosyaları aynı veritabanında paralel çalışır; bu test yalnız kendi şemasındaki tabloları boşaltır.
  const SCHEMA = 'genel_bakis_test';
  const pg = (await import('pg')).default;
  const admin = new pg.Client({ connectionString: dbUrl });
  await admin.connect();
  await admin.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
  await admin.query(`CREATE SCHEMA ${SCHEMA}`);
  process.env.DATABASE_URL = `${dbUrl}${dbUrl.includes('?') ? '&' : '?'}options=${encodeURIComponent(`-c search_path=${SCHEMA},public`)}`;
  delete process.env.PEKA;
  const { query, one, pool } = await import('../lib/db.js');
  const { migrate } = await import('../scripts/migrate.mjs');
  const G = await import('../lib/genel-bakis.js');
  try {
    await migrate();
    assert.equal((await one('SELECT current_schema() AS s')).s, SCHEMA);
    await query('TRUNCATE order_items, order_receipts, order_mails, orders, sync_runs, marintek_scans, peka_spend, peka_conversations CASCADE');
    await query("INSERT INTO categories (slug, name) VALUES ('gb-test', 'Test') ON CONFLICT DO NOTHING");
    await query("DELETE FROM products WHERE sku LIKE 'GB-%'");
    const prod = async (sku, inStock) => (await one("INSERT INTO products (sku, slug, source, name, group_slug, price, in_stock) VALUES ($1, lower($1), 'test', $2, 'gb-test', 100, $3) RETURNING id", [sku, `Ürün ${sku}`, inStock])).id;
    const p1 = await prod('GB-1', true);
    const p2 = await prod('GB-2', true);
    const p3 = await prod('GB-3', false);
    // Şimdi: 14.01.2027 Perşembe 10:00 İstanbul. Hafta 11.01 Pazartesi, ay 01.01 başlar.
    const now = new Date('2027-01-14T10:00:00+03:00');
    let n = 0;
    const order = async (at, total, status, pay, items) => {
      const o = await one(
        `INSERT INTO orders (order_no, status, payment_method, payment_status, total, customer_enc, created_at, updated_at) VALUES ($1, $2, 'havale', $3, $4, 'GIZLI-MUSTERI', $5, $5) RETURNING id`,
        [`GBO-${++n}`, status, pay, total, at]
      );
      for (const [pid, sku, qty, unit] of items) await query('INSERT INTO order_items (order_id, product_id, sku, name, unit_price, quantity) VALUES ($1, $2, $3, $4, $5, $6)', [o.id, pid, sku, `Satır ${sku}`, unit, qty]);
      return o.id;
    };
    await order('2027-01-14T00:30:00+03:00', 1000, 'odeme-alindi', 'odendi', [[p1, 'GB-1', 2, 500]]); // bugün (UTC'de dün)
    const b = await order('2027-01-13T23:30:00+03:00', 500, 'odeme-bekleniyor', 'bekliyor', [[p2, 'GB-2', 1, 500]]); // dün, bu hafta
    await order('2027-01-14T08:00:00+03:00', 9999, 'iptal', 'bekliyor', [[p1, 'GB-1', 10, 999.9]]); // iptal: sayılmaz
    await order('2027-01-14T09:00:00+03:00', 3000, 'iade-edildi', 'iade', [[p2, 'GB-2', 6, 500]]); // iade: sayılmaz
    await order('2027-01-10T23:59:00+03:00', 200, 'teslim-edildi', 'odendi', [[p2, 'GB-2', 1, 100], [null, 'GB-ESKI', 1, 100]]); // pazar: bu ay, bu hafta değil
    await order('2026-12-31T23:59:00+03:00', 7000, 'teslim-edildi', 'odendi', [[p3, 'GB-3', 1, 7000]]); // geçen ay (UTC'de de 31.12)
    await order('2027-01-14T11:00:00+03:00', 50, 'odeme-alindi', 'odendi', [[p1, 'GB-1', 1, 50]]); // şimdiden sonra: sayılmaz
    await query("INSERT INTO order_receipts (id, order_id, content_type, size, key_id, data_enc, digest) VALUES (gen_random_uuid(), $1, 'image/png', 10, 'k1', '\\x00', 'd')", [b]);

    const per = await G.periods(now);
    const sum = ({ orders, revenue, paid, avg }) => ({ orders, revenue, paid, avg });
    assert.deepEqual([per.today.from, per.week.from, per.month.from, per.month.to], ['2027-01-14', '2027-01-11', '2027-01-01', '2027-01-14']);
    assert.deepEqual(sum(per.today), { orders: 1, revenue: 1000, paid: 1000, avg: 1000 });
    assert.deepEqual(sum(per.week), { orders: 2, revenue: 1500, paid: 1000, avg: 750 });
    assert.deepEqual(sum(per.month), { orders: 3, revenue: 1700, paid: 1200, avg: 566.67 });
    // Gün sınırı: 14.01 00:29 İstanbul'da bugün boş (23:30'daki sipariş dünün), 13.01 23:59'da o sipariş "bugün".
    assert.equal((await G.periods(new Date('2027-01-14T00:29:00+03:00'))).today.orders, 0);
    assert.deepEqual(sum((await G.periods(new Date('2027-01-13T23:59:00+03:00'))).today), { orders: 1, revenue: 500, paid: 0, avg: 500 });
    // Hafta sınırı: pazar 23:59'daki sipariş pazartesi 00:00'dan sonra "bu hafta" değildir, pazar günü bakınca öyledir.
    assert.equal((await G.periods(new Date('2027-01-11T00:00:00+03:00'))).week.orders, 0);
    assert.equal((await G.periods(new Date('2027-01-11T00:00:00+03:00'))).month.orders, 1);

    const chart = await G.dailyRevenue(now);
    assert.equal(chart.length, 30);
    assert.equal(chart[0].day, '2026-12-16');
    assert.deepEqual(chart.at(-1), { day: '2027-01-14', orders: 1, revenue: 1000 });
    assert.deepEqual(chart.find((r) => r.day === '2027-01-13'), { day: '2027-01-13', orders: 1, revenue: 500 });
    assert.equal(chart.find((r) => r.day === '2026-12-31').revenue, 7000);
    assert.equal(chart.find((r) => r.day === '2027-01-10').revenue, 200);

    const act = await G.actions(now);
    assert.equal(act.payWait.n, 1);
    assert.equal(act.payWait.receipt, 1);
    assert.equal(act.payWait.label, 'havale ödemesi bekleyen');
    assert.match(act.toShip.label, /ödemesi alınmış/);
    assert.ok(act.toShip.hint, 'liste farkı notu');
    assert.equal(act.toShip.n, 2, 'ödenmiş ve Bekleyen grubunda (şimdiden sonraki de bekliyor)');
    assert.deepEqual(act.cancelled.map((c) => [c.key, c.n]), [['iptal', 1], ['iade-edildi', 1]]);

    const pr = await G.products(now);
    assert.deepEqual(pr.top.map((p) => [p.sku, p.qty, p.revenue]), [['GB-1', 2, 1000], ['GB-2', 2, 600], ['GB-3', 1, 7000], ['GB-ESKI', 1, 100]]);
    assert.equal(pr.top[0].name, 'Ürün GB-1', 'güncel ürün adı');
    assert.deepEqual(pr.outOfStock.map((p) => [p.sku, p.inStock, p.gone]), [['GB-3', false, false], ['GB-ESKI', false, true]]);

    await query("INSERT INTO sync_runs (started_at, finished_at, ok, stats, log) VALUES ('2027-01-14T06:00:00+03:00', '2027-01-14T06:10:00+03:00', true, '{\"failed\":[]}', 'tamam')");
    await query(`INSERT INTO sync_runs (started_at, finished_at, ok, stats, log) VALUES ('2027-01-14T09:00:00+03:00', '2027-01-14T09:05:00+03:00', false, '{"failed":["kadmec"]}', E'UYARI nutmec: yok\\nHATA kadmec: 500\\nbir satır UYARI ile')`);
    await query("INSERT INTO marintek_scans (started_at, finished_at, status) VALUES ('2027-01-13T15:00:00+03:00', '2027-01-13T17:00:00+03:00', 'done'), ('2027-01-14T07:00:00+03:00', '2027-01-14T07:30:00+03:00', 'invalid')");
    const sync = await G.syncHealth();
    assert.equal(sync.last.ok, false);
    assert.equal(sync.last.warnings, 1);
    assert.equal(sync.last.errors, 1);
    assert.equal(new Date(sync.lastOk).toISOString(), '2027-01-14T03:10:00.000Z');
    assert.deepEqual(sync.failed.map((f) => [f.source, new Date(f.lastOk).toISOString()]), [['kadmec', '2027-01-14T03:10:00.000Z']]);
    assert.equal(sync.window, 500);
    await query(`INSERT INTO sync_runs (started_at, finished_at, ok, stats, log) VALUES ('2027-01-14T09:30:00+03:00', '2027-01-14T09:35:00+03:00', false, '{"failed":["kadmec","yeni-kaynak"]}', '')`);
    const sync2 = await G.syncHealth();
    assert.deepEqual(sync2.failed.map((f) => [f.source, f.lastOk && new Date(f.lastOk).toISOString()]), [['kadmec', '2027-01-14T03:10:00.000Z'], ['yeni-kaynak', '2027-01-14T06:05:00.000Z']]);
    await query("DELETE FROM sync_runs WHERE started_at = '2027-01-14T09:30:00+03:00'");
    const mt = sync.scans.find((s) => s.key === 'marintek');
    assert.equal(mt.lastStatus, 'invalid');
    assert.equal(new Date(mt.lastDone).toISOString(), '2027-01-13T14:00:00.000Z');

    await query("INSERT INTO peka_conversations (token_hash, ref, created_at, last_at) VALUES ('h1', 'P-GB0001', '2027-01-14T09:30:00+03:00', '2027-01-14T09:30:00+03:00')");
    await query("INSERT INTO peka_spend (day, cost_usd, calls) VALUES ('2027-01-14', 0.42, 3)");
    const ai = await G.assistant(now);
    assert.equal(ai.enabled, false);
    assert.equal(ai.conversations, 1);
    assert.equal(ai.todayUsd, 0.42);

    const all = await G.overview(now);
    for (const part of ['periods', 'chart', 'actions', 'products', 'sync', 'assistant']) assert.ok(!all[part]?.error, `${part}: ${all[part]?.error}`);
    const keys = keysOf(all);
    for (const k of FORBIDDEN_KEYS) assert.ok(!keys.has(k), `kişisel alan yok: ${k}`);
    const json = JSON.stringify(all);
    assert.doesNotMatch(json, /GIZLI-MUSTERI|P-GB0001|GBO-/, 'müşteri verisi, görüşme no ve sipariş no yok');
  } finally {
    await query("DELETE FROM order_items WHERE sku LIKE 'GB-%'").catch(() => {});
    await query("DELETE FROM orders WHERE order_no LIKE 'GBO-%'").catch(() => {});
    await query("DELETE FROM products WHERE sku LIKE 'GB-%'").catch(() => {});
    await pool().end();
    await admin.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`).catch(() => {});
    await admin.end();
  }
});
