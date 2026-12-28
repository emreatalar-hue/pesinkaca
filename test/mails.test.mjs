// Müşteri e-postaları ve siparişe özel sözleşme metinleri (saf modüller; veritabanı gerekmez).
import test from 'node:test';
import assert from 'node:assert/strict';

const { preInfoHtml, contractHtml, orderDocs, htmlToText, esc, sellerRows } = await import('../lib/legal-docs.js');
const { previewCustomer, validateCustomer, bankStatus, BANK_UNAVAILABLE_TEXT } = await import('../lib/shop-rules.js');
const { trackingUrl, handlingDays, handlingText, handlingSentence, HANDLING_DAYS, TRACKING_URLS, carrierName } = await import('../lib/shipping.js');
const { buildMessage } = await import('../lib/mailer.js');
const { buildCustomerMail, mailDecision, reminderHours, payDeadline, orderUrl } = await import('../lib/customer-mail.js');

const SELLER = {
  title: 'Zentra Elektronik Dış Ticaret Limited Şirketi',
  address: 'Mansuroğlu Mah. 288 Sokak No:31A Bayraklı / İzmir',
  phone: '+90 (232) 504 86 33',
  mobile: '+90 532 171 48 64',
  email: 'destek@zentra.com.tr',
  taxOffice: 'Bornova',
  taxNo: '9971877170',
  tradeRegistry: '250320',
  mersis: '',
};
const FORM = { name: 'Ayşe <b>Yılmaz</b>', phone: '0532 123 45 67', email: 'Ayse@Ornek.com', city: 'İzmir', district: 'Bornova', address: 'Kazımdirik Mah. 372 Sok. No:5 D:3 "A" & B', note: '', invoice: 'bireysel', consent: true };
const LINES = [
  { name: 'Pompa <x>', sku: 'P-1', price: 1200, qty: 2, shippingFee: 300 },
  { name: 'Motor', sku: 'M-1', price: 25000, qty: 1, shippingFee: 0 },
];
const ORDER = { customer: validateCustomer(FORM).value, lines: LINES, subtotal: 27400, discount: 400, coupon: 'YAZ10', shipping: 300, total: 27300 };

test('sözleşme metni: genel sayfa ve siparişe özel metin aynı kaynaktan', () => {
  const g = preInfoHtml({ seller: SELLER, payDays: 3 });
  assert.match(g, /Sipariş formunda adı, adresi ve iletişim bilgileri yer alan kişidir/);
  assert.match(g, /14 gün içinde/);
  assert.match(g, /250320/);
  assert.match(g, /9971877170/);
  assert.match(g, /3 gün içinde ödemesi yapılmayan/);
  const o = preInfoHtml({ seller: SELLER, payDays: 3, order: ORDER });
  assert.ok(!o.includes('<b>'), 'doğrulama < > işaretlerini zaten atar');
  const raw = preInfoHtml({ seller: SELLER, payDays: 3, order: { ...ORDER, customer: { ...ORDER.customer, name: 'Ayşe <b>Yılmaz</b>' } } });
  assert.match(raw, /Ayşe &lt;b&gt;Yılmaz&lt;\/b&gt;/, 'alıcı adı yine de kaçışlanır');
  assert.ok(!raw.includes('<b>Yılmaz'), 'ham HTML yok');
  assert.match(o, /Pompa &lt;x&gt;/);
  assert.match(o, /&quot;A&quot; &amp; B/);
  assert.match(o, /05321234567/, 'telefon normalize edilmiş hâliyle');
  assert.match(o, /ayse@ornek\.com/);
  assert.match(o, /2\.400 TL/, 'satır tutarı');
  assert.match(o, /Kupon indirimi \(YAZ10\)/);
  assert.match(o, /\+300 TL kargo/);
  assert.match(o, /27\.300 TL/);
  assert.match(o, /Ödeme şekli: Havale \/ EFT/);
  assert.match(o, /Teslim şekli: kargo ile adrese teslim/);
  assert.match(o, /Cayma hakkı/);
  const c = contractHtml({ seller: SELLER, payDays: 3, order: ORDER });
  assert.match(c, /Madde 1\. Taraflar/);
  assert.match(c, /Madde 5\. Cayma hakkı/);
  assert.match(c, /Kazımdirik/);
  // Belirlenimci: aynı girdi aynı metin (özet karşılaştırması buna dayanır).
  assert.deepEqual(orderDocs({ seller: SELLER, payDays: 3, order: ORDER }), orderDocs({ seller: SELLER, payDays: 3, order: ORDER }));
  assert.notEqual(preInfoHtml({ seller: SELLER, payDays: 3, order: { ...ORDER, total: 1 } }), o);
  // Satıcı bilgisi eksikse uyarı.
  assert.match(preInfoHtml({ seller: {}, payDays: 3 }), /Satıcı bilgileri güncelleniyor/);
  assert.equal(sellerRows(SELLER).complete, true);
  assert.equal(esc(`<'&">`), '&lt;&#39;&amp;&quot;&gt;');
});

test('sözleşme önizlemesi: geçerli formda önizleme müşterisi doğrulanmış müşteriyle aynı', () => {
  assert.deepEqual(previewCustomer(FORM), validateCustomer(FORM).value);
  const corp = { ...FORM, invoice: 'kurumsal', company: 'Örnek A.Ş.', taxOffice: 'Karşıyaka', taxNo: '12345 67890' };
  assert.deepEqual(previewCustomer(corp), validateCustomer(corp).value);
  // Eksik form hata vermez.
  const p = previewCustomer({});
  assert.equal(p.name, '');
  assert.match(preInfoHtml({ seller: SELLER, payDays: 3, order: { ...ORDER, customer: p } }), /henüz yazılmadı/);
});

test('htmlToText', () => {
  const t = htmlToText(preInfoHtml({ seller: SELLER, payDays: 3, order: ORDER }));
  assert.ok(!/<(h2|p|table|tr|td|th|strong|small)\b/i.test(t), 'etiket kalmaz');
  assert.match(t, /Pompa <x>/, 'düz metinde özgün karakterler');
  assert.match(t, /"A" & B/);
  assert.match(t, /1\. Satıcı/);
});

test('kargo: takip bağlantısı, veriliş süresi', () => {
  assert.equal(trackingUrl('yurtici', 'AB 123'), `${TRACKING_URLS.yurtici}AB123`);
  assert.equal(trackingUrl('aras', '123456'), 'https://kargotakip.araskargo.com.tr/mainpage.aspx?code=123456');
  assert.equal(trackingUrl('dhl', '99'), '', 'çok kısa numara');
  assert.equal(trackingUrl('ptt', '123456'), '', 'listede olmayan firma');
  assert.equal(trackingUrl('dhl', '12<34>'), '');
  assert.equal(trackingUrl('dhl', '123456', { KARGO_TAKIP_URL_DHL: 'https://ornek.com/t/{no}/x' }), 'https://ornek.com/t/123456/x');
  assert.equal(trackingUrl('dhl', '123456', { KARGO_TAKIP_URL_DHL: 'javascript:alert(1)' }), `${TRACKING_URLS.dhl}123456`, 'https olmayan şablon yok sayılır');
  assert.equal(carrierName('aras'), 'Aras Kargo');
  assert.deepEqual(handlingDays({}), { min: 1, max: 3 });
  assert.deepEqual(handlingDays({ KARGOYA_VERILIS_MIN: '2', KARGOYA_VERILIS_MAX: '5' }), { min: 2, max: 5 });
  assert.deepEqual(handlingDays({ KARGOYA_VERILIS_MIN: '6', KARGOYA_VERILIS_MAX: '2' }), { min: 1, max: 3 });
  assert.deepEqual(handlingDays({ KARGOYA_VERILIS_MIN: 'x' }), { min: 1, max: 3 });
  assert.deepEqual(HANDLING_DAYS, { min: 1, max: 3 });
  assert.equal(handlingText({ min: 2, max: 2 }), '2 iş günü');
  assert.equal(handlingSentence(), 'Ödemeniz onaylandıktan sonra siparişiniz 1–3 iş günü içinde kargoya verilir.');
});

test('SMTP iletisi: HTML verilirse multipart/alternative, verilmezse eski biçim', () => {
  const plain = buildMessage({ from: 'a@b.co', to: 'c@d.co', subject: 'x', text: 'y' });
  assert.match(plain, /Content-Type: text\/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n/);
  const m = buildMessage({ from: 'a@b.co', to: 'c@d.co', subject: 'Siparişiniz alındı – PK-1', text: 'düz metin', html: '<p>ç</p>' });
  const b = m.match(/boundary="([^"]+)"/)[1];
  const parts = m.split(`--${b}`);
  assert.equal(parts.length, 4, 'iki bölüm + kapanış');
  const decode = (part) => Buffer.from(part.split('\r\n\r\n')[1].replace(/\r\n/g, ''), 'base64').toString('utf8');
  assert.match(parts[1], /text\/plain/);
  assert.equal(decode(parts[1]), 'düz metin');
  assert.match(parts[2], /text\/html/);
  assert.equal(decode(parts[2]), '<p>ç</p>');
  assert.ok(parts[3].startsWith('--'));
});

const created = new Date('2026-12-10T09:00:00Z');
const O = {
  id: 'x',
  order_no: 'PK-261210-12345',
  user_id: null,
  status: 'odeme-bekleniyor',
  total: '27300.00',
  subtotal: '27400.00',
  discount: '400.00',
  shipping: '300.00',
  coupon_code: 'YAZ10',
  created_at: created.toISOString(),
  carrier: null,
  tracking: null,
  pre_info_html: preInfoHtml({ seller: SELLER, payDays: 3, order: ORDER }),
  contract_html: contractHtml({ seller: SELLER, payDays: 3, order: ORDER }),
  consent_at: created.toISOString(),
};
const ITEMS = [
  { sku: 'P-1', name: 'Pompa <x>', unit_price: '1200.00', quantity: 2 },
  { sku: 'M-1', name: 'Motor', unit_price: '25000.00', quantity: 1 },
];
const BANK = bankStatus('Örnek Bankası|Zentra Elektronik Ltd|TR420001000000000000000001', () => {});
const CTX = { o: O, c: { ...ORDER.customer, name: 'Ayşe <b>Yılmaz</b>' }, items: ITEMS, key: 'k'.repeat(32), base: 'https://pesinkaca.com', bank: BANK, seller: SELLER, payDays: 3 };

test('sipariş onayı e-postası: içerik, kaçışlama, işlemsel', () => {
  const m = buildCustomerMail('onay', CTX);
  assert.equal(m.subject, 'Siparişiniz alındı – PK-261210-12345');
  for (const body of [m.text, m.html]) {
    assert.match(body, /PK-261210-12345/);
    assert.match(body, /2\.400 TL/, 'satır toplamı');
    assert.match(body, /1\.200 TL/, 'birim fiyat');
    assert.match(body, /27\.400 TL/, 'ara toplam');
    assert.match(body, /-400 TL/, 'kupon');
    assert.match(body, /300 TL/, 'kargo');
    assert.match(body, /Ödenecek tutar/);
    assert.match(body, /27\.300 TL/);
    assert.match(body, /TR42 0001 0000 0000 0000 0000 01/);
    assert.match(body, /Zentra Elektronik Ltd/);
    assert.match(body, /Açıklama kısmına sipariş numaranızı/);
    assert.match(body, /13 Aralık 2026 12:00/, 'son ödeme: sipariş + 3 gün, İstanbul saati');
    assert.match(body, /https:\/\/pesinkaca\.com\/siparis\/PK-261210-12345\?k=k{32}/);
    assert.match(body, /DHL, Yurtiçi Kargo, Aras Kargo ya da bir lojistik firmasıyla/);
    assert.match(body, /1–3 iş günü içinde kargoya verilir/);
    assert.match(body, /wa\.me\/905321714864/);
    assert.match(body, /destek@zentra\.com\.tr/);
    assert.match(body, /\/on-bilgilendirme/);
    assert.match(body, /\/mesafeli-satis-sozlesmesi/);
    assert.match(body, /kalıcı veri saklayıcısıyla teyididir/);
    assert.match(body, /Madde 5\. Cayma hakkı/, 'sözleşme metni gövdede');
    assert.match(body, /ticari elektronik ileti değildir/);
  }
  assert.ok(!m.html.includes('<b>Yılmaz'), 'müşteri adı kaçışlanır');
  assert.match(m.html, /Ayşe &lt;b&gt;Yılmaz/);
  assert.ok(!m.html.includes('Pompa <x>'));
  assert.ok(!/<img|<script|http:\/\//i.test(m.html), 'dış görsel, betik ya da şifresiz bağlantı yok');
  assert.match(m.html, /name="viewport"/);
  // Banka bilgisi yoksa uyarı.
  const nb = buildCustomerMail('onay', { ...CTX, bank: { accounts: [], missing: true } });
  assert.ok(nb.text.includes(BANK_UNAVAILABLE_TEXT));
  // Eski sipariş: anahtar ve saklı metin yok → bağlantı yok, genel metin bağlantıları var.
  const old = buildCustomerMail('onay', { ...CTX, key: null, o: { ...O, pre_info_html: null, contract_html: null } });
  assert.ok(!old.text.includes('?k='));
  assert.ok(!old.text.includes('Madde 5'));
  assert.match(old.text, /mesafeli-satis-sozlesmesi/);
  // Kargo ücretsiz sipariş.
  const free = buildCustomerMail('onay', { ...CTX, o: { ...O, shipping: '0', total: '27000', discount: '0' } });
  assert.match(free.text, /Kargo: Ücretsiz/);
});

test('hatırlatma ve durum e-postaları', () => {
  const r = buildCustomerMail('hatirlatma', CTX);
  assert.equal(r.subject, 'Ödeme hatırlatması – PK-261210-12345');
  assert.match(r.text, /27\.300 TL/);
  assert.match(r.text, /TR42/);
  assert.match(r.text, /13 Aralık 2026 12:00/);
  assert.match(r.text, /\?k=/);
  const p = buildCustomerMail('odeme-alindi', { ...CTX, o: { ...O, status: 'odeme-alindi' } });
  assert.equal(p.subject, 'Ödemeniz alındı – PK-261210-12345');
  assert.match(p.text, /1–3 iş günü/);
  const k = buildCustomerMail('kargoda', { ...CTX, o: { ...O, status: 'kargoda', carrier: 'yurtici', tracking: '123456789' } });
  assert.equal(k.subject, 'Siparişiniz kargoya verildi – PK-261210-12345');
  assert.match(k.text, /Yurtiçi Kargo/);
  assert.match(k.text, /123456789/);
  assert.match(k.html, /gonderi-sorgula\?code=123456789/);
  const k2 = buildCustomerMail('kargoda', { ...CTX, o: { ...O, status: 'kargoda' } });
  assert.match(k2.text, /takip numarası henüz eklenmedi/);
  assert.equal(buildCustomerMail('teslim-edildi', CTX).subject, 'Teşekkür ederiz — siparişiniz teslim edildi (PK-261210-12345)');
  assert.equal(buildCustomerMail('iptal', CTX).subject, 'Siparişiniz iptal edildi – PK-261210-12345');
  assert.throws(() => buildCustomerMail('reklam', CTX));
  assert.equal(orderUrl('https://x.co', { order_no: 'PK-1', user_id: 'u' }, null), 'https://x.co/hesap');
  assert.equal(orderUrl('https://x.co', { order_no: 'PK-1' }, null), '');
});

test('gönderim kararı: hatırlatma süresi, son ödeme, durum geri alma', () => {
  const h = (n) => new Date(created.getTime() + n * 3600000);
  const opt = { payDays: 3, hours: 24 };
  assert.equal(mailDecision('hatirlatma', O, h(24), h(23), opt), 'skip', '24 saat dolmadan');
  assert.equal(mailDecision('hatirlatma', O, h(24), h(25), opt), 'send');
  assert.equal(mailDecision('hatirlatma', O, h(24), h(73), opt), 'skip', 'son ödeme geçti');
  assert.equal(mailDecision('hatirlatma', { ...O, status: 'odeme-alindi' }, h(24), h(25), opt), 'skip');
  assert.equal(mailDecision('hatirlatma', O, h(24), h(25), { payDays: 3, hours: 0 }), 'skip', '0 kapatır');
  assert.equal(mailDecision('onay', O, h(0), h(1), opt), 'send');
  assert.equal(mailDecision('onay', { ...O, status: 'iptal' }, h(0), h(1), opt), 'skip');
  assert.equal(mailDecision('onay', O, h(0), h(24 * 8), opt), 'skip', 'çok eski kuyruk');
  assert.equal(mailDecision('odeme-alindi', { ...O, status: 'odeme-alindi' }, h(0), h(1), opt), 'send');
  assert.equal(mailDecision('odeme-alindi', { ...O, status: 'kargoda' }, h(0), h(1), opt), 'send');
  assert.equal(mailDecision('odeme-alindi', { ...O, status: 'odeme-bekleniyor' }, h(0), h(1), opt), 'drop', 'geri alındı');
  assert.equal(mailDecision('kargoda', { ...O, status: 'teslim-edildi' }, h(0), h(1), opt), 'send');
  assert.equal(mailDecision('kargoda', { ...O, status: 'iptal' }, h(0), h(1), opt), 'drop');
  assert.equal(mailDecision('iptal', { ...O, status: 'odeme-bekleniyor' }, h(0), h(1), opt), 'drop', 'yeniden açıldı');
  assert.equal(mailDecision('teslim-edildi', { ...O, status: 'teslim-edildi' }, h(0), h(24 * 4), opt), 'skip');
  assert.equal(payDeadline(O.created_at, 3).toISOString(), '2026-12-13T09:00:00.000Z');
});

test('ODEME_HATIRLATMA_SAAT', () => {
  assert.equal(reminderHours({}), 24);
  assert.equal(reminderHours({ ODEME_HATIRLATMA_SAAT: '0' }), 0);
  assert.equal(reminderHours({ ODEME_HATIRLATMA_SAAT: '12' }), 12);
  assert.equal(reminderHours({ ODEME_HATIRLATMA_SAAT: 'abc' }), 24);
  assert.equal(reminderHours({ ODEME_HATIRLATMA_SAAT: '-5' }), 24);
});

test('sipariş durumları (2026-12-28): iade e-postası, mağazadan teslim teşekkürü, lojistik takip bağlantısı, kuyruk geçerliliği', () => {
  // İade Edildi: konu, refundRule ile aynı kural (14 gün, kargo ücreti dahil, kısmi iade, iade kargosu alıcıdan alınmaz), pazarlama yok.
  const r = buildCustomerMail('iade', { ...CTX, o: { ...O, status: 'iade-edildi', payment_status: 'iade' } });
  assert.equal(r.subject, 'Siparişiniz iade edildi – PK-261210-12345');
  for (const body of [r.text, r.html]) {
    assert.match(body, /iadesi tamamlandı/);
    assert.match(body, /14 gün içinde/);
    assert.match(body, /ödenen kargo ücreti dahil/);
    assert.match(body, /İade kargo ücreti sizden alınmaz/);
    assert.doesNotMatch(body, /kampanya|indirim kodu|fırsat|öneri/i);
  }
  assert.doesNotMatch(r.html, /<b>Yılmaz/, 'HTML kaçışlı');
  // Teslimde tek teşekkür: mağazadan teslimde "kargo kayıtlarına göre" yazmaz; tür aynı ('teslim-edildi').
  const pick = buildCustomerMail('teslim-edildi', { ...CTX, o: { ...O, status: 'magazadan-teslim' } });
  assert.equal(pick.subject, 'Teşekkür ederiz — siparişiniz teslim edildi (PK-261210-12345)');
  assert.match(pick.text, /elden teslim edildi/);
  assert.doesNotMatch(pick.text, /kargo kayıtlarına göre/);
  assert.match(buildCustomerMail('teslim-edildi', CTX).text, /kargo kayıtlarına göre/);
  // Lojistik: yöneticinin yazdığı https bağlantısı; http/javascript bağlantısı e-postaya girmez.
  const lj = buildCustomerMail('kargoda', { ...CTX, o: { ...O, status: 'kargoda', carrier: 'lojistik', tracking: 'LJ-1234', tracking_url: 'https://takip.ornek-lojistik.com/g?no=LJ-1234' } });
  assert.match(lj.html, /href="https:\/\/takip\.ornek-lojistik\.com\/g\?no=LJ-1234"/);
  for (const bad of ['http://takip.ornek.com/x', 'javascript:alert(1)']) {
    const m = buildCustomerMail('kargoda', { ...CTX, o: { ...O, status: 'kargoda', carrier: 'lojistik', tracking: 'LJ-1234', tracking_url: bad } });
    assert.doesNotMatch(m.html, /Kargonuzu takip edin/);
    assert.doesNotMatch(m.html, /javascript:|http:\/\/takip/);
  }
  // Kuyruktaki e-posta: durum değiştiyse geçerliliği yeniden denetlenir.
  const h = (x) => new Date(created.getTime() + x * 3600000);
  const opt = { payDays: 3, hours: 24 };
  const st = (status, payment_status) => ({ ...O, status, payment_status });
  assert.equal(mailDecision('kargoda', st('dagitimda', 'odendi'), h(0), h(1), opt), 'send', 'dağıtımda da kargo e-postası geçerli');
  assert.equal(mailDecision('kargoda', st('sevk-edildi', 'odendi'), h(0), h(1), opt), 'send');
  assert.equal(mailDecision('teslim-edildi', st('magazadan-teslim', 'odendi'), h(0), h(1), opt), 'send');
  assert.equal(mailDecision('teslim-edildi', st('iade-edildi', 'iade'), h(0), h(1), opt), 'drop');
  assert.equal(mailDecision('odeme-alindi', st('beklemede', 'odendi'), h(0), h(1), opt), 'send', 'ödenmiş, beklemeye alınmış');
  assert.equal(mailDecision('odeme-alindi', st('beklemede', 'bekliyor'), h(0), h(1), opt), 'drop');
  assert.equal(mailDecision('odeme-alindi', st('uretimde', 'odendi'), h(0), h(1), opt), 'send');
  assert.equal(mailDecision('iade', st('iade-edildi', 'iade'), h(0), h(1), opt), 'send');
  assert.equal(mailDecision('iade', st('teslim-edildi', 'odendi'), h(0), h(1), opt), 'drop');
  assert.equal(mailDecision('onay', st('iade-edildi', 'iade'), h(0), h(1), opt), 'skip');
  // Hatırlatma: ödemesi alınmamış ve onay bekleyen siparişte de gider; ödenmiş/beklemedeki siparişte gitmez.
  assert.equal(mailDecision('hatirlatma', st('telefon-onayi', 'bekliyor'), h(24), h(25), opt), 'send');
  assert.equal(mailDecision('hatirlatma', st('beklemede', 'bekliyor'), h(24), h(25), opt), 'skip');
});
