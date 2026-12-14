// KBK fiyat listesi fotoğrafları → public/kbk/<kod>.webp (scripts/kbk-import.py'nin çıkardığı PNG'lerden).
//   node scripts/kbk-photos.mjs <PNG klasörü>
// PDF'teki fotoğraflar ~155×134 px'tir. lib/photo-restyle.js ile 600×600 kareye, açık nötr zemine, %8 boşlukla yerleştirilir
// (en çok 2,5 kat büyütme: daha büyük tuval yalnız bulanıklık ekler). WebP, üst veri yok.
import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { restyleImage } from '../lib/photo-restyle.js';
import { loadSharp } from '../lib/image-variants.js';

const dir = process.argv[2];
if (!dir) throw new Error('kullanım: node scripts/kbk-photos.mjs <PNG klasörü>');
const sharp = await loadSharp();
if (!sharp) throw new Error('sharp yüklenemedi');
const out = new URL('../public/kbk/', import.meta.url);
await mkdir(out, { recursive: true });
let n = 0;
for (const f of (await readdir(dir)).filter((x) => /^kbk-[a-z0-9-]+\.png$/.test(x)).sort()) {
  const r = await restyleImage(sharp, await readFile(path.join(dir, f)), { size: 600 });
  await writeFile(new URL(f.replace(/\.png$/, '.webp'), out), r.buf);
  n++;
}
console.log(`${n} fotoğraf yazıldı (public/kbk/).`);
