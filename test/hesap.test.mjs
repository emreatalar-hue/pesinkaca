// Favoriler, kayıtlı adres / fatura bilgisi ve misafir siparişlerin hesaba bağlanması (veritabanı gerektirmeyen denetimler).
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';

process.env.DATA_KEYS = `k1:${randomBytes(32).toString('base64')}`;
process.env.INDEX_KEY = randomBytes(32).toString('base64');

const src = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8');
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

test('favori kuralları: yalnız uuid, tekrar yok, en çok 100, dolu listeye eklenmez', async () => {
  const { cleanFavIds, toggleFav, FAV_MAX } = await import('../lib/favorite-rules.js');
  assert.equal(FAV_MAX, 100);
  assert.deepEqual(cleanFavIds([A, A.toUpperCase(), 'x', "1' OR 1=1", null, B]), [A, B]);
  const many = Array.from({ length: 150 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
  assert.equal(cleanFavIds(many).length, 100);
  assert.deepEqual(toggleFav([A], B), { list: [B, A], full: false, on: true });
  assert.deepEqual(toggleFav([A, B], A), { list: [B], full: false, on: false });
  assert.equal(toggleFav(many.slice(0, 100), A).full, true);
  assert.deepEqual(toggleFav([A], 'gecersiz').list, [A]);
});

test('kayıtlı adres / fatura: ödeme formuyla aynı kurallar ve aynı hata metinleri', async () => {
  const { validateCustomer, validateSavedAddress, validateSavedInvoice } = await import('../lib/shop-rules.js');
  const base = { name: 'Ayşe Yılmaz', phone: '0532 123 45 67', email: 'a@ornek.com', city: 'İzmir', district: 'Bornova', address: 'Kazımdirik Mah. 372 Sok. No 5', consent: true };
  const cases = [{}, { name: 'Ayşe' }, { phone: '123' }, { city: 'x' }, { district: '' }, { address: 'kısa' }];
  for (const c of cases) {
    const order = validateCustomer({ ...base, ...c });
    const saved = validateSavedAddress({ ...base, ...c });
    assert.equal(saved.error, order.error, JSON.stringify(c));
    if (!order.error) for (const k of ['name', 'phone', 'city', 'district', 'address']) assert.equal(saved.value[k], order.value[k]);
  }
  assert.equal(validateSavedAddress({ ...base, address: '<b>Kazımdirik</b> Mah. 372 Sok.' }).value.address.includes('<'), false);
  const invCases = [{ invoice: 'bireysel', company: 'X Ltd', taxNo: '1' }, { invoice: 'kurumsal' }, { invoice: 'kurumsal', company: 'Örnek Ltd' }, { invoice: 'kurumsal', company: 'Örnek Ltd', taxOffice: 'Karşıyaka', taxNo: '123' }, { invoice: 'kurumsal', company: 'Örnek Ltd', taxOffice: 'Karşıyaka', taxNo: '1234567890' }];
  for (const c of invCases) {
    const order = validateCustomer({ ...base, ...c });
    const saved = validateSavedInvoice(c);
    assert.equal(saved.error, order.error, JSON.stringify(c));
    if (!order.error) for (const k of ['invoice', 'company', 'taxOffice', 'taxNo']) assert.equal(saved.value[k], order.value[k]);
  }
  // Ödeme formu davranışı değişmedi.
  assert.deepEqual(Object.keys(validateCustomer(base).value), ['name', 'phone', 'email', 'city', 'district', 'address', 'note', 'invoice', 'company', 'taxOffice', 'taxNo']);
  assert.match(validateCustomer({ ...base, email: 'x' }).error, /e-posta/);
  assert.match(validateCustomer({ ...base, consent: false }).error, /onaylayın/);
});

test('kayıtlı bilgiler şifreli ve kullanıcıya bağlı bağlamla saklanır; SQL parametreli ve kullanıcı kimliğiyle sınırlı', async () => {
  const s = await src('lib/saved-info.js');
  assert.match(s, /customer_addresses\.data:\$\{userId\}/);
  assert.match(s, /customer_invoices\.data:\$\{userId\}/);
  assert.match(s, /encryptJson\(v\.value, addrCtx\(userId\)\)/);
  // Düzenleme / silme / varsayılan sorgularında kullanıcı kimliği her zaman koşulda.
  for (const m of s.matchAll(/(UPDATE|DELETE FROM) customer_addresses[^']*'/g)) assert.match(m[0], /user_id = \$\d/, m[0]);
  assert.doesNotMatch(s, /\$\{(?!userId\}|ADDRESS_MAX)[^}]*\}[^`]*(WHERE|VALUES)/, 'SQL metnine girdi eklenmez');
  const { encryptJson, decryptJson } = await import('../lib/crypto.js');
  const enc = encryptJson({ address: 'Gizli Sok. 5' }, `customer_addresses.data:${A}`);
  assert.doesNotMatch(enc, /Gizli/);
  assert.throws(() => decryptJson(enc, `customer_addresses.data:${B}`), 'başka kullanıcının bağlamıyla çözülmez');
  const schema = await src('db/schema.sql');
  for (const t of ['favorites', 'customer_addresses', 'customer_invoices', 'order_link_tokens']) assert.match(schema, new RegExp(`CREATE TABLE IF NOT EXISTS ${t} `));
  assert.match(schema, /ALTER TABLE orders ADD COLUMN IF NOT EXISTS email_bidx text;/);
  const fav = await src('lib/favorites.js');
  for (const m of fav.matchAll(/FROM favorites[^`']*/g)) assert.match(m[0], /user_id = \$1/);
});

test('hesap uçları: Origin denetimi, hız sınırı, oturum; kullanıcı kimliği istekten alınmaz', async () => {
  const r = await src('app/api/hesap/[action]/route.js');
  assert.match(r, /if \(!sameOrigin\(request\)\) return fail\(403/);
  assert.match(r, /rateLimit\(`hesap:\$\{me\.id\}`/);
  assert.match(r, /rateLimit\(`fav-products:\$\{ip\}`/);
  assert.match(r, /rateLimit\(`order-link:\$\{me\.id\}`, 3, 3600\)/);
  assert.doesNotMatch(r, /body\.(userId|user_id)/);
  assert.match(r, /if \(!me\) return fail\(401/);
  // Misafir sipariş bağlama isteği: sipariş olsun olmasın aynı yanıt; iş yanıttan sonra (after) yapılır.
  const linkCase = r.slice(r.indexOf("case 'siparis-bagla-iste'"), r.indexOf("case 'siparis-bagla-onay'"));
  assert.match(linkCase, /after\(\(\) => requestOrderLink\(me\)/);
  assert.match(linkCase, /return okJson\(\{ message: LINK_SENT_TEXT \}\)/);
  assert.doesNotMatch(linkCase, /fail\(400|count/);
  const order = await src('app/api/shop/[action]/route.js');
  assert.match(order, /me && body\.saveAddress === true/);
});

test('misafir sipariş bağlama: e-posta ayarı yoksa kapalı; bağlantı hesabın e-postasına; belirtecin yalnız özeti yazılır', async () => {
  const g = await import('../lib/guest-orders.js');
  const { sha256 } = await import('../lib/crypto.js');
  const env = { SMTP_HOST: 'h', SMTP_USER: 'u', SMTP_PASS: 'p', MUSTERI_EPOSTA_GONDEREN: 'siparis@pesinkaca.com' };
  assert.equal(g.linkFeatureReady({}), false);
  const saved = { ...process.env };
  Object.assign(process.env, env);
  try {
    assert.equal(g.linkFeatureReady(env), true);
    const sql = [];
    const sent = [];
    const db = { query: async (text, params) => sql.push({ text, params }) };
    const user = { id: A, email: 'Ayse@Ornek.com ' };
    const none = await g.requestOrderLink(user, { db, send: async (m) => sent.push(m), count: async () => 0, base: 'https://pesinkaca.com', env });
    assert.ok(none.error);
    assert.equal(sent.length, 0);
    const r = await g.requestOrderLink(user, { db, send: async (m) => sent.push(m), count: async () => 2, base: 'https://pesinkaca.com/', env });
    assert.deepEqual(r, { ok: true, count: 2 });
    assert.equal(sent[0].to, 'ayse@ornek.com');
    const token = /siparis-bagla\?t=([A-Za-z0-9_-]{43})/.exec(sent[0].text)[1];
    assert.ok(g.validLinkToken(token));
    const ins = sql.find((q) => /INSERT INTO order_link_tokens/.test(q.text));
    assert.equal(ins.params[0], sha256(token), 'yalnız özet');
    assert.ok(!JSON.stringify(sql).includes(token), 'belirteç veritabanına düz yazılmaz');
    assert.equal(ins.params[2], 30);
    assert.match(sent[0].text, /2 siparişi/);
    assert.match(sent[0].html, /30 dakika/);
  } finally {
    for (const k of Object.keys(env)) if (!(k in saved)) delete process.env[k];
  }
  assert.equal(g.orderEmailIndex(' A@B.com'), g.orderEmailIndex('a@b.com'));
  const s = await src('lib/guest-orders.js');
  assert.match(s, /t\.rows\[0\]\.user_id !== user\.id/, 'başka hesabın belirteci bağlamaz');
  assert.match(s, /WHERE user_id IS NULL AND email_bidx = \$2/, 'yalnız hesaba bağlı olmayan siparişler');
  // Kayıt ve giriş akışında otomatik bağlama yoktur.
  const auth = await src('lib/authflow.js');
  assert.doesNotMatch(auth, /guest-orders|UPDATE orders/);
  // /hesap sipariş sayısını göstermez (e-postası doğrulanmamış hesaba bilgi sızmaz); sayı yalnız bağlantı sayfasında.
  const page = await src('app/hesap/page.js');
  assert.doesNotMatch(page, /guestOrderCount/);
  assert.match(page, /linkFeatureReady\(\) && <GuestOrderLink \/>/);
  const ui = await src('components/AccountSaved.js');
  assert.match(ui, /Daha önce üye olmadan bu e-posta adresiyle sipariş verdiyseniz, siparişlerinizi hesabınıza bağlamak için e-postanıza bir bağlantı gönderebiliriz\./);
  assert.match(ui, /export function GuestOrderLink\(\) \{/);
  const linkPage = await src('app/hesap/siparis-bagla/page.js');
  assert.match(linkPage, /<ConfirmOrderLink token=\{token\} count=\{await guestOrderCount\(me\.email\)/);
  assert.ok(linkPage.indexOf('guestOrderCount(me.email)') > linkPage.indexOf('me.id !== info.userId'), 'sayı yalnız doğru hesap + geçerli belirteçte');
  // Eski siparişlerin doldurulması: kalıcı süreç işareti yok; eksik denetimi her seferinde; bitmeden eşleşme yoksa kuyruk.
  assert.doesNotMatch(s, /backfilled/);
  assert.match(s, /SELECT EXISTS \(SELECT 1 FROM orders WHERE email_bidx IS NULL AND user_id IS NULL\)/);
  assert.match(s, /FOR UPDATE SKIP LOCKED/);
  assert.match(s, /INSERT INTO order_link_requests/);
  const queued = [];
  const qdb = { query: async (text, params) => queued.push({ text, params }) };
  const env2 = { SMTP_HOST: 'h', SMTP_USER: 'u', SMTP_PASS: 'p', MUSTERI_EPOSTA_GONDEREN: 'siparis@pesinkaca.com' };
  const sent2 = [];
  const keep = { ...process.env };
  Object.assign(process.env, env2);
  let q;
  try {
    q = await g.requestOrderLink({ id: A, email: 'a@b.com' }, { db: qdb, send: async (m) => sent2.push(m), count: async () => ({ count: 0, done: false }), env: env2 });
  } finally {
    for (const k of Object.keys(env2)) if (!(k in keep)) delete process.env[k];
  }
  assert.deepEqual(q, { queued: true }, 'doldurma bitmemişse istek kuyruğa alınır');
  assert.equal(sent2.length, 0);
  assert.match(queued[0].text, /order_link_requests/);
  // Gönderim hatası: belirteç silinir, istek kuyruğa alınır (sessizce kaybolmaz).
  const fdb = [];
  Object.assign(process.env, env2);
  try {
    await assert.rejects(g.requestOrderLink({ id: A, email: 'a@b.com' }, { db: { query: async (t) => fdb.push(t) }, send: async () => { throw new Error('smtp'); }, count: async () => ({ count: 1, done: true }), env: env2 }));
  } finally {
    for (const k of Object.keys(env2)) if (!(k in keep)) delete process.env[k];
  }
  assert.ok(fdb.some((t) => /INSERT INTO order_link_requests/.test(t)) && fdb.filter((t) => /DELETE FROM order_link_tokens/.test(t)).length === 2);
  const sync = await src('scripts/sync.mjs');
  assert.match(sync, /processGuestOrderTasks/);
  const mig = await src('scripts/migrate.mjs');
  assert.match(mig, /CREATE INDEX CONCURRENTLY IF NOT EXISTS/);
  assert.match(mig, /indisvalid/);
  const schema = await src('db/schema.sql');
  assert.doesNotMatch(schema, /CREATE INDEX IF NOT EXISTS orders_guest_email/);
  assert.match(await src('lib/favorites.js'), /JOIN products p ON p\.id = x\.id AND NOT p\.pending/);
  const shop = await src('lib/shop.js');
  assert.match(shop, /email_bidx = \$4/);
});
