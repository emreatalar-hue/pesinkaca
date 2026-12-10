// Mükerrer ürün denetimi: batiteknoloji.com ürünleri, sitedeki diğer kaynaklarda zaten bulunan ürünlerle
// ve kendi içindeki tekrarlarla karşılaştırılır. Saf işlevlerdir; birim testleri doğrular.
const ascii = (s) => String(s || '').replace(/ı/g, 'i').replace(/İ/g, 'I').normalize('NFD').replace(/[̀-ͯ]/g, '');
const norm = (s) => ascii(s).toLowerCase().replace(/[^a-z0-9]/g, '');

// Tedarikçilerin ürün kodlarına eklediği önekler/sonekler (ZENTRAGM3BP, BATIVapor, GM3BPATALAR ...).
const AFFIX = /^(?:BATI|ZENTRA|ATALAR|PRS|ARN)+|ATALAR$/;
export function skuKey(sku) {
  const k = norm(sku).toUpperCase().replace(AFFIX, '').replace(AFFIX, '');
  return k.length >= 3 ? k : '';
}

export const nameKey = (name) => norm(name);

// Yalnızca birimden oluşan parçalar (15hp, 200mm, 3.75kva) model kodu sayılmaz.
const UNIT = /^\d+(?:hp|bg|kw|kva|w|v|mm|cm|mt|m|lt|l|kg|g|gr|gb|tb|mb|ah|mah|wh|cc|inc|inch|bar|rpm|hz|mhz|ghz|ms|mp|p|k|pcs|u|lu|li|lik|x)$/;
// Model kodu olmayan standart terimler (bellek türü, kablo kategorisi, koruma sınıfı, işlemci ailesi ...).
const STOP = /^(?:ddr\d|lpddr\d|gddr\d|cat\d+[a-z]?|ip\d\d|usb\d+|wifi\d|rj\d\d|hdmi\d+|pcie\d|m2|i[3579]\d{3,5}[a-z]*|ryzen\d|\d+p)$/;

/** Marka + ürün adındaki model kodları (hem harf hem rakam içeren parçalar). Model kodu yoksa boş döner. */
export function modelKey(brand, name) {
  const tokens = new Set();
  for (const raw of ascii(name).toLowerCase().split(/[^a-z0-9.\-/]+/)) {
    const t = raw.replace(/[.\-/]/g, '');
    if (t.length >= 3 && /[a-z]/.test(t) && /\d/.test(t) && !UNIT.test(t) && !STOP.test(t)) tokens.add(t);
  }
  if (!tokens.size) return '';
  const b = norm(brand) || norm(String(name).split(/\s+/)[0]);
  return `${b}:${[...tokens].sort().join(',')}`;
}

const close = (a, b) => a > 0 && b > 0 && a / b <= 1.5 && b / a <= 1.5;

/**
 * @param others  sitedeki diğer kaynakların ürünleri: [{ sku, name, brand, price }]
 * @param known   bu kaynaktan veritabanında zaten bulunan ürün kodları (tekrarlarda bunlar tercih edilir; her gün aynı kayıt kalır)
 * @returns işlev: (items) => { kept, dupOthers, dupSelf }
 */
export function makeDeduper(others, known = new Set()) {
  const skus = new Set();
  const names = new Set();
  const models = new Map();
  for (const o of others) {
    const s = skuKey(o.sku);
    if (s) skus.add(s);
    names.add(nameKey(o.name));
    const m = modelKey(o.brand, o.name);
    if (m) models.set(m, [...(models.get(m) || []), Number(o.price)]);
  }
  return (items) => {
    const kept = [];
    let dupOthers = 0;
    let dupSelf = 0;
    const selfSku = new Map();
    const selfModel = new Map();
    // Stoktakiler önce gelsin: kendi içinde tekrar varsa stokta olan kalır.
    const isKnown = (x) => known.has(String(x.sku).toUpperCase());
    const ordered = [...items].sort((a, b) => Number(b.inStock) - Number(a.inStock) || Number(isKnown(b)) - Number(isKnown(a)));
    for (const it of ordered) {
      const s = skuKey(it.sku);
      const m = modelKey(it.brand, it.name);
      if ((s && skus.has(s)) || names.has(nameKey(it.name)) || (m && (models.get(m) || []).some((p) => close(p, it.price)))) {
        dupOthers++;
        continue;
      }
      // Liste içinde model kuralı yalnızca kullanılabilir ürün kodu olmayan ürünlerde uygulanır (renk/kapasite varyantları korunur).
      if ((s && selfSku.has(s)) || (!s && m && (selfModel.get(m) || []).some((p) => close(p, it.price)))) {
        dupSelf++;
        continue;
      }
      if (s) selfSku.set(s, true);
      if (m) selfModel.set(m, [...(selfModel.get(m) || []), it.price]);
      kept.push(it);
    }
    return { kept, dupOthers, dupSelf };
  };
}
