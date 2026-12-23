// Favoriler (sunucu). Üyenin listesi favorites tablosundadır; misafirin listesi tarayıcıdadır (components/Favorites.js).
// Her sorgu oturumdaki kullanıcının kimliğiyle sınırlıdır (dışarıdan kullanıcı kimliği alınmaz); tüm SQL parametrelidir.
import { many, one, query } from './db.js';
import groups from './sync/groups.js';
import { isAutoPart } from './shipping.js';
import { FAV_MAX, cleanFavIds } from './favorite-rules.js';
import { resolveIds, resolveIdPairs } from './sku-alias.js';
import { codeShownOf } from './quote-only.js';
export { FAV_MAX, cleanFavIds };

/** Üyenin favori ürün kimlikleri (son eklenen önce). */
export async function listFavorites(userId) {
  const rows = await many('SELECT product_id FROM favorites WHERE user_id = $1 ORDER BY created_at DESC, product_id LIMIT $2', [userId, FAV_MAX]);
  return rows.map((r) => r.product_id);
}

/**
 * Ekler (birden çok da olabilir: girişte yerel listenin birleştirilmesi). Yalnız var olan ve yayında (onay beklemeyen) ürünler eklenir; liste FAV_MAX'ı aşmaz
 * (dolarsa yeni olanlar eklenmez). Dönüş: güncel liste.
 */
export async function addFavorites(userId, ids) {
  const list = await resolveIds(cleanFavIds(ids)); // yerine yeni ürün eklenmiş ürün → yeni ürün
  if (list.length) {
    // Sıra korunur (ilk verilen önce eklenir); sınır aynı ifadede uygulanır.
    await query(
      `INSERT INTO favorites (user_id, product_id)
       SELECT $1, p.id FROM unnest($2::uuid[]) WITH ORDINALITY AS x(id, ord)
         JOIN products p ON p.id = x.id AND NOT p.pending
        WHERE NOT EXISTS (SELECT 1 FROM favorites f WHERE f.user_id = $1 AND f.product_id = p.id)
        ORDER BY x.ord
        LIMIT GREATEST(0, $3 - (SELECT count(*) FROM favorites WHERE user_id = $1))
       ON CONFLICT DO NOTHING`,
      [userId, list, FAV_MAX]
    );
  }
  return listFavorites(userId);
}

export async function removeFavorite(userId, id) {
  const [pid] = cleanFavIds([id]);
  if (pid) await query('DELETE FROM favorites WHERE user_id = $1 AND product_id = $2', [userId, pid]);
  return listFavorites(userId);
}

/** Üyenin favori sayısı (başlıktaki sayaç sunucuda ilk çizimde doğru görünsün diye). */
export async function favoriteCount(userId) {
  return Number((await one('SELECT count(*)::int AS n FROM favorites WHERE user_id = $1', [userId]))?.n || 0);
}

const LABELS = Object.fromEntries(groups.map((g) => [g.slug, g.name]));

/**
 * Favoriler sayfası için kart bilgisi (güncel fiyat/stok), istenen sırayla. Onay bekleyen / kaldırılan ürünler (pending)
 * gösterilmez. Bu bilgi herkese açık ürün bilgisidir (kimin favorisi olduğu sorulmaz).
 */
export async function favoriteProducts(ids) {
  return (await favoriteProductsResolved(ids)).products;
}
/** favoriteProducts + değişen kimlikler: { products, renamed: [{ from, to }] } (misafir listesi tarayıcıda yerinde güncellenir). */
export async function favoriteProductsResolved(ids) {
  const r = await resolveIdPairs(cleanFavIds(ids)); // yerine yeni ürün eklenmiş ürün → yeni ürün
  return { products: await productsFor(r.list), renamed: r.renamed };
}
async function productsFor(list) {
  if (!list.length) return [];
  const rows = await many(
    `SELECT id, sku, name, price, in_stock, group_slug, slug, thumb, price_label, source, quote_only
       FROM products WHERE id = ANY($1::uuid[]) AND NOT pending`,
    [list]
  );
  const by = new Map(rows.map((r) => [r.id, r]));
  return list.filter((id) => by.has(id)).map((id) => {
    const r = by.get(id);
    const price = Number(r.price);
    return { id: r.id, sku: r.sku, name: r.name, price, inStock: r.in_stock && price > 0, group: r.group_slug, groupName: LABELS[r.group_slug] || '', slug: r.slug, thumb: r.thumb, label: r.price_label, auto: isAutoPart(r), ...(r.quote_only ? { quote: true } : {}), ...(r.source === 'teklif' ? { codeShown: codeShownOf(r) } : {}) };
  });
}
