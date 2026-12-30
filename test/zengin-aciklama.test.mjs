// Kısa açıklamaların zenginleştirilmesi ve yazılamayan ürünlerin yeniden denenmesi (Emre'nin onayı, 2026-12-30;
// lib/rewrite-short.js, lib/rewrite.js). Sonda TEST_DATABASE_URL tanımlıysa gerçek PostgreSQL'de (ayrı bir deneme veritabanında,
// diğer testlerin ürünlerine dokunmadan) sıra, işaret ve yeniden deneme kuralı denenir; model sahte yanıt verir, ağ kullanılmaz.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ENRICH_PROSE_MAX, PROSE, SHORT_SYSTEM, proseText, shortProblem, shortPrompt, shortRequest } from '../lib/rewrite-short.js';

const run = ({ name, brand, specs = '', source = '' }, short, html, brands = []) =>
  shortProblem({ facts: shortPrompt({ name, brand, specs, source }), source: `${specs}\n${source}`, name, text: `${short}\n${html.replace(/<[^>]+>/g, ' ')}`, html, brands });

// Canlı denetimde açıklaması yazılamamış bulunan üç marintek ürünü (kaynak metinleri sitedeki gibi).
const VETUS = { name: 'Vetus yüksek performaslı tekneler için Muffler - Model MF150', brand: 'Vetus', specs: '- Marka: Vetus', source: 'Teknik bilgiler\nModel: MF150\nD (mm): Ø 150\nH (mm): Ø 320\nL (mm): Ø 910\nHACİM (L): 43.5' };
const VETUS_HTML = '<p>Vetus MF150 muffler, yüksek performanslı teknelerin egzoz hattında kullanılan bir susturucudur. Egzoz gazıyla gelen soğutma suyunu toplar ve motor sesini azaltır.</p><p>Bu tür susturucular motor ile egzoz çıkışı arasına, hattın uygun bir noktasına yerleştirilir.</p><p>Seçerken ölçülerin teknedeki montaj alanına ve egzoz hortumuna uyduğunu kontrol edin; montajı talimatına uygun yapın.</p><h2>Teknik bilgiler</h2><ul><li>Model: MF150</li><li>D: Ø 150 mm</li><li>H: Ø 320 mm</li><li>L: Ø 910 mm</li><li>Hacim: 43,5 litre</li></ul>';
const PROTACKLE = { name: 'Protackle SW148 C.Line Fırdöndü - Boy 1/0', brand: 'Protackle', specs: '- Marka: Protackle', source: "SW148 C.Line Fırdöndü Boy (2,4) 12'li Paket Boy (1/0,2/0,3/0) 8 'li Paket\nTeknik bilgiler\nBoy: 1/0" };
const PROTACKLE_HTML = "<p>Protackle SW148 C.Line fırdöndü, olta takımında ana misina ile köstek arasına bağlanan küçük bir döner bağlantı parçasıdır. Dönen yemin ya da balığın misinayı burmasını azaltır.</p><p>Fırdöndüler kıyı ve tekne balıkçılığında, özellikle akıntıda ya da dönen yemlerle avlanırken kullanılır.</p><p>Seçerken boyun kullanılan misina ve iğne boyutuna uygun olmasına dikkat edin; her kullanımdan sonra halkaları kontrol edin.</p><h2>Teknik bilgiler</h2><ul><li>Boy: 1/0</li><li>Paket: 8'li</li></ul>";
const AAA = { name: 'AAA Paslanmaz çelik havalandırmalar - Boy 43 cm, En 7.5 cm', brand: 'AAA', specs: '- Marka: AAA', source: 'Paslanmaz çelik havalandırma\nTeknik bilgiler\nBoy: 43 cm\nEn: 7.5 cm' };
const AAA_HTML = '<p>AAA paslanmaz çelik havalandırma, teknede kapalı bölmelerin ve kabinin hava almasını sağlayan bir donanım parçasıdır.</p><p>Bu tür havalandırmalar genellikle kabin, ambar ya da makine dairesi gibi bölümlerin duvarına ya da kapağına yerleştirilir ve iç ortamdaki nemin azalmasına yardımcı olur.</p><p>Seçerken takılacağı yüzeydeki açıklığı ölçün ve parçanın boy ile en ölçüsüyle karşılaştırın.</p><h2>Teknik bilgiler</h2><ul><li>Boy: 43 cm</li><li>En: 7,5 cm</li><li>Malzeme: paslanmaz çelik</li></ul>';

test('zengin kısa açıklama: istem genel kullanım ve dikkat bilgisini izin verir, uydurmayı yasaklar', async () => {
  assert.match(SHORT_SYSTEM, /2-3 kısa paragraf, toplam 350-700 karakter/);
  assert.match(SHORT_SYSTEM, /nerede ve nasıl kullanıldığını, seçerken ve kullanırken nelere dikkat edilmesi gerektiğini genel ifadelerle/);
  assert.match(SHORT_SYSTEM, /verilen bilgide olmayan hiçbir sayı ve birim yazma/);
  assert.match(SHORT_SYSTEM, /Ürünün markası dışında marka ya da model adı yazma/);
  assert.match(SHORT_SYSTEM, /garanti, menşe ya da üretim yeri uydurma/);
  assert.match(SHORT_SYSTEM, /"en iyi", "mükemmel", "ideal"/);
  assert.match(SHORT_SYSTEM, /Fiyat, kargo, teslimat, stok, garanti, kampanya, ödeme/);
  assert.doesNotMatch(SHORT_SYSTEM, /25-80 kelime/, 'eski "kısa kes" sınırı kalktı');
  // dekamarine ürünleri zenginleştirilmez: kısa istemin eski kuralları (genel kullanım/dikkat ve uzunluk kuralı yok).
  const { SHORT_SYSTEM_BRIEF } = await import('../lib/rewrite-short.js');
  assert.match(SHORT_SYSTEM_BRIEF, /25-80 kelime yeterlidir/);
  assert.doesNotMatch(SHORT_SYSTEM_BRIEF, /350-700|nerede ve nasıl kullanıldığını|Dikkat edilecekler kısmında/);
  assert.match(SHORT_SYSTEM_BRIEF, /Şu ifadeleri kullanma/);
  const rw = readFileSync(new URL('../lib/rewrite.js', import.meta.url), 'utf8');
  assert.equal((rw.match(/\$\{SKIP_SOURCES\} AND source <> 'deka'/g) || []).length, 2, 'zenginleştirme sırası ve seçimi deka dışı');
  // İstemdeki örnek denetimden geçer ve istenen uzunluktadır.
  const [, ex] = SHORT_SYSTEM.split('Örnek (bilgi: ');
  const out = ex.slice(ex.indexOf('KISA:'));
  const [short, html] = out.split(/^---$/m);
  const prose = proseText(html).length;
  assert.ok(prose >= 350 && prose <= 700, `örnek düzyazı ${prose} karakter`);
  const firar = { name: 'Osculati Firar, plastik. Paslanmaz çelik flanşlı - Diş Ø 5/8"', brand: 'Osculati', specs: '- Hortum Çap: 16 mm' };
  assert.equal(run(firar, short.replace('KISA:', ''), html, ['Osculati', 'Vetus']), '');
});

test('yazılamayan ürünlerin nedenleri: virgüllü boy listesi, addaki yazım hatası, satır sonu birimi', () => {
  // Önceki denetim üçünü de her denemede reddediyordu: "eksik ölçü: 2.4" (boy listesi ondalık okunuyordu), "kaynakta olmayan nitelik:
  // yüksek performans" (addaki "performaslı"), "birim uyuşmuyor: 320 mm" ("Ø 320\nL (mm)" litre sanılıyordu).
  assert.equal(run(PROTACKLE, "Protackle SW148 C.Line fırdöndü, boy 1/0, 8'li paket.", PROTACKLE_HTML), '');
  assert.equal(run(VETUS, 'Vetus MF150 tekne egzoz susturucusu.', VETUS_HTML), '');
  assert.equal(run(AAA, 'Boy 43 cm, en 7,5 cm AAA paslanmaz çelik havalandırma.', AAA_HTML), '');
  // Ölçüler yine korunur: özellik satırındaki değer atlanamaz, birimi değiştirilemez.
  assert.match(run(VETUS, 'Vetus MF150 susturucu.', VETUS_HTML.replace('<li>L: Ø 910 mm</li>', '')), /eksik ölçü: 910/);
  assert.match(run(VETUS, 'Vetus MF150 susturucu.', VETUS_HTML.replace('43,5 litre', '43,5 kg')), /birim uyuşmuyor: 43.5 kg/);
  assert.match(run({ ...AAA, name: 'AAA Havalandırma' }, 'AAA havalandırma.', AAA_HTML.replace('<li>En: 7,5 cm</li>', '')), /eksik ölçü: 7.5/);
});

test('zengin kısa açıklama: uydurma sayı, birim, marka, menşe, üstünlük ve satış sözü reddedilir', () => {
  const bad = (extra) => run(AAA, 'Boy 43 cm, en 7,5 cm AAA paslanmaz çelik havalandırma.', AAA_HTML.replace('</p><h2>', ` ${extra}</p><h2>`), ['AAA', 'Garmin', 'Lewmar', 'Vetus']);
  assert.match(bad('Saatte 120 litre hava geçirir.'), /kaynakta olmayan sayı: 120/);
  assert.match(bad('Lewmar kapaklarla birlikte kullanılabilir.'), /başka marka: Lewmar/);
  assert.match(bad('İki yıl garanti ile gelir.'), /yasak ifade: garanti/);
  assert.match(bad('Ücretsiz kargo ile gönderilir.'), /yasak ifade/);
  assert.match(bad('Aynı gün kapınızda.'), /yasak ifade: aynı gün/);
  assert.match(bad('İtalya üretimidir.'), /nitelik: italya/);
  assert.match(bad('Çin malıdır.'), /nitelik: çin/);
  assert.match(bad('Mükemmel bir seçimdir.'), /nitelik: mükemmel/);
  assert.match(bad('Tekneniz için ideal bir parçadır.'), /nitelik: ideal/);
  assert.match(bad('Korozyona karşı dayanıklıdır.'), /nitelik: dayanıklı/);
  assert.match(bad('CE belgeli üretilmiştir.'), /nitelik/);
  assert.match(bad('Lider bir üreticinin ürünüdür.'), /nitelik: lider/);
  // Sıradan sözcükler takılmaz: "üstüne", "çinko", "almak", ürünün kendi markası.
  assert.equal(bad('Kapağın üstüne de takılabilir; çinko anot gibi parçalara dokunmadan monte edilir, AAA havalandırmayı almak kolaydır.'), '');
  // Uyumluluk ve koruma vaadi; nitelik olarak yazılan hafif/sağlam/darbe/UV reddedilir, bakım önerisinde geçmeleri serbesttir.
  for (const [extra, re] of [['Tüm teknelere uyumludur.', /nitelik: tüm tekne/], ['Evrensel bir parçadır.', /nitelik: evrensel/], ['Her model tekneye takılır.', /nitelik: her model/], ['Kabini rutubete karşı korur.', /nitelik: karşı korur/], ['Hafif bir yapıya sahiptir.', /nitelik: hafif/], ['Gövdesi hafiftir.', /nitelik: hafif/], ['Sağlam bir gövdesi vardır.', /nitelik: sağlam/], ['Darbelere karşı dirençlidir.', /nitelik/], ['UV dayanımlı bir parçadır.', /nitelik: uv/]]) assert.match(bad(extra), re, extra);
  assert.equal(bad('Temizlerken hafifçe durulayın, vidaları sağlam sıkın, taşırken darbelere karşı dikkatli olun ve uzun süre UV ışınlarından uzak tutun.'), '');
  // Tamamı büyük harfle kayıtlı marka büyük/küçük harf ayrılmadan yakalanır.
  assert.match(run(AAA, 'Boy 43 cm, en 7,5 cm AAA paslanmaz çelik havalandırma.', AAA_HTML.replace('</p><h2>', ' Lalizas menfezlerle birlikte kullanılabilir.</p><h2>'), ['LALIZAS']), /başka marka: LALIZAS/);
  assert.equal(run(AAA, 'Boy 43 cm, en 7,5 cm AAA paslanmaz çelik havalandırma.', AAA_HTML, ['Vetus']), '', 'büyük harfsiz marka adı sıradan sözcükte aranmaz');
  // Sıradan sözcük olan, 3 harfli ve istemde geçen marka adları metindeki sözcüğü marka saymaz.
  assert.equal(run(AAA, 'Boy 43 cm, en 7,5 cm AAA paslanmaz çelik havalandırma.', AAA_HTML.replace('</p><h2>', ' Standart bir menfez açıklığına göre seçilir; deniz suyu ve marine ortamında sık sık gözden geçirin, pro kullanıcılar da öyle yapar.</p><h2>'), ['STANDART', 'Deniz', 'Marine', 'PRO', 'Deniz Marine', 'Kim', 'Osculati']), '');
  assert.equal(bad('Akıllı telefonlarda olduğu gibi küçük vidalar için uygun bir tornavida kullanın.'), '');
  assert.match(bad('Bilgi için telefonla ulaşın.'), /yasak ifade: telefonla/);
  // Uyum önerisi serbest, uyum vaadi reddedilir.
  assert.equal(bad('Takmadan önce açıklığın ölçüsüyle uyumlu olduğundan emin olun ve uyumluluğunu kontrol edin.'), '');
  assert.match(bad('Bütün kapaklarla uyumludur.'), /nitelik: uyumlu/);
  assert.match(SHORT_SYSTEM, /Şu ifadeleri kullanma: "uyumludur", "her modele\/tüm teknelere uyar", "danışın", "profesyonel", "\.\.\. karşı korur"/);
  // Kelime sınırı yalnız düzyazıda: uzun teknik liste reddedilmez.
  const longList = `<h2>Teknik bilgiler</h2><ul>${Array.from({ length: 60 }, () => '<li>Boy: 43 cm</li><li>En: 7,5 cm</li>').join('')}</ul>`;
  assert.equal(run(AAA, 'Boy 43 cm, en 7,5 cm AAA paslanmaz çelik havalandırma.', AAA_HTML.replace(/<h2>.*$/s, longList)), '');
  // Düzyazısız metin (yalnız teknik liste) yayına alınmaz.
  assert.match(run(VETUS, 'Vetus MF150 egzoz susturucusu, tekne motorunun egzoz hattına takılır ve sesi azaltır.', VETUS_HTML.replace(/<p>.*<\/p>/s, '')), /açıklama paragrafı çok kısa/);
  assert.match(run(AAA, 'AAA havalandırma.', `<p>${'Teknede kabinin hava almasını sağlayan bir parçadır. '.repeat(25)}</p><ul><li>Boy: 43 cm</li><li>En: 7,5 cm</li></ul>`), /uzunluk|çok uzun/);
});

test('zengin kısa açıklama: red nedeni sonraki denemede modele söylenir, denetim bilgisine girmez', () => {
  const facts = shortPrompt(AAA);
  assert.equal(shortRequest(facts, ''), facts);
  const req = shortRequest(facts, 'Denetimden geçmedi: kaynakta olmayan nitelik: dayanıklı');
  assert.ok(req.startsWith(facts));
  assert.match(req, /önceki metin yayına alınmadı \(kaynakta olmayan nitelik: dayanıklı\)\. Aynı hatayı yapma/);
  assert.equal(proseText('<p><strong>Liman kaydı yapılmaz.</strong></p><p>Kısa metin.</p><h2>Teknik bilgiler</h2><ul><li>Boy: 1</li></ul><p><img src="/img/x"></p>'), 'Kısa metin.');
  assert.ok(ENRICH_PROSE_MAX < PROSE.min * 3 && PROSE.min < ENRICH_PROSE_MAX);
});

test('yazım kuyruğu: kısa/uzun ayrımı düz metinle, zenginleştirme en sonda, yeniden deneme sınırlı', async () => {
  const s = readFileSync(new URL('../lib/rewrite.js', import.meta.url), 'utf8');
  assert.match(s, /\$\{PLAIN_LEN\('source_desc_html'\)\} <= \$\{SHORT_MAX\} AND NOT pending AND price > 0/);
  assert.match(s, /const room = process\.env\.ENRICH === '0' \? 0 : limit \* 3 - shorts\.length;/);
  assert.match(s, /\[\.\.\.rows, \.\.\.shorts, \.\.\.enrich\]/);
  assert.match(s, /ORDER BY coalesce\(hold_pending, pending\) DESC, \(rewrite_retries > 0\), \(source = 'marintek'\)/);
  assert.match(s, /ORDER BY \(rewrite_retries > 0\), in_stock DESC, price DESC LIMIT \$1/);
  const { keptImages } = await import('../lib/rewrite.js');
  assert.equal(keptImages('<p>a</p><p><img src="/img/1" alt="x"></p><p><img src="/img/2"></p><p><img src="/img/2"></p>', '<p>b</p><p><img src="/img/1"></p>'), '<p><img src="/img/2"></p>');
  assert.equal(keptImages('<p>a</p>', '<p>b</p>'), '');
  // Tek tırnaklı ve tırnaksız src; 30'dan fazla görsel de korunur.
  assert.equal(keptImages("<p><img src='/img/a'></p><p><img alt=x src=/img/b></p>", '<p><img src="/img/a"></p>'), '<p><img alt=x src=/img/b></p>');
  const many40 = Array.from({ length: 40 }, (_, i) => `<p><img src="/img/k${i}"></p>`).join('');
  assert.equal((keptImages(many40, '<p>yeni</p>').match(/<img/g) || []).length, 40);
  const { retryPolicy } = await import('../lib/rewrite.js');
  assert.deepEqual(retryPolicy({}), { days: 7, max: 3 });
  assert.deepEqual(retryPolicy({ REWRITE_RETRY_DAYS: '14', REWRITE_RETRY_MAX: '0' }), { days: 14, max: 0 });
  assert.deepEqual(retryPolicy({ REWRITE_RETRY_DAYS: 'x', REWRITE_RETRY_MAX: '-2' }), { days: 7, max: 3 });
  const env = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
  for (const k of ['REWRITE_RETRY_DAYS', 'REWRITE_RETRY_MAX', 'ENRICH']) assert.match(env, new RegExp(`^#?\\s*${k}=`, 'm'));
});

// --- Gerçek veritabanı ------------------------------------------------------------------------------------------------------
const dbUrl = process.env.TEST_DATABASE_URL;
test('zenginleştirme sırası, işaret ve yeniden deneme (gerçek PostgreSQL)', { skip: !dbUrl && 'TEST_DATABASE_URL yok' }, async () => {
  // Diğer test dosyaları aynı anda aynı veritabanında ürün ekler: yazım kuyruğu onların ürünlerini almasın diye ayrı veritabanı.
  const pg = (await import('pg')).default;
  const admin = new pg.Client({ connectionString: dbUrl });
  await admin.connect();
  const u = new URL(dbUrl);
  const name = `${u.pathname.slice(1) || 'postgres'}_zengin`;
  await admin.query(`DROP DATABASE IF EXISTS "${name}"`);
  await admin.query(`CREATE DATABASE "${name}"`);
  await admin.end();
  u.pathname = `/${name}`;
  const saved = { DATABASE_URL: process.env.DATABASE_URL, ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY, ENRICH: process.env.ENRICH };
  process.env.DATABASE_URL = u.toString();
  process.env.ANTHROPIC_API_KEY = 'test-anahtar';
  delete process.env.ENRICH;
  const { migrate } = await import('../scripts/migrate.mjs');
  const { query, one, many, pool } = await import('../lib/db.js');
  const { rewriteBatch, queueEnrichment, retryStuck } = await import('../lib/rewrite.js');
  const manualSku = Object.keys(JSON.parse(readFileSync(new URL('../data/descriptions.json', import.meta.url), 'utf8')))[0];
  const thin = '<p>Kısa bir açıklama.</p><h2>Teknik bilgiler</h2><ul><li>Renk: Gri</li></ul>'; // yalnız marka satırı olsaydı REDO_PATTERN kaynağa döndürürdü
  const wide = `<p>${'Uzun ve yeterli bir açıklama metni. '.repeat(12)}</p>`;
  const longSrc = `<p>${'Kaynakta uzun bir metin var. '.repeat(10)}</p>`;
  // Ham HTML'i 200'den uzun, düz metni kısa kaynak (eskiden uzun istemle yazılıyordu).
  const listSrc = `<h2>Teknik bilgiler</h2><ul>${['Model: AB', 'Renk: Gri', 'Tip: Halat', 'Seri: Deniz', 'Ürün: Halat', 'Kalıp: Düz', 'Örgü: Sekiz'].map((x) => `<li>${x}</li>`).join('')}</ul>`;
  const calls = [];
  const fake = async (user) => {
    const nm = /^Ürün adı: (.*)$/m.exec(user)[1];
    calls.push({ nm, user });
    const bad = nm === 'Testa Kötü Halat' && !user.includes('yayına alınmadı');
    return `KISA: ${nm} tekne donanımı.\n---\n<p>${nm}, teknede halat ve bağlama işlerinde kullanılan bir donanım parçasıdır${bad ? ' ve dayanıklıdır' : ''}. Güverte düzeninin bir parçası olarak iş görür.</p><p>Bu tür parçalar genellikle iskele, şamandıra ya da çapa bağlantılarında kullanılır ve düzenli olarak gözden geçirilir.</p><p>Seçerken takılacağı yerin ölçüsünü ve bağlantı biçimini mevcut donanımla karşılaştırın.</p>`;
  };
  try {
    await migrate();
    await query("INSERT INTO categories (slug, name) VALUES ('zt-test', 'Deneme') ON CONFLICT DO NOTHING");
    const add = (sku, o = {}) =>
      query(
        `INSERT INTO products (sku, slug, source, name, brand, group_slug, price, in_stock, source_desc_html, description_html, rewritten, rewrite_hash, rewrite_fail, rewrite_retries, rewrite_failed_at, pending)
         VALUES ($1, lower($1), $2, $3, 'Testa', 'zt-test', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [sku, o.source || 'marintek', o.name || `Testa Halat ${sku}`, o.price ?? 100, o.inStock ?? true, o.src ?? 'Halat', o.desc ?? thin, o.rewritten ?? true, o.hash ?? null, o.fail ?? 0, o.retries ?? 0, o.failedAt ?? null, o.pending ?? false]
      );
    await add('ZT-THIN', { price: 500 });
    await add('ZT-THIN-OUT', { price: 900, inStock: false });
    await add('ZT-KARFO', { source: 'karfo', price: 300 });
    await add('ZT-NOTE', { desc: '<p><strong>Liman kaydı yapılmaz.</strong></p><p>Kısa.</p><p><img src="/img/a"></p>', price: 200 });
    await add('ZT-WIDE', { desc: wide });
    await add('ZT-MANUAL', { hash: 'abc' });
    await add(manualSku.toUpperCase() === manualSku ? manualSku : manualSku, { name: 'Testa Elle Yazılmış' });
    await add('ZT-KBK', { source: 'kbk' });
    await add('ZT-TEKLIF', { source: 'teklif' });
    await add('ZT-LONGSRC', { src: longSrc });
    await add('ZT-NOTYET', { rewritten: false, desc: 'Halat', price: 0 }); // fiyatsız: kısa kuyruğa da girmez
    const sel = await queueEnrichment([manualSku.toUpperCase()]);
    const queued = (await many('SELECT sku FROM products WHERE enrich_queued_at IS NOT NULL ORDER BY sku')).map((r) => r.sku);
    assert.deepEqual(queued, ['ZT-KARFO', 'ZT-NOTE', 'ZT-THIN', 'ZT-THIN-OUT']);
    assert.equal(sel, 4);
    assert.equal(await queueEnrichment([manualSku.toUpperCase()]), 0, 'işaret bir kez konur');

    // Yeni kısa ürünler önce: kısa bütçe (1 × 3) yeni ürünlerle doluysa zenginleştirme beklenir.
    for (const k of ['A', 'B', 'C']) await add(`ZT-NEW-${k}`, { rewritten: false, desc: 'Halat', name: `Testa Yeni Halat ${k}`, src: k === 'A' ? listSrc : 'Halat' });
    let n = await rewriteBatch(1, () => {}, { call: fake });
    assert.equal(n, 3);
    assert.deepEqual(calls.map((c) => c.nm).sort(), ['Testa Yeni Halat A', 'Testa Yeni Halat B', 'Testa Yeni Halat C']);
    const a = await one("SELECT rewritten, enriched_at IS NOT NULL AS enriched, description_html FROM products WHERE sku = 'ZT-NEW-A'");
    assert.ok(a.rewritten && a.enriched, 'yeni kısa metin zaten zengin sayılır');
    assert.match(a.description_html, /Bu tür parçalar/);
    // Sonra zenginleştirme: stoktakiler ve pahalılar önce (500, 300, 200; stokta olmayan 900 en sonda).
    calls.length = 0;
    n = await rewriteBatch(1, () => {}, { call: fake });
    assert.equal(n, 3);
    assert.deepEqual(calls.map((c) => c.nm), ['Testa Halat ZT-THIN', 'Testa Halat ZT-KARFO', 'Testa Halat ZT-NOTE']);
    const note = await one("SELECT description_html, enriched_at FROM products WHERE sku = 'ZT-NOTE'");
    assert.ok(note.enriched_at);
    assert.match(note.description_html, /teknede halat/);
    calls.length = 0;
    const lines = [];
    await rewriteBatch(1, (m) => lines.push(m), { call: fake });
    assert.deepEqual(calls.map((c) => c.nm), ['Testa Halat ZT-THIN-OUT']);
    assert.ok(lines.some((l) => /Zenginleştirme: 1 kısa açıklama genişletildi; sırada 0/.test(l)), lines.join('\n'));
    calls.length = 0;
    assert.equal(await rewriteBatch(1, () => {}, { call: fake }), 0);
    assert.equal(calls.length, 0, 'zenginleştirilen ürün bir daha yazılmaz');
    // Elle yazılmış, KBK, teklif ve geniş metinler değişmedi.
    for (const sku of ['ZT-MANUAL', manualSku, 'ZT-KBK', 'ZT-TEKLIF', 'ZT-WIDE', 'ZT-LONGSRC']) {
      const r = await one('SELECT description_html, enriched_at FROM products WHERE sku = $1', [sku]);
      assert.ok(r.description_html === thin || r.description_html === wide, sku);
      assert.equal(r.enriched_at, null, sku);
    }

    // Ham HTML'i uzun, düz metni kısa kaynaktan uzun istemle yazılmış metin ("Öne çıkan özellikler") kaynağa döndürülmez.
    const imgSrc = `<p>Halat</p>${Array.from({ length: 6 }, (_, i) => `<p><img src="/img/zt-${i}" alt="Testa halat"></p>`).join('')}`;
    const longWritten = `<p>${'Testa halat teknede bağlama işlerinde kullanılır. '.repeat(8)}</p><h2>Öne çıkan özellikler</h2><ul><li>Esnek örgü yapısı yer almaktadır</li></ul>`;
    await add('ZT-LONGW', { src: imgSrc, desc: longWritten });
    calls.length = 0;
    await rewriteBatch(1, () => {}, { call: fake });
    const lw = await one("SELECT rewritten, description_html FROM products WHERE sku = 'ZT-LONGW'");
    assert.deepEqual(lw, { rewritten: true, description_html: longWritten });
    assert.ok(!calls.some((c) => c.nm.includes('ZT-LONGW')));
    // Ham HTML'i de kısa kaynakta eski kural sürer: desene uyan metin kaynağa döner ve yeniden yazılır.
    await add('ZT-REDO', { src: 'Halat', desc: '<p>Ölçü bilgisi henüz paylaşılmamıştır.</p>', price: 1 });
    await rewriteBatch(1, () => {}, { call: fake });
    assert.match((await one("SELECT description_html FROM products WHERE sku = 'ZT-REDO'")).description_html, /Bu tür parçalar/);
    // Sıraya kısa kaynakla girip kaynağı sonradan uzayan ürün: uzun istemle yazılan metni kısa istemle ezilmez.
    await add('ZT-GREW', { src: longSrc, desc: thin, price: 88888 });
    await query("UPDATE products SET enrich_queued_at = now() WHERE sku = 'ZT-GREW'");
    calls.length = 0;
    await rewriteBatch(1, () => {}, { call: fake });
    assert.ok(!calls.some((c) => c.nm.includes('ZT-GREW')));
    assert.equal((await one("SELECT description_html FROM products WHERE sku = 'ZT-GREW'")).description_html, thin);
    // Uzun istemle yazılan ürün enriched_at alır (sırada olsa da zenginleştirmeye girmez).
    await add('ZT-LONGNEW', { src: longSrc, desc: longSrc, rewritten: false, price: 77777 });
    await query("UPDATE products SET enrich_queued_at = now() WHERE sku = 'ZT-LONGNEW'");
    const longFake = async (user, system) => (system ? fake(user) : `KISA: Testa halat.\n---\n<p>${'Testa halat teknede bağlama işlerinde kullanılır. '.repeat(3)}</p>`);
    await rewriteBatch(1, () => {}, { call: longFake });
    const ln = await one("SELECT rewritten, enriched_at IS NOT NULL AS enriched FROM products WHERE sku = 'ZT-LONGNEW'");
    assert.deepEqual(ln, { rewritten: true, enriched: true });
    // Zenginleştirme yayındaki açıklama görsellerini düşürmez (kaynakta olmayan görsel de kalır).
    await add('ZT-IMG', { src: 'Halat <img src="/img/src-1">', desc: '<p>Kısa.</p><p><img src="/img/src-1"></p><p><img src="/img/eski-2" alt="Testa"></p>', price: 66666 });
    await query("UPDATE products SET enrich_queued_at = now() WHERE sku = 'ZT-IMG'");
    await rewriteBatch(1, () => {}, { call: fake });
    const im = (await one("SELECT description_html, enriched_at FROM products WHERE sku = 'ZT-IMG'"));
    assert.ok(im.enriched_at);
    assert.match(im.description_html, /Bu tür parçalar/);
    assert.equal((im.description_html.match(/src="\/img\/src-1"/g) || []).length, 1);
    assert.match(im.description_html, /<p><img src="\/img\/eski-2" alt="Testa"><\/p>/);
    // Zenginleştirme metni kısaltamaz: eski düz metin daha uzunsa kayıt yapılmaz, mevcut metin kalır.
    const richer = `<p>${'Testa halat teknede bağlama işlerinde kullanılır. '.repeat(4)}</p><h2>Teknik bilgiler</h2><ul>${Array.from({ length: 12 }, (_, i) => `<li>Özellik ${String.fromCharCode(65 + i)}: değer</li>`).join('')}</ul>`;
    await add('ZT-SHRINK', { desc: richer, price: 55555 });
    await query("UPDATE products SET enrich_queued_at = now() WHERE sku = 'ZT-SHRINK'");
    calls.length = 0;
    await rewriteBatch(1, () => {}, { call: fake });
    assert.ok(calls.some((c) => c.nm.includes('ZT-SHRINK')));
    const sh = await one("SELECT description_html, enriched_at, rewrite_fail, rewrite_error FROM products WHERE sku = 'ZT-SHRINK'");
    assert.equal(sh.description_html, richer);
    assert.equal(sh.enriched_at, null);
    assert.equal(sh.rewrite_fail, 1);
    assert.match(sh.rewrite_error, /zenginleştirme metni kısaltıyor/);
    await query("UPDATE products SET enrich_queued_at = NULL WHERE sku = 'ZT-SHRINK'");
    // Yönetici gizlediği, kaynağı kısa ürün alınmaz (eskiden uzun istemle yazılıp kaynağa dönüyor, her turda yeniden çağrılıyordu).
    await add('ZT-HIDDEN-TINY', { rewritten: false, desc: 'Halat', name: 'Testa Gizli Halat', price: 44444 });
    await query("UPDATE products SET admin_hidden = true WHERE sku = 'ZT-HIDDEN-TINY'");
    // Açıklaması beklenen gizli ürün (hold_pending), kaynağı kısa: kısa istem + denetimle yazılır, yazılınca açılır; bir kez.
    await add('ZT-PEND-TINY', { rewritten: false, desc: 'Halat', name: 'Testa Bekleyen Halat', pending: true, price: 33333 });
    calls.length = 0;
    const systems = [];
    const spy = async (user, system) => { systems.push(system); return fake(user); };
    for (let i = 0; i < 3; i++) await rewriteBatch(1, () => {}, { call: spy });
    assert.equal(calls.filter((c) => c.nm === 'Testa Gizli Halat').length, 0);
    assert.equal(calls.filter((c) => c.nm === 'Testa Bekleyen Halat').length, 1);
    assert.equal(systems[calls.findIndex((c) => c.nm === 'Testa Bekleyen Halat')], SHORT_SYSTEM);
    const hid = await one("SELECT pending, admin_hidden, description_html, rewritten FROM products WHERE sku = 'ZT-HIDDEN-TINY'");
    assert.deepEqual(hid, { pending: true, admin_hidden: true, description_html: 'Halat', rewritten: false });
    const pen = await one("SELECT pending, hold_pending, rewritten, description_html FROM products WHERE sku = 'ZT-PEND-TINY'");
    assert.equal(pen.pending, false);
    assert.equal(pen.hold_pending, false);
    assert.equal(pen.rewritten, true);
    assert.match(pen.description_html, /Bu tür parçalar/);
    // Red nedeni saklanır, sonraki denemede modele söylenir; ikinci deneme geçer.
    await add('ZT-BAD', { rewritten: false, desc: 'Halat', name: 'Testa Kötü Halat' });
    calls.length = 0;
    await rewriteBatch(1, () => {}, { call: fake });
    let bad = await one("SELECT rewritten, rewrite_fail, rewrite_error, rewrite_failed_at FROM products WHERE sku = 'ZT-BAD'");
    assert.equal(bad.rewritten, false);
    assert.equal(bad.rewrite_fail, 1);
    assert.match(bad.rewrite_error, /kaynakta olmayan nitelik: dayanıklı/);
    assert.ok(bad.rewrite_failed_at);
    await rewriteBatch(1, () => {}, { call: fake });
    assert.match(calls.at(-1).user, /önceki metin yayına alınmadı \(kaynakta olmayan nitelik: dayanıklı\)/);
    bad = await one("SELECT rewritten, rewrite_fail, rewrite_error FROM products WHERE sku = 'ZT-BAD'");
    assert.deepEqual(bad, { rewritten: true, rewrite_fail: 0, rewrite_error: null });

    // Yeniden deneme: 3 denemede yazılamayan ürün 7 gün sonra (sayaç sıfırlanarak) yeniden sıraya girer, en çok 3 kez.
    await add('ZT-OLD', { rewritten: false, fail: 3, failedAt: new Date(Date.now() - 8 * 86400_000) });
    await add('ZT-NULL', { rewritten: false, fail: 3 }); // eski kayıtlar: başarısız deneme zamanı yok → hemen
    await add('ZT-RECENT', { rewritten: false, fail: 3, failedAt: new Date(Date.now() - 2 * 86400_000) });
    await add('ZT-CAPPED', { rewritten: false, fail: 3, retries: 3, failedAt: new Date(Date.now() - 30 * 86400_000) });
    await add('ZT-KBK-STUCK', { source: 'kbk', rewritten: false, fail: 3 });
    const log = [];
    assert.equal(await retryStuck([], { days: 7, max: 3 }, (m) => log.push(m)), 2);
    const st = Object.fromEntries((await many("SELECT sku, rewrite_fail, rewrite_retries FROM products WHERE sku IN ('ZT-OLD','ZT-NULL','ZT-RECENT','ZT-CAPPED','ZT-KBK-STUCK')")).map((r) => [r.sku, [r.rewrite_fail, r.rewrite_retries]]));
    assert.deepEqual(st, { 'ZT-OLD': [0, 1], 'ZT-NULL': [0, 1], 'ZT-RECENT': [3, 0], 'ZT-CAPPED': [3, 3], 'ZT-KBK-STUCK': [3, 0] });
    assert.match(log[0], /2 ürünün açıklaması 7 gün sonra yeniden denenmek üzere sıraya alındı \(deneme sınırına ulaşan: 1\)/);
    assert.equal(await retryStuck([], { days: 7, max: 3 }), 0, 'aynı gün ikinci kez sıraya alınmaz');
    // Üç deneme daha geçemezse: son deneme zamanı yenilenir, 7 gün dolmadan yeniden alınmaz; 3. turdan sonra sınırda kalır.
    const alwaysBad = async () => 'KISA: Kötü.\n---\n<p>Kısa.</p>';
    for (let i = 0; i < 3; i++) await rewriteBatch(1, () => {}, { call: alwaysBad });
    const old = await one("SELECT rewrite_fail, rewrite_retries, rewrite_failed_at > now() - interval '1 minute' AS fresh FROM products WHERE sku = 'ZT-OLD'");
    assert.deepEqual(old, { rewrite_fail: 3, rewrite_retries: 1, fresh: true });
    assert.equal(await retryStuck([], { days: 7, max: 3 }), 0);
    await query("UPDATE products SET rewrite_failed_at = now() - interval '8 days', rewrite_retries = 2 WHERE sku = 'ZT-OLD'");
    assert.equal(await retryStuck([], { days: 7, max: 3 }), 1);
    await query("UPDATE products SET rewrite_fail = 3, rewrite_failed_at = now() - interval '8 days' WHERE sku = 'ZT-OLD'");
    assert.equal(await retryStuck([], { days: 7, max: 3 }), 0, 'toplam deneme sınırı (3 tur)');

    // Zenginleştirme 3 denemede geçemezse bırakılır: mevcut metin kalır, enriched_at dolar, bir daha denenmez.
    await add('ZT-ENR-BAD', { price: 99999 });
    await query("UPDATE products SET enrich_queued_at = now() WHERE sku = 'ZT-ENR-BAD'");
    await query("UPDATE products SET price = 0 WHERE sku LIKE 'ZT-NEW-%' OR sku = 'ZT-BAD' OR rewritten = false");
    const gl = [];
    for (let i = 0; i < 3; i++) await rewriteBatch(1, (m) => gl.push(m), { call: alwaysBad });
    const eb = await one("SELECT description_html, enriched_at IS NOT NULL AS done, rewrite_fail, rewritten FROM products WHERE sku = 'ZT-ENR-BAD'");
    assert.deepEqual(eb, { description_html: thin, done: true, rewrite_fail: 0, rewritten: true });
    assert.ok(gl.some((l) => /1 ürün 3 denemede geçemedi \(mevcut metin kaldı\)/.test(l)), gl.join('\n'));
  } finally {
    await pool().end();
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});
