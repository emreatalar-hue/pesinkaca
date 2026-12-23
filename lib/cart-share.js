// Sepet paylaşımı (veritabanı): /sepet/p/<kod>. Tabloda yalnız ürün kodu + adet tutulur (kişisel veri yok), 30 gün geçerli.
import { many, one, query } from './db.js';
import { randomToken, sha256 } from './crypto.js';
import { quote } from './shop.js';
import { normalizeShareItems, canonicalItems, validShareCode, SHARE_DAYS, SHARE_DAILY_MAX, SHARE_TOTAL_MAX } from './cart-share-rules.js';
import { MAX_LINES } from './shop-rules.js';
import { resolveSkus } from './sku-alias.js';

/**
 * Paylaşım kodu üretir. Yalnız sitede bulunan (bekleyen olmayan) ürün kodları saklanır: bağlantıya rastgele metin konamaz.
 * Aynı içerikte, geçerliliği en az 20 gün daha süren kod varsa o döner. Dönüş: { code } ya da { error }.
 */
export async function createShare(items) {
  const wanted = normalizeShareItems(items);
  if (!wanted.length) return { error: 'Sepetiniz boş.' };
  // Eski kod (kodu değişen ürün, lib/sku-alias.js) bugünkü koduyla saklanır.
  const found = await resolveSkus(wanted.map((x) => x.sku), { where: 'NOT p.pending' });
  const merged = new Map();
  for (const x of wanted) {
    const p = found.get(x.sku);
    if (p) merged.set(p.sku, { sku: p.sku, qty: (merged.get(p.sku)?.qty || 0) + x.qty });
  }
  const list = normalizeShareItems([...merged.values()]);
  if (!list.length) return { error: 'Sepetinizdeki ürünler artık satışta değil.' };
  const hash = sha256(canonicalItems(list));
  const old = await one("SELECT code FROM cart_shares WHERE items_hash = $1 AND expires_at > now() + interval '20 days' ORDER BY expires_at DESC LIMIT 1", [hash]);
  if (old) return { code: old.code };
  if (Math.random() < 0.05) query('DELETE FROM cart_shares WHERE expires_at < now()').catch(() => {});
  // Genel üst sınır (çok adresli doldurmaya karşı): son 24 saatte SHARE_DAILY_MAX, toplamda SHARE_TOTAL_MAX geçerli kayıt.
  const cap = await one("SELECT (SELECT count(*) FROM cart_shares WHERE created_at > now() - interval '1 day')::int AS day, (SELECT count(*) FROM cart_shares WHERE expires_at > now())::int AS total");
  if (cap.day >= SHARE_DAILY_MAX || cap.total >= SHARE_TOTAL_MAX) return { error: 'Paylaşım bağlantısı şu an oluşturulamıyor. Lütfen daha sonra tekrar deneyin.', busy: true };
  for (let i = 0; i < 3; i++) {
    const code = randomToken(9); // 12 karakter
    const r = await query(
      `INSERT INTO cart_shares (code, items, items_hash, expires_at) VALUES ($1, $2, $3, now() + $4::int * interval '1 day') ON CONFLICT (code) DO NOTHING`,
      [code, JSON.stringify(list), hash, SHARE_DAYS]
    );
    if (r.rowCount) return { code };
  }
  throw new Error('Paylaşım kodu üretilemedi.');
}

/** Geçerli (süresi dolmamış) paylaşımın satırları; yoksa null. */
export async function loadShare(code) {
  if (!validShareCode(code)) return null;
  const r = await one('SELECT items, expires_at FROM cart_shares WHERE code = $1 AND expires_at > now()', [code]);
  return r ? { items: normalizeShareItems(r.items), expiresAt: r.expires_at } : null;
}

/**
 * Satırları güncel fiyat ve stokla getirir (sepet fiyatlamasıyla aynı kaynak: lib/shop.js quote). quote() en çok 20 satır
 * işlediğinden 20'şerlik parçalar hâlinde sorulur. Dönüş: { lines: [{ sku, slug, name, thumb, price, qty, inStock, unpriced }], missing: sayı, subtotal }.
 */
export async function pricedShare(items) {
  const list = normalizeShareItems(items);
  const lines = [];
  let missing = 0;
  for (let i = 0; i < list.length; i += MAX_LINES) {
    const q = await quote(list.slice(i, i + MAX_LINES));
    for (const l of q.lines) lines.push({ sku: l.sku, slug: l.slug, name: l.name, thumb: l.thumb, price: l.price, qty: l.qty, inStock: Boolean(l.inStock), unpriced: Boolean(l.unpriced), quote: Boolean(l.quote), ...(l.codeShown ? { codeShown: l.codeShown } : {}) });
    missing += q.missing.length;
  }
  const subtotal = lines.filter((l) => l.inStock).reduce((s, l) => s + Math.round(l.price * 100) * l.qty, 0) / 100;
  return { lines, missing, subtotal };
}
