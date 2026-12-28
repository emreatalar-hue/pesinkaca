// Doğrulanmış alıcı yorumları: kurallar, JSON-LD, e-posta metni ve sayfa/rota bağlantıları (w-yorum; veritabanı gerekmez).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const R = await import('../lib/review-rules.js');
const { ORDER_NO_RE } = await import('../lib/shop-rules.js');
const PID = '0b6a6b1e-4c1f-4f7e-9a51-2a3b4c5d6e7f';
const ok = (o = {}) => ({ orderNo: 'PK-261217-12345', k: 'x'.repeat(32), productId: PID, rating: 5, title: 'Harika', body: 'Ürün beklediğimden çok daha iyi çıktı, teşekkürler.', name: '', ...o });

test('yorum doğrulaması: puan zorunlu 1–5, metin 20–1500, başlık ≤80, ad ≤40', () => {
  assert.ok(R.validateReview(ok(), ORDER_NO_RE).value);
  assert.match(R.validateReview(ok({ rating: 0 }), ORDER_NO_RE).error, /Puan/);
  assert.match(R.validateReview(ok({ rating: 6 }), ORDER_NO_RE).error, /Puan/);
  assert.match(R.validateReview(ok({ rating: 4.5 }), ORDER_NO_RE).error, /Puan/);
  assert.match(R.validateReview(ok({ rating: undefined }), ORDER_NO_RE).error, /Puan/);
  assert.match(R.validateReview(ok({ body: 'kısa' }), ORDER_NO_RE).error, /en az 20/);
  assert.match(R.validateReview(ok({ body: 'a'.repeat(1501) }), ORDER_NO_RE).error, /en fazla 1500/);
  assert.ok(R.validateReview(ok({ body: 'a'.repeat(1500) }), ORDER_NO_RE).value);
  assert.match(R.validateReview(ok({ title: 'b'.repeat(81) }), ORDER_NO_RE).error, /Başlık/);
  assert.match(R.validateReview(ok({ name: 'c'.repeat(41) }), ORDER_NO_RE).error, /Görünen ad/);
  assert.equal(R.validateReview(ok({ productId: '1 OR 1=1' }), ORDER_NO_RE).error, 'Geçersiz istek.');
  assert.equal(R.validateReview(ok({ orderNo: 'PK-1' }), ORDER_NO_RE).error, 'Geçersiz istek.');
  assert.equal(R.validateReview(ok({ rating: '4' }), ORDER_NO_RE).value.rating, 4);
});

test('yorum: bağlantı, e-posta ve telefon içeren metin reddedilir; < > atılır', () => {
  for (const body of ['Çok iyi, ayrıntılar için www.ornek.com adresine bakın', 'Bana yazın: ali.veli@ornek.com lütfen hemen', 'Ara beni 0532 123 45 67 numaradan ulaşabilirsin', 'Satıcıya +90 (532) 123-4567 ulaşın iyi bir ürün', 'Linke tıklayın https://x.y/z çok güzel ürün'])
    assert.match(R.validateReview(ok({ body }), ORDER_NO_RE).error || '', /web adresi, e-posta/, body);
  assert.match(R.validateReview(ok({ name: 'ali@x' }), ORDER_NO_RE).error || '', /web adresi/);
  assert.ok(R.validateReview(ok({ body: '2 yıldır kullanıyorum, 3 kez tamir gerekmedi, 1500 TL değer.' }), ORDER_NO_RE).value, 'kısa sayılar telefon sayılmaz');
  const v = R.validateReview(ok({ body: '<script>alert(1)</script> gerçekten güzel bir ürün oldu', title: '<b>x</b>' }), ORDER_NO_RE).value;
  assert.doesNotMatch(v.body, /[<>]/);
  assert.doesNotMatch(v.title, /[<>]/);
});

test('görünen ad: ad + soyadın baş harfi', () => {
  assert.equal(R.defaultDisplayName('Ayşe Nur kaya'), 'Ayşe K.');
  assert.equal(R.defaultDisplayName('İsmail ışık'), 'İsmail I.');
  assert.equal(R.defaultDisplayName('Cem'), 'Cem');
  assert.equal(R.defaultDisplayName(''), 'Alıcı');
  assert.equal(R.defaultDisplayName(undefined), 'Alıcı');
  assert.equal(R.defaultDisplayName('Ayşe (Kaya)'), 'Ayşe K.', 'işaretler atılır');
  assert.equal(R.defaultDisplayName('Mehmet .'), 'Mehmet', 'harf yoksa yalnız ilk ad');
  assert.equal(R.defaultDisplayName('Ali Veli -'), 'Ali V.');
  assert.ok(R.defaultDisplayName('A'.repeat(60) + ' Kaya').length <= R.REVIEW_NAME_MAX);
});

test('düzenleme süresi 30 gün; puan metni bir ondalık', () => {
  const now = new Date('2026-12-17T12:00:00Z');
  assert.equal(R.canEditReview('2026-11-18T12:00:00Z', now), true);
  assert.equal(R.canEditReview('2026-11-16T12:00:00Z', now), false);
  assert.equal(R.ratingText(4.56), '4,6');
  assert.equal(R.ratingText(5), '5,0');
  assert.equal(R.ratingLabel(4.56), '5 üzerinden 4,6');
  assert.equal(R.ratingValue(0), null);
  assert.equal(R.ratingValue('4.25'), 4.3);
});

test('JSON-LD: yorum yoksa yok; varsa aggregateRating sayfadaki değerle aynı ve en çok 5 review', async () => {
  const { productJsonLd } = await import('../lib/seo.js');
  const p = { name: 'Pompa', sku: 'P-1', slug: 'pompa', price: 2500, in_stock: true, images: [], brand: 'X', source: 'bati' };
  const base = 'https://pesinkaca.com';
  assert.equal(productJsonLd(p, base, 'a').aggregateRating, undefined);
  assert.equal(productJsonLd(p, base, 'a', R.reviewJsonLd({ count: 0, avg: null }, [])).aggregateRating, undefined);
  const rows = Array.from({ length: 7 }, (_, i) => ({ display_name: `Ad ${i}`, rating: 4, title: i ? '' : 'Başlık', body: `Metin ${i}`, shown_at: '2026-12-10T10:00:00Z' }));
  const ld = productJsonLd(p, base, 'a', R.reviewJsonLd({ count: 12, avg: '4.56' }, rows));
  assert.deepEqual(ld.aggregateRating, { '@type': 'AggregateRating', ratingValue: '4.6', bestRating: '5', worstRating: '1', reviewCount: 12 });
  assert.equal(String(R.ratingText('4.56')).replace(',', '.'), ld.aggregateRating.ratingValue, 'sayfadaki puanla aynı');
  assert.equal(ld.review.length, 5);
  assert.equal(ld.review[0].name, 'Başlık');
  assert.equal(ld.review[1].name, undefined);
  assert.deepEqual(ld.review[0].author, { '@type': 'Person', name: 'Ad 0' });
  assert.equal(ld.review[0].datePublished, '2026-12-10');
  assert.equal(ld.review[0].reviewRating.ratingValue, '4');
  assert.ok(ld.offers, 'teklif bozulmadı');
});

test('teslimde tek teşekkür e-postası: değerlendirme ricası ve ?k=…#degerlendir bağlantısı, pazarlama yok', async () => {
  const { buildCustomerMail, REVIEW_ASK_ONCE_NOTE, MAIL_KINDS } = await import('../lib/customer-mail.js');
  const o = { order_no: 'PK-261217-12345', user_id: null, status: 'teslim-edildi', created_at: '2026-12-10T09:00:00Z', total: '2500', shipping: '0' };
  const m = buildCustomerMail('teslim-edildi', { o, c: { name: 'Ayşe <b>' }, items: [{ name: 'Pompa <x>', unit_price: '2500', quantity: 1 }], key: 'KEY123', base: 'https://pesinkaca.com', seller: { email: 'destek@x.com' } });
  assert.equal(m.subject, 'Teşekkür ederiz — siparişiniz teslim edildi (PK-261217-12345)');
  assert.match(m.text, /teşekkür ederiz/i);
  assert.match(m.text, /14 gün/, 'cayma bilgisi korunur');
  assert.match(m.text, /ÜRÜNLERİNİZİ DEĞERLENDİRİR MİSİNİZ\?/);
  assert.match(m.text, /https:\/\/pesinkaca\.com\/siparis\/PK-261217-12345\?k=KEY123#degerlendir/);
  assert.equal((m.text.match(/#degerlendir/g) || []).length, 1, 'tek bağlantı');
  assert.ok(m.text.includes(REVIEW_ASK_ONCE_NOTE));
  assert.match(m.text, /ticari elektronik ileti değildir/);
  assert.doesNotMatch(m.text + m.html, /indirim|kampanya|kupon|fırsat|öneri/i);
  assert.doesNotMatch(m.html, /<b>Ayşe|Ayşe <b>/);
  // Üye siparişi, anahtar yok: hesap sayfası (çapasız); hiç bağlantı yoksa metinle yönlendirir.
  const mu = buildCustomerMail('teslim-edildi', { o: { ...o, user_id: 'u1' }, key: null, base: 'https://pesinkaca.com' });
  assert.match(mu.text, /https:\/\/pesinkaca\.com\/hesap/);
  assert.doesNotMatch(mu.text, /#degerlendir/);
  assert.match(buildCustomerMail('teslim-edildi', { o, key: null }).text, /“Ürünleri değerlendirin” bölümünden/);
  // Ayrı değerlendirme e-postası yok: tür listesi aynı, eski modüller ve kuyruk kaldırıldı.
  assert.deepEqual(MAIL_KINDS, ['onay', 'hatirlatma', 'odeme-alindi', 'kargoda', 'teslim-edildi', 'iptal', 'iade']);
  const { existsSync } = await import('node:fs');
  assert.equal(existsSync(new URL('../lib/review-mail.js', import.meta.url)), false);
  assert.equal(existsSync(new URL('../lib/review-mail-tasks.js', import.meta.url)), false);
  assert.doesNotMatch(read('lib/order-tasks.js'), /review/i);
  assert.doesNotMatch(read('db/schema.sql'), /review_mails/);
  // Teslim durumlarından yalnız "İade Edildi"ye geçilir (geri alınamaz) ve kuyruk sipariş + tür başına tektir: teşekkür e-postası bir kez gider.
  const { NEXT } = await import('../lib/order-flow.js');
  assert.deepEqual(NEXT['teslim-edildi'], [['iade-edildi', 'İade Edildi']]);
  assert.deepEqual(NEXT['magazadan-teslim'], [['iade-edildi', 'İade Edildi']]);
  assert.match(read('db/schema.sql'), /UNIQUE \(order_id, kind\)/);
  assert.match(read('CLAUDE.md'), /TEK teşekkür e-postası[\s\S]*Ayrı değerlendirme \/ hatırlatma e-postası gönderilmez \(Emre'nin kararı, 2026-12-17\)/);
});

test('bağlantılar: sipariş sayfası, ürün sayfası, kart, yönetici, kuyruk, KVKK, şema', () => {
  const order = read('app/siparis/[no]/page.js');
  assert.match(order, /isDelivered\(o\.status\) \? await reviewableItems\(o\.id\)/);
  assert.match(order, /id="degerlendir"/);
  const route = read('app/api/yorum/route.js');
  assert.match(route, /sameOrigin\(request\)/);
  assert.match(route, /rateLimit\(`review:\$\{ip\}`/);
  assert.match(route, /body\.website/);
  assert.match(route, /reviewOrder\(v\.value\.orderNo, \{ key: v\.value\.key, userId: me\?\.id \}\)/);
  const lib = read('lib/reviews.js');
  assert.match(lib, /o\.status IN \(\$\{sqlList\(DELIVERED_STATUSES\)\}\)/);
  assert.match(lib, /i\.order_id = \$1 AND i\.product_id = \$2/);
  assert.match(lib, /status = 'yayinda'/);
  assert.doesNotMatch(lib, /\$\{(v|order|body)\./, 'SQL parametreli');
  const page = read('app/urun/[slug]/page.js');
  assert.match(page, /reviewJsonLd\(reviewStats, reviews\)/);
  assert.match(page, /id="yorumlar"/);
  assert.doesNotMatch(read('components/Reviews.js'), /dangerouslySetInnerHTML/);
  assert.match(read('components/Reviews.js'), /Doğrulanmış alıcı/);
  assert.match(read('components/Vitrin.js'), /p\.rc > 0/);
  assert.match(read('lib/rows.js'), /'rc', 'ra', 'quote', 'codeShown'\]/);
  assert.match(read('app/admin/etkilesim/page.js'), /<AdminReviews/);
  assert.match(read('app/api/admin/yorum/route.js'), /st\.state !== 'ok'/);
  assert.ok(route.indexOf('review-order:') > route.indexOf('if (!order)'), 'sipariş başına sınır sahiplik denetiminden sonra');
  assert.match(read('components/Reviews.js'), /Değerlendirmenizi düzenle/);
  const kvkk = read('app/kvkk/page.js');
  assert.match(kvkk, /görünen adınız[^.]*yayınlanır/);
  assert.match(kvkk, /E-posta adresiniz, telefonunuz, adresiniz ve sipariş bilgileriniz yayınlanmaz/);
  assert.match(kvkk, /yayınlanan değerlendirmeler — puan, başlık, yorum metni ve görünen ad — hariç/);
  assert.match(kvkk, /teşekkür e-postasında ürünlerinizi değerlendirmeniz rica edilir/);
  assert.doesNotMatch(kvkk, /bir hafta sonra/);
  const schema = read('db/schema.sql');
  assert.match(schema, /CREATE TABLE IF NOT EXISTS product_reviews/);
  assert.match(schema, /UNIQUE \(order_id, product_id\)/);
});
