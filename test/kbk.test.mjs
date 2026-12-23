// KBK Makine otomotiv yedek parçaları (lib/sync/kbk.js, data/kbk-products.json). Çalıştırma: node --test test/kbk.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { loadKbkRows, toKbkItem, skipReason, kbkPrice, isBolt, isPackPart, packSize, cleanDesc, KBK_BRAND } from '../lib/sync/kbk.js';
import { subgroupFor } from '../lib/sync/subgroups.js';
import { groupFromTitle } from '../lib/sync/title-groups.js';
import subTexts from '../data/subgroup-texts.json' with { type: 'json' };

const rows = await loadKbkRows();
const items = rows.map(toKbkItem).filter(Boolean);
const bySku = new Map(items.map((it) => [it.sku, it]));

test('PDF satır sayıları: 202 satır, 153 ürün; civata 22, fiyatı 0 olan 26, fiyatı yazmayan 1', () => {
  assert.equal(rows.length, 202);
  const count = (why) => rows.filter((r) => skipReason(r) === why).length;
  assert.equal(count('civata'), 22);
  assert.equal(count('fiyat-0'), 26);
  assert.equal(count('fiyat-yok'), 1); // KBK-1096: fiyat yerine "SİPARİŞ AL"
  assert.equal(items.length, 153);
});

test('fiyat: × 1,5 × 1,2 (KDV), 4\'lü pakette × 4', () => {
  assert.equal(kbkPrice(80), 144);
  assert.equal(kbkPrice(33), 59.4);
  assert.equal(kbkPrice(33, true), 237.6);
  assert.equal(kbkPrice(1500), 2700);
  assert.equal(kbkPrice(15), 27); // PDF'te "15.00"
  assert.equal(bySku.get('KBK-1001').price, 144);
  assert.equal(bySku.get('KBK-1021').price, 2700);
  assert.equal(bySku.get('KBK-1093').price, 27);
  assert.equal(bySku.get('KBK-4054').price, 2880);
});

test("enjektör / külbütör 4'lü paket; (DÖRT ADET) yeniden çarpılmaz", () => {
  const p = bySku.get('KBK-1006'); // Enjektör Keçesi ACM, 33 TL
  assert.equal(p.price, 237.6);
  assert.match(p.name, /^KBK Ford Transit V347 Enjektör Keçesi ACM \(4'lü Paket\)/);
  assert.equal(bySku.get('KBK-3013').price, 324); // Ranger Külbütör Keçesi 45 TL
  assert.match(bySku.get('KBK-3013').name, /\(4'lü Paket\)/);
  assert.equal(bySku.get('KBK-4021').price, 360); // Külbütör Kapak Contası 50 TL
  assert.equal(bySku.get('KBK-4038').price, 1080); // Enjektör Bağlantı Kelepçesi 150 TL (kural birebir)
  assert.equal(bySku.get('KBK-2010-4M5Q9J323AE').price, 1080); // Enjektör Dağıtıcı Boru 150 TL
  const four = bySku.get('KBK-1025'); // Enjektör Mazot Geri Dönüş Borusu Klipsi (DÖRT ADET), 28 TL
  assert.equal(four.price, 50.4);
  assert.doesNotMatch(four.name, /4'lü Paket/);
  assert.ok(isPackPart('Ford Ranger KULBUTOR keçesi') && isPackPart('enjektor pulu'));
  assert.equal(items.filter((it) => / \(4'lü Paket\)/.test(it.name)).length, 12);
  for (const it of items) assert.equal(/ \((4|100)'lü Paket\)/.test(it.name), isPackPart(it.name) && !/DÖRT ADET/.test(it.name), it.sku);
});

test("enjektör bakır pul ve enjektör fiberi 100'lü paket (× 100)", () => {
  const big = ['KBK-1024', 'KBK-2004', 'KBK-2005', 'KBK-3012', 'KBK-4008', 'KBK-4009', 'KBK-4010', 'KBK-4011', 'KBK-4046'];
  assert.deepEqual(items.filter((it) => / \(100'lü Paket\)/.test(it.name)).map((it) => it.sku).sort(), [...big].sort());
  for (const sku of big.slice(0, 8)) {
    assert.equal(bySku.get(sku).price, 1440, sku); // 8 TL × 1,8 × 100
    assert.deepEqual(bySku.get(sku).attrs['Paket içeriği'], ['100 adet']);
  }
  assert.equal(bySku.get('KBK-4046').price, 360); // 2 TL × 1,8 × 100
  assert.equal(kbkPrice(8, 100), 1440);
  assert.equal(packSize('Ford Focus Karter Tapası Bakır Pullu'), 1);
  assert.equal(packSize('Ford Transit V347 Şanzıman Vites Kol Seçici Fiberi'), 1);
  assert.equal(packSize('Ford Focus Enjektör Keçesi ACM'), 4);
  assert.equal(packSize('Ford Focus Enjektör Bakır Pul Üç Tırnak 2mm'), 100);
  assert.deepEqual(bySku.get('KBK-1006').attrs['Paket içeriği'], ['4 adet']);
});

test('civata / cıvata yazan satırlar eklenmez (KOD.1020 keçe istisnası eklenir)', () => {
  for (const d of ['Volant Civatası', 'Ön Saç Kapak Cıvata', 'PALET CIVATASI', 'Krank Kasnak cıvatası', 'Yağ Soğutucusu Cıvata Takımı']) assert.ok(isBolt(d), d);
  assert.ok(!isBolt('Şanzıman Aks Keçesi'));
  for (const sku of ['KBK-1035', 'KBK-1043', 'KBK-1075', 'KBK-1088', 'KBK-1089', 'KBK-4005', 'KBK-4050']) assert.ok(!bySku.has(sku), sku);
  for (const it of items) if (it.sku !== 'KBK-1020') assert.ok(!/c[iı]vata/i.test(it.name.replace(/İ/g, 'i').toLowerCase()), it.name);
  const seal = bySku.get('KBK-1020');
  assert.ok(seal, 'KOD.1020 eklenmeli');
  assert.equal(seal.price, 46.8);
});

test('fiyatı 0 / fiyatı yazmayan satırlar eklenmez; SİPARİŞ AL damgalı ama fiyatlı satırlar eklenir', () => {
  for (const sku of ['KBK-1008', 'KBK-1013', 'KBK-1096', 'KBK-4006']) assert.ok(!bySku.has(sku), sku);
  assert.equal(bySku.get('KBK-7004').price, 1440); // 800 TL
  assert.equal(bySku.get('KBK-OEM-BK3Q8K520B2B').price, 1800); // 1000 TL
  assert.equal(bySku.get('KBK-OEM-BK3Q8K520B2B').name, 'KBK Ford Transit V347 155PS Motor Blok Su Dağıtıcı Manifold - OEM No BK3Q 8K520 B2B');
  for (const it of items) assert.ok(it.price > 0 && it.inStock, it.sku);
});

test('ürün kodları benzersiz ve sabit biçimde; aynı KBK kodu (KOD.2010) iki ürüne ayrılır', () => {
  const all = rows.map((r) => r.sku);
  assert.equal(new Set(all).size, all.length);
  for (const r of rows) assert.match(r.sku, /^KBK-(\d{4}|\d{4}-[A-Z0-9]+|OEM-[A-Z0-9]+)$/);
  assert.ok(bySku.has('KBK-2010-4M5Q9J323AE') && bySku.has('KBK-2010-1S4Q6K679BC') && !bySku.has('KBK-2010'));
  const noCode = bySku.get('KBK-OEM-1C1Q6K677AE');
  assert.equal(noCode.name, 'KBK Ford Transit V184 Turbo Yağlama Boru - OEM No 1C1Q 6K677 AE');
  assert.equal(noCode.price, 1170);
});

test('ad, marka, kodlar ve fotoğraflar', () => {
  for (const it of items) {
    assert.match(it.name, /^KBK (Ford|Renault) /, it.name);
    assert.doesNotMatch(it.name, /\s{2}|TDCİ|DCİ/);
    assert.equal(it.brand, KBK_BRAND);
    assert.equal(it.source, 'kbk');
    assert.equal(it.group, 'otomotiv-yedek-parca');
    assert.ok(it.attrs['Uyumlu araç']?.[0], `uyumlu araç yok: ${it.sku}`);
    for (const img of it.images) assert.ok(existsSync(new URL(`../public${img}`, import.meta.url)), img);
  }
  assert.equal(items.filter((it) => it.images.length).length, 129);
  const p = bySku.get('KBK-1001');
  assert.equal(p.name, 'KBK Ford Transit V347 Şanzıman Kuyruk Keçesi Altı İleri - OEM No 6C1R 7052 AA');
  assert.deepEqual(p.attrs['Parça tipi'], ['Muadil (1. kalite)']);
  assert.match(p.desc, /1\. kalite muadil/);
  assert.match(p.short, /1\. kalite muadil parça; OEM No: 6C1R 7052 AA/);
  assert.doesNotMatch(bySku.get('KBK-1059').desc, /OEM numarası/);
  assert.deepEqual(p.attrs['Ford OEM kodu'], ['6C1R 7052 AA']);
  assert.deepEqual(p.attrs['Ford Finish kodu'], ['1 476 743']);
  assert.deepEqual(p.attrs['Uyumlu araç'], ['Ford Transit V347']);
  assert.match(p.desc, /6C1R 7052 AA/);
  assert.match(p.desc, /1 476 743/);
  assert.deepEqual(bySku.get('KBK-5001').attrs['Renault OEM kodu'], ['38 34 28H 500']);
  assert.equal(cleanDesc('Ford Tanus Emme Manifold \'\' T \'\' Rekoru'), 'Ford Taunus Emme Manifold "T" Rekoru');
  assert.equal(cleanDesc('Ford Focus / C - Max 1.6 TDCİ'), 'Ford Focus / C-Max 1.6 TDCi');
});

test('kategori: tüm KBK ürünleri Otomotiv Yedek Parça grubunda, araca göre alt kategoride; başlık kuralları taşımaz', () => {
  const counts = {};
  for (const it of items) {
    // lib/sync/run.js ile aynı: upsert it.group yazar, regroupByTitle başlık kuralı uygular, ardından alt kategori.
    assert.equal(groupFromTitle(it.name, it.group), null, it.name);
    const g = groupFromTitle(it.name, it.group) || it.group;
    assert.equal(g, 'otomotiv-yedek-parca', it.name);
    const s = subgroupFor(g, it.name);
    assert.notEqual(s, 'diger', it.name);
    counts[s] = (counts[s] || 0) + 1;
  }
  assert.deepEqual(counts, { 'ford-transit': 76, 'ford-connect': 10, 'ford-ranger': 19, 'ford-focus-fiesta': 43, 'renault-dacia': 5 });
  for (const s of Object.keys(counts)) assert.ok(subTexts['otomotiv-yedek-parca'][s].length > 80, s);
  // Örnekler: birden çok araç yazan parça ilk araca göre.
  for (const [n, s] of [
    ['KBK Ford Connect / Focus Aks Keçesi (KONVENTER MUHAFAZADA) - OEM No 3S4P 7H260 AA', 'ford-connect'],
    ['KBK Ford Focus / C-Max Enjektör Keçesi ACM (4\'lü Paket) - OEM No 3M5Q 9R524 AA', 'ford-focus-fiesta'],
    ['KBK Ford Taunus Emme Manifold "T" Rekoru P100 1.6 - 2.0 Motor', 'ford-focus-fiesta'],
    ['KBK Ford Sierra Boş Termostat Contasız (REKORLU) - OEM No 83HF 8592 AC', 'ford-focus-fiesta'],
    ['KBK Ford Ranger 3.2 TDCi Turbo Yağ Tahliye Boru (Transit V347 Uyumlu)', 'ford-ranger'],
    ['KBK Renault / Dacia 1.5 dCi Motor JR5 Şanzıman Aks Keçesi SAĞ', 'renault-dacia'],
    ['KBK Ford Transit T12 / T15 / V184 / V347 / V363 Kasa Kapak Kilidi', 'ford-transit'],
  ]) assert.equal(subgroupFor('otomotiv-yedek-parca', n), s, n);
  // Eski Yedek Parça > Otomotiv alt kategorisi kalktı (adres next.config.mjs'te yeni kategoriye yönlenir).
  assert.equal(subTexts['yedek-parca'].otomotiv, undefined);
  assert.equal(subgroupFor('yedek-parca', 'KBK Ford Transit V347 Şanzıman Aks Keçesi'), 'diger');
  for (const [n, s] of [
    ['Stihl MS 251 Testere Yağ Pompası', 'testere'],
    ['Honda GX160 Jeneratör Karbüratör', 'jenerator-motor'],
    ['Kubota Turbo Yağ Borusu', 'diger'],
  ]) assert.equal(subgroupFor('yedek-parca', n), s, n);
});

test('Otomotiv Yedek Parça kategorisi: grup, menü başlığı, metinler, yönlendirme ve kargo cümlesi', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const groups = (await import('../lib/sync/groups.js')).default;
  const { DEPARTMENTS, toDepartments } = await import('../lib/departments.js');
  const g = groups.find((x) => x.slug === 'otomotiv-yedek-parca');
  assert.equal(g?.name, 'Otomotiv Yedek Parça');
  assert.ok(!g.pattern, 'kaynak kategori eşlemesiyle başka ürün bu gruba düşmez');
  const text = g.text.join(' ');
  assert.match(text, /1\. kalite muadil/);
  assert.match(text, /sepete tek kargo/i);
  assert.match(text, /1\.500 TL altındaysa bir kez 300 TL/);
  assert.match(text, /1\.500 TL ve üzerindeyse kargo ücretsiz/);
  const yedek = DEPARTMENTS.find((d) => d.key === 'yedek');
  assert.equal(yedek.name, 'Yedek Parça ve Hırdavat');
  assert.ok(yedek.groups.includes('otomotiv-yedek-parca'));
  assert.equal(DEPARTMENTS.filter((d) => d.groups.includes('otomotiv-yedek-parca')).length, 1);
  const menu = toDepartments([{ slug: 'yedek-parca', name: 'Yedek Parça', n: 300 }, { slug: 'otomotiv-yedek-parca', name: 'Otomotiv Yedek Parça', n: 153 }]);
  assert.deepEqual(menu.map((d) => [d.name, d.items.map((i) => i.slug)]), [['Yedek Parça ve Hırdavat', ['yedek-parca', 'otomotiv-yedek-parca']]]);
  // Eski adres kalıcı olarak yeni kategoriye yönlenir.
  const cfg = (await import('../next.config.mjs')).default;
  assert.deepEqual((await cfg.redirects()).find((r) => r.source === '/kategori/yedek-parca/otomotiv'), { source: '/kategori/yedek-parca/otomotiv', destination: '/kategori/otomotiv-yedek-parca', permanent: true });
  // Kategori sayfası: alt kategori sayfalarında otomotiv kargo cümlesi bu gruba bağlı.
  assert.match(read('components/CategoryView.js'), /const autoCat = category\.slug === AUTO_GROUP/);
  assert.doesNotMatch(read('components/CategoryView.js'), /'otomotiv'/);
  // Eşitleme: KBK kaynağı her zaman bu gruba; alt kategori eklenirken yazılır.
  const run = read('lib/sync/run.js');
  assert.match(run, /r\.source === 'kbk' \? KBK_GROUP : /);
  assert.match(run, /holdNew\(it\), subOf\(it\)(?:, quote)?\]/);
  assert.match(run, /const subOf = \(it\) => it\.subgroup \|\| subgroupFor\(it\.group, it\.name\);/);
});
