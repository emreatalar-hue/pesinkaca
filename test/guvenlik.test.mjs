// Güvenlik işleri: yönetici hesap kilidi, satıcı bildiriminde kişisel veri olmaması, şifremi unuttum, sipariş takibi, adım çizelgesi.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

process.env.DATA_KEYS = `k1:${randomBytes(32).toString('base64')}`;
process.env.INDEX_KEY = randomBytes(32).toString('base64');

const { encrypt, encryptJson, sha256 } = await import('../lib/crypto.js');

test('yönetici: hesap geneli kilit (15 dakikada 10 hata → 15 dk), kilitliyken doğru parola da reddedilir', async () => {
  const { checkPassword, isLocked } = await import('../lib/accounts.js');
  const { memoryLockStore, ADMIN_ACCOUNT_RULE, ACCOUNT_RULE, accountLockKey } = await import('../lib/login-lock.js');
  const { hashPassword } = await import('../lib/password.js');
  assert.deepEqual(ADMIN_ACCOUNT_RULE, { max: 10, window: 15, lock: 15 });
  assert.equal(ACCOUNT_RULE.max, 30, 'müşteri kuralı değişmedi');
  let t = 9_000_000;
  const locks = memoryLockStore({ now: () => t });
  const hash = await hashPassword('Doğru-parola-123');
  const users = { admin: { id: 'a1', password_hash: hash, totp_enabled: false }, customer: { id: 'c1', password_hash: hash, totp_enabled: false } };
  const find = async (kind, login) => (login === 'x' ? users[kind] : null);
  const ipOf = (i) => `198.51.100.${i + 1}`;
  const login = (kind, pw, ip, who = 'x') => checkPassword(kind, who, pw, ip, { find, locks });
  for (let i = 0; i < 9; i++) assert.equal(await login('admin', 'yanlis', ipOf(i)), null);
  assert.equal((await login('admin', 'Doğru-parola-123', '203.0.113.20'))?.id, 'a1', '9 hatada giriş açık');
  await login('admin', 'yanlis', ipOf(9)); // 10. hata (farklı adres)
  assert.ok(await locks.isLocked(accountLockKey('admin', 'a1')));
  assert.equal(await login('admin', 'Doğru-parola-123', '203.0.113.20'), null, 'kilitliyken doğru parola da reddedilir');
  assert.ok(await isLocked('admin', 'a1', '203.0.113.20', locks), 'ikinci adım ucu da hesap kilidini görür');
  // Kilitli hesap ile olmayan hesap aynı sonucu verir (null): hesabın varlığı sızmaz.
  assert.equal(await login('admin', 'Doğru-parola-123', '203.0.113.20', 'yok'), null);
  t += 15 * 60_000 + 1;
  assert.equal((await login('admin', 'Doğru-parola-123', '203.0.113.20'))?.id, 'a1', 'kilit 15 dk sonra kalkar');
  // Pencere 15 dakika: hatalar 15 dakikadan uzun sürede yayılırsa kilit oluşmaz.
  const l2 = memoryLockStore({ now: () => t });
  for (let i = 0; i < 9; i++) await checkPassword('admin', 'x', 'yanlis', ipOf(i), { find, locks: l2 });
  t += 16 * 60_000;
  await checkPassword('admin', 'x', 'yanlis', ipOf(20), { find, locks: l2 });
  assert.equal((await checkPassword('admin', 'x', 'Doğru-parola-123', '203.0.113.20', { find, locks: l2 }))?.id, 'a1');
  // Müşteride 10 hata hesabı kilitlemez (eşik 30).
  const l3 = memoryLockStore({ now: () => t });
  for (let i = 0; i < 10; i++) await checkPassword('customer', 'x', 'yanlis', ipOf(i), { find, locks: l3 });
  assert.equal((await checkPassword('customer', 'x', 'Doğru-parola-123', '203.0.113.20', { find, locks: l3 }))?.id, 'c1');
});

test('satıcı bildirimleri: müşteri kişisel verisi yok, panel bağlantısı var', async () => {
  const { orderMailText, receiptMailText, adminOrderUrl } = await import('../lib/order-format.js');
  const x = {
    o: { id: 'u1', order_no: 'PK-261216-00042', total: '12000.00', status: 'odeme-bekleniyor', created_at: '2026-12-16T10:00:00Z' },
    c: { name: 'Ayşe Yılmaz', phone: '05329998877', email: 'ayse@ornek.com', city: 'İzmir', district: 'Karşıyaka', address: 'Gizli Sok. No 9', invoice: 'kurumsal', company: 'Gizli Ltd', taxOffice: 'Karşıyaka', taxNo: '1234567890', note: 'kapıya bırakın' },
    items: [{ sku: 'CKK45', name: 'Kırma Makinesi', unit_price: '6000.00', quantity: 2 }],
  };
  const t = orderMailText(x, 'https://pesinkaca.com/', { accounts: [], missing: true });
  for (const secret of ['Ayşe', 'Yılmaz', 'ayse@ornek.com', '9998877', 'Gizli', 'Karşıyaka', '1234567890', 'kapıya']) assert.ok(!t.includes(secret), `e-postada "${secret}" olmamalı`);
  assert.match(t, /PK-261216-00042/);
  assert.match(t, /Kırma Makinesi \(Kod: CKK45\) · 2 adet/);
  assert.match(t, /12\.000 TL/);
  assert.ok(t.includes('https://pesinkaca.com/admin/siparisler?no=PK-261216-00042'));
  assert.equal(adminOrderUrl('https://a.co/', 'PK-1'), 'https://a.co/admin/siparisler?no=PK-1');
  const r = receiptMailText(x.o, 2, 'PDF · 120 KB', 'https://pesinkaca.com');
  assert.match(r, /2\. dekont/);
  assert.ok(r.includes('https://pesinkaca.com/admin/siparisler?no=PK-261216-00042'));
  assert.ok(!/Ayşe|ayse@/.test(r));
});

test('şifremi unuttum: belirteç yalnız özetle saklanır, hesap yoksa e-posta gitmez', async () => {
  const { processResetRequest, validResetToken, resetMail, resetEmailKey, RESET_TTL_MIN } = await import('../lib/password-reset.js');
  assert.equal(RESET_TTL_MIN, 30);
  const sent = [];
  const queries = [];
  const db = { query: async (sql, params) => queries.push({ sql, params }) };
  const send = async (m) => sent.push(m);
  const env = { MUSTERI_EPOSTA_GONDEREN: 'bilgi@pesinkaca.com' };
  const find = async (kind, email) => (kind === 'customer' && email === 'emre@ornek.com' ? { id: 'u-1' } : null);
  assert.equal(await processResetRequest('yok@ornek.com', { find, send, db, base: 'https://pesinkaca.com', env }), false);
  assert.equal(sent.length, 0);
  assert.equal(queries.length, 0);
  assert.equal(await processResetRequest('  Emre@Ornek.com ', { find, send, db, base: 'https://pesinkaca.com/', env }), true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'emre@ornek.com');
  assert.equal(sent[0].from, 'bilgi@pesinkaca.com');
  const token = /\/sifre-yenile\?t=([A-Za-z0-9_-]+)/.exec(sent[0].text)[1];
  assert.ok(validResetToken(token));
  assert.ok(sent[0].html.includes(token));
  const insert = queries.find((q) => q.sql.startsWith('INSERT INTO password_resets'));
  assert.equal(insert.params[0], sha256(token), 'veritabanına özet yazılır');
  assert.ok(!insert.params.includes(token), 'düz belirteç veritabanına yazılmaz');
  assert.equal(insert.params[2], 30);
  assert.ok(queries[0].sql.startsWith('DELETE FROM password_resets WHERE user_id'), 'önceki bağlantılar geçersiz');
  // Gönderim hatası dışarı taşmaz.
  assert.equal(await processResetRequest('emre@ornek.com', { find, send: async () => { throw new Error('SMTP 550 emre@ornek.com'); }, db, env }), false);
  assert.ok(!validResetToken('kisa'));
  assert.ok(!validResetToken(`${'a'.repeat(42)}$`));
  assert.match(resetMail('https://x.co/sifre-yenile?t=abc').text, /30 dakika/);
  assert.equal(resetEmailKey('A@B.co'), resetEmailKey(' a@b.co '));
  assert.ok(!resetEmailKey('a@b.co').includes('a@b.co'), 'hız sınırı anahtarında düz e-posta yok');
});

test('sipariş takibi: e-posta eşleşirse erişim anahtarlı bağlantı; hatada tek metin ve kilit', async () => {
  const { trackOrder, normalizeOrderNo, TRACK_FAILED, trackLockKey } = await import('../lib/order-track.js');
  const { memoryLockStore } = await import('../lib/login-lock.js');
  assert.equal(normalizeOrderNo(' pk-261216-01234 '), 'PK-261216-01234');
  assert.equal(normalizeOrderNo('PK26121601234'), 'PK-261216-01234');
  assert.equal(normalizeOrderNo("PK-261216-0123'; DROP"), '');
  const id = '6f1c2b8e-1111-4222-8333-944455556666';
  const key = 'erisim-anahtari-ornek-1234567890';
  const orders = {
    'PK-261216-01234': { id, order_no: 'PK-261216-01234', user_id: null, customer_enc: encryptJson({ email: 'musteri@ornek.com', name: 'X' }, `orders.customer:${id}`), access_key_enc: encrypt(key, `orders.access_key:${id}`) },
    'PK-261216-05555': { id: 'b2', order_no: 'PK-261216-05555', user_id: 'u9', customer_enc: encryptJson({ email: 'uye@ornek.com' }, 'orders.customer:b2'), access_key_enc: null },
    'PK-261216-06666': { id: 'b3', order_no: 'PK-261216-06666', user_id: null, customer_enc: encryptJson({ email: 'eski@ornek.com' }, 'orders.customer:b3'), access_key_enc: null },
  };
  let t = 1_000_000;
  const locks = memoryLockStore({ now: () => t });
  const load = async (no) => orders[no] || null;
  const q = (no, email) => trackOrder(no, email, { load, locks });
  assert.deepEqual(await q('pk-261216-01234', ' Musteri@Ornek.com'), { next: `/siparis/PK-261216-01234?k=${key}` });
  assert.deepEqual(await q('PK-261216-01234', 'baska@ornek.com'), { error: TRACK_FAILED });
  assert.deepEqual(await q('PK-261216-09999', 'musteri@ornek.com'), { error: TRACK_FAILED }, 'olmayan sipariş aynı yanıt');
  assert.deepEqual(await q('bozuk', 'musteri@ornek.com'), { error: TRACK_FAILED });
  assert.deepEqual(await q('PK-261216-05555', 'uye@ornek.com'), { next: '/giris', login: true });
  assert.deepEqual(await q('PK-261216-06666', 'eski@ornek.com'), { contact: true });
  // 5 hatada sipariş numarası 15 dk kilitlenir: doğru e-posta da kabul edilmez.
  for (let i = 0; i < 4; i++) await q('PK-261216-01234', `x${i}@ornek.com`);
  assert.ok(await locks.isLocked(trackLockKey('PK-261216-01234')));
  assert.deepEqual(await q('PK-261216-01234', 'musteri@ornek.com'), { error: TRACK_FAILED });
  // Olmayan sipariş numarası da aynı şekilde kilitlenir (kilit varlığı ele vermez).
  for (let i = 0; i < 5; i++) await q('PK-261216-09999', `x${i}@ornek.com`);
  assert.ok(await locks.isLocked(trackLockKey('PK-261216-09999')));
  t += 15 * 60_000 + 1;
  assert.ok((await q('PK-261216-01234', 'musteri@ornek.com')).next);
});

test('sipariş adım çizelgesi', async () => {
  const { orderSteps } = await import('../lib/order-steps.js');
  const { STATUS } = await import('../lib/shop-rules.js');
  const states = (s) => orderSteps(s).steps.map((x) => x.state).join(',');
  assert.equal(states('odeme-bekleniyor'), 'current,todo,todo,todo');
  assert.equal(states('odeme-alindi'), 'done,current,todo,todo');
  assert.equal(states('kargoda'), 'done,done,current,todo');
  assert.equal(states('teslim-edildi'), 'done,done,done,current');
  assert.deepEqual(orderSteps('iptal'), { cancelled: true, steps: [] });
  assert.deepEqual(orderSteps('odeme-bekleniyor').steps.map((x) => x.label), ['Sipariş alındı', 'Ödeme alındı', 'Kargoda', 'Teslim edildi']);
  for (const s of Object.keys(STATUS)) assert.ok(orderSteps(s).cancelled || orderSteps(s).refunded || orderSteps(s).steps.length === 4, `bilinen durum: ${s}`);
  assert.deepEqual(orderSteps('iade-edildi'), { cancelled: false, refunded: true, steps: [] });
  assert.equal(states('magazada-hazir'), 'done,done,current,todo');
  assert.deepEqual(orderSteps('magazadan-teslim').steps.map((x) => x.label), ['Sipariş alındı', 'Ödeme alındı', 'Teslime hazır', 'Teslim edildi']);
  assert.equal(states('beklemede'), 'current,todo,todo,todo');
  assert.equal(orderSteps('beklemede', { paid: true }).steps.map((x) => x.state).join(','), 'done,current,todo,todo');
});
