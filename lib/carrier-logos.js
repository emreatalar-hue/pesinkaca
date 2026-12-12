// Yalnız sunucuda: public/kargo/ altında hangi kargo logosu dosyalarının bulunduğunu belirler.
// Yalnız <id>.svg|png|webp adları aranır (ör. .gitkeep logo sayılmaz). Logo dosyası rehberi: README.md, "Kargo".
// Sonuç süreç boyunca önbelleklenir (dosyalar depoyla birlikte dağıtılır; yeni logo yeni dağıtımla gelir).
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { CARRIERS } from './shipping.js';

const EXT = ['svg', 'png', 'webp'];
const cache = new Map();

/** { dhl: '/kargo/dhl.svg', ... } — yalnız bulunan dosyalar. Hata olursa boş nesne (ad rozetleri gösterilir). */
export function carrierLogos(dir = join(process.cwd(), 'public', 'kargo')) {
  if (cache.has(dir)) return cache.get(dir);
  const out = {};
  try {
    for (const c of CARRIERS) {
      const ext = EXT.find((e) => existsSync(join(dir, `${c.id}.${e}`)));
      if (ext) out[c.id] = `/kargo/${c.id}.${ext}`;
    }
  } catch {
    /* dosya sistemi okunamazsa logosuz devam */
  }
  cache.set(dir, out);
  return out;
}
