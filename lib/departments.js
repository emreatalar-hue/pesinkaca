import { MARINE_DEPT, MARINE_GROUPS } from './sync/marintek-cats.js';
import { KARFO_DEPT, KARFO_GROUP_SLUGS } from './sync/karfo-groups.js';

// Üst menü: birbiriyle ilgili kategoriler ana başlıklar altında toplanır. Her kategori yalnızca bir başlıkta yer alır;
// burada olmayan bir kategori (ileride eklenirse) "Diğer" başlığına düşer.
// Su altı scooter, deniz motoru, şişme bot, su altı kamera: marintek dışı kaynaklardan gelen deniz kategorileri.
export const DENIZ_GROUPS = ['su-alti-scooter', 'deniz-motoru', 'sisme-bot', 'su-alti-kamera'];

export const DEPARTMENTS = [
  { key: 'tarim-bahce', name: 'Tarım ve Bahçe', groups: ['tarim', 'bahce', 'ot-toprak', 'budama', 'ilaclama', 'hasat', 'hayvancilik'] },
  { key: 'urun-isleme', name: 'Gıda İşleme', groups: ['kurutma', 'ceviz-soyma', 'kirma', 'boylama-ayiklama', 'meyve-pres', 'gida-isleme', 'firin-ocak', 'tesis'] },
  { key: 'enerji-guc', name: 'Enerji', groups: ['enerji-sistemleri', 'guc-urunleri', 'kontrol-panolari'] },
  { key: 'elektronik', name: 'Bilgisayar ve Elektronik', groups: ['bilgisayar', 'ag-urunleri', 'guvenlik-sistemleri', 'yazici-sarf', 'elektronik'] },
  // karfoshop.com (Emre'nin kararı, 2026-12-28: "kategorisi yoksa yeni aç"; lib/sync/karfo-cats.js).
  { key: 'foto', name: KARFO_DEPT, groups: [...KARFO_GROUP_SLUGS] },
  // marintek.store kataloğu (Emre'nin kararı, 2026-12-21): Marintek'in üst kategorileri birebir (lib/sync/marintek-cats.js).
  // Eski "Deniz Araçları" başlığının kategorileri bu bölümün başına alındı (Emre'nin kararı, 2026-12-22).
  { key: 'tekne', name: MARINE_DEPT, groups: [...DENIZ_GROUPS, ...MARINE_GROUPS] },
  // Saçar Makina model uçak ürünleri (Emre'nin kararı, 2026-12-22: uygun kategori yoksa yeni; lib/sync/sacar-cats.js).
  { key: 'model', name: 'Model Uçak ve İHA', groups: ['model-ucaklar'] },
  { key: 'yedek', name: 'Yedek Parça ve Hırdavat', groups: ['yedek-parca', 'otomotiv-yedek-parca', 'aksesuar', 'yapi-market'] },
];

/** Kategori listesini ({ slug, name, n }) başlıklara böler; boş başlıklar atılır. */
export function toDepartments(cats) {
  const by = new Map(cats.map((c) => [c.slug, c]));
  const used = new Set();
  const out = [];
  for (const d of DEPARTMENTS) {
    const items = d.groups.map((g) => by.get(g)).filter(Boolean);
    items.forEach((c) => used.add(c.slug));
    if (items.length) out.push({ key: d.key, name: d.name, items });
  }
  const rest = cats.filter((c) => !used.has(c.slug));
  if (rest.length) out.push({ key: 'diger', name: 'Diğer', items: rest });
  return out;
}
