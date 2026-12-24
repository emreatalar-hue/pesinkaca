// Hukuki uyum metinleri: uyuşmazlık yolu, cayma hâlinde geri ödeme, teslim süresi, istisnalar, satıcı KEP / meslek odası.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const { preInfoHtml, contractHtml, sellerRows, htmlToText } = await import('../lib/legal-docs.js');
const { WITHDRAWAL_EXCEPTIONS } = await import('../lib/policy.js');
const { handlingText } = await import('../lib/shipping.js');
const read = (f) => readFile(new URL(`../${f}`, import.meta.url), 'utf8');

const SELLER = { title: 'Örnek Ltd. Şti.', address: 'Bayraklı / İzmir', phone: '+90 232 000 00 00', email: 'destek@example.com', mersis: '' };

test('uyuşmazlık: hakem heyeti ve arabuluculuk şartıyla tüketici mahkemesi (iki metinde)', () => {
  for (const html of [preInfoHtml({ seller: SELLER, payDays: 3 }), contractHtml({ seller: SELLER, payDays: 3 })]) {
    assert.match(html, /il veya ilçe tüketici hakem heyetine/);
    assert.match(html, /73\/A maddesi uyarınca dava açılmadan önce arabulucuya başvurulması şartıyla tüketici mahkemesinde/);
    assert.doesNotMatch(html, /tüketici hakem heyetine ya da tüketici mahkemesine/);
  }
});

test('cayma: kargo ücreti dahil tüm ödemeler iade edilir; iade kargosu alıcıdan alınmaz', async () => {
  for (const html of [preInfoHtml({ seller: SELLER, payDays: 3 }), contractHtml({ seller: SELLER, payDays: 3 })]) {
    assert.match(html, /teslim masrafları \(ödenen kargo ücreti\) dahil olmak üzere tahsil ettiği tüm ödemeleri/);
    assert.match(html, /bu ürünlere düşen kargo ücreti iade edilir/);
    assert.match(html, /İade kargo ücreti alıcıdan alınmaz/);
    assert.doesNotMatch(html, /iade edilen ürünlerin bedelini/);
    assert.match(html, /son parçanın teslim alındığı tarihten itibaren başlar/);
    for (const x of WITHDRAWAL_EXCEPTIONS) assert.ok(html.includes(`<li>${x}</li>`), 'istisna listesi');
  }
  const page = await read('app/iade-ve-cayma/page.js');
  assert.match(page, /ödediğiniz kargo ücreti\) dahil olmak üzere bizden yaptığınız tüm ödemeleri/);
  assert.doesNotMatch(page, /iade ettiğiniz ürünlerin bedelini/);
  assert.match(page, /WITHDRAWAL_EXCEPTIONS\.map/);
});

test('teslimat: kargoya veriliş süresi ve 30 günlük üst sınır', () => {
  for (const html of [preInfoHtml({ seller: SELLER, payDays: 3 }), contractHtml({ seller: SELLER, payDays: 3 })]) {
    assert.ok(html.includes(`${handlingText()} içinde kargoya verilir`));
    assert.match(html, /30 günü aşamaz/);
  }
});

test('düz metin: istisna listesi maddeli', () => {
  const t = htmlToText(preInfoHtml({ seller: SELLER, payDays: 3 }));
  assert.ok(t.includes(`\n- ${WITHDRAWAL_EXCEPTIONS[0]}\n`));
});

test('satıcı: KEP ve meslek odası yalnız doluysa', () => {
  const empty = sellerRows(SELLER).rows.map(([k]) => k);
  for (const k of ['MERSİS no', 'KEP adresi', 'Meslek odası', 'Meslek davranış kuralları']) assert.ok(!empty.includes(k), `${k} boşsa yazılmaz`);
  const full = sellerRows({ ...SELLER, mersis: '0123456789000015', kep: 'ornek@hs01.kep.tr', chamber: 'Örnek Ticaret Odası', chamberUrl: 'https://example.org/kurallar' }).rows;
  assert.deepEqual(full.slice(-4), [['MERSİS no', '0123456789000015'], ['KEP adresi', 'ornek@hs01.kep.tr'], ['Meslek odası', 'Örnek Ticaret Odası'], ['Meslek davranış kuralları', 'https://example.org/kurallar']]);
  assert.ok(!sellerRows({ ...SELLER, chamberUrl: 'https://example.org/k' }).rows.some(([k]) => k === 'Meslek davranış kuralları'), 'oda adı yoksa bağlantı da yok');
  assert.match(preInfoHtml({ seller: { ...SELLER, kep: 'ornek@hs01.kep.tr' }, payDays: 3 }), /KEP adresi/);
});

test('satıcı bilgileri: KEP / oda ortamdan, güvensiz adres atılır', async () => {
  const keep = { ...process.env };
  try {
    Object.assign(process.env, { SATICI_KEP: ' a@hs01.kep.tr ', SATICI_ODA: 'Örnek Ticaret Odası', SATICI_ODA_URL: 'javascript:alert(1)' });
    const { sellerInfo } = await import('../lib/shop.js');
    const s = sellerInfo();
    assert.equal(s.kep, 'a@hs01.kep.tr');
    assert.equal(s.chamber, 'Örnek Ticaret Odası');
    assert.equal(s.chamberUrl, '');
    process.env.SATICI_ODA_URL = 'https://example.org/k';
    assert.equal(sellerInfo().chamberUrl, 'https://example.org/k');
  } finally {
    for (const k of ['SATICI_KEP', 'SATICI_ODA', 'SATICI_ODA_URL']) if (keep[k] === undefined) delete process.env[k]; else process.env[k] = keep[k];
  }
  const env = await read('.env.example');
  for (const k of ['SATICI_MERSIS=', 'SATICI_KEP=', 'SATICI_ODA=', 'SATICI_ODA_URL=']) assert.ok(env.split('\n').includes(k), `${k} değersiz`);
});

test('KVKK: formlarda onay kutusu yok, hukuki sebep 5/2-c, Bizimhesap alıcı grubunda', async () => {
  const all = await read('components/ProductForms.js');
  // İstisna yalnız ürün fiyat teklifi formu (QuoteActions; Emre'nin kararı, 2026-12-23): orada KVKK onay kutusu zorunludur.
  const qa = all.slice(all.indexOf('export function QuoteActions'), all.indexOf('/** Bildirim iptali'));
  assert.ok(qa.length > 500);
  assert.equal((all.match(/type="checkbox"/g) || []).length, 1);
  assert.match(qa, /<input type="checkbox" name="kvkk" required onInvalid=\{kvkkInvalid\} onChange=\{kvkkChange\} \/>/);
  assert.match(qa, /KVKK aydınlatma metnini<\/a> okudum ve onaylıyorum\./);
  const forms = all.replace(qa, '');
  assert.doesNotMatch(forms, /type="checkbox"/);
  assert.doesNotMatch(forms, /okudum/);
  assert.equal((forms.match(/<PrivacyNote \/>/g) || []).length, 3);
  assert.match(forms, /Kişisel verileriniz talebinizi yanıtlamak için işlenir\. Ayrıntılar: <a href="\/kvkk"/);
  const rules = await read('lib/engage-rules.js');
  assert.doesNotMatch(rules, /KVKK aydınlatma metnini onaylayın/);
  const kvkk = await read('app/kvkk/page.js');
  assert.match(kvkk, /muhasebe ve e-fatura hizmet sağlayıcısı \(Bizimhesap\)/);
  assert.match(kvkk, /kurumsal teklif formlarında talebinizin yanıtlanması; m\. 5\/2-c/);
  assert.doesNotMatch(kvkk, /teklif formları ile analiz çerezlerinde ise açık rızanıza/);
});
