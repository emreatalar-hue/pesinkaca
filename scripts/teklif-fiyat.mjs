// Dıştan takma motor fiyat listesini data/marine-outboard-prices.json'a yazar (lib/sync/teklif.js okur; bir sonraki eşitlemede uygulanır).
// Kullanım: node scripts/teklif-fiyat.mjs liste.csv [--merge]
//   liste.csv: her satırda "MODEL KODU;FİYAT" (ayraç ; , ya da sekme; başlık satırı olabilir). Fiyat TL, KDV dahil satış fiyatıdır
//   ("123.456,78", "123456.78" ya da "₺ 95.000" yazımları okunur). --merge: mevcut listedeki diğer kodlar korunur (yoksa liste baştan yazılır).
// Rapor: fiyatı okunamayan satırlar, katalogda (data/marine-outboards.json) olmayan kodlar (içerikleri eklenmeli) ve fiyatsız kalan modeller.
import { readFile, writeFile } from 'node:fs/promises';
import { parsePrice, codeKey, cleanCode, DEFAULT_FILE, DEFAULT_PRICES, PRICE_MIN } from '../lib/sync/teklif.js';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
if (!file) {
  console.error('Kullanım: node scripts/teklif-fiyat.mjs liste.csv [--merge]');
  process.exit(1);
}
const merge = args.includes('--merge');

/** CSV metni → { prices: { KOD: fiyat }, bad: [satır] } (saf; testler de kullanır). */
function parseCsv(text) {
  const prices = {};
  const bad = [];
  for (const [i, raw] of String(text).replace(/^\uFEFF/, '').split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line) continue;
    const sep = line.includes(';') ? ';' : line.includes('\t') ? '\t' : ',';
    const [c, ...rest] = line.split(sep).map((x) => x.trim().replace(/^"|"$/g, ''));
    const code = cleanCode(c);
    const price = parsePrice(rest.join(sep === ',' ? ',' : ''), PRICE_MIN); // 1.000 TL altı geçersiz
    if (!code || price === null) {
      if (i > 0 || /\d/.test(rest.join(''))) bad.push(`${i + 1}: ${line}`);
      continue;
    }
    prices[code] = price;
  }
  return { prices, bad };
}

const { prices, bad } = parseCsv(await readFile(file, 'utf8'));
let current = {};
try {
  current = JSON.parse(await readFile(DEFAULT_PRICES, 'utf8'));
} catch {
  current = {};
}
const out = { _not: current._not || 'Dıştan takma motor fiyat listesi: { "MODEL KODU": TL KDV dahil }. scripts/teklif-fiyat.mjs ile yazılır.' };
if (merge) for (const [k, v] of Object.entries(current)) if (!k.startsWith('_')) out[k] = v;
Object.assign(out, prices);
await writeFile(DEFAULT_PRICES, `${JSON.stringify(out, null, 2)}\n`);

let catalog = [];
try {
  const d = JSON.parse(await readFile(DEFAULT_FILE, 'utf8'));
  catalog = Array.isArray(d) ? d : d.items || [];
} catch {
  console.log('Uyarı: data/marine-outboards.json okunamadı; katalog karşılaştırması yapılmadı.');
}
const known = new Set(catalog.flatMap((r) => [r.code, ...(r.variants || [])].map(codeKey)));
const priced = new Set(Object.keys(out).filter((k) => !k.startsWith('_')).map(codeKey));
const unknown = Object.keys(prices).filter((k) => !known.has(codeKey(k)));
const unpriced = catalog.filter((r) => ![r.code, ...(r.variants || [])].some((c) => priced.has(codeKey(c)))).map((r) => `${r.brand} ${r.code}`);
console.log(`${Object.keys(prices).length} fiyat okundu, data/marine-outboard-prices.json yazıldı${merge ? ' (mevcut liste korunarak)' : ''}.`);
if (bad.length) console.log(`Okunamayan ${bad.length} satır:\n  ${bad.join('\n  ')}`);
if (catalog.length) {
  console.log(`Katalogda olmayan ${unknown.length} kod (içerik eklenmeli): ${unknown.join(', ') || '-'}`);
  console.log(`Fiyatsız kalan (teklifle satılacak) ${unpriced.length} model: ${unpriced.slice(0, 40).join(', ') || '-'}${unpriced.length > 40 ? ' …' : ''}`);
}
