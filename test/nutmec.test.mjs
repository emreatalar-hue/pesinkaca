// nutmec.com listesi okunamadığında (404) kadmec ve atalarmakina eşitlemesi (Emre'nin kararı, 2026-12-30): fiyat/stok güncellenir,
// kayıtlı gruplar ve fotoğraflar korunur, işçi 3 saatte bir hafif yoklama yapar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { savedKadmecGroups, nutmecRetry, nutmecRetryMs, NUTMEC_FALLBACK_MIN } from '../lib/sync/nutmec.js';

const H = 3600_000;
const item = (id, { price = 1000, stock = 'in_stock', type = 'Makinalar &gt; Su Motorları', name = `Kadıoğlu Ürün ${id}` } = {}) =>
  `<item><g:id>${id}</g:id><title>${name}</title><link>https://kadmec.com/${id}</link><description>Kısa bilgi</description><g:price>${price} TRY</g:price><g:availability>${stock}</g:availability><g:product_type>${type}</g:product_type><g:image_link>https://kadmec.com/wp-content/uploads/${id}.jpg</g:image_link><g:brand>Kadıoğlu</g:brand></item>`;
const feed = (rows) => `<?xml version="1.0"?><rss xmlns:g="http://base.google.com/ns/1.0"><channel>${rows.join('')}</channel></rss>`;
const PHOTO = 'https://magaza.atalarmakina.com/resimler/x.jpg';
const urun = (sku, brand, name, extra = '') =>
  `<urun><stok_kodu>${sku}</stok_kodu><marka>${brand}</marka><isim>${name}</isim><durum>1</durum><fiyat>1.000,00</fiyat><pb>TL</pb><kdv>20</kdv><stok>4</stok><kategori_tree>Tarım</kategori_tree>${extra}<url>https://magaza.atalarmakina.com/x</url></urun>`;
const atFeed = `<?xml version="1.0"?><urunler>${urun('NT-9999', 'Kadıoğlu', 'Kadıoğlu NT-5 uyumlu makine', `<resimler><resim>${PHOTO}</resim></resimler>`)}${urun('NT-6', 'Kadıoğlu', 'Kadıoğlu makine', `<resimler><resim>${PHOTO}</resim></resimler>`)}${urun('NT-AT1', 'Dalle', 'Dalle deneme ürünü')}</urunler>`;

function mockFetch(routes) {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => {
    const u = String(url);
    calls.push(u);
    for (const [prefix, fn] of Object.entries(routes)) {
      if (!u.startsWith(prefix)) continue;
      const [status, body] = fn();
      return { ok: status === 200, status, url: u, headers: { get: () => null }, text: async () => body, json: async () => JSON.parse(body) };
    }
    throw new Error(`ağ kapalı: ${u}`);
  };
  return { calls, restore: () => (globalThis.fetch = real) };
}
const URLS = { NUTMEC_API: 'https://nutmec.test/api', AT_FEED: 'https://at.test/feed', KADMEC_FEED: 'https://kadmec.test/feed' };
function setEnv(env) {
  const saved = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  Object.assign(process.env, env);
  return () => {
    for (const [k, v] of Object.entries(saved)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  };
}

test('yedek liste: yalnız kayıtlı kadmec ürünleri, sitedeki grubuyla; yetersizse null', () => {
  const rows = Array.from({ length: NUTMEC_FALLBACK_MIN }, (_, i) => ({ sku: `nt-${i}`, source: 'kadmec', group_slug: i ? 'hasat' : 'kurutma' }));
  const map = savedKadmecGroups([...rows, { sku: 'BT-1', source: 'bati', group_slug: 'bilgisayar' }]);
  assert.equal(map.size, NUTMEC_FALLBACK_MIN);
  assert.equal(map.get('NT-0'), 'kurutma');
  assert.equal(map.has('BT-1'), false);
  assert.equal(savedKadmecGroups(rows.slice(1)), null);
});

test('kadmec: kayıtlı grup korunur, yeni ürün kategori yoluyla gruplanır; Atalar fotoğrafı yedek modda eşleştirilmez', async () => {
  const { fetchKadmec, fetchAtalar } = await import('../lib/sync/sources.js');
  const back = setEnv(URLS);
  const net = mockFetch({
    [URLS.KADMEC_FEED]: () => [200, feed([item('HA80INOX', { price: 120690 }), item('NT-YENI', { type: 'Kurutma Makinaları' }), ...Array.from({ length: 100 }, (_, i) => item(`NT-${i}`))])],
    [URLS.AT_FEED]: () => [200, atFeed],
  });
  try {
    const items = await fetchKadmec(new Map([['HA80INOX', 'hasat']]));
    const by = new Map(items.map((i) => [i.sku, i]));
    assert.deepEqual([by.get('HA80INOX').price, by.get('HA80INOX').inStock, by.get('HA80INOX').group], [120690, true, 'hasat']);
    assert.equal(by.get('NT-YENI').group, 'kurutma');
    const off = await fetchAtalar(null);
    assert.equal(off.photos.size, 0);
    assert.deepEqual(off.items.map((i) => i.sku), ['NT-AT1']);
    assert.deepEqual([...(await fetchAtalar(new Map([['NT-5', 'x'], ['NT-6', 'x']]))).photos.keys()].sort(), ['NT-5', 'NT-6'], 'nutmec okununca eski davranış');
  } finally {
    net.restore();
    back();
  }
});

test('yeniden deneme: 3 saatte bir tek yoklama; yanıt gelince tam eşitleme, sonra durur; çakışmaz', async () => {
  assert.equal(nutmecRetryMs({}), 3 * H);
  assert.equal(nutmecRetryMs({ NUTMEC_RETRY_HOURS: '5' }), 5 * H);
  assert.equal(nutmecRetryMs({ NUTMEC_RETRY_HOURS: '0.001' }), H, 'dakikada bir döngü olamaz');
  assert.equal(nutmecRetryMs({ NUTMEC_RETRY_HOURS: 'x' }), 3 * H);
  let t = 0;
  let up = false;
  let running = false;
  const n = { probe: 0, sync: 0 };
  const r = nutmecRetry({
    now: () => t,
    every: 3 * H,
    isRunning: () => running,
    probe: async () => {
      n.probe++;
      if (!up) throw new Error('nutmec.com HTTP 404');
    },
    sync: async () => {
      n.sync++;
      r.note({ nutmec: { ok: up } });
    },
  });
  r.note({ nutmec: { ok: false } });
  const minutes = async (m) => {
    for (let i = 0; i < m; i++) {
      t += 60_000;
      await r.tick();
    }
  };
  await minutes(179);
  assert.equal(n.probe, 0);
  await minutes(1);
  assert.deepEqual(n, { probe: 1, sync: 0 });
  await minutes(179);
  assert.equal(n.probe, 1, 'başarısız yoklamadan sonra yine 3 saat beklenir');
  running = true;
  await minutes(10);
  assert.equal(n.probe, 1, 'eşitleme sürerken yoklanmaz');
  running = false;
  up = true;
  await minutes(1);
  assert.deepEqual(n, { probe: 2, sync: 1 });
  await minutes(24 * 60);
  assert.deepEqual(n, { probe: 2, sync: 1 }, 'nutmec okununca yoklama durur');
  r.note({ skipped: 'Başka bir eşitleme sürüyor.' });
  assert.equal(r.nextAt, Infinity);
  r.note({ nutmec: { ok: false } });
  assert.equal(r.nextAt, t + 3 * H);
  const sync = readFileSync(new URL('../scripts/sync.mjs', import.meta.url), 'utf8');
  assert.match(sync, /nutmec\.note\(r\);/);
  assert.match(sync, /setInterval\(\(\) => nutmec\.tick\(\), 60_000\);/);
});

const dbUrl = process.env.TEST_DATABASE_URL;
test('nutmec 404: kadmec ve Atalar fiyat/stoğu güncellenir, grup ve fotoğraf korunur (gerçek PostgreSQL)', { skip: !dbUrl && 'TEST_DATABASE_URL yok' }, async () => {
  const back = setEnv({ ...URLS, DATABASE_URL: dbUrl, SOLARDEPO: '0', SOLARPANELIM: '0', DALLE: '0', SUCA: '0', KBK: '0', MARINTEK: '0', SACAR: '0', KARFO: '0', TEKLIF: '0', BATI_FEED: '', SU_FEED: '' });
  let rows = [];
  const net = mockFetch({
    [URLS.NUTMEC_API]: () => [404, '{"code":"rest_no_route","message":"Not available."}'],
    [URLS.KADMEC_FEED]: () => [200, feed(rows)],
    [URLS.AT_FEED]: () => [200, atFeed],
  });
  const { syncAll, seedCategories } = await import('../lib/sync/run.js');
  const { query, one, pool } = await import('../lib/db.js');
  const { migrate } = await import('../scripts/migrate.mjs');
  const row = (sku) => one('SELECT price::float AS price, in_stock, group_slug, subgroup, slug, images FROM products WHERE sku = $1', [sku]);
  const clean = () => query("DELETE FROM products WHERE source IN ('kadmec', 'at') AND sku ~ '^(NT-|HA80INOX)'");
  try {
    await migrate();
    await seedCategories();
    await clean();
    rows = [item('HA80INOX', { price: 120690, name: 'Kadıoğlu HA80INOX Makine' }), item('NT-YENI', { type: 'Kurutma Makinaları' }), ...Array.from({ length: 149 }, (_, i) => item(`NT-${i}`, { price: 900 }))];
    const kayitli = (await one("SELECT count(*)::int AS n FROM products WHERE source = 'kadmec'")).n;
    if (!kayitli) {
      // Kayıtlı liste de yok: eski davranış (atlanır, tur başarısız).
      const st0 = await syncAll(() => {});
      assert.deepEqual(st0.failed, ['kadmec', 'at']);
      assert.equal(st0.nutmec.fallback, 0);
    }
    const ins = (sku, price, group, sub, images = '["/img/eski"]') =>
      query("INSERT INTO products (sku, slug, source, name, group_slug, subgroup, price, in_stock, images, photo_source) VALUES ($1, $2, 'kadmec', $1, $3, $4, $5, false, $6, 'at')", [sku, `t-${sku.toLowerCase()}`, group, sub, price, images]);
    await ins('HA80INOX', 100530, 'tesis', 'diger');
    for (let i = 0; i < 150; i++) await ins(`NT-${i}`, 800, 'tesis', 'diger');
    const lines = [];
    const st = await syncAll((m) => lines.push(m));
    assert.deepEqual(st.failed, [], lines.join('\n'));
    assert.equal(st.nutmec.ok, false);
    assert.match(st.nutmec.error, /HTTP 404/);
    assert.ok(st.nutmec.fallback >= 151);
    assert.ok(lines.some((l) => /^UYARI nutmec: .*404/.test(l)), lines.join('\n'));
    assert.equal((await one('SELECT ok FROM sync_runs ORDER BY id DESC LIMIT 1')).ok, true, '"Fiyatlar … güncellendi" damgası ilerler');
    assert.deepEqual(await row('HA80INOX'), { price: 120690, in_stock: true, group_slug: 'tesis', subgroup: 'diger', slug: 't-ha80inox', images: ['/img/eski'] });
    assert.deepEqual((await row('NT-6')).images, ['/img/eski'], 'yedek modda Atalar fotoğrafı yazılmaz');
    assert.equal((await row('NT-YENI')).group_slug, 'kurutma');
    assert.equal((await row('NT-AT1')).price, 1164, 'Atalar da eşitlenir');
    assert.equal((await row('NT-149')).in_stock, false, 'listede olmayan ürün stok dışı');
    // minOverlap koruması yedek modda da geçerli.
    rows = Array.from({ length: 120 }, (_, i) => item(`NT-X${i}`));
    const st2 = await syncAll(() => {});
    assert.deepEqual(st2.failed, ['kadmec']);
    assert.equal((await row('HA80INOX')).in_stock, true);
  } finally {
    await clean().catch(() => {});
    net.restore();
    back();
    await pool().end();
  }
});
