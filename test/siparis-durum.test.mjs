// Sipariş durumları (Emre'nin kararı, 2026-12-28): tek kaynak lib/order-status.js, geçiş kuralları, e-posta kuralı,
// gönderi takip bilgisi, operatör notları ve panel. Sonda TEST_DATABASE_URL tanımlıysa gerçek PostgreSQL'de durum
// değişikliği, ödeme durumu, e-posta kuyruğu, yorum, Bizimhesap seçimi, notların şifrelenmesi ve şemanın iki kez uygulanması denenir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';

process.env.DATA_KEYS ||= `k1:${randomBytes(32).toString('base64')}`;
process.env.INDEX_KEY ||= randomBytes(32).toString('base64');

const S = await import('../lib/order-status.js');
const { STATUS } = await import('../lib/shop-rules.js');
const ROOT = new URL('..', import.meta.url).pathname;
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

test('durum listesi: 17 kod, 3 grup, eski beş kod ve adları korunur', () => {
  assert.equal(S.STATUS_CODES.length, 17);
  assert.deepEqual(S.STATUS_GROUPS.map((g) => g.id), ['bekleyen', 'tamamlanan', 'iptal']);
  assert.deepEqual(Object.keys(STATUS), S.STATUS_CODES, 'STATUS tek kaynaktan');
  const panel = (g) => S.groupStatuses(g).map(S.adminLabel);
  assert.deepEqual(panel('bekleyen'), ['Ödeme Bekleniyor', 'Onay Bekliyor', 'Telefon Onayı Alınacak', 'Onaylandı', 'Üretim Sürecinde', 'Montaj Sürecinde', 'Tedarik Sürecinde', 'Sipariş Beklemeye Alındı', 'Sipariş Hazırlanıyor']);
  assert.deepEqual(panel('tamamlanan'), ['Mağazadan Teslime Hazır', 'Kargoya Verildi', 'Dağıtıma Çıktı', 'Sevk Edildi', 'Teslim Edildi', 'Mağazadan Teslim Edildi']);
  assert.deepEqual(panel('iptal'), ['İptal Edildi', 'İade Edildi']);
  // Eski kodlar ve müşteriye görünen adlar.
  assert.equal(STATUS['odeme-bekleniyor'], 'Ödeme bekleniyor');
  assert.equal(STATUS['odeme-alindi'], 'Ödeme alındı, hazırlanıyor');
  assert.equal(STATUS.kargoda, 'Kargoya verildi');
  assert.equal(STATUS['teslim-edildi'], 'Teslim edildi');
  assert.equal(STATUS.iptal, 'İptal edildi');
  assert.equal(STATUS['telefon-onayi'], 'Onay bekliyor', 'müşteriye "Onay bekliyor"');
  assert.equal(S.adminLabel('odeme-alindi'), 'Sipariş Hazırlanıyor');
  assert.equal(S.adminLabel('kargoda'), 'Kargoya Verildi');
  for (const s of ['magazada-hazir', 'magazadan-teslim']) assert.match(S.statusDef(s).note, /müşteriyle anlaşmalı elden teslim/);
  assert.equal(S.isStatus('__proto__'), false);
  assert.equal(S.isStatus('bekliyor'), false);
});

test('şema: durum ve e-posta türü listeleri order-status.js ile aynı; NOT VALID, idempotent bloklar', () => {
  const sql = read('db/schema.sql');
  const at = sql.indexOf('orders_status_check CHECK');
  const block = sql.slice(at, sql.indexOf('NOT VALID', at));
  const codes = [...block.matchAll(/'([a-z-]+)'/g)].map((m) => m[1]);
  assert.deepEqual(codes, ['bekliyor', ...S.STATUS_CODES]);
  const kinds = sql.slice(sql.indexOf('order_mails_kind_check2 CHECK'));
  assert.deepEqual([...kinds.slice(0, kinds.indexOf(')')).matchAll(/'([a-z-]+)'/g)].map((m) => m[1]), S.MAIL_KINDS);
  assert.match(sql, /IF NOT EXISTS \(SELECT 1 FROM pg_constraint WHERE conname = 'orders_status_check'\)/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS tracking_url text/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS order_notes[\s\S]*body_enc\s+text NOT NULL/);
});

test('sabit durum listeleri yalnız lib/order-status.js içinde (CSS ve şema hariç)', () => {
  const codes = new Set(S.STATUS_CODES);
  const files = [];
  const walk = (d) => {
    for (const f of readdirSync(join(ROOT, d))) {
      const p = join(d, f);
      if (statSync(join(ROOT, p)).isDirectory()) walk(p);
      else if (/\.(m?js)$/.test(f)) files.push(p);
    }
  };
  for (const d of ['lib', 'app', 'components', 'scripts']) walk(d);
  const bad = [];
  for (const f of files) {
    if (f === 'lib/order-status.js') continue;
    const src = read(f);
    for (const m of src.matchAll(/['"]([a-z-]+)['"]\s*,\s*['"]([a-z-]+)['"]/g)) {
      if (codes.has(m[1]) && codes.has(m[2])) bad.push(`${f}: ${m[0]}`);
    }
    // Eski sabit CASE listesi (ödenmiş sipariş 'bekliyor'a düşüyordu) geri gelmesin.
    if (/IN \('odeme-alindi'/.test(src)) bad.push(`${f}: IN ('odeme-alindi' …`);
  }
  assert.deepEqual(bad, []);
});

test('geçiş kuralları', () => {
  const ok = (a, b, p = 'odendi') => S.canMove(a, b, p);
  // Ödenmemiş siparişte kargo / teslim / mağazada hazır durumlarına geçilmez.
  for (const t of ['kargoda', 'dagitimda', 'sevk-edildi', 'magazada-hazir', 'teslim-edildi', 'magazadan-teslim']) assert.equal(ok('odeme-bekleniyor', t, 'bekliyor'), false, t);
  assert.match(S.moveProblem('odeme-bekleniyor', 'kargoda', 'bekliyor'), /Ödemesi alınmamış/);
  assert.equal(ok('odeme-alindi', 'kargoda'), true);
  // Ödenmiş sipariş beklemeye alınır, ödeme durumu değişmez; beklemeden geri dönülür.
  assert.equal(ok('odeme-alindi', 'beklemede'), true);
  assert.equal(S.paymentAfter('beklemede', 'odendi'), 'odendi');
  assert.equal(S.paymentAfter('iptal', 'odendi'), 'odendi');
  assert.equal(S.paymentAfter('iade-edildi', 'odendi'), 'iade');
  assert.equal(S.paymentAfter('onaylandi', 'bekliyor'), 'odendi');
  assert.equal(S.paymentAfter('odeme-bekleniyor', 'odendi'), 'bekliyor', 'geri al');
  assert.equal(ok('beklemede', 'odeme-alindi'), true);
  // Onay bekleyen durumlara yalnız ödenmemiş sipariş.
  assert.equal(ok('odeme-bekleniyor', 'telefon-onayi', 'bekliyor'), true);
  assert.equal(ok('odeme-alindi', 'onay-bekliyor', 'odendi'), false);
  // Teslimden yalnız iade; iade son durum; iptalden yalnız yeniden aç.
  for (const d of ['teslim-edildi', 'magazadan-teslim']) assert.deepEqual(S.nextStatuses(d, 'odendi'), ['iade-edildi']);
  assert.deepEqual(S.nextStatuses('iade-edildi', 'iade'), []);
  assert.deepEqual(S.nextStatuses('iptal', 'odendi'), ['odeme-bekleniyor']);
  // Bugünkü geçişler korunur.
  assert.equal(ok('kargoda', 'iptal'), true);
  assert.equal(ok('odeme-alindi', 'odeme-bekleniyor'), true);
  assert.equal(ok('kargoda', 'teslim-edildi'), true);
  // Kargodan hazırlığa geri alınmaz; mağazadan teslim yalnız "teslime hazır"dan; kargo teslimi yalnız kargodan.
  assert.equal(ok('kargoda', 'odeme-alindi'), false);
  assert.equal(ok('odeme-alindi', 'magazadan-teslim'), false);
  assert.equal(ok('magazada-hazir', 'magazadan-teslim'), true);
  assert.equal(ok('odeme-alindi', 'teslim-edildi'), false);
  assert.equal(ok('odeme-alindi', 'iade-edildi'), false, 'iade yalnız gönderilmiş/teslim edilmiş siparişte');
  assert.equal(ok('kargoda', 'kargoda'), false);
});

test('e-posta kuralı: bugünküler + iade; ara durumlar e-posta göndermez; tek kargo e-postası', () => {
  const k = S.mailKindFor;
  assert.equal(k('odeme-bekleniyor', 'odeme-alindi', 'bekliyor'), 'odeme-alindi');
  assert.equal(k('odeme-bekleniyor', 'onaylandi', 'bekliyor'), 'odeme-alindi', 'ödemeyi ilk kez alınmış yazan geçiş');
  for (const t of ['onaylandi', 'uretimde', 'montajda', 'tedarikte', 'beklemede', 'magazada-hazir']) assert.equal(k('odeme-alindi', t, 'odendi'), null, t);
  for (const t of ['onay-bekliyor', 'telefon-onayi', 'beklemede']) assert.equal(k('odeme-bekleniyor', t, 'bekliyor'), null, t);
  assert.equal(k('odeme-alindi', 'kargoda', 'odendi'), 'kargoda');
  assert.equal(k('kargoda', 'dagitimda', 'odendi'), null, 'dağıtımda e-posta yok');
  assert.equal(k('dagitimda', 'sevk-edildi', 'odendi'), 'kargoda', 'aynı tür: UNIQUE ile tek e-posta');
  assert.equal(k('kargoda', 'teslim-edildi', 'odendi'), 'teslim-edildi');
  assert.equal(k('magazada-hazir', 'magazadan-teslim', 'odendi'), 'teslim-edildi', 'tek teşekkür türü');
  assert.equal(k('kargoda', 'iptal', 'odendi'), 'iptal');
  assert.equal(k('teslim-edildi', 'iade-edildi', 'odendi'), 'iade');
  assert.deepEqual(S.STATUS_MAIL_KINDS.sort(), ['iade', 'iptal', 'kargoda', 'odeme-alindi', 'teslim-edildi']);
});

test('takip bağlantısı ve operatör notu doğrulaması', () => {
  assert.equal(S.cleanTrackingUrl('https://takip.ornek.com/g?no=1'), 'https://takip.ornek.com/g?no=1');
  assert.equal(S.cleanTrackingUrl(''), '');
  for (const bad of ['http://takip.ornek.com/', 'javascript:alert(1)', 'JAVASCRIPT:alert(1)', 'data:text/html,x', 'https://a.com/"x', 'https://u:p@a.com/', `https://a.com/${'x'.repeat(300)}`, '//a.com/x']) {
    assert.equal(S.cleanTrackingUrl(bad), null, bad);
  }
  assert.equal(S.cleanTrackingNo(' AB-12<script> '), 'AB-12script');
  assert.ok(S.cleanOperatorNote('').error);
  assert.ok(S.cleanOperatorNote('x'.repeat(1001)).error);
  assert.equal(S.cleanOperatorNote(' Müşteri aradı\r\nyarın gelecek ').value, 'Müşteri aradı\nyarın gelecek');
  assert.equal(S.canEditTracking('beklemede', 'odendi'), true);
  assert.equal(S.canEditTracking('odeme-bekleniyor', 'bekliyor'), false);
  assert.equal(S.canEditTracking('iade-edildi', 'iade'), false);
  assert.equal(S.canEditTracking('iptal', 'odendi'), false);
});

test('panel ve uçlar: yalnız yönetici, gruplu liste + TAMAM, SMS yok, notlar müşteriye girmez', () => {
  const route = read('app/api/admin/[action]/route.js');
  const guard = route.indexOf("if (st.state !== 'ok') return fail(401");
  const origin = route.indexOf('if (!sameOrigin(request)) return fail(403');
  assert.ok(guard > 0 && origin > 0);
  for (const a of ["action === 'order-status'", "action === 'order-tracking'", "action === 'order-note'"]) assert.ok(route.indexOf(a) > guard, `${a} yetki denetiminden sonra`);
  // audit kaydında not metni yok (yalnız sipariş no ve not kimliği).
  assert.match(route, /audit\('order_note_add', \{ kind: 'admin', id: st\.admin\.id, ip: st\.ip, meta: \{ orderNo, note: r\.id \} \}\)/);
  const ui = read('components/AdminOrders.js');
  assert.match(ui, /<optgroup/);
  assert.match(ui, />TAMAM</);
  assert.match(ui, /Bildirim seçenekleri/);
  assert.match(ui, /Operatör Notları \(\{list\.length\}\)/);
  assert.match(ui, /Gönderi takip bilgisi ekle/);
  assert.doesNotMatch(ui, /\bSMS\b/i, 'SMS kutusu yok');
  assert.match(ui, /to === 'iade-edildi' && !window\.confirm/);
  assert.match(ui, /to === 'iptal' && !window\.confirm/);
  // Ödenmemiş siparişi ödemeyi alınmış yazan duruma alırken uyarı ve onay penceresi (e-posta kutusundan bağımsız).
  assert.equal(S.paidWarning(true), 'Bu durum ödemeyi alınmış olarak kaydeder (müşteriye "Ödeme alındı" e-postası gider, muhasebeye aktarılır).');
  assert.equal(S.paidWarning(false), 'Bu durum ödemeyi alınmış olarak kaydeder (müşteriye e-posta gönderilmez, muhasebeye aktarılır).');
  assert.equal((ui.match(/paidWarning\(kind \? mail : false\)/g) || []).length, 2, 'uyarı ve onay penceresi kutunun durumuna göre');
  assert.doesNotMatch(ui, /'Ödeme alındı'/, 'e-posta adı tek tırnakla yazılmaz');
  assert.equal(S.statusListText(S.RECEIPT_STATUSES), 'Ödeme Bekleniyor, Onay Bekliyor, Telefon Onayı Alınacak');
  assert.match(read('app/admin/siparisler/page.js'), /statusListText\(RECEIPT_STATUSES\)/);
  assert.doesNotMatch(read('app/admin/siparisler/page.js'), /Telefon Onayı Alınacak/, 'durum adları elle yazılmaz');
  assert.match(read('app/siparis/[no]/page.js'), /!statusDef\(o\.status\)\?\.pickup && <Carriers/);
  assert.match(ui, /const marksPaid = Boolean\(def && def\.paid === true && state\.paymentStatus !== 'odendi'\)/);
  assert.match(ui, /marksPaid && !window\.confirm/);
  assert.match(read('app/globals.css'), /\.pk-order-filter > \.pk-chip\{align-self:flex-start/);
  // Dekont uyarısı bağlantısı ödemesi beklenen üç durumu kapsayan süzgece gider.
  assert.match(read('app/admin/page.js'), /siparisler\?grup=\$\{PAY_WAIT_FILTER\.id\}/);
  assert.doesNotMatch(read('app/admin/page.js'), /durum=odeme-bekleniyor/);
  const list = read('app/admin/siparisler/page.js');
  assert.match(list, /\?grup=\$\{g\.id\}/);
  // Müşteri tarafı: sipariş sayfası, e-posta, satıcı bildirimi ve Bizimhesap operatör notlarına dokunmaz.
  for (const f of ['app/siparis/[no]/page.js', 'lib/customer-mail.js', 'lib/customer-mail-tasks.js', 'lib/order-format.js', 'lib/order-tasks.js']) assert.doesNotMatch(read(f), /order_notes|\.notes\b|notesOf|operatör not/i, f);
  const shop = read('lib/shop.js');
  assert.match(shop, /export async function orderForViewer[\s\S]*?shape\(o, await itemsOf\(\[o\.id\]\)\)/);
  assert.doesNotMatch(shop.slice(shop.indexOf('function shape('), shop.indexOf('const itemsOf')), /notes/);
  assert.match(read('app/siparis/[no]/page.js'), /İade edildi/);
});

test('CLAUDE.md ve taşıma notu', () => {
  const md = read('CLAUDE.md');
  assert.match(md, /Sipariş durumları \(Emre'nin kararı, 2026-12-28[;)][\s\S]*lib\/order-status\.js/);
  assert.match(read('docs/siparis-durumlari.md'), /atalarmarine/);
});

const url = process.env.TEST_DATABASE_URL;
test('veritabanı: durum, ödeme, e-posta kuyruğu, yorum, Bizimhesap, notlar, takip, şema iki kez', { skip: !url && 'TEST_DATABASE_URL yok' }, async () => {
  process.env.DATABASE_URL = url;
  const { query, one, many, pool } = await import('../lib/db.js');
  const { migrate } = await import('../scripts/migrate.mjs');
  await migrate();
  await migrate(); // şema iki kez çalışır
  const shop = await import('../lib/shop.js');
  const { encryptJson } = await import('../lib/crypto.js');
  const { saveReview } = await import('../lib/reviews.js');
  const stamp = Date.now().toString().slice(-5);
  const nos = [];
  const mk = async (n, status = 'odeme-bekleniyor', pay = 'bekliyor') => {
    const no = `PK-261228-${stamp}${n}`;
    nos.push(no);
    const r = await one("INSERT INTO orders (order_no, status, payment_method, payment_status, total, customer_enc) VALUES ($1, $2, 'havale', $3, 1000, 'x') RETURNING id", [no, status, pay]);
    await query('UPDATE orders SET customer_enc = $2 WHERE id = $1', [r.id, encryptJson({ name: 'Ayşe Deneme', email: 'ayse@example.com' }, `${shop.CUSTOMER_CTX}:${r.id}`)]);
    return { no, id: r.id };
  };
  const mails = async (id) => (await many('SELECT kind FROM order_mails WHERE order_id = $1 ORDER BY id', [id])).map((m) => m.kind);
  const row = (id) => one('SELECT status, payment_status, paid_at, tracking, carrier, tracking_url FROM orders WHERE id = $1', [id]);
  try {
    // Eski sabit CASE hatası: ödenmiş sipariş beklemeye alınınca 'odendi' kalır.
    const a = await mk(1);
    assert.deepEqual(await shop.setOrderStatus(a.no, 'kargoda'), { invalid: true, error: S.moveProblem('odeme-bekleniyor', 'kargoda', 'bekliyor') }, 'ödenmemişte kargo: 409');
    assert.ok((await shop.setOrderStatus(a.no, 'odeme-alindi')).id);
    assert.equal((await row(a.id)).payment_status, 'odendi');
    assert.ok((await shop.setOrderStatus(a.no, 'beklemede')).id);
    const r1 = await row(a.id);
    assert.equal(r1.payment_status, 'odendi');
    assert.ok(r1.paid_at);
    assert.ok((await shop.setOrderStatus(a.no, 'uretimde')).id);
    // Takip bilgisi: http/javascript reddedilir; lojistikte https kaydedilir; firma değişince bağlantı silinir.
    assert.equal((await shop.setOrderTracking(a.no, { carrier: 'lojistik', tracking: 'LJ 1', trackingUrl: 'javascript:alert(1)' })).bad, true);
    assert.equal((await shop.setOrderTracking(a.no, { carrier: 'lojistik', tracking: 'LJ 1', trackingUrl: 'http://x.com/a' })).bad, true);
    assert.equal((await shop.setOrderTracking(a.no, { carrier: 'yurtici', trackingUrl: 'https://x.com/a' })).bad, true, 'bağlantı yalnız lojistikte');
    assert.equal((await shop.setOrderTracking(a.no, { carrier: 'lojistik', tracking: 'LJ 1', trackingUrl: 'https://takip.ornek.com/a?b=1' })).tracking_url, 'https://takip.ornek.com/a?b=1');
    assert.equal((await shop.setOrderTracking(a.no, { carrier: 'aras' })).tracking_url, null);
    // Kargo → dağıtım → sevk: tek kargo e-postası; teslim: tek teşekkür; ödeme alındı bir kez.
    await shop.setOrderStatus(a.no, 'kargoda');
    await shop.setOrderStatus(a.no, 'dagitimda');
    await shop.setOrderStatus(a.no, 'sevk-edildi');
    await shop.setOrderStatus(a.no, 'teslim-edildi');
    assert.deepEqual(await mails(a.id), ['odeme-alindi', 'kargoda', 'teslim-edildi']);
    assert.equal((await shop.setOrderStatus(a.no, 'odeme-alindi')).invalid, true, 'teslimden yalnız iade');
    await shop.setOrderStatus(a.no, 'iade-edildi');
    assert.equal((await row(a.id)).payment_status, 'iade');
    assert.deepEqual(await mails(a.id), ['odeme-alindi', 'kargoda', 'teslim-edildi', 'iade']);
    assert.equal((await shop.setOrderStatus(a.no, 'odeme-bekleniyor')).invalid, true, 'iade son durum');
    assert.equal((await shop.setOrderTracking(a.no, { tracking: 'X1' })).invalid, true, 'iadede takip eklenmez');

    // notify:false → satır eklenmez.
    const b = await mk(2);
    await shop.setOrderStatus(b.no, 'onaylandi', { notify: false });
    assert.equal((await row(b.id)).payment_status, 'odendi');
    await shop.setOrderStatus(b.no, 'magazada-hazir');
    await shop.setOrderStatus(b.no, 'magazadan-teslim', { notify: false });
    assert.deepEqual(await mails(b.id), []);

    // Yorum: mağazadan teslimde yazılır, onaylandı'da 403.
    const c = await mk(3, 'onaylandi', 'odendi');
    const v = { productId: '00000000-0000-0000-0000-000000000000', rating: 5, title: '', body: 'x'.repeat(30), name: 'A.' };
    assert.equal((await saveReview({ id: c.id, status: 'onaylandi' }, v)).status, 403);
    const res = await saveReview({ id: b.id, status: 'magazadan-teslim' }, v);
    assert.notEqual(res.error, 'Yalnız teslim edilmiş siparişlerdeki ürünler değerlendirilebilir.', 'teslim denetiminden geçer (ürün siparişte olmadığı için ayrıca reddedilir)');

    // Bizimhesap: ödenmiş "Onaylandı" aktarılır; iptal/iade ve ödenmemiş aktarılmaz.
    const d = await mk(4, 'odeme-bekleniyor', 'bekliyor');
    const e = await mk(5, 'iptal', 'odendi');
    await query("UPDATE orders SET paid_at = now(), bh_tries = 0 WHERE id = ANY($1)", [[c.id, e.id]]);
    const pushed = [];
    const http = await import('node:http');
    const srv = http.createServer((req, res2) => {
      let body = '';
      req.on('data', (x) => (body += x));
      req.on('end', () => {
        pushed.push(body);
        res2.setHeader('content-type', 'application/json');
        res2.end(JSON.stringify({ guid: `g-${pushed.length}` }));
      });
    });
    await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
    Object.assign(process.env, { BIZIMHESAP_FIRM_ID: 'firm', BIZIMHESAP_URL: `http://127.0.0.1:${srv.address().port}/add`, SMTP_HOST: '' });
    await query("UPDATE orders SET bh_guid = 'eski' WHERE bh_guid IS NULL AND NOT (id = ANY($1))", [[c.id, d.id, e.id]]);
    const { processOrderTasks } = await import('../lib/order-tasks.js');
    await processOrderTasks(() => {});
    srv.close();
    delete process.env.BIZIMHESAP_FIRM_ID;
    assert.ok((await row(c.id)) && (await one('SELECT bh_guid FROM orders WHERE id = $1', [c.id])).bh_guid, 'onaylandı aktarıldı');
    assert.equal((await one('SELECT bh_guid FROM orders WHERE id = $1', [d.id])).bh_guid, null);
    assert.equal((await one('SELECT bh_guid FROM orders WHERE id = $1', [e.id])).bh_guid, null);

    // Operatör notu: şifreli, yönetici listesinde açık, müşteri görünümünde yok.
    const note = 'Müşteri telefonla aradı: GIZLI-NOT-123';
    const n = await shop.addOrderNote(c.no, note, null);
    assert.equal(n.body, note);
    assert.ok((await shop.addOrderNote(c.no, '', null)).error);
    const enc = await one('SELECT body_enc FROM order_notes WHERE id = $1', [n.id]);
    assert.ok(!enc.body_enc.includes('GIZLI'), 'şifreli');
    const adm = (await shop.adminOrders(null, c.no)).find((o) => o.orderNo === c.no);
    assert.deepEqual(adm.notes.map((x) => x.body), [note]);
    assert.equal(adm.statusLabel, 'Onaylandı');
    const key = 'k'.repeat(32);
    await query("UPDATE orders SET access_hash = encode(sha256($2::bytea), 'hex') WHERE id = $1", [c.id, key]);
    const view = await shop.orderForViewer(c.no, { key });
    assert.ok(view && !JSON.stringify(view).includes('GIZLI'), 'müşteri görünümünde not yok');
    const pw = await shop.adminOrders(null, '', 'odeme');
    assert.ok(pw.some((o) => o.orderNo === d.no) && pw.every((o) => S.RECEIPT_STATUSES.includes(o.status) && o.paymentStatus !== 'odendi'), 'ödemesi beklenenler süzgeci');
    const grp = await shop.adminOrders(null, '', 'iptal');
    assert.ok(grp.some((o) => o.orderNo === a.no) && grp.every((o) => S.groupOf(o.status) === 'iptal'));
    // Eski kayıt: CHECK NOT VALID → eski 'bekliyor' durumu kalabilir; yeni geçersiz durum yazılamaz.
    await assert.rejects(query('UPDATE orders SET status = $2 WHERE id = $1', [d.id, 'uydurma']));
  } finally {
    await query('DELETE FROM orders WHERE order_no = ANY($1)', [nos]);
    await pool().end();
  }
});
