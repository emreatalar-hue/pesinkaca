// Yalnız sunucuda: public/banka/ altında hangi banka logosu dosyalarının bulunduğunu belirler (lib/carrier-logos.js gibi).
// Dosya adı banka adından türetilir (lib/pay-rules.js → bankSlug): ör. ziraat.svg, isbank.svg, garanti.png, akbank.webp.
// Logolar elle çizilmez; bankanın resmi kurumsal kimlik sayfasından alınan dosya konur. Dosya yoksa banka adı rozeti gösterilir.
// Sonuç süreç boyunca önbelleklenir (yeni logo yeni dağıtımla gelir). Klasördeki .gitkeep logo sayılmaz.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { bankSlug } from './pay-rules.js';

const EXT = ['svg', 'png', 'webp'];
const cache = new Map();

/** Banka adı → '/banka/<slug>.<ext>' ya da null. */
export function bankLogo(name, dir = join(process.cwd(), 'public', 'banka')) {
  const slug = bankSlug(name);
  const k = `${dir}\n${slug}`;
  if (cache.has(k)) return cache.get(k);
  let out = null;
  try {
    const ext = EXT.find((e) => existsSync(join(dir, `${slug}.${e}`)));
    if (ext) out = `/banka/${slug}.${ext}`;
  } catch {
    /* dosya sistemi okunamazsa logosuz devam */
  }
  cache.set(k, out);
  return out;
}
