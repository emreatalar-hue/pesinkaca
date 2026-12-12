// Havale ödeme sayfası: dekont türü denetimi, IBAN gruplama, banka logo adı, FAST notu, QR yolu, ikili şifreleme.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

process.env.DATA_KEYS = `k2:${randomBytes(32).toString('base64')},k1:${randomBytes(32).toString('base64')}`;
process.env.INDEX_KEY = randomBytes(32).toString('base64');

const { sniffReceipt, groupIban, compactIban, bankSlug, fastLimit, overFastLimit, qrPath, receiptFileName, sizeText, RECEIPT_MAX_BYTES, RECEIPT_ACCEPT, extForType } = await import('../lib/pay-rules.js');
const { encryptBuffer, decryptBuffer, resetKeysForTests } = await import('../lib/crypto.js');
const { bankLogo } = await import('../lib/bank-logos.js');

const pad = (head) => Buffer.concat([Buffer.from(head), Buffer.alloc(32)]);

test('dekont: tür ilk baytlardan belirlenir', () => {
  assert.deepEqual(sniffReceipt(pad([0xff, 0xd8, 0xff, 0xe0])), { type: 'image/jpeg', ext: 'jpg' });
  assert.deepEqual(sniffReceipt(pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), { type: 'image/png', ext: 'png' });
  assert.deepEqual(sniffReceipt(Buffer.concat([Buffer.from('RIFF'), Buffer.from([1, 2, 3, 4]), Buffer.from('WEBPVP8 '), Buffer.alloc(20)])), { type: 'image/webp', ext: 'webp' });
  assert.deepEqual(sniffReceipt(pad(Buffer.from('%PDF-1.7\n'))), { type: 'application/pdf', ext: 'pdf' });
  assert.equal(sniffReceipt(pad(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg">'))), null, 'SVG kabul edilmez');
  assert.equal(sniffReceipt(pad(Buffer.from('<!DOCTYPE html><script>'))), null, 'HTML kabul edilmez');
  assert.equal(sniffReceipt(pad(Buffer.from('GIF89a'))), null, 'GIF kabul edilmez');
  assert.equal(sniffReceipt(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('AVI LIST')])), null, 'WEBP olmayan RIFF reddedilir');
  assert.equal(sniffReceipt(Buffer.from([0xff, 0xd8])), null, 'çok kısa dosya');
  assert.equal(sniffReceipt(null), null);
  assert.equal(sniffReceipt(new Uint8Array(pad([0xff, 0xd8, 0xff, 0xdb]))).type, 'image/jpeg', 'Uint8Array da okunur');
  assert.equal(RECEIPT_MAX_BYTES, 5 * 1024 * 1024);
  assert.equal(extForType('application/pdf'), 'pdf');
  assert.equal(extForType('text/html'), 'bin');
});

test('dekont: istemci formundaki sınırlar sunucu kurallarıyla aynı', () => {
  const src = readFileSync(new URL('../components/ReceiptUpload.js', import.meta.url), 'utf8');
  assert.match(src, /const RECEIPT_MAX_BYTES = 5 \* 1024 \* 1024;/);
  assert.ok(src.includes(`const RECEIPT_ACCEPT = '${RECEIPT_ACCEPT}';`));
});

test('dekont: şemada boyut ve tür sınırı, sipariş silinince dekont silinir', () => {
  const sql = readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8');
  const block = sql.slice(sql.indexOf('CREATE TABLE IF NOT EXISTS order_receipts'));
  assert.match(block, /size <= 5242880/);
  assert.match(block, /REFERENCES orders \(id\) ON DELETE CASCADE/);
  assert.match(block, /'image\/jpeg', 'image\/png', 'image\/webp', 'application\/pdf'/);
  assert.match(block, /UNIQUE \(order_id, digest\)/);
});

test('dekont dosya adı ve boyut metni', () => {
  assert.equal(receiptFileName('PK-261212-00042', 2, 'image/png'), 'dekont-PK-261212-00042-2.png');
  assert.equal(receiptFileName('PK-1"\r\n;x', 1, 'application/pdf'), 'dekont-PK-1x-1.pdf', 'başlığa zararlı karakter girmez');
  assert.equal(sizeText(350 * 1024), '350 KB');
  assert.equal(sizeText(1.5 * 1024 * 1024), '1,5 MB');
  assert.equal(sizeText(10), '1 KB');
});

test('ikili şifreleme: gidiş-dönüş, bağlam, kurcalama, anahtar dönüşümü', () => {
  resetKeysForTests();
  const buf = randomBytes(4096);
  const { keyId, data } = encryptBuffer(buf, 'orders.receipt:a:b');
  assert.equal(keyId, 'k2');
  assert.equal(data.length, buf.length + 28);
  assert.ok(decryptBuffer(keyId, data, 'orders.receipt:a:b').equals(buf));
  assert.throws(() => decryptBuffer(keyId, data, 'orders.receipt:a:c'), 'başka kayda taşınırsa çözülmez');
  const bad = Buffer.from(data);
  bad[40] ^= 1;
  assert.throws(() => decryptBuffer(keyId, bad, 'orders.receipt:a:b'), 'değiştirilmiş veri reddedilir');
  assert.throws(() => decryptBuffer('k9', data, 'orders.receipt:a:b'), 'bilinmeyen anahtar');
  assert.throws(() => decryptBuffer(keyId, data.subarray(0, 20), 'orders.receipt:a:b'), 'kısa veri');
  // Yeni anahtar başa eklenince eski kayıt hâlâ çözülür.
  const old = process.env.DATA_KEYS;
  process.env.DATA_KEYS = `k3:${randomBytes(32).toString('base64')},${old}`;
  resetKeysForTests();
  assert.ok(decryptBuffer('k2', data, 'orders.receipt:a:b').equals(buf));
  assert.equal(encryptBuffer(buf, 'x').keyId, 'k3');
  process.env.DATA_KEYS = old;
  resetKeysForTests();
});

test('IBAN: 4\'erli gruplama ve kopyalanacak boşluksuz biçim', () => {
  assert.equal(groupIban('tr330006100519786457841326'), 'TR33 0006 1005 1978 6457 8413 26');
  assert.equal(groupIban(' TR33 0006 1005 1978 6457 8413 26 '), 'TR33 0006 1005 1978 6457 8413 26');
  assert.equal(compactIban('TR33 0006 1005 1978 6457 8413 26'), 'TR330006100519786457841326');
  assert.equal(groupIban(''), '');
});

test('banka logo adı (slug)', () => {
  assert.equal(bankSlug('Türkiye İş Bankası'), 'isbank');
  assert.equal(bankSlug('İŞ BANKASI'), 'isbank');
  assert.equal(bankSlug('T.C. Ziraat Bankası'), 'ziraat');
  assert.equal(bankSlug('Ziraat Katılım'), 'ziraat-katilim');
  assert.equal(bankSlug('Vakıfbank'), 'vakifbank');
  assert.equal(bankSlug('Vakıf Katılım Bankası'), 'vakif-katilim');
  assert.equal(bankSlug('Garanti BBVA'), 'garanti');
  assert.equal(bankSlug('Yapı Kredi'), 'yapikredi');
  assert.equal(bankSlug('Yapı ve Kredi Bankası A.Ş.'), 'yapikredi');
  assert.equal(bankSlug('Halkbank'), 'halkbank');
  assert.equal(bankSlug('QNB Finansbank'), 'qnb');
  assert.equal(bankSlug('Kuveyt Türk'), 'kuveytturk');
  assert.equal(bankSlug('ING'), 'ing');
  assert.equal(bankSlug('TEB'), 'teb');
  assert.equal(bankSlug('Akbank T.A.Ş.'), 'akbank');
  assert.equal(bankSlug('Enpara.com'), 'enpara');
  assert.equal(bankSlug('Örnek Bank A.Ş.'), 'ornek-bank-a-s', 'tanınmayan ad sadeleştirilir');
  assert.equal(bankSlug(''), 'banka');
  assert.match(bankSlug('../../etc/passwd'), /^[a-z0-9-]+$/, 'dosya yolu karakteri kalmaz');
});

test('banka logosu: yalnız dosya varsa yol döner', () => {
  const dir = mkdtempSync(join(tmpdir(), 'banka-'));
  writeFileSync(join(dir, 'garanti.png'), 'x');
  writeFileSync(join(dir, 'akbank.svg'), 'x');
  writeFileSync(join(dir, 'akbank.png'), 'x');
  assert.equal(bankLogo('Garanti BBVA', dir), '/banka/garanti.png');
  assert.equal(bankLogo('Akbank', dir), '/banka/akbank.svg', '.svg önceliklidir');
  assert.equal(bankLogo('Ziraat Bankası', dir), null, 'dosya yoksa ad rozeti');
  assert.equal(bankLogo('Ziraat Bankası', join(dir, 'yok')), null);
});

test('FAST limiti ortamdan okunur, kodda sabit değildir', () => {
  assert.equal(fastLimit(''), null);
  assert.equal(fastLimit(undefined), null);
  assert.equal(fastLimit('abc'), null);
  assert.equal(fastLimit('0'), null);
  assert.equal(fastLimit('300000'), 300000);
  assert.equal(fastLimit('300.000'), 300000);
  assert.equal(fastLimit('300 000'), 300000);
  assert.equal(overFastLimit(350000, 300000), true);
  assert.equal(overFastLimit(300000, 300000), false);
  assert.equal(overFastLimit(999999, null), null, 'limit bilinmiyorsa uyarı yok');
});

test('QR yolu: modül matrisinden SVG yolu, kenar boşluğu ve yatay birleştirme', () => {
  // 3x3: üst satır dolu, orta tek modül, alt boş
  const q = qrPath({ size: 3, data: [1, 1, 1, 0, 1, 0, 0, 0, 0] }, 2);
  assert.equal(q.size, 7);
  assert.equal(q.d, 'M2 2h3v1h-3zM3 3h1v1h-1z');
  assert.equal(qrPath({ size: 2, data: new Uint8Array(4) }).d, '');
});

test('IBAN QR (qrcode paketi kuruluysa): yalnız IBAN kodlanır ve kod okunabilir boyuttadır', async (t) => {
  const mod = await import('../lib/iban-qr.js').catch(() => null);
  if (!mod) return t.skip('qrcode paketi bu ortamda kurulu değil (npm install sonrası çalışır)');
  const q = mod.ibanQr('TR33 0006 1005 1978 6457 8413 26');
  assert.ok(q && q.d.startsWith('M'));
  assert.ok(q.size >= 21 + 8 && q.size <= 33 + 8, `küçük sürüm QR (${q.size})`);
  assert.equal(mod.ibanQr(''), null);
});
