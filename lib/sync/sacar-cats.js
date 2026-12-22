// Saçar ürünlerinin sitedeki yeri (Emre'nin kararı, 2026-12-22: "uygun kategoriye yerleştir"). Saf modül.
// - Var olan kategoriye uyan Saçar kategorileri ona girer: motor, su motoru/pompa, jeneratör ve alternatör → "Motor, Jeneratör ve
//   Güç Ürünleri" (guc-urunleri; alt kategori başlık kurallarıyla: benzinli/dizel motor, su motoru, jeneratör, alternatör).
// - Uyan kategori olmayan Model Uçaklar, Saçar'ın kendi adıyla yeni grup olur: "Model Uçaklar" (model-ucaklar), yeni "Model Uçak ve
//   İHA" bölümünde (lib/departments.js); alt kategoriler başlıktan (lib/sync/subgroups.js).
// - Spot Ürünler karışık bir vitrindir: başlık kuralları (lib/sync/title-groups.js) uyan grubu verir, yoksa guc-urunleri.
// Ürün birden çok kategoride görünürse MAIN_CATEGORIES sırasıyla ilk tablo eşlemesi kullanılır.
import { groupFromTitle } from './title-groups.js';
import { MAIN_CATEGORIES } from './sacar.js';

export const MODEL_GROUP = 'model-ucaklar';
export const MODEL_DEPT = 'Model Uçak ve İHA';
// Saçar kategori adresi → site grubu (null: başlıktan).
export const CATEGORY_MAP = Object.freeze({
  'goldmoto-benzinli-dizel-motor-modelleri-fiyatlari': 'guc-urunleri',
  'benzinli-dizel-su-motoru-pompasi-modelleri-fiyatlari': 'guc-urunleri',
  'jenerator-modelleri-benzinli-dizel-monofaze-trifaze-canta-portatif': 'guc-urunleri',
  'cift-yatakli-kayis-kasnakli-alternatorler-1500-devir': 'guc-urunleri',
  'model-ucaklar': MODEL_GROUP,
  'spot-urunler': null,
});
export const DEFAULT_GROUP = 'guc-urunleri';
const ORDER = MAIN_CATEGORIES.map((c) => c.slug);

/** Ürünün grubu: cats (ürünün göründüğü Saçar ana kategorileri), title (ürün adı). Dönüş: { group, by }. */
export function placeSacar(cats, title, known = null) {
  const sorted = [...new Set(cats || [])].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  for (const c of sorted) {
    const g = CATEGORY_MAP[c];
    if (g) return { group: g, by: c };
  }
  const t = groupFromTitle(title, DEFAULT_GROUP);
  // Başlık kuralının verdiği grup bilinmiyorsa (ya da yedek parça / aksesuar gibi ana ürün olmayan bir gruba düşerse) varsayılan.
  const ok = t && !['yedek-parca', 'aksesuar', 'otomotiv-yedek-parca'].includes(t) && (!known || known.has(t));
  return { group: ok ? t : DEFAULT_GROUP, by: ok ? 'başlık' : 'varsayılan' };
}
