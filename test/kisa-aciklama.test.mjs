// Kaynağı kısa ürünlerin özgün açıklaması: istem ve yayın öncesi denetim (lib/rewrite-short.js, lib/rewrite.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shortPrompt, shortProblem, SHORT_SYSTEM } from '../lib/rewrite-short.js';

const p = { name: 'AAA Paslanmaz çelik havalandırma - Ebat 12.7x11.4 cm', brand: 'AAA', category: 'Havalandırma', subcategory: 'Havalandırma', source: 'Paslanmaz çelik havalandırma.\nTeknik bilgiler\nEbat: 12.7x11.4 cm' };
const facts = shortPrompt(p);
const check = (text, over = {}) => shortProblem({ facts, source: p.source, name: p.name, text, ...over });
const OK = 'AAA paslanmaz çelik havalandırma, teknede kapalı bölmelerin hava almasını sağlayan bir donanım parçasıdır. Takılacağı yerin ölçüsünü parçanın 12,7 x 11,4 cm ebadıyla karşılaştırarak seçim yapabilirsiniz. Teknik bilgiler Marka: AAA Ebat: 12,7 x 11,4 cm Malzeme: Paslanmaz çelik';

test('kısa açıklama: kaynağa sadık metin geçer', () => {
  assert.match(facts, /Kategori: Havalandırma > Havalandırma/);
  assert.equal(check(OK), '');
  assert.match(SHORT_SYSTEM, /uydurma/);
});

test('kısa açıklama: uydurma sayı, nitelik, eksik ölçü ve yasak konu reddedilir', () => {
  assert.match(check(`${OK} Kalınlık 3 mm.`), /kaynakta olmayan sayı: 3/);
  assert.match(check(`${OK} Uzun ömürlü ve dayanıklıdır.`), /kaynakta olmayan nitelik/);
  assert.match(check(OK.replaceAll('11,4', '12,7'), { name: 'AAA Havalandırma' }), /eksik ölçü: 11.4/);
  assert.match(check(`${OK} Ücretsiz kargo ile gelir.`), /yasak ifade/);
  assert.match(check(`${OK} Ölçüsü kaynakta belirtilmiştir.`), /yapay ifade/);
  assert.match(check('Havalandırma.'), /uzunluk/);
});

test('kısa açıklama: EAN ve garanti süresi zorunlu sayılmaz; binlik ayırıcı aynı sayıdır', () => {
  const f = shortPrompt({ name: 'No 953 Sarı Kartuş 2.600 Sayfa', brand: 'HP', category: 'Yazıcı', source: 'Satış Garanti Süresi (ay)24EAN725184104039' });
  const t = 'HP No 953 sarı kartuş, HP mürekkep püskürtmeli yazıcılarda sarı renk baskı için kullanılan bir mürekkep kartuşudur. Siparişten önce yazıcınızın 953 numaralı kartuşla çalıştığını kontrol edin. Teknik bilgiler Marka: HP Renk: Sarı Kapasite: 2600 sayfa';
  assert.equal(shortProblem({ facts: f, source: 'Satış Garanti Süresi (ay)24EAN725184104039', name: 'No 953 Sarı Kartuş 2.600 Sayfa', text: t.replace('Siparişten', 'Almadan') }), '');
});

test('yazım kuyruğu: kısa kaynaklılar ayrı seçilir, denetimden geçmeyen kaydedilmez, gizli ürün açılmaz', () => {
  const s = readFileSync(new URL('../lib/rewrite.js', import.meta.url), 'utf8');
  assert.match(s, /\$\{PLAIN_LEN\('source_desc_html'\)\} <= \$\{SHORT_MAX\} AND NOT pending AND price > 0/);
  assert.ok(s.indexOf('shortProblem({') < s.indexOf('UPDATE products SET description_html = $2, short_html = $3, rewritten = true, rewrite_hash = NULL, rewrite_fail = 0, rewrite_error = NULL, enriched_at = now()'));
  assert.match(s, /rewrite_error = NULL, enriched_at = now\(\), \$\{p\.from_rows \? 'pending = false, ' : ''\}/);
});

test('kısa açıklama: birim, hız çifti, malzeme ve ürün adındaki sözcükler', () => {
  const run = (name, source, text) => shortProblem({ facts: shortPrompt({ name, source }), source, name, text: `${text} Seçim yaparken bu değerleri mevcut donanımınızla karşılaştırmanız yeterli olur, uygun olan parçayı böylece kolayca bulursunuz.` });
  assert.match(run('Çıpa feneri', '12V/10W', 'Çıpa feneri 12 W güçte, 10 V gerilimle çalışır.'), /birim uyuşmuyor/);
  assert.equal(run('Çıpa feneri', '12V/10W', 'Çıpa feneri 12 V gerilim ve 10 W güçle çalışır.'), '');
  assert.equal(run('Koltuk', '80x40 cm', 'Katlanan koltuk 80 cm genişliğinde ve 40 cm derinliğindedir.'), '');
  assert.equal(run('Kol', 'Boy (mm): 508', 'Silecek kolu 508 mm boyundadır.'), '');
  assert.equal(run('Kol 2.600 mm', '', 'Kol 2600 mm boyundadır.'), '');
  assert.match(run('2TB SSD 5000/4200MB/s', 'Yazma 3500MB/s - 5000MB/s', 'SSD 2 TB kapasitelidir, 3500-5000 MB/s hızla çalışır.'), /addaki hız eksik: 4200/);
  assert.equal(run('Intel i7 3.40Ghz', 'Hız 5.4 Ghz', 'Intel i7, 3.40 GHz hızında çalışan bir işlemcidir.'), '', 'adla çelişen değer yazılmayabilir');
  assert.equal(run('TP-Link TL-SG108 Switch', '', 'TP-Link TL-SG108, ağdaki cihazları birbirine bağlayan bir switch modelidir.'), '');
  assert.equal(run('Kargo filesi', '', 'Kargo filesi, taşınan eşyanın yerinde durmasına yardımcı olan bir filedir.'), '');
  assert.equal(run('SILIKON HORTUM', '', 'Silikon hortum, sıvı aktarımında kullanılan esnek bir bağlantı hortumudur.'), '');
  assert.match(run('Hortum', '', 'Titanyum hortum, sıvı aktarımında kullanılan bir bağlantı parçasıdır.'), /nitelik: titanyum/);
  assert.match(run('Hortum', '', 'Hortum için iki yıl değişim hakkı ve ücretsiz gönderim sunulur.'), /yasak ifade/);
  const t0 = Date.now();
  run('A', '1x'.repeat(20000), '1 '.repeat(20000));
  assert.ok(Date.now() - t0 < 1500);
});

test('kısa açıklama: bilgi eksikliğinden söz eden metin reddedilir ve yazılmışsa yeniden sıraya girer', async () => {
  const { REDO_PATTERN } = await import('../lib/rewrite-short.js');
  const name = 'WhisperPower Piccolo Serisi Marin Jeneratörler (1555015B)';
  const f = shortPrompt({ name, brand: 'Whisper Power', source: '' });
  const base = 'Whisper Power Piccolo serisi marin jeneratör, teknede elektrik üretmek için kullanılan bir cihazdır.';
  assert.equal(shortProblem({ facts: f, source: '', name, text: base }), '');
  for (const bad of ['Ölçü ve güç ayrıntıları bu sayfada henüz paylaşılmamıştır.', 'Ayrıntılı bilgiyi satıcıdan almanız önerilir.', 'Güç ayrıntıları bu açıklamada yer almamaktadır.', 'Yelken alanı değerleri henüz eklenmemiştir.', 'Ölçüleri belirtilmemiştir.', 'Güç için bilgi verilmemiştir.', 'Ölçü bilgisi mevcut değildir.', 'Gücü bilinmemektedir.', 'Uyum için üreticiye danışın.', 'Ölçü için bizimle iletişime geçin.', 'Ölçüler burada yer almaz.', 'Ölçüsü belirtilmiyor.', 'Bilgi verilmemektedir.', 'Malzemesi bilinmiyor.', 'Teknik bilgi yoktur.', 'Sorularınız için iletişime geçiniz.', 'Üreticiden bilgi alınız.', 'Ölçü bilgisi yer almıyor.', 'Teknik özellikleri verilmemektedir.', 'Detaylı bilgi için bizi arayın.', 'Teknik ayrıntılar bulunmamaktadır.', 'Malzemesi belli değildir.']) {
    assert.match(shortProblem({ facts: f, source: '', name, text: `${base} ${bad}` }), /yapay ifade/, bad);
    assert.match(bad, new RegExp(REDO_PATTERN, 'i'), bad);
  }
  assert.doesNotMatch(base, new RegExp(REDO_PATTERN, 'i'));
  const { tidyShort } = await import('../lib/rewrite-short.js');
  const li = '<p>A</p><h2>Teknik bilgiler</h2><ul><li>Marka: Whisper Power</li></ul>';
  assert.equal(tidyShort(li), '<p>A</p>');
  assert.match(li, new RegExp(REDO_PATTERN, 'i'));
  assert.equal(tidyShort(li.replace('Marka:', '<strong>Marka</strong>:')), '<p>A</p>');
  const full = li.replace('</ul>', '<li>Güç: 5 kW</li></ul>');
  assert.equal(tidyShort(full), full);
  for (const ok of ['Dosya paylaşılmasını kolaylaştırır.', 'Kutuda pil bulunmaz.', 'Üzerinde fan bulunmamaktadır.', 'Mandalı öne çekerek açılır.']) assert.doesNotMatch(ok, new RegExp(REDO_PATTERN, 'i'));
});
