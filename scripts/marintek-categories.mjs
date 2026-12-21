// marintek.store kategori ağacını yeniler: "Tüm kategoriler" sayfası (/tr/kategoriler/) okunur, lib/sync/marintek-tree.js yazılır.
// Kullanım: node scripts/marintek-categories.mjs [kayıtlı-sayfa.html]
// Yeni ağaç gözden geçirilip (yeni / kalkan kategoriler) depoya işlenir; site kategorileri (lib/sync/groups.js, subgroups.js) buradan
// kurulur. Ağaçta olmayan bir kategoriye düşen ürünler eşitlemede "Diğer Tekne Malzemeleri"ne (ya da grubun "Diğer"ine) girer.
import { readFile, writeFile } from 'node:fs/promises';
import { parseMarintekTree } from '../lib/sync/marintek-cats.js';
import { MARINTEK_BASE, MARINTEK_UA } from '../lib/sync/marintek.js';

const file = process.argv[2];
const html = file
  ? await readFile(file, 'utf8')
  : await (await fetch(`${MARINTEK_BASE}/tr/kategoriler/`, { headers: { 'user-agent': MARINTEK_UA, accept: 'text/html' }, signal: AbortSignal.timeout(30_000) })).text();
const tree = parseMarintekTree(html);
if (tree.length < 10) throw new Error(`yalnız ${tree.length} üst kategori okundu; dosya yazılmadı`);
const data = { at: new Date().toISOString().slice(0, 10), tree: tree.map(({ mt, name, subs }) => ({ mt, name, subs: subs.map(({ mt: m, name: n }) => ({ mt: m, name: n })) })) };
const body = `// marintek.store kategori ağacı (/tr/kategoriler/, ${data.at}). scripts/marintek-categories.mjs üretir; elle düzenlemeyin.\n// Kullanım: lib/sync/marintek-cats.js.\nexport default ${JSON.stringify(data, null, 1)};\n`;
await writeFile(new URL('../lib/sync/marintek-tree.js', import.meta.url), body);
console.log(`${tree.length} üst kategori, ${tree.reduce((n, t) => n + t.subs.length, 0)} alt kategori yazıldı.`);
