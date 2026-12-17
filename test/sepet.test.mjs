// Sepeti paylaş ve sepet hatırlatması (açık rıza): kurallar, e-posta metni, kaynak denetimleri.
// Veritabanı denemesi TEST_DATABASE_URL tanımlıysa çalışır (şema uygulanmış deneme veritabanı; değişiklikler silinir).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';

process.env.DATA_KEYS = `k1:${randomBytes(32).toString('base64')}`;
process.env.INDEX_KEY = randomBytes(32).toString('base64');

const R = await import('../lib/cart-share-rules.js');
const { buildCartReminderMail } = await import('../lib/cart-remind-mail.js');
const src = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8');

test('paylaşım: satırlar temizlenir, birleştirilir, en çok 50 satır ve 10 adet', () => {
  assert.deepEqual(R.normalizeShareItems([{ sku: ' A ', qty: 2 }, { sku: 'A', qty: 9 }, { sku: '', qty: 1 }, { sku: 'B', qty: 0 }, { sku: 'C\n', qty: 1 }, { sku: 'x'.repeat(81), qty: 1 }, null, { sku: 'D', qty: '3' }]), [{ sku: 'A', qty: 10 }, { sku: 'C', qty: 1 }, { sku: 'D', qty: 3 }]);
  assert.deepEqual(R.normalizeShareItems([{ sku: 'A\u0000B', qty: 1 }]), []);
  const many = Array.from({ length: 70 }, (_, i) => ({ sku: `S${i}`, qty: 1 }));
  assert.equal(R.normalizeShareItems(many).length, 50);
  assert.equal(R.normalizeShareItems('x').length, 0);
  assert.equal(R.canonicalItems([{ sku: 'B', qty: 1 }, { sku: 'A', qty: 2 }]), R.canonicalItems([{ sku: 'A', qty: 2 }, { sku: 'B', qty: 1 }]));
});

test('paylaşım: kod biçimi ve bağlantılar (kişisel veri yok)', () => {
  assert.ok(R.validShareCode('abcDEF012_-x'));
  for (const c of ['', 'abc', 'abcDEF012_-x1', 'abcDEF012/-x', null, 12]) assert.equal(R.validShareCode(c), false, String(c));
  assert.equal(R.sharePath('abcDEF012_-x'), '/sepet/p/abcDEF012_-x');
  const l = R.shareLinks('https://pesinkaca.com/sepet/p/abcDEF012_-x');
  assert.ok(l.whatsapp.startsWith('https://wa.me/?text='));
  assert.ok(decodeURIComponent(l.whatsapp).includes('https://pesinkaca.com/sepet/p/abcDEF012_-x'));
  assert.ok(l.mail.startsWith('mailto:?subject='));
  assert.ok(!/[&?]to=|mailto:[^?]/.test(l.mail), 'alıcı yazılmaz');
});

test('paylaşım: sepete ekle (birleştir) ve sepeti değiştir', () => {
  const cur = [{ sku: 'A', qty: 8 }, { sku: 'B', qty: 1 }];
  assert.deepEqual(R.applyShared(cur, [{ sku: 'A', qty: 5 }, { sku: 'C', qty: 2 }], 'merge'), [{ sku: 'A', qty: 10 }, { sku: 'B', qty: 1 }, { sku: 'C', qty: 2 }]);
  assert.deepEqual(R.applyShared(cur, [{ sku: 'A', qty: 5 }, { sku: 'C', qty: 2 }], 'replace'), [{ sku: 'A', qty: 5 }, { sku: 'C', qty: 2 }]);
  assert.deepEqual(R.applyShared(cur, [{ sku: 'C', qty: 2 }, { sku: 'D', qty: 1 }], 'merge', new Set(['D'])), [{ sku: 'A', qty: 8 }, { sku: 'B', qty: 1 }, { sku: 'D', qty: 1 }]);
  assert.deepEqual(cur, [{ sku: 'A', qty: 8 }, { sku: 'B', qty: 1 }], 'girdi değişmez');
});

test('hatırlatma: özellik yalnız açık kararla ve tüm ayarlarla açılır', () => {
  const env = { SEPET_HATIRLATMA: 'acik', SMTP_HOST: 'h', SMTP_USER: 'u', SMTP_PASS: 'p', MUSTERI_EPOSTA_GONDEREN: 'siparis@pesinkaca.com' };
  const seller = { title: 'Örnek A.Ş.', mersis: '0123456789012345' };
  assert.equal(R.remindEnabled(env, seller), true);
  assert.equal(R.remindEnabled({ ...env, SEPET_HATIRLATMA: '' }, seller), false, 'varsayılan kapalı');
  assert.equal(R.remindEnabled({ ...env, MUSTERI_EPOSTA_GONDEREN: '' }, seller), false, 'gönderen yoksa kapalı');
  assert.equal(R.remindEnabled({ ...env, SMTP_PASS: '' }, seller), false, 'SMTP yoksa kapalı');
  assert.equal(R.remindEnabled(env, { title: 'Örnek A.Ş.', mersis: '' }), false, 'MERSİS yoksa kapalı');
  assert.equal(R.remindEnabled({}, seller), false);
  assert.ok(R.validRemindToken('a'.repeat(32)));
  assert.equal(R.validRemindToken('kısa'), false);
  assert.equal(R.validRemindToken('a'.repeat(31) + '.'), false);
  assert.ok(R.REMIND_CONSENT_TEXT.startsWith('Siparişi tamamlamazsam sepetimi bana e-postayla hatırlatın (bir kez).'));
  assert.equal(R.REMIND_HOURS, 3);
  assert.equal(R.REMIND_KEEP_DAYS, 7);
});

test('hatırlatma e-postası: zorunlu ifadeler, tek seferlik notu, kaçışlama', () => {
  const m = buildCartReminderMail({
    lines: [{ name: 'Fındık <script>alert(1)</script> Makinesi', qty: 2, price: 1250.5 }],
    url: 'https://pesinkaca.com/sepet/p/abcDEF012_-x',
    consentAt: new Date('2026-12-17T09:00:00Z'),
    seller: { title: 'Örnek A.Ş.', mersis: '0123456789012345', email: 'destek@ornek.com', phone: '0232 000 00 00', address: 'İzmir' },
    replyTo: 'destek@ornek.com',
  });
  for (const t of [m.text, m.html]) {
    assert.ok(t.includes('Bu hatırlatmayı isteğiniz üzerine gönderiyoruz'));
    assert.ok(t.includes('bir daha hatırlatma gönderilmez'));
    assert.ok(t.includes('MERSİS No: 0123456789012345'));
    assert.ok(t.includes('https://pesinkaca.com/sepet/p/abcDEF012_-x'));
    assert.ok(t.includes('ücretsiz bildirebilirsiniz'));
  }
  assert.ok(!m.html.includes('<script>'), 'ürün adı kaçışlanır');
  assert.ok(m.html.includes('&lt;script&gt;'));
  assert.ok(!/<img/i.test(m.html), 'takip pikseli / görsel yok');
  assert.ok(m.text.includes('2.501') || m.text.includes('2501'), 'tutar');
});

test('kaynak: kutu varsayılan işaretsiz, işaretsizken istek yok; paylaşım sayfası noindex; SQL parametreli', async () => {
  const c = await src('components/CartRemind.js');
  assert.ok(c.includes('const [on, setOn] = useState(false)'), 'varsayılan işaretsiz');
  assert.ok(!/defaultChecked|checked=\{true\}/.test(c), 'işaretli gelmez');
  assert.ok(/if \(!enabled \|\| !on \|\| !valid/.test(c), 'işaretsizken kayıt isteği gönderilmez');
  assert.ok(!/name="/.test(c), 'kutu sipariş formuyla gönderilmez');
  const page = await src('app/sepet/p/[code]/page.js');
  assert.ok(/robots: \{ index: false, follow: false \}/.test(page));
  assert.ok(!page.includes('dangerouslySetInnerHTML'));
  for (const f of ['lib/cart-share.js', 'lib/cart-remind.js']) {
    const s = await src(f);
    const sqlTemplates = (s.match(/`[^`]*`/g) || []).filter((m) => /\b(SELECT|INSERT|UPDATE|DELETE)\b/.test(m));
    assert.ok(sqlTemplates.length > 0 && sqlTemplates.every((m) => !m.includes('${')), `${f}: sorgu metnine değer eklenmez`);
  }
  const cart = await src('components/Cart.js');
  assert.ok(cart.includes('<CartRemind enabled={remind} email={form.email} items={items} />'));
  assert.ok(cart.includes('<ShareCart items={items} />'));
  const route = await src('app/api/shop/[action]/route.js');
  assert.ok(route.includes('clearReminderForOrder(v.value.email)'), 'sipariş sonrası kayıt silinir');
  const schema = await src('db/schema.sql');
  assert.ok(schema.includes('CREATE TABLE IF NOT EXISTS cart_shares'));
  assert.ok(schema.includes('CREATE TABLE IF NOT EXISTS cart_reminders'));
  const kvkk = await src('app/kvkk/page.js');
  assert.ok(kvkk.includes('id="sepet-hatirlatma"') && kvkk.includes('KVKK m. 5/1') && kvkk.includes('en çok 7 gün'));
  const cerez = await src('app/cerez-politikasi/page.js');
  assert.ok(cerez.includes('pk_remind_v1') && cerez.includes('geri alabilirsiniz'));
});

const url = process.env.TEST_DATABASE_URL;
test('veritabanı: paylaşım, rızalı kayıt, sipariş sonrası silme, tek hatırlatma, 7 gün sınırı', { skip: !url && 'TEST_DATABASE_URL yok' }, async () => {
  process.env.DATABASE_URL = url;
  Object.assign(process.env, { SEPET_HATIRLATMA: 'acik', SMTP_HOST: '127.0.0.1', SMTP_USER: 'u', SMTP_PASS: 'p', MUSTERI_EPOSTA_GONDEREN: 'siparis@example.com', SATICI_UNVAN: 'Deneme A.Ş.', SATICI_MERSIS: '0000000000000001' });
  const { query, one, pool } = await import('../lib/db.js');
  const share = await import('../lib/cart-share.js');
  const rem = await import('../lib/cart-remind.js');
  const g = (await one('SELECT slug FROM categories LIMIT 1'))?.slug;
  assert.ok(g, 'deneme veritabanında en az bir kategori olmalı');
  const skus = ['TSEP1', 'TSEP2'];
  try {
    await query('DELETE FROM products WHERE sku = ANY($1)', [skus]);
    await query("INSERT INTO products (sku, slug, source, name, group_slug, price, in_stock, pending) VALUES ('TSEP1', 'tsep1', 'kadmec', 'Deneme 1', $1, 2000, true, false), ('TSEP2', 'tsep2', 'kadmec', 'Deneme 2', $1, 500, false, false)", [g]);
    const a = await share.createShare([{ sku: 'TSEP1', qty: 2 }, { sku: 'TSEP2', qty: 1 }, { sku: 'YOK-<b>', qty: 1 }]);
    assert.ok(R.validShareCode(a.code));
    const b = await share.createShare([{ sku: 'TSEP2', qty: 1 }, { sku: 'TSEP1', qty: 2 }]);
    assert.equal(b.code, a.code, 'aynı içerik aynı kod');
    const s = await share.loadShare(a.code);
    assert.deepEqual(s.items, [{ sku: 'TSEP1', qty: 2 }, { sku: 'TSEP2', qty: 1 }], 'bilinmeyen kod saklanmaz');
    const p = await share.pricedShare(s.items);
    assert.equal(p.subtotal, 4000);
    assert.equal(p.lines.find((l) => l.sku === 'TSEP2').inStock, false);
    assert.equal(await share.loadShare('zzzzzzzzzzzz'), null);

    const email = `deneme-${Date.now()}@example.com`;
    const tok = 'T'.repeat(30);
    assert.ok((await rem.saveReminder({ token: tok, email, items: [{ sku: 'TSEP1', qty: 1 }] })).ok);
    const row = await one("SELECT * FROM cart_reminders WHERE token_hash = encode(sha256($1::bytea), 'hex')", [tok]);
    assert.ok(row && row.email_enc && !row.email_enc.includes('@'), 'e-posta şifreli');
    assert.equal(row.consent_version, R.REMIND_CONSENT_VERSION);
    assert.ok(row.consent_at && row.consent_hash.length === 64);
    await rem.clearReminderForOrder(email.toUpperCase());
    assert.equal((await one('SELECT count(*)::int AS n FROM cart_reminders WHERE id = $1', [row.id])).n, 0, 'sipariş sonrası silinir');
    assert.ok((await rem.saveReminder({ token: tok, email, items: [{ sku: 'TSEP1', qty: 1 }] })).ok);
    assert.ok(await rem.cancelReminder(tok), 'rıza geri alınınca silinir');
    // Gönderilmiş kayıt 7 gün içinde yeniden kurulamaz.
    await rem.saveReminder({ token: tok, email, items: [{ sku: 'TSEP1', qty: 1 }] });
    await query("UPDATE cart_reminders SET status = 'gonderildi', sent_at = now(), email_enc = NULL WHERE token_hash = encode(sha256($1::bytea), 'hex')", [tok]);
    await rem.saveReminder({ token: 'U'.repeat(30), email, items: [{ sku: 'TSEP1', qty: 3 }] });
    const after = await one("SELECT status, email_enc FROM cart_reminders WHERE token_hash = encode(sha256($1::bytea), 'hex')", [tok]);
    assert.equal(after.status, 'gonderildi');
    assert.equal(after.email_enc, null);
    // 7 gün sonra silinir.
    await query("UPDATE cart_reminders SET consent_at = now() - interval '8 days', sent_at = now() - interval '8 days' WHERE token_hash = encode(sha256($1::bytea), 'hex')", [tok]);
    await rem.cleanupReminders();
    assert.equal((await one("SELECT count(*)::int AS n FROM cart_reminders WHERE token_hash = encode(sha256($1::bytea), 'hex')", [tok])).n, 0);
  } finally {
    await query("DELETE FROM cart_shares WHERE items::text LIKE '%TSEP%'");
    await query('DELETE FROM products WHERE sku = ANY($1)', [skus]);
    await pool().end();
  }
});
