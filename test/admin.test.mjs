import test from 'node:test';
import assert from 'node:assert/strict';

const { parseTl, validateProductInput, validatePasswordChange, MAX_ADMIN_PRICE } = await import('../lib/admin-rules.js');
const { fromHeader, senderName, buildMessage } = await import('../lib/mailer.js');
const { judgeDns, envStatus, senderInfo } = await import('../lib/mail-check.js');

const ID = '0b0e5b0c-1d2e-4f3a-8b4c-5d6e7f8a9b0c';

test('yönetim: TL yazımları', () => {
  assert.equal(parseTl(''), null);
  assert.equal(parseTl('  '), null);
  assert.equal(parseTl('12.500'), 12500);
  assert.equal(parseTl('12500'), 12500);
  assert.equal(parseTl('12.500,90'), 12500.9);
  assert.equal(parseTl('12500.90'), 12500.9);
  assert.equal(parseTl('1.250.000 TL'), 1250000);
  assert.equal(parseTl('₺ 999,5'), 999.5);
  assert.ok(Number.isNaN(parseTl('abc')));
  assert.ok(Number.isNaN(parseTl('12,5,0')));
  assert.ok(Number.isNaN(parseTl('-5')));
});

test('yönetim: ürün düzenleme isteği', () => {
  assert.deepEqual(validateProductInput({ id: ID, price: 150, stock: true, hidden: false }).value, { id: ID, price: 150, stock: true, hidden: false });
  assert.deepEqual(validateProductInput({ id: ID, price: null, hidden: true }).value, { id: ID, price: null, stock: null, hidden: true });
  assert.equal(validateProductInput({ id: ID, price: 10.25, stock: null, hidden: false }).value.price, 10.25);
  for (const bad of [
    { id: 'x', price: 1, hidden: false },
    { id: ID, price: 0, hidden: false },
    { id: ID, price: -1, hidden: false },
    { id: ID, price: 1.234, hidden: false },
    { id: ID, price: '100', hidden: false },
    { id: ID, price: MAX_ADMIN_PRICE + 1, hidden: false },
    { id: ID, price: 1, stock: 'evet', hidden: false },
    { id: ID, price: 1 },
    null,
  ]) assert.ok(validateProductInput(bad).error, JSON.stringify(bad));
});

test('yönetim: parola değişikliği isteği', () => {
  assert.ok(validatePasswordChange({}).error);
  assert.ok(validatePasswordChange({ current: 'a', next: 'a', code: '123456' }).error);
  assert.deepEqual(validatePasswordChange({ current: 'a', next: 'b', code: ' 123456 ' }).value, { current: 'a', next: 'b', code: '123456' });
});

test('e-posta: gönderen adı başlığı', () => {
  assert.equal(fromHeader('destek@pesinkaca.com', 'Peşinkaça'), '=?UTF-8?B?UGXFn2lua2HDp2E=?= <destek@pesinkaca.com>');
  assert.equal(fromHeader('a@b.co', 'Pesin "x" <y>'), '"Pesin x y" <a@b.co>');
  assert.equal(fromHeader('a@b.co', ''), 'a@b.co');
  assert.equal(senderName({}), 'Peşinkaça');
  assert.equal(senderName({ SMTP_FROM_NAME: 'Mağaza\r\nBcc: x@y.z' }), 'MağazaBcc: x@y.z');
  const msg = buildMessage({ from: 'destek@pesinkaca.com', fromName: 'Peşinkaça', to: 'm@ornek.com', subject: 'Deneme', text: 'merhaba' });
  assert.match(msg, /^From: =\?UTF-8\?B\?UGXFn2lua2HDp2E=\?= <destek@pesinkaca\.com>\r$/m);
  assert.doesNotMatch(msg, /^Bcc:/im);
});

test('e-posta: DNS kayıtlarının değerlendirilmesi', () => {
  const ok = judgeDns({
    mx: [{ priority: 10, exchange: 'mx.saglayici.com' }],
    rootTxt: ['google-site-verification=abc', 'v=spf1 include:_spf.saglayici.com ~all'],
    dmarcTxt: ['v=DMARC1; p=none'],
    dkimTxt: ['v=DKIM1; k=rsa; p=MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA'],
  });
  assert.equal(ok.mx.ok, true);
  assert.equal(ok.spf.ok, true);
  assert.equal(ok.dmarc.ok, true);
  assert.equal(ok.dkim.ok, true);
  const bad = judgeDns({ rootTxt: ['v=spf1 a ~all', 'v=spf1 mx ~all'], dkimTxt: null });
  assert.equal(bad.mx.ok, false);
  assert.equal(bad.spf.ok, false, 'iki SPF kaydı hatalıdır');
  assert.ok(bad.spf.note);
  assert.equal(bad.dmarc.ok, false);
  assert.equal(bad.dkim, null);
});

test('e-posta: ortam durumu değer göstermez, gönderen alan adı', () => {
  const st = envStatus({ SMTP_HOST: 'smtp.x', SMTP_PASS: 'gizli-parola' });
  assert.equal(st.find((v) => v.name === 'SMTP_PASS').set, true);
  assert.equal(st.find((v) => v.name === 'SMTP_USER').set, false);
  assert.ok(!JSON.stringify(st).includes('gizli-parola'));
  assert.deepEqual(senderInfo({ MUSTERI_EPOSTA_GONDEREN: 'Destek@Pesinkaca.com', SMTP_USER: 'b@c.de' }), { address: 'Destek@Pesinkaca.com', domain: 'pesinkaca.com', name: 'Peşinkaça' });
  assert.equal(senderInfo({}).domain, null);
});

test('yönetici iki adımı varsayılan kapalı, ADMIN_IKI_ADIM=acik ile açılır', async () => {
  const { adminMfaRequired } = await import('../lib/admin-rules.js');
  assert.equal(adminMfaRequired({}), false);
  assert.equal(adminMfaRequired({ ADMIN_IKI_ADIM: '' }), false);
  assert.equal(adminMfaRequired({ ADMIN_IKI_ADIM: 'kapali' }), false);
  assert.equal(adminMfaRequired({ ADMIN_IKI_ADIM: 'acik' }), true);
  assert.equal(adminMfaRequired({ ADMIN_IKI_ADIM: 'Açık' }), true);
});

test('iki adım kapalıyken parola değişikliğinde kod istenmez', () => {
  assert.deepEqual(validatePasswordChange({ current: 'a', next: 'b' }, { needCode: false }).value, { current: 'a', next: 'b', code: '' });
  assert.ok(validatePasswordChange({ current: 'a', next: 'b' }).error);
});
