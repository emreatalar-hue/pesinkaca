import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

process.env.DATA_KEYS = `k2:${randomBytes(32).toString('base64')},k1:${randomBytes(32).toString('base64')}`;
process.env.INDEX_KEY = randomBytes(32).toString('base64');

const { encrypt, decrypt, blindIndex, encryptJson, decryptJson, resetKeysForTests } = await import('../lib/crypto.js');
const { hashPassword, verifyPassword, passwordProblem, needsRehash } = await import('../lib/password.js');
const { hotp, verifyTotp, base32Encode, base32Decode, generateSecret, generateBackupCodes, currentStep } = await import('../lib/totp.js');
const { parseIp, ipMatches, inAllowlist, clientIp, parseRule } = await import('../lib/ip.js');
const { skuKey, modelKey, makeDeduper } = await import('../lib/sync/dedupe.js');
const { batiGroup } = await import('../lib/sync/bati-map.js');
const { normalizeCart, validateCustomer, normalizePhone, newOrderNo, ORDER_NO_RE, parseBankAccounts, ibanChecksumOk, isTrIbanFormat, bankStatus, resetBankWarning, bankEnvInvalid, ordersOpen, BANK_UNAVAILABLE_TEXT, MAX_QTY } = await import('../lib/shop-rules.js');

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
  // Testlerdeki IBAN'lar sahtedir (yalnız denetim hanesi tutacak biçimde üretilmiştir).
  const banks = parseBankAccounts('Örnek Bankası|Örnek Ltd|TR420001000000000000000001;Hatalı|Kişi|TR12 0001 0000 0000 0000 0000 01;bozuk|kayit;X|Y|TR00');
  assert.equal(banks.length, 1, 'biçimi bozuk ya da denetim hanesi yanlış IBAN atılır');
  assert.equal(banks[0].iban, 'TR42 0001 0000 0000 0000 0000 01');
  assert.deepEqual(parseBankAccounts(''), []);
});

test('IBAN: TR biçimi ve mod-97', () => {
  assert.equal(ibanChecksumOk('TR42 0001 0000 0000 0000 0000 01'), true);
  assert.equal(ibanChecksumOk('TR43 0001 0000 0000 0000 0000 01'), false, 'denetim hanesi bir fazla');
  assert.equal(ibanChecksumOk('TR42 0001 0000 0000 0000 0000 02'), false, 'tek hane değişince tutmaz');
  assert.equal(ibanChecksumOk('GB82 WEST 1234 5698 7654 32'), true, 'genel mod-97 (ISO 13616 örneği)');
  assert.equal(ibanChecksumOk(''), false);
  assert.equal(ibanChecksumOk(undefined), false);
  assert.equal(ibanChecksumOk('TR42-0001'), false);
  assert.equal(isTrIbanFormat('TR420001000000000000000001'), true);
  assert.equal(isTrIbanFormat('TR42000100000000000000001'), false, '23 hane');
  assert.equal(isTrIbanFormat('TR4200010000000000000000011'), false, '25 hane');
  assert.equal(isTrIbanFormat('GB82WEST12345698765432'), false, 'yalnız TR');
  assert.equal(parseBankAccounts('Banka|Ltd|GB82 WEST 1234 5698 7654 32').length, 0, 'TR dışı IBAN atılır');
});

test('banka hesapları yalnız ortam değişkeninden; eksik/geçersizse uyarı, hata yok', () => {
  const saved = process.env.BANKA_HESAPLARI;
  const logs = [];
  const warn = (m) => logs.push(m);
  try {
    // Geçerli ortam değişkeni: hesaplar listelenir.
    process.env.BANKA_HESAPLARI = 'Örnek Bankası|Örnek Ltd|TR42 0001 0000 0000 0000 0000 01;İkinci Banka|Örnek Ltd|TR420001000000000000000001';
    resetBankWarning();
    let st = bankStatus(undefined, warn);
    assert.equal(st.missing, false);
    assert.equal(st.accounts.length, 2);
    assert.equal(st.accounts[0].iban, 'TR42 0001 0000 0000 0000 0000 01');
    assert.equal(parseBankAccounts().length, 2, 'argümansız çağrı ortam değişkenini okur');
    assert.equal(bankEnvInvalid(), false);
    assert.equal(logs.length, 0, 'geçerliyken uyarı yazılmaz');

    // Bir satır geçersiz: atılır, diğeri kalır; günlüğe bir kez uyarı.
    process.env.BANKA_HESAPLARI = 'Örnek Bankası|Örnek Ltd|TR42 0001 0000 0000 0000 0000 01;Hatalı|Ltd|TR43 0001 0000 0000 0000 0000 01';
    resetBankWarning();
    st = bankStatus(undefined, warn);
    assert.equal(st.missing, false);
    assert.equal(st.accounts.length, 1);
    assert.equal(st.dropped, 1);
    assert.equal(logs.length, 1);

    // Eksik: IBAN yok, uyarı, hata atılmaz, sipariş alımı açık kalır.
    delete process.env.BANKA_HESAPLARI;
    resetBankWarning();
    logs.length = 0;
    assert.doesNotThrow(() => bankStatus(undefined, warn));
    st = bankStatus(undefined, warn);
    assert.deepEqual(st.accounts, []);
    assert.equal(st.missing, true);
    assert.equal(st.reason, 'yok');
    assert.equal(parseBankAccounts().length, 0, 'kodda yedek hesap yok');
    assert.equal(logs.length, 1, 'sunucu günlüğüne yalnız bir kez uyarı');
    assert.match(logs[0], /BANKA_HESAPLARI/);
    assert.ok(!/TR\d{2}/.test(logs[0]), 'günlükte IBAN yok');
    assert.equal(ordersOpen(), true, 'hesap eksik olsa da sipariş alınır');

    // Hepsi geçersiz: "eksik" sayılır.
    process.env.BANKA_HESAPLARI = 'bozuk;Banka|Ltd|TR00 0000 0000 0000 0000 0000 00;X|Y|TR43 0001 0000 0000 0000 0000 01';
    resetBankWarning();
    logs.length = 0;
    st = bankStatus(undefined, warn);
    assert.equal(st.missing, true);
    assert.equal(st.reason, 'gecersiz');
    assert.deepEqual(st.accounts, []);
    assert.equal(logs.length, 1);
    bankStatus(undefined, warn);
    assert.equal(logs.length, 1, 'ikinci çağrıda yeniden yazılmaz');
    assert.equal(bankEnvInvalid(), true);
    assert.equal(ordersOpen(), true);

    // Günlük işlevi hata atsa da akış sürer.
    resetBankWarning();
    assert.doesNotThrow(() => bankStatus('bozuk', () => { throw new Error('x'); }));
    assert.match(BANK_UNAVAILABLE_TEXT, /WhatsApp\/telefon/);
  } finally {
    if (saved === undefined) delete process.env.BANKA_HESAPLARI;
    else process.env.BANKA_HESAPLARI = saved;
    resetBankWarning();
  }
});

test('batiteknoloji: mükerrer ürün denetimi', () => {
  assert.equal(skuKey('ZENTRAGM3BP'), 'GM3BP');
  assert.equal(skuKey('BATIGM3BP'), 'GM3BP');
  assert.equal(skuKey('BATIVapor'), 'VAPOR');
  assert.equal(modelKey('Goldmoto', 'GoldMoto GM3BP Benzinli Su Pompası 3 inç'), modelKey('GoldMoto', 'GoldMoto GM3BP Benzinli Su Pompası'));
  assert.equal(modelKey('Husqvarna', 'Husqvarna 372 XP Motorlu Testere 5,23HP'), '', 'yalnızca birim içeren parça model kodu sayılmaz');
  const dedupe = makeDeduper([
    { sku: 'GM3BP', name: 'GoldMoto GM3BP Benzinli Su Pompası', brand: 'Goldmoto', price: 11800 },
    { sku: 'Vapor', name: 'Sublue Vapor Su Altı Deniz Scooter', brand: 'Sublue', price: 186000 },
    { sku: 'H965968190', name: 'Husqvarna 372 XP Motorlu Testere 5,23HP', brand: 'Husqvarna', price: 40000 },
  ]);
  const it = (sku, name, brand, price, inStock = true) => ({ sku, name, brand, price, inStock });
  const r = dedupe([
    it('ZENTRAGM3BP', 'GoldMoto GM3BP Benzinli Su Pompası 3 inç', 'Goldmoto', 11400),
    it('BATIVapor', 'Sublue Vapor Su Altı Deniz Scooter', 'Sublue', 182000),
    it('H965702190', 'Husqvarna 372 XP Motorlu Testere 5,23HP', 'Husqvarna', 41000),
    it('PRSkrb-365', 'Husqvarna 365 X-TORQ - 372 XP Karbüratör', 'Tomking', 900),
    it('2250513B', 'X-Cape Ahşap Tabanlı 250 cm Şişme Bot', 'X-Cape', 50000),
    it('2250514B', 'X-Cape Ahşap Tabanlı 250 cm Şişme Bot', 'X-Cape', 50000),
    it('ARN1', 'HP 305 Mürekkep Kartuş X7K12A', 'HP', 500, false),
    it('ARN2', 'HP 305 Mürekkep Kartuş X7K12A', 'HP', 510, true),
    it('GMX1', 'GoldMoto GM3BP Yedek Conta', 'Goldmoto', 150),
  ]);
  assert.deepEqual(r.kept.map((x) => x.sku).sort(), ['2250513B', '2250514B', 'ARN2', 'GMX1', 'PRSkrb-365']);
  assert.equal(r.dupOthers, 3);
  assert.equal(r.dupSelf, 1, 'aynı ürün iki kez varsa stokta olan kalır');
  // Varyantlar (farklı ürün kodu, aynı teknik terimler) silinmez.
  const v = makeDeduper([])([
    it('KVR32S22S8/8', 'Kingston 8GB DDR4 3200MHz Notebook Bellek', 'Kingston', 900),
    it('KVR32N22S8/8', 'Kingston 8GB DDR4 3200MHz Masaüstü Bellek', 'Kingston', 900),
    it('DS-2CD1123', 'Hikvision 2MP 1080p IP67 Dome Kamera', 'Hikvision', 1500),
    it('DS-2CD1023', 'Hikvision 2MP 1080p IP67 Bullet Kamera', 'Hikvision', 1500),
  ]);
  assert.equal(v.kept.length, 4);
  assert.equal(modelKey('Kingston', 'Kingston 8GB DDR4 3200MHz Notebook Bellek'), '');
  // Aynı ürün kodu iki önekle gelirse veritabanında zaten olan kalır.
  const k = makeDeduper([], new Set(['BATIX99']))([it('ZENTRAX99', 'Ürün X99', 'A', 10), it('BATIX99', 'Ürün X99', 'A', 10)]);
  assert.deepEqual(k.kept.map((x) => x.sku), ['BATIX99']);
});

test('batiteknoloji: kategori eşleme', () => {
  assert.equal(batiGroup(['ELEKTRONİK', 'Bilgisayar', 'Dizüstü']), 'bilgisayar');
  assert.equal(batiGroup(['ELEKTRONİK', 'Yedek Parça Çözümleri']), 'yedek-parca');
  assert.equal(batiGroup(['DENİZCİLİK', 'Deniz Araçları', 'Su Altı Scooter']), 'su-alti-scooter');
  assert.equal(batiGroup(['TARIM', 'İlaçlama Makinaları ve Pompaları']), 'ilaclama');
  assert.equal(batiGroup(['TARIM', 'Motorlu Tırpanlar']), 'ot-toprak');
  assert.equal(batiGroup(['ENERJİ', 'Güneş Panelleri']), 'enerji-sistemleri');
  assert.equal(batiGroup(['ENERJİ', 'Dizel Jeneratörler']), 'guc-urunleri');
  assert.equal(batiGroup(['EV & MUTFAK', 'Meyve - Sebze Kurutma Fırınları']), 'kurutma');
  assert.equal(batiGroup(['ELEKTRONİK', 'CCTV']), 'guvenlik-sistemleri');
  assert.equal(batiGroup(['Kategorisiz']), 'aksesuar');
  assert.equal(batiGroup(['EV & MUTFAK', 'Espresso Makineleri']), 'gida-isleme');
  assert.equal(batiGroup(['DENİZCİLİK', 'Havuz Robotu']), 'deniz-motoru');
});

test('fotoğraf adresi düzeltme ve satıcı varsayılanları', async () => {
  const { fixImageUrl } = await import('../lib/sync/images.js');
  assert.equal(fixImageUrl('https://platincdn.com/4528/pictures/https%3A/platincdn.com/4528/pictures/A.jpg'), 'https://platincdn.com/4528/pictures/A.jpg');
  assert.equal(fixImageUrl('https://platincdn.com/4528/pictures/B.png'), 'https://platincdn.com/4528/pictures/B.png');
  assert.equal(fixImageUrl('javascript:alert(1)'), '');
  const saved = process.env.BANKA_HESAPLARI;
  delete process.env.BANKA_HESAPLARI;
  assert.equal(parseBankAccounts().length, 0, 'ortam değişkeni yoksa kodda yedek hesap kullanılmaz');
  process.env.BANKA_HESAPLARI = 'bozuk';
  assert.equal(parseBankAccounts().length, 0, 'ortam değişkeni geçersizse kodda yedek hesap kullanılmaz');
  if (saved === undefined) delete process.env.BANKA_HESAPLARI;
  else process.env.BANKA_HESAPLARI = saved;
});

test('solardepo: fiyat okuma ve %3 indirim', async () => {
  const { parseProductPage, fetchSolardepoPrices } = await import('../lib/sync/solardepo.js');
  const page = (brand, price) => `<script type="application/ld+json">{"@type":"Website"}</script><script type="application/ld+json">{"@context":"https://schema.org/","@type":"Product","sku":"LPGS200-12","brand":{"@type":"Brand","name":"${brand}"},"offers":{"@type":"Offer","priceCurrency":"TRY","price":"${price}"}}</script>`;
  assert.deepEqual(parseProductPage(page('Soleron', '17160')), { brand: 'Soleron', sku: 'LPGS200-12', price: 17160 });
  assert.equal(parseProductPage('<html></html>'), null);
  assert.equal(parseProductPage(page('Soleron', '0')), null);
  assert.equal(parseProductPage(page('Soleron', '17.160')), null, 'binlik ayraçlı fiyat 17,16 TL okunmaz');
  assert.equal(parseProductPage(page('Soleron', '17160,50')).price, 17160.5);
  const pages = { a: page('Soleron', '17160'), b: page('Başka', '100'), c: null };
  const fetchImpl = async (url) => {
    const k = url.split('/').pop();
    return pages[k] ? { ok: true, text: async () => pages[k] } : { ok: false, status: 404 };
  };
  const r = await fetchSolardepoPrices({ map: { SLRBAT12200JL: 'a', X1: 'b', X2: 'c' }, fetchImpl });
  const moved = await fetchSolardepoPrices({ map: { A: 'a' }, fetchImpl: async () => ({ ok: true, url: 'https://www.solardepo.com/baska-urun', text: async () => pages.a }) });
  assert.equal(moved.prices.size, 0, 'başka sayfaya yönlendirilen ürünün fiyatı alınmaz');
  const same = await fetchSolardepoPrices({ map: { A: 'a.b-c' }, fetchImpl: async () => ({ ok: true, url: 'https://www.solardepo.com/a.b-c', text: async () => pages.a }) });
  assert.equal(same.prices.size, 1);
  assert.equal(r.prices.get('SLRBAT12200JL').price, 16645.2);
  assert.equal(r.prices.get('SLRBAT12200JL').listPrice, 17160);
  assert.equal(r.prices.size, 1);
  assert.equal(r.errors.length, 2);
});

test('kadmec: kategori eşleme', async () => {
  const { kadmecGroup, kadmecGroupForPath } = await import('../lib/sync/kadmec-map.js');
  assert.equal(kadmecGroup(['ceviz-ve-findik-kirma-makineleri', 'motorlu-ceviz-badem-findik-kirma-makineleri', 'yeni-eklenen-urunler']), 'kirma');
  assert.equal(kadmecGroup(['rendeli-ceviz-soyma-makineleri']), 'ceviz-soyma');
  assert.equal(kadmecGroup(['kadmec-yedek-parca', 'oleo-mac-efco-icin-yedek-parcalar']), 'yedek-parca');
  assert.equal(kadmecGroup(['yem-kirma-makineleri']), 'hayvancilik');
  assert.equal(kadmecGroup(['un-degirmenleri']), 'gida-isleme');
  assert.equal(kadmecGroup(['uzum-sapi-alma-ve-tane-patlatma-makineleri']), 'meyve-pres');
  assert.equal(kadmecGroup(['sirt-tipi-atomizer-p-r-c']), 'ilaclama');
  assert.equal(kadmecGroup(['makineler-icin-hazir-elektrik-panolari']), 'kontrol-panolari');
  assert.equal(kadmecGroup(['bilinmeyen']), 'tarim');
  assert.equal(kadmecGroup(['ceviz-isleme-tesisleri']), 'tesis');
  assert.equal(kadmecGroup(['motorlu-tirpanlar']), 'ot-toprak');
  assert.equal(kadmecGroup(['kamp-karavan']), 'bahce');
  assert.equal(kadmecGroup(['odun-ve-gazli-seyyar-bahce-firinlari']), 'firin-ocak');
  assert.equal(kadmecGroup(['odun-kirma-makineleri']), 'budama');
  assert.equal(kadmecGroup(['hava-kompresorleri']), 'guc-urunleri');
  assert.equal(kadmecGroup(['meyve-toplama-makineleri']), 'hasat');
  const P = (s) => s.split('>').map((x) => x.trim().toLowerCase().replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
  assert.equal(kadmecGroupForPath(P('Ürün İşleme Makineleri > Kabuklu Yemişler Üzerine Makineler > Kırma Makine ve Aletleri > Ceviz ve Fındık Kırma Makineleri > Motorlu Ceviz, Badem, Fındık Kırma Makineleri')), 'kirma');
  assert.equal(kadmecGroupForPath(P('Peyzaj ve Hobi > Kar - Buz Mücadele Ekipmanları > Kar Küreme Makineleri')), 'ot-toprak');
  assert.equal(kadmecGroupForPath(P('Makineler İçin Hazır Elektrik Panoları')), 'kontrol-panolari');
  assert.equal(kadmecGroupForPath(P('Kümes ve Hayvancılık > Kuluçka Makineleri')), 'hayvancilik');
  assert.equal(kadmecGroupForPath(P('Bahçe - Bağlar İçin Makine ve Ekipmanlar')), 'bahce');
  assert.equal(kadmecGroupForPath([]), 'tarim');
});

test('sipariş bildirimi ve Bizimhesap', async () => {
  const { buildMessage } = await import('../lib/mailer.js');
  const m = buildMessage({ from: 'siparis@zentra.com.tr', to: ['destek@zentra.com.tr'], subject: 'Yeni sipariş PK-1 · 8.900 TL', text: 'Çay\nşeker', replyTo: 'a@b.co\r\nBcc: x@y.z' });
  assert.match(m, /^From: siparis@zentra.com.tr\r\nTo: destek@zentra.com.tr\r\nSubject: =\?UTF-8\?B\?/);
  assert.ok(!/Bcc:|Reply-To:/.test(m));
  assert.match(buildMessage({ from: 'a@b.co', to: 'c@d.co', subject: 'x', text: 'y', replyTo: 'ali@ornek.com' }), /\r\nReply-To: ali@ornek.com\r\n/);
  // Uzun UTF-8 konu 75 karakteri aşmayan parçalara bölünür.
  const subj = buildMessage({ from: 'a@b.co', to: 'c@d.co', subject: 'Ş'.repeat(70), text: 'y' }).match(/Subject: ([\s\S]*?)\r\nDate/)[1];
  assert.ok(subj.split('\r\n ').every((w) => w.length <= 75));
  const body = m.split('\r\n\r\n')[1].replace(/\r\n/g, '');
  assert.equal(Buffer.from(body, 'base64').toString('utf8'), 'Çay\nşeker');
  const { bizimhesapPayload, orderMailText } = await import('../lib/order-format.js');
  const x = {
    o: { id: 'u1', order_no: 'PK-261210-00001', total: '12000.00', status: 'odeme-alindi', created_at: '2026-12-10T10:00:00Z', paid_at: '2026-12-10T12:00:00Z' },
    c: { name: 'Ali Veli', phone: '+905321234567', email: 'ali@ornek.com', city: 'İzmir', district: 'Bornova', address: 'Örnek Mah. 1 Sok. No 2', invoice: 'bireysel', note: '' },
    items: [{ sku: 'CKK45', name: 'Kırma', unit_price: '6000.00', quantity: 2 }],
  };
  const p = bizimhesapPayload(x, 'FIRM', 20);
  assert.equal(p.amounts.total, 12000);
  assert.equal(p.amounts.net, 10000);
  assert.equal(p.amounts.tax, 2000);
  assert.equal(p.details[0].unitPrice, 5000);
  // grossPrice = adet × birim fiyat; satır toplamı KDV dahil tutara eşit kalır.
  const q = bizimhesapPayload({ ...x, items: [{ sku: 'A', name: 'A', unit_price: '99.99', quantity: 3 }] }, 'FIRM', 20).details[0];
  assert.equal(q.grossPrice, 249.99);
  assert.equal(q.total, 299.97);
  assert.equal(Math.round((q.net + q.tax) * 100), Math.round(q.total * 100));
  assert.equal(p.invoiceNo, 'PK-261210-00001');
  assert.match(p.customer.customerId, /^PK[0-9a-f]{14}$/);
  const t = orderMailText(x, 'https://pesinkaca.com');
  assert.match(t, /PK-261210-00001/);
  const tNo = orderMailText(x, 'https://pesinkaca.com', { accounts: [], missing: true, reason: 'yok', dropped: 0 });
  assert.ok(tNo.includes(BANK_UNAVAILABLE_TEXT), 'hesap eksikse e-postada uyarı');
  assert.ok(!/TR\d{2}( ?\d{4}){5}/.test(tNo), 'hesap eksikse e-postada IBAN yok');
  const tOk = orderMailText(x, 'https://pesinkaca.com', bankStatus('Örnek Bankası|Örnek Ltd|TR420001000000000000000001', () => {}));
  assert.match(tOk, /TR42 0001 0000 0000 0000 0000 01/, 'geçerli hesap e-postada listelenir');
  assert.ok(!tOk.includes(BANK_UNAVAILABLE_TEXT));
  assert.match(t, /Ali Veli/);
  assert.match(t, /2 adet/);
});

test('başlığa göre kategori', async () => {
  const { groupFromTitle } = await import('../lib/sync/title-groups.js');
  const g = (n, c = 'tarim') => groupFromTitle(n, c);
  assert.equal(g('Dalle SS-80H Paslanmaz Çelik 80 Tepsili Çift Katmanlı Gıda Kurutma Makinesi', 'gida-isleme'), 'kurutma');
  assert.equal(g('Dalle DFD-06 Freeze Dryer Dondurarak Gıda Kurutma Fırını'), 'kurutma');
  assert.equal(g('Dalle LT-195 28 Tepsi Endüstriyel Paslanmaz Çelik Meyve Kurutma Makinesi'), 'kurutma');
  assert.equal(g('Dalle SS-08 Meyve Kurutma Makinası Paslanmaz Tepsi 30x28 cm', 'kurutma'), 'aksesuar');
  assert.equal(g('Suca 8603-8610 Akülü Budama Makası Uzatma Aparatı Boru İçi Kablosu'), 'aksesuar');
  assert.equal(g('Husqvarna 225i Akülü Testere Akü+Şarj Cihazı Set'), 'budama');
  assert.equal(g('Pars Olive Premium Akülü Zeytin Hasat Makinası + Şarj Cihazi + Testere'), 'hasat');
  assert.equal(g('Sublue Navbow Su Altı Sea Scooter + Yedek Akü', 'su-alti-scooter'), 'su-alti-scooter');
  assert.equal(g('Tomking TKC148E 2 Zamanlı 3.5 HP Kısa Şaft Deniz ve Tatlı Su Motoru', 'deniz-motoru'), 'deniz-motoru');
  assert.equal(g('GoldMoto Dizel Motor 15Hp Marşlı Krank Mili Konik GM1100F-G1', 'guc-urunleri'), 'guc-urunleri');
  assert.equal(g('Shernbao CAC-868 Lityum Akülü Köpek Traş Makinası', 'hayvancilik'), 'hayvancilik');
  assert.equal(g('Lenovo ThinkPad Lityum Batarya', 'bilgisayar'), null);
  assert.equal(g('Bilinmeyen Ürün'), null);
  assert.equal(g('Oleo-Mac 937 Testere Yağ Pompası', 'yedek-parca'), null);
  assert.equal(g('Patates Hasat Makinesi'), 'hasat');
  assert.equal(g('Soğan Dikim Makinesi'), null);
  assert.equal(g('Saman Balya Presi'), null);
});

test('alt kategoriler', async () => {
  const { subgroupFor, subgroupName, SUBGROUPS } = await import('../lib/sync/subgroups.js');
  const s = subgroupFor;
  assert.equal(s('bilgisayar', 'ASUS GEFORCE ROG-ASTRAL-RTX5090-O32G-GAMING 32GB GDDR7'), 'ekran-karti');
  assert.equal(s('bilgisayar', 'INTEL CORE CI7 12700 2.1GHZ 25MB 1700P FANSIZ (TRAY)'), 'islemci');
  assert.equal(s('bilgisayar', '32 GB DDR5 6000MHZ KINGSTON BEAST BLACK EXPO CL30'), 'bellek');
  assert.equal(s('bilgisayar', '2 TB KINGSTON NV3 M.2 NVME PCIE GEN4'), 'ssd-disk');
  assert.equal(s('bilgisayar', 'LENOVO NB THINKPAD X9-14 21QA001NTX ULTRA 7 258V 32GB 1TB'), 'dizustu');
  assert.equal(s('ag-urunleri', 'TP-LINK TL-SG1008D 8 PORT GIGABIT PLASTİK KASA SWITCH'), 'switch');
  assert.equal(s('ag-urunleri', 'Cat6 UTP Patch Cord LSOH 3m Turuncu'), 'patch-kablo');
  assert.equal(s('ag-urunleri', 'LC-UPC Pigtail OS1/OS2 1m'), 'fiber');
  assert.equal(s('yazici-sarf', 'NO 216A KIRMIZI TONER'), 'toner');
  assert.equal(s('guvenlik-sistemleri', 'HILOOK NVR-104H-D 4 KANAL NETWORK KAYIT CİHAZI'), 'kayit-cihazi');
  assert.equal(s('kurutma', 'Dalle DFD-06 Freeze Dryer Dondurarak Gıda Kurutma Fırını'), 'freeze-dryer');
  // Sıra/kapsam hataları için geri dönüş testleri: aksesuarlar ve parçalar ana ürüne düşmemeli.
  assert.equal(s('bilgisayar', 'ASUS TUF GAMING A620M-PLUS AM5 DDR5 ANAKART'), 'anakart');
  assert.equal(s('bilgisayar', 'NOTEBOOK ÇANTASI 15.6 SİYAH'), 'canta');
  assert.equal(s('bilgisayar', 'DEEPCOOL LE720 AIO SIVI SOĞUTMA'), 'sogutma');
  assert.equal(s('bilgisayar', 'ARCTIC FREEZER 36 CPU COOLER'), 'sogutma');
  assert.equal(s('bilgisayar', 'SANDISK 64GB USB BELLEK'), 'usb-hafiza');
  assert.equal(s('bilgisayar', 'APC 650VA KESİNTİSİZ GÜÇ KAYNAĞI'), 'ups');
  assert.equal(s('bilgisayar', 'HPE PROLIANT ML30 GEN11 TOWER SUNUCU'), 'sunucu');
  assert.equal(s('bilgisayar', 'KINGSTON 16GB DDR4 3200MHZ NOTEBOOK RAM SODIMM'), 'bellek');
  assert.equal(s('ag-urunleri', 'ATEN CS22U 2 PORT USB KVM SWITCH'), 'kvm');
  assert.equal(s('ag-urunleri', 'CAT6 OUTDOOR UTP KABLO 305M'), 'kablo');
  assert.equal(s('ag-urunleri', 'UGREEN USB-C TO HDMI ADAPTÖR'), 'kablo-adaptor');
  assert.equal(s('yazici-sarf', 'HP LASERJET PRO M404DN 38 SAYFA/DK LAZER YAZICI'), 'lazer');
  assert.equal(s('yazici-sarf', 'BROTHER DCP-T420W MÜREKKEP TANKLI YAZICI'), 'murekkep-yazici');
  assert.equal(s('yazici-sarf', 'CANON LIDE 300 TARAYICI 2400 DPI'), 'tarayici');
  assert.equal(s('guvenlik-sistemleri', 'HIKVISION DUMAN DEDEKTÖRÜ'), 'yangin');
  assert.equal(s('guvenlik-sistemleri', 'IP KAMERA ADAPTÖRÜ 12V 2A'), 'kablo-aksesuar');
  assert.equal(s('elektronik', 'SAMSUNG GALAXY BUDS 3 PRO KULAKLIK'), 'kulaklik-ses');
  assert.equal(s('gida-isleme', 'UZUN SPAGETTİ MAKARNA MAKİNESİ'), 'makarna-hamur');
  assert.equal(s('deniz-motoru', 'ePropulsion Spirit 1.0 Batarya'), 'batarya-aksesuar');
  assert.equal(s('yedek-parca', 'Budama Makası Motoru'), 'budama');
  assert.equal(s('bilgisayar', 'Bilinmeyen'), 'diger');
  assert.equal(s('yok-boyle-grup', 'x'), 'diger');
  assert.equal(subgroupName('ag-urunleri', 'switch'), 'Switch');
  assert.equal(subgroupName('ag-urunleri', 'diger'), 'Diğer');
  // Bir grupta aynı alt kategori adresi iki kez tanımlanmamalı.
  for (const [g, list] of Object.entries(SUBGROUPS)) assert.equal(new Set(list.map((x) => x.slug)).size, list.length, g);
});

test('vitrin satırlarını sıkıştırma ve iletişim bağlantıları', async () => {
  const { packRows, unpackRows } = await import('../lib/rows.js');
  const r = [{ id: 'a', sku: 'S1', name: 'Ürün', price: 10.5, inStock: true, group: 'tarim', slug: 'urun', thumb: null, label: 'havale fiyatı' }];
  assert.deepEqual(unpackRows(JSON.parse(JSON.stringify(packRows(r)))), r);
  assert.deepEqual(unpackRows(null), []);
  const { waHref, telHref } = await import('../lib/contact.js');
  assert.equal(waHref('+90 532 171 48 64'), 'https://wa.me/905321714864');
  assert.equal(waHref('+90 532 171 48 64', 'PK-1 & ödeme'), 'https://wa.me/905321714864?text=PK-1%20%26%20%C3%B6deme');
  assert.equal(telHref('+90 (232) 504 86 33'), 'tel:+902325048633');
  assert.equal(waHref('0532 171 48 64'), 'https://wa.me/905321714864');
  assert.equal(waHref('532 171 48 64'), 'https://wa.me/905321714864');
  assert.equal(waHref(''), '');
});

test('ürün sorusu, bildirim ve teklif formları', async () => {
  const { validateQuestion, validateAlert, validateQuoteRequest, alertKindFor, priceDropped, validToken, cleanAnswer } = await import('../lib/engage-rules.js');
  const q = { slug: 'urun-1', name: ' Ayşe  K. ', email: ' Ayse@Example.com ', question: 'Bu ürünün\r\n\r\n\r\nmotor gücü nedir?', consent: true };
  const ok = validateQuestion(q);
  assert.equal(ok.error, undefined);
  assert.equal(ok.value.name, 'Ayşe K.');
  assert.equal(ok.value.email, 'ayse@example.com');
  assert.equal(ok.value.question, 'Bu ürünün\n\nmotor gücü nedir?', 'satır sonları korunur, fazla boş satır atılır');
  assert.match(validateQuestion({ ...q, question: 'kısa' }).error, /en az 10/);
  assert.match(validateQuestion({ ...q, question: 'x'.repeat(501) }).error, /en fazla 500/);
  assert.match(validateQuestion({ ...q, email: 'yok' }).error, /e-posta/);
  assert.match(validateQuestion({ ...q, consent: 'on' }).error, /KVKK/);
  assert.match(validateQuestion({ ...q, slug: '../x' }).error, /Ürün/);
  assert.match(validateQuestion({ ...q, question: 'Ucuzunu www.ornek.com adresinde buldum' }).error, /web adresi/);
  assert.equal(validateQuestion({ ...q, name: 'x'.repeat(80) }).value.name.length, 40);
  assert.equal(validateQuestion({ ...q, question: '<script>alert(1)</script> nedir bu ürün' }).value.question.includes('<'), false);
  assert.equal(cleanAnswer(' ').error !== undefined, true);
  assert.equal(cleanAnswer('Evet, 2 yıl garantilidir.').value, 'Evet, 2 yıl garantilidir.');

  assert.equal(validateAlert({ slug: 'a', email: 'a@b.co', consent: true }).value.email, 'a@b.co');
  assert.match(validateAlert({ slug: 'a', email: 'a@b.co' }).error, /KVKK/);
  assert.equal(alertKindFor(false), 'stok');
  assert.equal(alertKindFor(true), 'fiyat');
  assert.equal(priceDropped(990, 1000), true, 'tam %1 düşüş');
  assert.equal(priceDropped(990.01, 1000), false);
  assert.equal(priceDropped('9900.00', '10000.00'), true, 'veritabanından gelen metin değerler');
  assert.equal(priceDropped(1000, 1000), false);
  assert.equal(priceDropped(0, 1000), false);
  assert.equal(validToken('a'.repeat(43)), true);
  assert.equal(validToken('kısa'), false);
  assert.equal(validToken({}), false);

  const t = { company: 'Örnek Tarım Ltd', name: 'Ali Veli', phone: '0532 123 45 67', email: 'ali@ornek.com', quantity: '25', note: 'Teslim İzmir', consent: true, slug: 'urun-1' };
  const tv = validateQuoteRequest(t);
  assert.equal(tv.error, undefined);
  assert.equal(tv.value.phone, '05321234567');
  assert.equal(tv.value.quantity, 25);
  assert.match(validateQuoteRequest({ ...t, quantity: '0' }).error, /Adet/);
  assert.match(validateQuoteRequest({ ...t, phone: '123' }).error, /telefon/);
  assert.equal(validateQuoteRequest({ ...t, slug: 'BOZUK slug' }).value.slug, '', 'geçersiz ürün adresi atılır');
});

test('kupon: kod, indirim hesabı ve yönetici formu', async () => {
  const { normalizeCouponCode, couponDiscount, validateCouponInput, parseIstanbulLocal, splitDiscount } = await import('../lib/engage-rules.js');
  assert.equal(normalizeCouponCode(' yılbaşı10 '), 'YILBASI10');
  assert.equal(normalizeCouponCode('indirim-25'), 'INDIRIM-25');
  assert.equal(normalizeCouponCode('ab'), null);
  assert.equal(normalizeCouponCode("x' OR 1=1"), null);
  const now = new Date('2026-12-10T12:00:00Z');
  const c = { active: true, kind: 'yuzde', value: '10.00', min_total: '0', starts_at: null, ends_at: null, max_uses: null, used_count: 0 };
  assert.deepEqual(couponDiscount(c, 1234.56, now), { subtotal: 1234.56, discount: 123.46, total: 1111.1 });
  assert.equal(couponDiscount({ ...c, value: '80' }, 1000, now).discount, 500, 'yüzde en fazla %50');
  assert.deepEqual(couponDiscount({ ...c, kind: 'tutar', value: '1500' }, 1000, now), { subtotal: 1000, discount: 1000, total: 0 }, 'indirim ara toplamı aşmaz');
  assert.equal(couponDiscount({ ...c, kind: 'tutar', value: '250.5' }, 999.99, now).total, 749.49);
  assert.match(couponDiscount({ ...c, active: false }, 1000, now).error, /geçersiz/);
  assert.match(couponDiscount(null, 1000, now).error, /geçersiz/);
  assert.match(couponDiscount({ ...c, starts_at: '2026-12-11T00:00:00Z' }, 1000, now).error, /henüz/);
  assert.match(couponDiscount({ ...c, ends_at: '2026-12-10T12:00:00Z' }, 1000, now).error, /süresi/);
  assert.match(couponDiscount({ ...c, max_uses: 5, used_count: 5 }, 1000, now).error, /hakkı/);
  assert.equal(couponDiscount({ ...c, max_uses: 5, used_count: 4 }, 1000, now).discount, 100);
  assert.match(couponDiscount({ ...c, min_total: '2000' }, 1999.99, now).error, /2\.000 TL ve üzeri/);
  assert.match(couponDiscount({ ...c, kind: 'baska' }, 1000, now).error, /geçersiz/);

  assert.equal(parseIstanbulLocal('2026-12-31T23:59').toISOString(), '2026-12-31T20:59:00.000Z');
  assert.equal(parseIstanbulLocal(''), null);
  assert.equal(parseIstanbulLocal('31.12.2026'), undefined);
  const v = validateCouponInput({ code: 'yeni-yil', kind: 'yuzde', value: '15', minTotal: '', maxUses: '100', startsAt: '', endsAt: '2027-01-01T00:00' });
  assert.equal(v.error, undefined);
  assert.deepEqual({ ...v.value, endsAt: v.value.endsAt.toISOString() }, { code: 'YENI-YIL', kind: 'yuzde', value: 15, minTotal: 0, maxUses: 100, startsAt: null, endsAt: '2026-12-31T21:00:00.000Z' });
  assert.match(validateCouponInput({ code: 'ABC', kind: 'yuzde', value: '60' }).error, /50/);
  assert.match(validateCouponInput({ code: 'ABC', kind: 'tutar', value: '0' }).error, /tutar/);
  assert.match(validateCouponInput({ code: 'ABC', kind: 'x', value: '10' }).error, /tür/);
  assert.match(validateCouponInput({ code: 'ABC', kind: 'tutar', value: '10', maxUses: '1.5' }).error, /sınır/);
  assert.match(validateCouponInput({ code: 'ABC', kind: 'tutar', value: '10', startsAt: '2027-01-02T00:00', endsAt: '2027-01-01T00:00' }).error, /Bitiş/);
  assert.equal(validateCouponInput({ code: 'ABC', kind: 'tutar', value: '99,90' }).value.value, 99.9);

  assert.deepEqual(splitDiscount([10000, 20000, 30000], 6000), [1000, 2000, 3000]);
  const parts = splitDiscount([333, 333, 334], 100);
  assert.equal(parts.reduce((s, x) => s + x, 0), 100);
  assert.deepEqual(splitDiscount([500, 500], 0), [0, 0]);
  assert.deepEqual(splitDiscount([500, 500], 5000), [500, 500], 'indirim satır toplamını aşmaz');
});

test('kuponlu sipariş: e-posta metni ve Bizimhesap indirimi', async () => {
  const { bizimhesapPayload, orderMailText } = await import('../lib/order-format.js');
  const base = {
    o: { id: 'u2', order_no: 'PK-261210-00002', total: '10799.73', subtotal: '11999.70', discount: '1199.97', coupon_code: 'YENI10', status: 'odeme-alindi', created_at: '2026-12-10T10:00:00Z', paid_at: '2026-12-10T12:00:00Z' },
    c: { name: 'Ali Veli', phone: '05321234567', email: 'ali@ornek.com', city: 'İzmir', district: 'Bornova', address: 'Örnek Mah. 1 Sok. No 2', invoice: 'bireysel', note: '' },
    items: [
      { sku: 'A', name: 'A', unit_price: '6000.00', quantity: 1 },
      { sku: 'B', name: 'B', unit_price: '99.99', quantity: 3 },
      { sku: 'C', name: 'C', unit_price: '5699.73', quantity: 1 },
    ],
  };
  const p = bizimhesapPayload(base, 'FIRM', 20);
  const k = (n) => Math.round(n * 100);
  assert.equal(k(p.amounts.total), k(10799.73), 'belge toplamı indirimli sipariş toplamına eşit');
  assert.equal(k(p.details.reduce((s, d) => s + d.total, 0)), k(10799.73));
  assert.ok(p.amounts.discount > 0);
  for (const d of p.details) {
    assert.equal(k(d.net), k(d.grossPrice) - k(d.discount), 'net = brüt − indirim');
    assert.equal(k(d.total), k(d.net) + k(d.tax), 'toplam = net + KDV');
    assert.ok(d.discount >= 0 && d.tax >= 0);
  }
  assert.equal(k(p.amounts.net), k(p.amounts.gross) - k(p.amounts.discount));
  assert.match(p.note, /Kupon YENI10/);
  // İndirimsiz sipariş eskisi gibi: indirim 0.
  const plain = bizimhesapPayload({ ...base, o: { ...base.o, total: '11999.70', discount: '0', coupon_code: null } }, 'FIRM', 20);
  assert.equal(plain.amounts.discount, 0);
  assert.ok(plain.details.every((d) => d.discount === 0 && d.grossPrice === d.net));
  assert.equal(k(plain.amounts.total), k(11999.7));
  const t = orderMailText(base, 'https://pesinkaca.com');
  assert.match(t, /Ara toplam: 11\.999,70 TL/);
  assert.match(t, /Kupon indirimi \(YENI10\): -1\.199,97 TL/);
  assert.match(t, /Toplam \(kargo ve KDV dahil\): 10\.799,73 TL/);
  assert.ok(!/Kupon/.test(orderMailText({ ...base, o: { ...base.o, discount: '0' } })));
});

test('soru, bildirim ve teklif e-posta metinleri', async () => {
  const { questionAdminMail, questionAnsweredMail, alertMail, quoteRequestMail } = await import('../lib/engage-mail.js');
  const q = { product_name: 'Sublue Vapor', sku: 'V1', slug: 'sublue-vapor', created_at: '2026-12-10T10:00:00Z', display_name: '', question: 'Pil süresi?', answer: '60 dakika.' };
  assert.match(questionAdminMail(q, 'https://x.co').text, /https:\/\/x\.co\/urun\/sublue-vapor/);
  assert.match(questionAnsweredMail(q, 'https://x.co').text, /60 dakika\./);
  const a = alertMail({ kind: 'fiyat', name: 'Vapor', slug: 'v', price: '9900', price_at: '10000' }, 'TOKEN_abc', 'https://x.co');
  assert.match(a.subject, /Fiyatı düştü/);
  assert.match(a.text, /10\.000 TL iken 9\.900 TL/);
  assert.match(a.text, /https:\/\/x\.co\/bildirim\/iptal\?t=TOKEN_abc/);
  assert.match(alertMail({ kind: 'stok', name: 'Vapor', slug: 'v', price: '9900', price_at: '9900' }, 't', 'https://x.co').subject, /Stoğa geldi/);
  const r = quoteRequestMail({ created_at: '2026-12-10T10:00:00Z', product_name: null, quantity: 3 }, { company: 'Firma', name: 'Ali', phone: '05321234567', email: 'a@b.co', note: '' }, 'https://x.co');
  assert.match(r.text, /Adet: 3/);
  assert.match(r.text, /Firma: Firma/);
});

test('ana sayfa vitrinleri: çok satanlar, tekrar önleme ve boyut', async () => {
  const { pickRails, bestsellerPool, railSize, RAIL_MIN } = await import('../lib/rails.js');
  const P = (id) => ({ id, slug: `p-${id}` });
  const range = (a, b) => Array.from({ length: b - a }, (_, i) => P(a + i));
  // Satışı olan ürün 4'ten azsa popüler ürünlerle tamamlanır, aynı ürün iki kez girmez.
  assert.deepEqual(bestsellerPool([P(1), P(2)], [P(2), P(3), P(4)]).map((p) => p.id), [1, 2, 3, 4]);
  // 4 ve üzeri satış varsa yalnızca satılan ürünler.
  assert.deepEqual(bestsellerPool(range(1, 5), [P(9)]).map((p) => p.id), [1, 2, 3, 4]);
  assert.equal(railSize(7), 8);
  assert.equal(railSize(1), 8);
  const defs = [{ key: 'a', title: 'A', href: '/' }, { key: 'b', title: 'B', href: '/b' }, { key: 'c', title: 'C', href: '/c' }, { key: 'd', title: 'D', href: '/d' }];
  const rails = pickRails(defs, { a: range(1, 20), b: [...range(1, 6), ...range(100, 120)], c: range(200, 203), d: range(1, 6) });
  assert.deepEqual(rails.map((r) => r.key), ['a', 'b', 'd'], '4 üründen az adayı olan vitrin atlanır');
  assert.equal(rails[0].items.length, 8);
  assert.ok(rails[1].items.every((p) => p.id >= 100), 'başka vitrinde görünen ürün yerine yenisi seçilir');
  // d'nin tüm adayları a'da var: vitrin boş kalmasın diye tekrar eden ürünlerle doldurulur.
  assert.equal(rails[2].items.length, 5);
  assert.ok(rails.every((r) => new Set(r.items.map((p) => p.id)).size === r.items.length), 'vitrin içinde tekrar yok');
  assert.ok(rails.every((r) => r.items.length <= 8), 'vitrin başına en fazla 8 kart');
  assert.equal(RAIL_MIN, 4);
  assert.equal(pickRails(defs, {}).length, 0);
});

test('ürün karşılaştırma: liste, istek ve tablo satırları', async () => {
  const { cleanSlugs, parseSlugParam, toggleSlug, attrRows, differs, COMPARE_MAX } = await import('../lib/compare-rules.js');
  assert.equal(COMPARE_MAX, 4);
  assert.deepEqual(cleanSlugs(['a', 'a', 'B', 'b-1', 5, null, 'c', 'd', 'e']), ['a', 'b-1', 'c', 'd']);
  assert.deepEqual(cleanSlugs('a'), []);
  assert.deepEqual(parseSlugParam('a,b, c'), ['a', 'b', 'c']);
  assert.equal(parseSlugParam(''), null);
  assert.equal(parseSlugParam('a,b,c,d,e'), null, 'en fazla 4 ürün');
  assert.equal(parseSlugParam("a,b'--"), null, 'geçersiz adres reddedilir');
  assert.equal(parseSlugParam('x'.repeat(161)), null);
  assert.deepEqual(toggleSlug(['a'], 'b'), { list: ['a', 'b'], full: false });
  assert.deepEqual(toggleSlug(['a', 'b'], 'a'), { list: ['b'], full: false });
  assert.deepEqual(toggleSlug(['a', 'b', 'c', 'd'], 'e'), { list: ['a', 'b', 'c', 'd'], full: true });
  assert.deepEqual(toggleSlug(['a', 'b', 'c', 'd'], 'd'), { list: ['a', 'b', 'c'], full: false });
  const rows = attrRows([{ attrs: { Güç: '3 kW', Renk: ['Sarı', 'Siyah'] } }, { attrs: { Güç: '3  KW', Ağırlık: '12 kg' } }]);
  assert.deepEqual(rows.map((r) => r.key), ['Güç', 'Renk', 'Ağırlık']);
  assert.deepEqual(rows[1].values, ['Sarı, Siyah', '—']);
  assert.equal(rows[0].differs, false, 'büyük-küçük harf ve boşluk farkı fark sayılmaz');
  assert.equal(rows[1].differs, true);
  assert.equal(differs(['1']), false, 'tek ürün varken fark vurgulanmaz');
  assert.deepEqual(attrRows([{ attrs: null }, {}]), []);
});

test('dalle: havale fiyatı ve eşleme', async () => {
  const { fetchDalleProducts, matchDalle, modelCodes } = await import('../lib/sync/dalle.js');
  assert.deepEqual(modelCodes('Dalle BY1145-X Meyve'), ['BY1145X']);
  assert.deepEqual(modelCodes('Dalle DZ-400/2SD Profesyonel'), ['DZ400/2SD']);
  const p = (id, sku, name, kurus, stock = true) => ({ id, sku, name, permalink: `https://www.dalle.com.tr/urun/${id}/`, is_in_stock: stock, prices: { price: String(kurus), currency_minor_unit: 2, currency_code: 'TRY' } });
  const list = [
    p(1, '1727552117', 'Dalle SS-116H Paslanmaz 116 Tepsi', 19084000),
    p(2, '10654961', 'Dalle SS-06A Paslanmaz &#8211; Airfryer Hediyeli', 1144000),
    p(3, '4181622', 'Dalle SS-06A Paslanmaz 6 Tepsili', 1101360),
    p(4, '45140072451117', 'Dalle SS-06 Meyve Kurutma Makinası Paslanmaz Tepsi 30&#215;28 cm', 59800),
    { ...p(5, '999', 'Dalle SS-06 Varyasyonlu', 50000), prices: { price: '50000', currency_minor_unit: 2, currency_code: 'TRY', price_range: { min_amount: '50000', max_amount: '90000' } } },
    ...Array.from({ length: 8 }, (_, i) => p(10 + i, `X${i}`, `Dalle ZZ-${i}0 Kurutucu`, 100000)),
  ];
  const theirs = await fetchDalleProducts({ fetchImpl: async () => ({ ok: true, json: async () => list }) });
  const { prices, unmatched } = matchDalle(
    [
      { sku: 'PRS1727552117', name: 'Dalle SS-116H Paslanmaz' },
      { sku: 'ATALARSS-116H', name: 'Dalle SS-116H Paslanmaz 116 tepsi ATALARSS-116H' },
      { sku: 'SS-06A', name: 'Dalle SS-06A Ev Tipi 6 Tepsili' },
      { sku: 'SS-06', name: 'Dalle SS-06 6 Paslanmaz Çelik Tepsili Kurutucu' },
    ],
    theirs,
    5
  );
  assert.equal(prices.get('PRS1727552117').price, 181298);
  assert.equal(prices.get('ATALARSS-116H').listPrice, 190840);
  assert.equal(prices.get('SS-06A').price, 10462.92);
  assert.deepEqual(unmatched, ['SS-06']); // yedek tepsiyle ve varyasyonlu ürünle eşleşmez
  assert.ok(!theirs.some((t) => t.sku === '999'), 'varyasyonlu ürün alınmaz');
});

test('ana sayfa vitrinleri: yedek parça ve aksesuar havuzlara girmez', async () => {
  const { RAIL_SQL } = await import('../lib/catalog.js');
  const { CATEGORY_RAILS } = await import('../lib/rails.js');
  const flat = (s) => s.replace(/\s+/g, ' ');
  assert.match(flat(RAIL_SQL.sold), /p\.group_slug NOT IN \('yedek-parca', 'aksesuar'\)/, 'çok satanlar');
  assert.match(flat(RAIL_SQL.fresh), /group_slug NOT IN \('yedek-parca', 'aksesuar'\)/, 'yeni eklenenler');
  assert.match(flat(RAIL_SQL.popular), /group_slug NOT IN \('yedek-parca', 'aksesuar'\)/, 'popüler tamamlama');
  // Kategori vitrinleri yalnızca tanımlı gruplardan beslenir.
  const railGroups = CATEGORY_RAILS.flatMap((r) => r.groups);
  assert.ok(!railGroups.includes('yedek-parca') && !railGroups.includes('aksesuar'));
});

test('süreç içi önbellek: süre, eşzamanlı istek, hata ve boyut', async () => {
  const { memoize } = await import('../lib/memo.js');
  let t = 0;
  let calls = 0;
  const f = memoize(async (k) => (calls++, `${k}:${calls}`), { ttlMs: 60_000, max: 2, now: () => t });
  assert.deepEqual(await Promise.all([f('a'), f('a')]), ['a:1', 'a:1'], 'aynı anda gelen istekler tek sorgu');
  t = 59_999;
  assert.equal(await f('a'), 'a:1', '60 sn içinde yeniden sorgulanmaz');
  assert.equal(calls, 1);
  t = 60_000;
  assert.equal(await f('a'), 'a:2', 'süre dolunca yenilenir');
  await f('b');
  await f('c'); // en çok 2 anahtar: en eski (a) atılır
  calls = 0;
  await f('a');
  assert.equal(calls, 1);
  let fail = true;
  const g = memoize(async () => { if (fail) throw new Error('x'); return 1; });
  await assert.rejects(g());
  fail = false;
  assert.equal(await g(), 1, 'hata saklanmaz');
});

test('ana sayfa sırası: havuz değişmeden her istekte yeniden karışır', async () => {
  const { arrangeHome } = await import('../lib/catalog.js');
  const pool = Array.from({ length: 60 }, (_, i) => ({ id: i, thumb: i % 7 ? `/img/${i}.webp` : null }));
  const copy = pool.map((p) => p.id);
  const a = arrangeHome(pool, 40);
  const b = arrangeHome(pool, 40);
  assert.deepEqual(pool.map((p) => p.id), copy, 'saklanan havuz değiştirilmez');
  assert.equal(a.length, 60);
  assert.deepEqual([...a].map((p) => p.id).sort((x, y) => x - y), copy, 'ürün eksilmez, tekrar etmez');
  assert.notDeepEqual(a.map((p) => p.id), b.map((p) => p.id), 'sıra istekler arasında değişir');
  assert.deepEqual(new Set(a.slice(0, 40).map((p) => p.id)), new Set(copy.slice(0, 40)), 'en popüler ürünler başta');
  const tail = a.slice(40);
  assert.ok(tail.findIndex((p) => !p.thumb) > tail.findLastIndex((p) => p.thumb), 'fotoğraflılar fotoğrafsızların önünde');
});

test('ürün meta açıklaması: etiketler, satır sonları ve 155 karakter', async () => {
  const { productMetaDescription, htmlToLines, linesToHtml, clip } = await import('../lib/meta.js');
  // Batı açıklaması: satır sonları silinince bitişik kalan etiketler ayrılır.
  assert.deepEqual(htmlToLines('<p>Ürün Adı: Makita DF333<br>Kategori: Matkap</p><p>Güçlü&amp;hafif</p>'), ['Ürün Adı: Makita DF333', 'Kategori: Matkap', 'Güçlü&hafif']);
  assert.deepEqual(htmlToLines('Ürün Adı: Makita DF333Kategori: Matkap'), ['Ürün Adı: Makita DF333', 'Kategori: Matkap']);
  assert.equal(linesToHtml('Ürün Adı: A <b>\nKategori: B\n\nÇok güçlü'), '<p>Ürün Adı: A<br>Kategori: B<br>Çok güçlü</p>');
  assert.equal(linesToHtml('  '), '');
  // Metindeki "<" / ">" etiket sayılmaz; yalnız gerçek etiketler atılır, metin kaçırılır.
  assert.ok(linesToHtml('5 < 10 > 3').includes('5 &lt; 10 &gt; 3'));
  assert.equal(linesToHtml('Gürültü < 85 dB, ağırlık > 2 kg.'), '<p>Gürültü &lt; 85 dB, ağırlık &gt; 2 kg.</p>');
  assert.deepEqual(htmlToLines('<p>Gürültü &lt; 85 dB, ağırlık &gt; 2 kg.</p>'), ['Gürültü < 85 dB, ağırlık > 2 kg.']);
  // script / style içeriği tamamen atılır (birden çok satıra yayılsa da).
  assert.equal(linesToHtml('x <script>alert(1)</script> y'), '<p>x y</p>');
  assert.equal(linesToHtml('a<style>\np{color:red}\n</style>b\n<SCRIPT type="x">\nalert(2)\n</SCRIPT>c'), '<p>a b<br>c</p>');
  assert.deepEqual(htmlToLines('<p>x</p><script>alert(1)</script><style>.a{}</style>'), ['x']);
  // Büyük harfli Türkçe etiketler de ayrılır ve meta açıklamaya girmez.
  assert.deepEqual(htmlToLines('ÜRÜN ADI: Makita DF333KATEGORİ: Matkap'), ['ÜRÜN ADI: Makita DF333', 'KATEGORİ: Matkap']);
  assert.equal(productMetaDescription({ name: 'M', description_html: '<p>ÜRÜN ADI: Makita DF333<br>KATEGORİ: Matkap<br>Hafif ve güçlü.</p>' }), 'Hafif ve güçlü.');
  // Etiket sayılmayan ifadeler: "Alt kategori:" bölünmez, meta "Alt" diye kesilmez.
  assert.deepEqual(htmlToLines('Alt kategori: bahçe aletleri'), ['Alt kategori: bahçe aletleri']);
  assert.equal(productMetaDescription({ name: 'M', description_html: '<p>Alt kategori: bahçe aletleri, makas ve testere</p>' }), 'Alt kategori: bahçe aletleri, makas ve testere');
  assert.equal(productMetaDescription({ name: 'M', description_html: '<p>Bu kategori: en çok satanlar arasında.</p>' }), 'Bu kategori: en çok satanlar arasında.');
  // Eşitleme: yeni biçim, eski biçimle aynı düz metne sahiptir (run.js BARE karşılaştırması); yazılmış özgün açıklamalar korunur.
  const sanitizeHtml = (await import('sanitize-html')).default;
  const bare = (x) => x.replace(/\u00a0/g, ' ').replace(/<[^>]*>/g, '').replace(/\s+/g, '').toLowerCase();
  // Blok ve hücre etiketleri kelimeleri birleştirmez.
  assert.deepEqual(htmlToLines('<table><tr><th>Başlık</th><td>A</td><td>B</td></tr></table>'), ['Başlık A B']);
  assert.deepEqual(htmlToLines('<ul><li>dört</li><li>beş</li></ul>'), ['dört', 'beş']);
  assert.deepEqual(htmlToLines('Güç<td>500 W</td>'), ['Güç 500 W']);
  assert.deepEqual(htmlToLines('<div>bir</div><div>iki</div><h3>üç</h3>dört'), ['bir', 'iki', 'üç', 'dört']);
  assert.equal(productMetaDescription({ name: 'M', description_html: '<ul><li>dört</li><li>beş</li></ul><table><tr><td>Güç</td><td>500 W</td></tr></table>' }), 'dört beş Güç 500 W');
  // Çok satırlı etiketler ve yorumlar parçalanmaz, görünür metne sızmaz.
  assert.equal(linesToHtml('x<img\nsrc=a onerror=alert(1)>y'), '<p>xy</p>');
  assert.equal(linesToHtml('a<!-- a\n b -->c'), '<p>a c</p>');
  assert.equal(linesToHtml('<a\nhref="https://ornek.com">bağlantı</a> metni'), '<p>bağlantı metni</p>');
  for (const plain of ['Ürün Adı: A<br>Kategori: B\nGüçlü & hafif, 5 < 10 > 3', 'x <script>alert(1)</script> y\n"tırnak"', 'ÜRÜN ADI: AKATEGORİ: B<p>Gürültü < 85 dB</p>',
    'x<img\nsrc=a onerror=alert(1)>y\nz', 'a<!-- a\n b -->c', '<table><tr><th>Başlık</th><td>A</td></tr></table><ul><li>dört</li><li>beş</li></ul>']) {
    const old = `<p>${sanitizeHtml(plain, { allowedTags: [], allowedAttributes: {} })}</p>`;
    assert.equal(bare(linesToHtml(plain)), bare(old), plain);
  }
  const long = 'Kompakt gövdesi ve yüksek torku sayesinde ahşap, metal ve plastik yüzeylerde rahatça çalışır. ' +
    'İki vitesli şanzıman, LED çalışma lambası ve hızlı şarj edilen bataryasıyla atölye ve saha işleri için idealdir.';
  for (const html of [`<p>Ürün Adı: Makita DF333<br>Kategori: Matkap<br>${long}</p>`, `<p>Ürün Adı: Makita DF333Kategori: Matkap</p><p>${long}</p>`]) {
    const d = productMetaDescription({ name: 'Makita DF333', description_html: html });
    assert.ok(d.length <= 155, `155'i aşmaz (${d.length})`);
    assert.doesNotMatch(d, /Ürün Adı|Kategori/, 'etiketler meta açıklamada geçmez');
    assert.doesNotMatch(d, /[a-zçğıöşü][A-ZÇĞİÖŞÜ]/, 'bitişik kelime yok');
    assert.ok(d.endsWith('…'));
    const body = d.slice(0, -1);
    assert.ok(long.startsWith(body) && /[\s,.]/.test(long[body.length]), 'kelime ortasında kesilmez');
  }
  // Kısa açıklama önceliklidir; kısa metin kısaltılmaz.
  assert.equal(productMetaDescription({ name: 'X', short_html: '<p>Kısa &amp; net.</p>', description_html: '<p>Uzun</p>' }), 'Kısa & net.');
  // Yalnızca etiket satırları varsa ya da açıklama boşsa yedek metin.
  assert.equal(productMetaDescription({ name: 'Makita DF333', description_html: '<p>Ürün Adı: Makita DF333<br>Kategori: Matkap</p>' }), 'Makita DF333 – KDV dahil peşin fiyat');
  assert.equal(productMetaDescription({ name: 'Makita DF333' }), 'Makita DF333 – KDV dahil peşin fiyat');
  assert.ok(productMetaDescription({ name: 'A'.repeat(200) }).length <= 155);
  assert.equal(clip('a'.repeat(155)), 'a'.repeat(155));
  assert.equal(clip(`${'a'.repeat(150)} bcdefgh`), `${'a'.repeat(150)}…`);
  assert.equal(clip(`${'a'.repeat(154)} b`), `${'a'.repeat(154)}…`);
});

test('Kadıoğlu fotoğrafları: magaza.atalarmakina.com (platincdn.com) fotoğrafları yerelde saklanır', async () => {
  const { isLocalSource, localPhotos, localUrl } = await import('../lib/image-cache.js');
  assert.ok(isLocalSource('https://platincdn.com/4528/pictures/ABC123.jpg'));
  assert.ok(isLocalSource('https://magaza.atalarmakina.com/images/x.webp'));
  assert.ok(isLocalSource('https://kadmec.com/wp-content/uploads/2024/01/a.jpg'), 'kadmec.com kuralı aynen');
  assert.ok(!isLocalSource('https://kadmec.com/baska/a.jpg'));
  assert.ok(!isLocalSource('http://platincdn.com/4528/pictures/A.jpg'), 'yalnız https');
  assert.ok(!isLocalSource('https://platincdn.com.evil.com/a.jpg'));
  assert.ok(!isLocalSource('https://platincdn.com/4528/pictures/'), 'fotoğraf olmayan adres');
  assert.ok(!isLocalSource('https://platincdn.com:8443/4528/pictures/A.jpg'), 'port verilmiş adres');
  assert.ok(!isLocalSource('https://kullanici:parola@platincdn.com/4528/pictures/A.jpg'), 'kimlik bilgili adres');
  assert.ok(!isLocalSource('https://x@kadmec.com/wp-content/uploads/a.jpg'));
  // Listedeki bilinen biçimler (lib/sync/images.js): platincdn.com/…/pictures/X.jpg ve düzeltilen arena.platinmarket.com/img/Y.jpg.
  assert.ok(isLocalSource('https://arena.platinmarket.com/img/Y.jpg'));
  const { sources, images } = localPhotos(['https://platincdn.com/4528/pictures/A.jpg', 'https://ornek.com/img/B.jpg', 'https://platincdn.com/4528/pictures/A.jpg']);
  assert.deepEqual(sources, ['https://platincdn.com/4528/pictures/A.jpg']);
  assert.deepEqual(images, [localUrl('https://platincdn.com/4528/pictures/A.jpg')]);
  assert.match(images[0], /^\/img\/[a-f0-9]{24}\.jpg$/);

  // Kaynak listesinden: yalnız yerel saklanabilen fotoğraf adresleri döner; eşitleme bunları /img/... olarak yazar.
  const { fetchAtalar } = await import('../lib/sync/sources.js');
  const xml = `<?xml version="1.0"?><urunler>
    <urun><stok_kodu>KD-100</stok_kodu><marka>Kadıoğlu</marka><isim>Kadıoğlu Ceviz Soyma</isim>
      <resimler><resim>https://platincdn.com/4528/pictures/KD100.jpg</resim><resim>https://ornek.com/dis.jpg</resim></resimler></urun>
    <urun><stok_kodu>KD-200</stok_kodu><marka>Kadıoğlu</marka><isim>Kadıoğlu Kırma</isim>
      <resimler><resim>https://ornek.com/yalniz-dis.jpg</resim></resimler></urun>
  </urunler>`;
  const realFetch = globalThis.fetch;
  process.env.AT_FEED = 'https://magaza.atalarmakina.com/xml-bayi/?xml=xml';
  globalThis.fetch = async () => ({ ok: true, text: async () => xml });
  try {
    const at = await fetchAtalar(new Set(['KD-100', 'KD-200']));
    assert.deepEqual(at.photos.get('KD-100'), ['https://platincdn.com/4528/pictures/KD100.jpg']);
    assert.ok(!at.photos.has('KD-200'), 'dış adresli fotoğrafla ürün fotoğrafı değiştirilmez');
    const stored = localPhotos(at.photos.get('KD-100')).images;
    assert.ok(stored.every((u) => u.startsWith('/img/')), 'veritabanına dış görsel adresi yazılmaz');
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.AT_FEED;
  }
});

test('kategori sayfalaması: tüm ürünler sayfalar boyunca, taranabilir adresler', async () => {
  const { parsePage, pageInfo, pageHref, pageWindow, CAT_PAGE } = await import('../lib/rows.js');
  assert.equal(parsePage(undefined), 1);
  assert.equal(parsePage('3'), 3);
  assert.equal(parsePage(['2', '5']), 2);
  for (const bad of ['0', '-1', 'abc', '1.5', '02', '999999']) assert.equal(parsePage(bad), null, bad);
  for (const total of [0, 1, CAT_PAGE - 1, CAT_PAGE, CAT_PAGE + 1, 1234, 5 * CAT_PAGE]) {
    const { pages } = pageInfo(total, 1);
    let shown = 0;
    for (let p = 1; p <= pages; p++) {
      const i = pageInfo(total, p);
      assert.ok(i.exists);
      shown += Math.max(0, Math.min(i.size, total - i.offset)); // LIMIT size OFFSET offset
    }
    assert.equal(shown, total, `${total} ürünün hepsi sayfalarda gösterilir`);
    assert.ok(!pageInfo(total, pages + 1).exists, 'son sayfadan sonrası yok');
  }
  assert.equal(pageHref('/kategori/bahce', 1), '/kategori/bahce', '1. sayfa canonical ile aynı');
  assert.equal(pageHref('/kategori/bahce', 3), '/kategori/bahce?sayfa=3');
  assert.deepEqual(pageWindow(1, 1), [1]);
  assert.deepEqual(pageWindow(5, 10), [1, null, 4, 5, 6, null, 10]);
  assert.deepEqual(pageWindow(2, 4), [1, 2, 3, 4]);
});

test('giriş kilidi: hesap + adres başına; başka adresten denemeler yöneticiyi kilitlemez', async () => {
  const { checkPassword } = await import('../lib/accounts.js');
  const { memoryLockStore, ipScope, lockKey } = await import('../lib/login-lock.js');
  const { hashPassword } = await import('../lib/password.js');
  const { hotp, generateSecret, currentStep, verifyTotp } = await import('../lib/totp.js');
  assert.equal(ipScope('::ffff:203.0.113.9'), '203.0.113.9');
  assert.equal(ipScope('2001:db8:1:2:aaaa::1'), ipScope('2001:db8:1:2:bbbb::7'), 'IPv6: aynı /64 ağı tek kapsam');
  assert.notEqual(ipScope('2001:db8:1:2::1'), ipScope('2001:db8:1:3::1'));
  assert.equal(ipScope(null), 'bilinmiyor');

  let t = 1_000_000;
  const locks = memoryLockStore({ now: () => t });
  const secret = generateSecret();
  const admin = { id: 'a1', username: 'emre', password_hash: await hashPassword('Doğru-parola-123'), totp_enabled: true };
  const find = async (kind, login) => (kind === 'admin' && login === 'emre' ? admin : null);
  const login = (pw, ip) => checkPassword('admin', 'emre', pw, ip, { find, locks });
  const attacker = '198.51.100.7';
  const owner = '203.0.113.20';
  for (let i = 0; i < 5; i++) assert.equal(await login('yanlis', attacker), null);
  // Aynı adresten kaba kuvvet kilitlenir: doğru parola bile kabul edilmez.
  assert.equal(await login('Doğru-parola-123', attacker), null, 'saldırgan adresi kilitli');
  assert.ok(await locks.isLocked(lockKey('admin', 'a1', attacker)));
  // Yönetici kendi adresinden doğru parola + ikinci adım ile girer (ikinci adım zorunluluğu değişmez).
  assert.equal((await login('Doğru-parola-123', owner))?.id, 'a1');
  assert.ok(!(await locks.isLocked(lockKey('admin', 'a1', owner))), 'ikinci adım bu adres için kilitli değil');
  const code = hotp(secret, currentStep());
  assert.notEqual(verifyTotp(secret, code), null);
  // Kilit 15 dakika sonra kalkar; eski hatalar sayılmaz.
  t += 15 * 60_000 + 1;
  assert.equal((await login('Doğru-parola-123', attacker))?.id, 'a1');
  // Bilinmeyen hesap: kilit kaydı oluşmaz, sonuç aynı (null).
  assert.equal(await checkPassword('admin', 'yok', 'x', attacker, { find, locks }), null);
});

test('fotoğraf indirme: yönlendirmeler izin listesinden geçer (SSRF)', async () => {
  const { downloadImage } = await import('../lib/image-cache.js');
  const http = await import('node:http');
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
  let secretHits = 0;
  // İki sahte sunucu: "izinli" kaynak ve iç ağı temsil eden başka bir adres.
  const inner = http.createServer((req, res) => { secretHits++; res.writeHead(200, { 'content-type': 'image/png' }); res.end(png); });
  await new Promise((r) => inner.listen(0, '127.0.0.1', r));
  const innerUrl = `http://localhost:${inner.address().port}/gizli.png`;
  const src = http.createServer((req, res) => {
    const go = (loc) => (res.writeHead(302, { location: loc }), res.end());
    if (req.url === '/ok/dis') return go(innerUrl); // başka alan adına
    if (req.url === '/ok/goreli') return go('/ok/foto.png'); // aynı kaynakta göreli
    if (req.url.startsWith('/ok/dongu')) return go(`/ok/dongu${req.url.length}`); // sonsuz zincir
    if (req.url === '/ok/foto.png') return res.writeHead(200, { 'content-type': 'image/png' }), res.end(png);
    res.writeHead(404); res.end();
  });
  await new Promise((r) => src.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${src.address().port}`;
  const allow = (u) => u.startsWith(`${base}/ok/`);
  try {
    await assert.rejects(downloadImage(`${base}/ok/dis`, {}, { allow }), /izin verilmeyen adres/);
    assert.equal(secretHits, 0, 'iç adrese hiç istek gitmez');
    const ok = await downloadImage(`${base}/ok/goreli`, {}, { allow });
    assert.equal(ok.type, 'image/png');
    await assert.rejects(downloadImage(`${base}/ok/dongu`, {}, { allow }), /çok fazla yönlendirme/);
    await assert.rejects(downloadImage(innerUrl, {}, { allow }), /izin verilmeyen adres/);
    // Gerçek izin listesi: platincdn.com'dan http'ye / iç ağa yönlendirme reddedilir.
    const fake = async () => new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data' } });
    await assert.rejects(downloadImage('https://platincdn.com/4528/pictures/A.jpg', {}, { fetchImpl: fake }), /izin verilmeyen adres/);
  } finally {
    src.close();
    inner.close();
  }
});

test('giriş kilidi: müşteri hesabında dağıtık denemeye hesap geneli eşik; yönetici kendi adresinden girer', async () => {
  const { checkPassword } = await import('../lib/accounts.js');
  const { memoryLockStore, ACCOUNT_RULE } = await import('../lib/login-lock.js');
  const { hashPassword } = await import('../lib/password.js');
  let t = 5_000_000;
  const locks = memoryLockStore({ now: () => t });
  const hash = await hashPassword('Doğru-parola-123');
  const users = { customer: { id: 'c1', password_hash: hash, totp_enabled: false }, admin: { id: 'a1', password_hash: hash, totp_enabled: true } };
  const find = async (kind) => users[kind];
  const ipOf = (i) => `198.51.${Math.floor(i / 250)}.${(i % 250) + 1}`;
  const login = (kind, pw, ip) => checkPassword(kind, 'x', pw, ip, { find, locks });
  assert.equal(ACCOUNT_RULE.max, 30);
  // 29 farklı adresten birer hata: hesap henüz kilitli değil.
  for (let i = 0; i < 29; i++) assert.equal(await login('customer', 'yanlis', ipOf(i)), null);
  assert.equal((await login('customer', 'Doğru-parola-123', '203.0.113.50'))?.id, 'c1', '30 hatanın altında giriş açık');
  await login('customer', 'yanlis', ipOf(29)); // 30. hata
  assert.equal(await login('customer', 'Doğru-parola-123', '203.0.113.50'), null, 'hesap geneli 15 dk geçici kilit');
  t += 15 * 60_000 + 1;
  assert.equal((await login('customer', 'Doğru-parola-123', '203.0.113.50'))?.id, 'c1', 'kilit 15 dk sonra kalkar');
  // 1 saatlik pencere: hatalar bir saatten uzun sürede yayılırsa sayaç yeniden başlar.
  const l2 = memoryLockStore({ now: () => t });
  for (let i = 0; i < 29; i++) await checkPassword('customer', 'x', 'yanlis', ipOf(i), { find, locks: l2 });
  t += 61 * 60_000;
  await checkPassword('customer', 'x', 'yanlis', ipOf(40), { find, locks: l2 });
  assert.equal((await checkPassword('customer', 'x', 'Doğru-parola-123', '203.0.113.50', { find, locks: l2 }))?.id, 'c1');
  // Yönetici: farklı adreslerden 60 hata olsa da kendi adresinden doğru parolayla ikinci adıma geçer.
  for (let i = 0; i < 60; i++) await login('admin', 'yanlis', ipOf(100 + i));
  assert.equal((await login('admin', 'Doğru-parola-123', '203.0.113.20'))?.id, 'a1');
});

test('kategori süzgeci: parametreler, bağlantılar ve parametreli SQL', async () => {
  const { parseCatFilters, isFiltered, pageHref, bandRange } = await import('../lib/rows.js');
  const { categoryWhere } = await import('../lib/catalog.js');
  assert.deepEqual(parseCatFilters({}), { fiyat: '0-0', sirala: 'rec', q: '' });
  assert.deepEqual(parseCatFilters({ fiyat: '0-10000', sirala: 'asc', q: '  çim   biçme ' }), { fiyat: '0-10000', sirala: 'asc', q: 'çim biçme' });
  assert.deepEqual(parseCatFilters({ fiyat: '1-2', sirala: 'DROP', q: ['a', 'b'] }), { fiyat: '0-0', sirala: 'rec', q: 'a' }, 'tanımsız değerler varsayılana döner');
  assert.ok(!isFiltered(parseCatFilters({})));
  assert.ok(isFiltered(parseCatFilters({ sirala: 'desc' })));
  assert.deepEqual(bandRange('100000-0'), [100000, 0]);
  assert.equal(pageHref('/kategori/bahce', 2, { fiyat: '0-10000', sirala: 'asc', q: 'çim & biçme' }), '/kategori/bahce?q=%C3%A7im+%26+bi%C3%A7me&fiyat=0-10000&sirala=asc&sayfa=2');
  assert.equal(pageHref('/kategori/bahce', 1, { fiyat: '0-0', sirala: 'rec', q: '' }), '/kategori/bahce');
  const w = categoryWhere({ fiyat: '10000-50000', sirala: 'asc', q: "testere'; DROP TABLE products; --" });
  assert.match(w.where, /price >= \$3 AND price < \$4/);
  assert.equal(w.order, 'price ASC, id');
  assert.ok(!/DROP|testere/.test(w.where), 'arama metni SQL metnine girmez, parametre olur');
  assert.deepEqual(w.params.slice(0, 2), [10000, 50000]);
  assert.ok(w.params.includes('testere'));
  assert.equal(categoryWhere().params.length, 0);
  assert.match(categoryWhere().order, /^in_stock DESC/);
});

test('kargo: 1.500 TL altındaki her satıra 300 TL, adet çoğaltmaz, eşik dahil ücretsiz', async () => {
  const { shippingFor, isShippingExtra, shippingConfig, parseAmount, grandTotal, priceNote, SHIPPING_THRESHOLD, SHIPPING_FEE, CARRIERS } = await import('../lib/shipping.js');
  assert.equal(SHIPPING_THRESHOLD, 1500);
  assert.equal(SHIPPING_FEE, 300);
  assert.equal(isShippingExtra(1499.99), true);
  assert.equal(isShippingExtra('1499'), true);
  assert.equal(isShippingExtra(1500), false, 'eşik dahil değildir: 1.500 TL kargo dahil');
  assert.equal(isShippingExtra(25000), false);
  assert.equal(isShippingExtra(0), false);
  assert.equal(isShippingExtra('abc'), false);
  const s = shippingFor([
    { sku: 'A', price: 250, qty: 3 },
    { sku: 'B', price: 1499.9, qty: 1 },
    { sku: 'C', price: 1500, qty: 2 },
    { sku: 'D', price: 900, qty: 1, inStock: false },
  ]);
  assert.equal(s.total, 600, 'iki ucuz satır: 2 × 300, adet çoğaltmaz, stokta olmayan sayılmaz');
  assert.equal(s.count, 2);
  assert.deepEqual(s.lines, [{ sku: 'A', fee: 300 }, { sku: 'B', fee: 300 }, { sku: 'C', fee: 0 }]);
  assert.equal(shippingFor([]).total, 0);
  assert.equal(shippingFor(null).total, 0);
  // Ortam değişkenleri doğrulanır; geçersizse varsayılan.
  assert.deepEqual(shippingConfig({ KARGO_ESIK: '2.000', KARGO_UCRETI: '349,90' }), { threshold: 2000, fee: 349.9 });
  assert.deepEqual(shippingConfig({ KARGO_ESIK: '', KARGO_UCRETI: undefined }), { threshold: 1500, fee: 300 });
  assert.deepEqual(shippingConfig({ KARGO_ESIK: '-5', KARGO_UCRETI: 'yüz' }), { threshold: 1500, fee: 300 });
  assert.equal(parseAmount('1e9', 7), 7);
  assert.equal(parseAmount('Infinity', 7), 7);
  const zero = shippingConfig({ KARGO_UCRETI: '0' });
  assert.equal(isShippingExtra(100, zero), false, 'ücret 0 ise kargo eklenmez');
  assert.equal(shippingFor([{ sku: 'A', price: 2500 }], shippingConfig({ KARGO_ESIK: '3000' })).total, 300);
  // Toplam = ara toplam − indirim + kargo (kuruş hassas); kargo indirimden etkilenmez.
  assert.equal(grandTotal(1000.1, 100.05, 300), 1200.05);
  assert.equal(grandTotal(0.1, 0, 0.2), 0.3);
  assert.equal(priceNote(25000), 'kargo ve KDV dahil');
  assert.equal(priceNote(999), 'KDV dahil, kargo hariç (+300 TL kargo)');
  assert.deepEqual(CARRIERS.map((c) => c.id), ['dhl', 'yurtici', 'aras']);
});

test('kargolu sipariş: e-posta ve Bizimhesap kargo satırı, belge toplamı = sipariş toplamı', async () => {
  const { bizimhesapPayload, orderMailText } = await import('../lib/order-format.js');
  const k = (n) => Math.round(n * 100);
  const base = {
    // A (1.000 TL × 2) ve B (99,99 TL) kargolu; C (5.000 TL) ücretsiz. Ara toplam 7.099,99; %10 kupon 710,00; kargo 600.
    o: { id: 'u3', order_no: 'PK-261212-00003', subtotal: '7099.99', discount: '710.00', shipping: '600.00', total: '6989.99', coupon_code: 'YUZDE10', status: 'odeme-alindi', created_at: '2026-12-12T10:00:00Z', paid_at: '2026-12-12T12:00:00Z' },
    c: { name: 'Ali Veli', phone: '05321234567', email: 'ali@ornek.com', city: 'İzmir', district: 'Bornova', address: 'Örnek Mah. 1 Sok. No 2', invoice: 'bireysel', note: '' },
    items: [
      { sku: 'A', name: 'A', unit_price: '1000.00', quantity: 2 },
      { sku: 'B', name: 'B', unit_price: '99.99', quantity: 1 },
      { sku: 'C', name: 'C', unit_price: '5000.00', quantity: 1 },
    ],
  };
  const p = bizimhesapPayload(base, 'FIRM', 20);
  assert.equal(p.details.length, 4, 'üç ürün + kargo satırı');
  const ship = p.details[3];
  assert.equal(ship.productId, 'KARGO');
  assert.equal(ship.productName, 'Kargo ücreti');
  assert.equal(ship.total, 600);
  assert.equal(ship.discount, 0, 'kupon kargoya dağıtılmaz');
  assert.equal(k(ship.net) + k(ship.tax), k(ship.total));
  assert.equal(k(p.amounts.total), k(6989.99), 'belge toplamı sipariş toplamına eşit');
  assert.equal(k(p.amounts.discount), k(p.details.slice(0, 3).reduce((s, d) => s + d.discount, 0)));
  for (const d of p.details) assert.equal(k(d.total), k(d.net) + k(d.tax));
  // Kargosuz (eski) siparişte kargo satırı yok.
  assert.equal(bizimhesapPayload({ ...base, o: { ...base.o, shipping: '0', total: '6389.99' } }, 'FIRM', 20).details.length, 3);
  assert.equal(bizimhesapPayload({ ...base, o: { ...base.o, shipping: undefined, total: '6389.99' } }, 'FIRM', 20).details.length, 3);
  const t = orderMailText(base, 'https://pesinkaca.com');
  assert.match(t, /Ara toplam: 7\.099,99 TL/);
  assert.match(t, /Kupon indirimi \(YUZDE10\): -710 TL/);
  assert.match(t, /Kargo: \+600 TL/);
  assert.match(t, /Toplam \(KDV ve kargo dahil\): 6\.989,99 TL/);
  // Yalnız kargolu (kuponsuz) sipariş: ara toplam ve kargo gösterilir, kupon satırı yok.
  const t2 = orderMailText({ ...base, o: { ...base.o, discount: '0', coupon_code: null, total: '7699.99' } });
  assert.match(t2, /Ara toplam: 7\.099,99 TL/);
  assert.ok(!/Kupon/.test(t2));
  assert.match(t2, /Toplam \(KDV ve kargo dahil\): 7\.699,99 TL/);
});

test('kargo logoları: dosya yoksa boş, varsa yol', async () => {
  const { carrierLogos } = await import('../lib/carrier-logos.js');
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const d = mkdtempSync(join(tmpdir(), 'kargo-'));
  writeFileSync(join(d, 'aras.png'), 'x');
  writeFileSync(join(d, 'dhl.svg'), 'x');
  writeFileSync(join(d, '.gitkeep'), '');
  writeFileSync(join(d, 'README.txt'), 'x');
  assert.deepEqual(carrierLogos(d), { dhl: '/kargo/dhl.svg', aras: '/kargo/aras.png' });
});

test('suca: sucagarden.com.tr okuma, fiyat (%8 indirim) ve oran doğrulama', async () => {
  const { fetchSucaProducts, normalizeSuca, sucaRate, sucaPrice, toSucaItem, decode } = await import('../lib/sync/suca.js');
  const p = (id, sku, name, kurus, extra = {}) => ({
    id, sku, name, type: 'simple', permalink: `https://www.sucagarden.com.tr/product/${id}/`, is_in_stock: true,
    images: [{ src: `https://www.sucagarden.com.tr/wp-content/uploads/2026/12/${id}.webp` }, { src: 'https://cdn.example.com/x.jpg' }],
    categories: [{ name: 'Yedek Par&ccedil;a ve Aksesuar' }], description: '<p>Açıklama</p>', short_description: '',
    prices: { price: String(kurus), regular_price: String(kurus), currency_minor_unit: 2, currency_code: 'TRY' }, ...extra,
  });
  assert.equal(decode('Suca SC 8640A &#8211; SC 5808 &amp; Set'), 'Suca SC 8640A – SC 5808 & Set');
  const n = normalizeSuca(p(1, '49906989', 'Suca SC 8645A', 1807600));
  assert.equal(n.price, 18076);
  assert.deepEqual(n.images, ['https://www.sucagarden.com.tr/wp-content/uploads/2026/12/1.webp'], 'yalnızca indirilebilen sucagarden fotoğrafı');
  assert.equal(normalizeSuca(p(2, 'x', 'Varyasyonlu', 100, { type: 'variable' })), null);
  assert.equal(normalizeSuca(p(3, 'x', 'USD', 100, { prices: { price: '100', currency_minor_unit: 2, currency_code: 'USD' } })), null);

  // Sayfalar sırayla okunur; 100'den az dönen sayfada durulur; 50'den az ürün hata.
  const pages = [Array.from({ length: 100 }, (_, i) => p(100 + i, String(5000 + i), `Suca Ürün ${i}`, 10000)), Array.from({ length: 48 }, (_, i) => p(300 + i, String(7000 + i), `Suca Parça ${i}`, 20000))];
  const urls = [];
  const fetchImpl = async (url) => (urls.push(url), { ok: true, status: 200, json: async () => pages[urls.length - 1] || [] });
  const all = await fetchSucaProducts({ fetchImpl });
  assert.equal(all.length, 148);
  assert.equal(urls.length, 2);
  assert.match(urls[0], /^https:\/\/www\.sucagarden\.com\.tr\/wp-json\/wc\/store\/v1\/products\?per_page=100&page=1$/);
  await assert.rejects(fetchSucaProducts({ fetchImpl: async () => ({ ok: true, status: 200, json: async () => pages[1].slice(0, 10) }) }), /yalnızca 10 ürün/);
  await assert.rejects(fetchSucaProducts({ fetchImpl: async () => ({ ok: false, status: 503, json: async () => [] }) }), /HTTP 503/);
  // 2. sayfada 400: bildirilen toplam (X-WP-Total) okunmadıysa liste sonu sayılmaz.
  const hdr = (n) => ({ get: (h) => (h.toLowerCase() === 'x-wp-total' ? String(n) : null) });
  const full = Array.from({ length: 100 }, (_, i) => p(500 + i, String(9000 + i), `Suca X ${i}`, 10000));
  let calls = 0;
  const half = async () => (++calls === 1 ? { ok: true, status: 200, headers: hdr(148), json: async () => full } : { ok: false, status: 400, headers: hdr(148), json: async () => ({}) });
  await assert.rejects(fetchSucaProducts({ fetchImpl: half }), /yarım kaldı \(100\/148/);
  calls = 0;
  const exact = async () => (++calls === 1 ? { ok: true, status: 200, headers: hdr(100), json: async () => full } : { ok: false, status: 400, headers: hdr(100), json: async () => ({}) });
  assert.equal((await fetchSucaProducts({ fetchImpl: exact })).length, 100, 'toplam okunduysa 400 liste sonudur');

  const old = process.env.SUCA_INDIRIM;
  try {
    delete process.env.SUCA_INDIRIM;
    assert.equal(sucaRate(), 8);
    for (const [v, want] of [['6', 6], ['0', 0], ['-1', 8], ['abc', 8], ['75', 8], ['', 8]]) {
      process.env.SUCA_INDIRIM = v;
      assert.equal(sucaRate(), want, `SUCA_INDIRIM=${v}`);
    }
  } finally {
    if (old === undefined) delete process.env.SUCA_INDIRIM;
    else process.env.SUCA_INDIRIM = old;
  }
  assert.deepEqual(sucaPrice(18076, 4), { price: 17352.96, listPrice: 18076 });
  assert.deepEqual(sucaPrice(314.6, 4), { price: 302.02, listPrice: 314.6 });
  assert.deepEqual(sucaPrice(18076, 8), { price: 16629.92, listPrice: 18076 });
  assert.deepEqual(sucaPrice(18076), { price: 16629.92, listPrice: 18076 }, 'varsayılan %8');

  const it = toSucaItem(normalizeSuca(p(9, '93592007453', 'Suca SC 5808 Akülü Testere Zinciri', 41600, { description: '<p>Zincir<img src="https://www.irhaltarim.com.tr/a.jpg"></p><IMG SRC=x>' })), { local: (u) => `/img/${u.split('/').pop()}`, rate: 4 });
  assert.equal(it.desc, '<p>Zincir</p>', 'açıklamadaki görseller atılır (hotlink yok)');
  assert.equal(it.source, 'suca');
  assert.equal(it.sku, '93592007453');
  assert.equal(it.price, 399.36);
  assert.equal(it.listPrice, 416);
  assert.equal(it.brand, 'Suca');
  assert.equal(it.group, 'yedek-parca');
  assert.deepEqual(it.images, ['/img/9.webp']);
  assert.deepEqual(it.imageSources, ['https://www.sucagarden.com.tr/wp-content/uploads/2026/12/9.webp']);
});

test('suca: eşleme varyantları ayırır, belirsizde eşlemez', async () => {
  const { matchSuca, sucaCodes, batteryCount, variantSignature, sucaSkuKey } = await import('../lib/sync/suca.js');
  assert.deepEqual(sucaCodes('Suca SC 8611 + 5808 Akülü Budama Makası ve Testere 40 mm'), ['5808', '8611']);
  assert.deepEqual(sucaCodes('Suca 8601-8603-8610 Akülü Budama Makası Üst Bıçak'), ['8601', '8603', '8610']);
  assert.deepEqual(sucaCodes('Suca SC-8801-3 Bitki Bağlama Bandı 10 Adet'), ['88013']);
  assert.deepEqual(sucaCodes('Suca 8612 Motoru 25.2V 20000 rpm 4000 mAh'), ['8612']);
  assert.equal(batteryCount('Suca SC 8605 2 Akülü'), '2');
  assert.equal(batteryCount('Suca SC 8601 Akülü Budama Makası 3 Bataryalı'), '3');
  assert.equal(batteryCount('Suca SC 8611 Akülü Budama Makası'), '');
  assert.equal(sucaSkuKey('PRS49906989'), '49906989');
  assert.equal(sucaSkuKey('8801-3-05'), '8801305');
  assert.notEqual(variantSignature('Suca SC 8611 Uzatma Aparatlı Akülü Budama Makası'), variantSignature('Suca SC 8611 Akülü Budama Makası'));
  assert.notEqual(variantSignature('Suca 8605 Akülü Budama Makası Motoru'), variantSignature('Suca SC 8605 Akülü Budama Makası'));

  const T = (sku, title, price = 1000) => ({ id: sku, sku, title, price, inStock: true, images: [], desc: '', short: '', categories: [], url: null });
  const theirs = [
    T('875141275', 'Suca SC 8611 + 5808 Akülü Budama Makası ve Testere', 20190),
    T('875141276', 'Suca SC 8611 + 5808 Uzatma Aparatlı Akülü Budama Makası ve Testere', 23513),
    T('4235356', 'Suca SC 8605 Akülü Şarjlı Budama Makası 40 mm 2 Akülü', 9718),
    T('172768913', 'Suca SC 8605 -SC 8611-SC 8640 Akülü Budama Makası Dişli Yatağı', 1577),
    T('49906927', 'Suca 8605 Akülü Budama Makası Motoru', 1462),
    T('8801-3', 'Suca SC-8801-3 Bitki Bağlama Bandı 10 Adet Yeşil', 440),
    T('8801-3-05', 'Suca SC-8801-3 Bitki Bağlama Bandı 5 Adet Yeşil', 314),
    T('49906990', 'Suca SC 8638A LED Ekranlı Akülü Budama Makası 38 mm 16.8V 4 Ah', 10664),
    T('93592007501', 'Suca SC 8638A LED Ekranlı Akülü Budama Makası 38 mm 2Ah Bataryalı', 8684),
    T('875141357', 'Suca SC 7608 Akülü Budama Uzatma Aparatı Tetik Kartı', 1151),
    T('99999', 'Suca SC 5808 Akülü Testere Zinciri', 416),
    T('499069469', 'Suca SC 8610A LED Ekranlı Akülü Şarjlı Budama Makası 32 mm', 7804),
  ];
  const ours = [
    { sku: 'PRS875141275', name: 'Suca SC 8611 + 5808 Akülü Budama Makası ve Testere' }, // kodla
    { sku: 'PRS17113204', name: 'Suca SC 8611 + 5803 Akülü Budama Makası ve Testere 40 mm' }, // 5803 ≠ 5808
    { sku: 'PRS17113203', name: 'Suca SC 8611 + 5803 Uzatma Aparatlı Akülü Budama Makası ve Testere 40 mm' },
    { sku: 'ATALAR861153', name: 'Suca SC 8611 + 5808 Uzatma Aparatlı Akülü Budama Makası ve Testere 40 mm' }, // başlıkla
    { sku: 'ATALAR8611-5803', name: 'Suca SC 8611 + 5808 Akülü Budama Makası ve Testere 40 mm' }, // kodda 5803: çelişki
    { sku: 'PRS497664', name: 'Suca SC 8605 Akülü Şarjlı Budama Makası 40 mm 3 Akülü' }, // 3 akülü ≠ 2 akülü
    { sku: 'SC-8605', name: 'Suca SC 8605 2 Akülü Şarjlı Budama Makası 4 cm' }, // başlıkla
    { sku: 'PRS9', name: 'Suca 8605 Akülü Budama Makası Dişli Yatağı' }, // 8605 ≠ 8605-8611-8640
    { sku: 'SC-8801-3', name: 'Suca SC-8801-3 Bitki Bağlama Bandı 10 Adet' }, // renk farkı önemsiz, adet aynı
    { sku: 'S6adf4c7b6954d', name: 'Suca SC 8638A LED Ekranlı Akülü Şarjlı Budama Makası 38 mm' }, // iki aday: belirsiz
    { sku: 'ATALAR5308SET', name: 'Suca 5803 Lityum Akülü Yüksek Dal Budama Testere ve 8608 Makası (7608 Uzatma Aparatı)' },
    { sku: 'S692d9368c8553', name: 'Suca SC 8610 LED Ekranlı Akülü Şarjlı Budama Makası' }, // 8610 ≠ 8610A: eşlenmez ama 8610A eklenmez
  ];
  // Elle eşleme tablosu olmadan: kodda 5803 geçen ürün belirsiz kalır.
  const auto = matchSuca(ours, theirs, {});
  assert.ok(!auto.matches.has('ATALAR8611-5803') && auto.ambiguous.includes('ATALAR8611-5803'));
  // Belirsizlik kuralı, SC 8638A için sonradan eklenen elle eşleme olmadan sınanır (o eşleme ayrı testte).
  const { matches, matchedTheirs, ambiguous, blockedTheirs } = matchSuca(ours, theirs, { 'ATALAR8611-5803': '875141275' });
  const got = Object.fromEntries([...matches].map(([k, v]) => [k, `${v.item.sku}/${v.by}`]));
  assert.deepEqual(got, {
    PRS875141275: '875141275/sku',
    'ATALAR8611-5803': '875141275/elle',
    ATALAR861153: '875141276/baslik',
    'SC-8605': '4235356/baslik',
    'SC-8801-3': '8801-3/baslik',
  });
  assert.deepEqual(ambiguous.sort(), ['S6adf4c7b6954d']);
  assert.ok(!matchedTheirs.has(theirs[4]) && !matchedTheirs.has(theirs[6]));
  // Eşlenemeyen 8638A ürünümüzle aynı olabilecek iki sucagarden ürünü eklenmez; farklı varyantlar (5 adet, zincir) eklenebilir.
  assert.deepEqual([...blockedTheirs].map((t) => t.sku).sort(), ['499069469', '49906990', '93592007501']);
  const { SUCA_MANUAL_MATCH } = await import('../lib/sync/suca.js');
  assert.equal(SUCA_MANUAL_MATCH['ATALAR8611-5803'], '875141275');
});

test('suca: kaynak, fotoğraf ve bekletme kuralları kodda', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const cache = read('lib/img-src.js');
  assert.match(cache, /sucagarden\\\.com\\\.tr\$\/i, path: \(p\) => p\.startsWith\('\/wp-content\/uploads\/'\)/, 'sucagarden fotoğrafları yerel saklanır');
  const run = read('lib/sync/run.js');
  assert.match(run, /HOLD\.add\('suca'\)/, 'yeni suca ürünleri yazılana kadar bekletilir');
  assert.match(run, /photo_source === 'suca'/, 'kaynak güncellemesi sucagarden fotoğraflarını ezmez');
  assert.match(run, /coalesce\(photo_source, ''\) <> 'manual'\s+AND \(images IS DISTINCT FROM/, 'elle girilen fotoğraf korunur');
  assert.match(run, /o\.price < cur \* 0\.5 \|\| o\.price > cur \* 2/);
  assert.match(read('lib/sync/sources.js'), /sucagarden\\\.com\\\.tr\)\\\/\/i\.test\(frame\.attribs\.src/, 'açıklamadaki sucagarden görselleri atılır');
});

test('suca: sucagarden okunamazsa son eşlenenler korunur; kısa kodda varyant denetimi', async () => {
  const { keepLastSuca, matchSuca } = await import('../lib/sync/suca.js');
  const existing = new Map([
    ['PRS875141288', { price: '1542.53', list_price: '1606.80', in_stock: true }],
    ['PRS49906928', { price: 241.61, list_price: null, in_stock: false }],
  ]);
  const sd = new Map([['PRS49906928', { price: 1, listPrice: 1 }]]); // solardepo/dalle önceliği bozulmaz
  const stock = new Map();
  assert.equal(keepLastSuca(['prs875141288', 'PRS49906928', 'YOK1'], existing, sd, stock), 2);
  assert.deepEqual(sd.get('PRS875141288'), { price: 1542.53, listPrice: 1606.8 });
  assert.deepEqual(sd.get('PRS49906928'), { price: 1, listPrice: 1 });
  assert.equal(stock.get('PRS875141288'), true);
  assert.equal(stock.get('PRS49906928'), false);
  assert.equal(keepLastSuca(null, existing, new Map(), new Map()), 0);

  const run = (await import('node:fs')).readFileSync(new URL('../lib/sync/run.js', import.meta.url), 'utf8');
  assert.match(run, /stats\.sucaSkus = \[\.\.\.sucaStock\.keys\(\), \.\.\.sucaGuarded\]/, 'başarılı turda eşlenen (korumaya takılanlar dahil) kodlar saklanır');
  assert.match(run, /keepLastSuca\(saved, existing, sd, sucaStock\)/, 'başarısız turda son liste uygulanır');
  assert.match(run, /\.\.\.sucaPhotos\.keys\(\), \.\.\.sucaGuarded/, 'korumaya takılanın fotoğrafı sıfırlanmaz');

  // Kısa kod (ATALAR8611 → 8611) yalnız varyant imzası aynıysa kodla eşlenir.
  const T = (sku, title) => ({ id: sku, sku, title, price: 1000, inStock: true, images: [], desc: '', short: '', categories: [], url: null });
  const theirs = [T('8611', 'Suca SC 8611 Akülü Budama Makası Şarj Adaptörü'), T('8101', 'Suca Sc-8101 Bitki Bağlama Makası')];
  const { matches } = matchSuca([{ sku: 'ATALAR8611', name: 'Suca SC 8611 Uzatma Aparatlı Akülü Budama Makası 2 Akülü' }, { sku: 'PRS8101', name: 'Suca SC-8101 Bağlama Makası' }], theirs, {});
  assert.ok(!matches.has('ATALAR8611'), 'makine, aynı kısa kodlu adaptöre eşlenmez');
  // Kısa kodda model kodları ve parça sözcükleri de denetlenir.
  const short = matchSuca(
    [
      { sku: 'ATALAR8610', name: 'Suca SC 8610A LED Budama Makası' },
      { sku: 'ATALAR8611', name: 'Suca SC 8611 LED Budama Makası' },
      { sku: 'PRS17712', name: 'Suca 8605 Akülü Budama Makası Alt Bıçak' },
      { sku: 'PRS17711', name: 'Suca 8605 Akülü Budama Makası Tetik Kartı' },
    ],
    [T('8610', 'Suca SC 8610 LED Budama Makası'), T('8611', 'Suca SC 8640 LED Budama Makası'), T('17712', 'Suca 8640 Akülü Budama Makası Motoru'), T('17711', 'Suca 8605 Akülü Budama Makası Tetik Kartı')],
    {}
  );
  assert.deepEqual([...short.matches.keys()], ['PRS17711'], '8610A≠8610, 8611≠8640, Alt Bıçak≠Motoru');

  // Açıkça yazan kapasite / voltaj / ölçü farkı eşleşmeyi engeller; 4 cm = 40 mm.
  const { specsConflict, titleSpecs } = await import('../lib/sync/suca.js');
  assert.deepEqual(titleSpecs('Suca SC 8608 Akülü Budama Makası 38 mm 4 Ahx2 16.8V'), { ah: 4, v: 16.8, mm: 38 });
  assert.deepEqual(titleSpecs('Suca 8608 Lityum Akü 4000 mAh 2,5cm'), { ah: 4, v: null, mm: 25 });
  const spec = matchSuca(
    [
      { sku: 'X1', name: 'Suca SC 8638A LED Ekranlı Akülü Budama Makası 38 mm 2Ah' },
      { sku: 'X2', name: 'Suca SC 8635A LED Ekranlı Akülü Budama Makası 35 mm 16.8V' },
      { sku: 'SC-8605', name: 'Suca SC 8605 2 Akülü Şarjlı Budama Makası 4 cm' },
      { sku: 'X3', name: 'Suca SC 8604 Akülü Budama Makası 30 mm' },
    ],
    [
      T('49906990', 'Suca SC 8638A LED Ekranlı Akülü Budama Makası 38 mm 4 Ah'),
      T('471444577', 'Suca SC 8635A LED Ekranlı Akülü Budama Makası 35 mm 21V'),
      T('4235356', 'Suca SC 8605 Akülü Şarjlı Budama Makası 40 mm 2 Akülü'),
      T('4183442', 'Suca SC 8604 Akülü Budama Makası 40 mm'),
    ],
    {}
  );
  assert.deepEqual([...spec.matches.keys()], ['SC-8605'], '2Ah≠4Ah, 16.8V≠21V, 30 mm≠40 mm; 4 cm = 40 mm');
  assert.deepEqual([...spec.blockedTheirs].map((t) => t.sku).sort(), ['4183442', '471444577', '49906990'], 'eşlenmeyenle çelişen ürün eklenmez, engellenir');
  assert.ok(specsConflict('… 30 mm', '… 3 cm') === false && specsConflict('… 30 mm', '… 34 mm') === true);
  assert.equal(matches.get('PRS8101')?.by, 'sku');
});

test('suca: elle eşleme — SC 8638A 38 mm (akü kapasitesi yazmıyor) sucagarden 2Ah sürümüne eşlenir', async () => {
  const { matchSuca, SUCA_MANUAL_MATCH } = await import('../lib/sync/suca.js');
  const theirs = [
    { sku: '93592007501', title: 'Suca SC 8638A LED Ekranlı Akülü Şarjlı Budama Makası 38 mm 2Ah Bataryalı', price: 8684 },
    { sku: '49906990', title: 'Suca SC 8638A LED Ekranlı Akülü Şarjlı Budama Makası 38 mm 16.8V 4 Ah', price: 10664 },
  ];
  const ours = [{ sku: 'S6adf4c7b6954d', name: 'Suca SC 8638A LED Ekranlı Akülü Şarjlı Budama Makası 38 mm' }];
  const auto = matchSuca(ours, theirs, {});
  assert.equal(auto.matches.size, 0, 'elle eşleme olmadan belirsiz');
  const r = matchSuca(ours, theirs);
  assert.equal(SUCA_MANUAL_MATCH.S6ADF4C7B6954D, '93592007501');
  assert.equal(r.matches.get('S6ADF4C7B6954D')?.item.sku, '93592007501');
  assert.equal(r.matches.get('S6ADF4C7B6954D')?.by, 'elle');
  assert.ok(!r.blockedTheirs.has(theirs[1]), '4Ah sürümü artık engellenmez (ayrı ürün olarak eklenir)');
});
