import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

process.env.DATA_KEYS = `k2:${randomBytes(32).toString('base64')},k1:${randomBytes(32).toString('base64')}`;
process.env.INDEX_KEY = randomBytes(32).toString('base64');

const { encrypt, decrypt, blindIndex, encryptJson, decryptJson, resetKeysForTests } = await import('../lib/crypto.js');
const { hashPassword, verifyPassword, passwordProblem, needsRehash } = await import('../lib/password.js');
const { hotp, verifyTotp, base32Encode, base32Decode, generateSecret, generateBackupCodes, currentStep } = await import('../lib/totp.js');
const { parseIp, ipMatches, inAllowlist, clientIp, parseRule } = await import('../lib/ip.js');
const { normalizeCart, validateCustomer, normalizePhone, newOrderNo, ORDER_NO_RE, parseBankAccounts, MAX_QTY } = await import('../lib/shop-rules.js');

test('şifreleme: gidiş-dönüş, bağlam ve kurcalama', () => {
  const c = encrypt('emre@example.com', 'users.email');
  assert.match(c, /^v1\.k2\./);
  assert.notEqual(c, encrypt('emre@example.com', 'users.email'), 'her şifreleme farklı IV kullanır');
  assert.equal(decrypt(c, 'users.email'), 'emre@example.com');
  assert.throws(() => decrypt(c, 'users.phone'), 'başka sütun bağlamıyla çözülmez');
  const parts = c.split('.');
  parts[3] = Buffer.from('x' + Buffer.from(parts[3], 'base64url').toString('latin1')).toString('base64url');
  assert.throws(() => decrypt(parts.join('.'), 'users.email'), 'değiştirilmiş veri reddedilir');
  assert.deepEqual(decryptJson(encryptJson({ a: 'İzmir', b: [1, 2] }, 'x'), 'x'), { a: 'İzmir', b: [1, 2] });
  assert.equal(encrypt(null, 'x'), null);
  const short = c.split('.');
  short[4] = Buffer.from(short[4], 'base64url').subarray(0, 4).toString('base64url');
  assert.throws(() => decrypt(short.join('.'), 'users.email'), 'kısaltılmış doğrulama etiketi reddedilir');
});

test('şifreleme: anahtar değişiminde eski kayıt okunur', () => {
  const [k2, k1] = process.env.DATA_KEYS.split(',');
  process.env.DATA_KEYS = k1;
  resetKeysForTests();
  const old = encrypt('eski', 'c');
  process.env.DATA_KEYS = `${k2},${k1}`;
  resetKeysForTests();
  assert.equal(decrypt(old, 'c'), 'eski');
  assert.match(encrypt('yeni', 'c'), /^v1\.k2\./);
});

test('kör indeks: büyük-küçük harf ve boşluk duyarsız, bağlama duyarlı', () => {
  assert.equal(blindIndex(' Emre@Example.com ', 'users.email'), blindIndex('emre@example.com', 'users.email'));
  assert.notEqual(blindIndex('emre@example.com', 'users.email'), blindIndex('emre@example.com', 'admins.email'));
});

test('parola: özet, doğrulama, kural', async () => {
  const h = await hashPassword('doğru-at-pil-zımba');
  assert.match(h, /^scrypt\$32768\$8\$1\$/);
  assert.equal(await verifyPassword('doğru-at-pil-zımba', h), true);
  assert.equal(await verifyPassword('yanlış-parola-123', h), false);
  assert.equal(await verifyPassword('x', 'bozuk'), false);
  assert.equal(needsRehash(h), false);
  assert.ok(passwordProblem('kısa'));
  assert.ok(passwordProblem('1234567890'));
  assert.equal(passwordProblem('yeterince-uzun-parola'), null);
});

test('TOTP: RFC 4226 / 6238 test vektörleri', () => {
  const secret = base32Encode(Buffer.from('12345678901234567890'));
  assert.deepEqual([0, 1, 2, 3, 9].map((c) => hotp(secret, c)), ['755224', '287082', '359152', '969429', '520489']);
  assert.equal(hotp(secret, Math.floor(59 / 30)), '287082');
  assert.equal(hotp(secret, Math.floor(1111111109 / 30)), '081804');
  assert.equal(hotp(secret, Math.floor(2000000000 / 30)), '279037');
  assert.equal(base32Decode(base32Encode(Buffer.from('merhaba dünya'))).toString(), 'merhaba dünya');
});

test('TOTP: pencere, tekrar kullanım ve biçim', () => {
  const secret = generateSecret();
  const now = 1_800_000_000_000;
  const step = currentStep(now);
  const code = hotp(secret, step);
  assert.equal(verifyTotp(secret, code, { now }), step);
  assert.equal(verifyTotp(secret, code, { now, lastStep: step }), null, 'aynı kod ikinci kez kabul edilmez');
  assert.equal(verifyTotp(secret, hotp(secret, step - 1), { now }), step - 1, 'bir önceki adım kabul edilir');
  assert.equal(verifyTotp(secret, hotp(secret, step - 3), { now }), null, 'eski kod reddedilir');
  assert.equal(verifyTotp(secret, 'abc123', { now }), null);
  const codes = generateBackupCodes();
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, 10);
  assert.match(codes[0], /^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
});

test('IP: çözümleme ve CIDR eşleşmesi', () => {
  assert.equal(parseIp('256.1.1.1'), null);
  assert.equal(parseIp('::ffff:203.0.113.7').family, 4);
  assert.equal(parseRule('10.0.0.0/33'), null);
  assert.equal(ipMatches('203.0.113.7', '203.0.113.7'), true);
  assert.equal(ipMatches('203.0.113.7', '203.0.113.0/24'), true);
  assert.equal(ipMatches('203.0.114.7', '203.0.113.0/24'), false);
  assert.equal(ipMatches('::ffff:203.0.113.7', '203.0.113.0/24'), true);
  assert.equal(ipMatches('2001:db8::1', '2001:db8::/32'), true);
  assert.equal(ipMatches('2001:db9::1', '2001:db8::/32'), false);
  assert.equal(ipMatches('203.0.113.7', '0.0.0.0/0'), true);
  assert.equal(ipMatches('203.0.113.7', '2001:db8::/32'), false);
  assert.equal(inAllowlist('198.51.100.4', ['203.0.113.0/24', '198.51.100.4']), true);
  assert.equal(inAllowlist('198.51.100.5', ['203.0.113.0/24', '198.51.100.4']), false);
});

test('IP: istemcinin uydurduğu X-Forwarded-For değeri kullanılmaz', () => {
  const h = (v) => new Headers(v ? { 'x-forwarded-for': v } : {});
  assert.equal(clientIp(h('203.0.113.7'), 1), '203.0.113.7');
  assert.equal(clientIp(h('10.0.0.1, 203.0.113.7'), 1), '203.0.113.7', 'soldaki değer sahte olabilir; sağdaki vekilin yazdığıdır');
  assert.equal(clientIp(h('1.1.1.1, 203.0.113.7, 172.16.0.2'), 2), '203.0.113.7');
  assert.equal(clientIp(h('203.0.113.7:51234'), 1), '203.0.113.7');
  assert.equal(clientIp(h('[2001:db8::1]:443'), 1), '2001:db8::1');
  assert.equal(clientIp(h(''), 1), null);
  assert.equal(clientIp(h('saçma'), 1), null);
  assert.equal(clientIp(h('203.0.113.7'), 0), null);
});

test('sepet: birleştirme, sınırlar ve geçersiz satırlar', () => {
  assert.deepEqual(normalizeCart([{ sku: 'A', qty: 2 }, { sku: 'A', qty: 3 }, { sku: '', qty: 1 }, { sku: 'B', qty: 0 }, { sku: 'C', qty: 'x' }, null]), [{ sku: 'A', qty: 5 }]);
  assert.deepEqual(normalizeCart([{ sku: 'A', qty: 99 }]), [{ sku: 'A', qty: MAX_QTY }]);
  assert.deepEqual(normalizeCart('x'), []);
  assert.equal(normalizeCart(Array.from({ length: 50 }, (_, i) => ({ sku: 'S' + i, qty: 1 }))).length, 20);
});

test('sipariş formu: telefon, zorunlu alanlar, kurumsal fatura, onay', () => {
  assert.equal(normalizePhone('0532 123 45 67'), '05321234567');
  assert.equal(normalizePhone('+90 (532) 123-45-67'), '05321234567');
  assert.equal(normalizePhone('5321234567'), '05321234567');
  assert.equal(normalizePhone('0090 532 123 45 67'), '05321234567');
  assert.equal(normalizePhone('12345'), null);
  const base = { name: 'Emre Atalar', phone: '05321234567', email: 'E@Example.com', city: 'İzmir', district: 'Karşıyaka', address: 'Atatürk Mah. 1. Sok. No: 5 D: 3', consent: true };
  const ok = validateCustomer(base);
  assert.equal(ok.error, undefined);
  assert.equal(ok.value.email, 'e@example.com');
  assert.equal(ok.value.company, '');
  assert.match(validateCustomer({ ...base, consent: 'on' }).error, /onaylayın/);
  assert.match(validateCustomer({ ...base, name: 'Emre' }).error, /soyad/);
  assert.match(validateCustomer({ ...base, invoice: 'kurumsal' }).error, /unvan/);
  assert.equal(validateCustomer({ ...base, invoice: 'kurumsal', company: 'Örnek Ltd', taxOffice: 'Karşıyaka', taxNo: '1234567890' }).error, undefined);
  assert.equal(validateCustomer({ ...base, address: '<script>alert(1)</script> Mah. Sok.' }).value.address.includes('<'), false);
});

test('sipariş numarası ve banka hesapları', () => {
  const no = newOrderNo(new Date('2026-12-10T22:30:00Z'));
  assert.match(no, ORDER_NO_RE);
  assert.ok(no.startsWith('PK-261211-'), 'İstanbul saatine göre tarih');
  const banks = parseBankAccounts('Ziraat Bankası|Atalar Makina|TR420001000000000000000001;Hatalı|Kişi|TR12 0001 0000 0000 0000 0000 01;bozuk|kayit;X|Y|TR00');
  assert.equal(banks.length, 1, 'biçimi bozuk ya da denetim hanesi yanlış IBAN atılır');
  assert.equal(banks[0].iban, 'TR42 0001 0000 0000 0000 0000 01');
  assert.deepEqual(parseBankAccounts(''), []);
});
