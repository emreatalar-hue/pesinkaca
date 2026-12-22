// Kodu / kimliği / adresi değişen ürünlerin tarayıcıdaki listelerde yerinde güncellenmesi (sepet, karşılaştırma, favoriler).
// Sunucu eski → yeni çiftlerini ("renamed": [{ from, to }]) döner; liste sırası korunur, aynı ürüne düşen kayıtlar tekleşir (ilk yerinde
// kalır). Saf modül: tarayıcıda ve testlerde kullanılır.

const pairMap = (pairs) => new Map((pairs || []).filter((p) => p && p.from && p.to && p.from !== p.to).map((p) => [String(p.from), String(p.to)]));

/** Dize listesi (karşılaştırma adresleri, favori kimlikleri): eski değer yerinde yenisiyle değişir, tekrarlar atılır. */
export function renameList(list, pairs) {
  const map = pairMap(pairs);
  if (!map.size) return { list: [...(list || [])], changed: false };
  const out = [];
  const seen = new Set();
  let changed = false;
  for (const v of list || []) {
    const to = map.get(String(v)) ?? v;
    if (to !== v) changed = true;
    if (seen.has(to)) {
      changed = true;
      continue;
    }
    seen.add(to);
    out.push(to);
  }
  return { list: out, changed };
}

/** Sepet satırları [{ sku, qty }]: eski kod yerinde yeni koda döner; aynı ürüne düşen satırların adedi ilk satırda toplanır (en çok max). */
export function renameCart(items, pairs, max = 10) {
  const map = pairMap(pairs);
  if (!map.size) return { items: [...(items || [])], changed: false };
  const out = [];
  const at = new Map();
  let changed = false;
  for (const x of items || []) {
    const sku = map.get(String(x.sku)) ?? x.sku;
    if (sku !== x.sku) changed = true;
    if (at.has(sku)) {
      const line = out[at.get(sku)];
      line.qty = Math.min(max, line.qty + x.qty);
      changed = true;
      continue;
    }
    at.set(sku, out.length);
    out.push({ sku, qty: x.qty });
  }
  return { items: out, changed };
}
