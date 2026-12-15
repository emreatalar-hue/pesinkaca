// Elle ürün kararı tetikleyicileri (products_ov_*): gerçek PostgreSQL ister. TEST_DATABASE_URL tanımlı değilse atlanır.
// Örnek: TEST_DATABASE_URL=postgres://... npm test  (şema uygulanmış, boş olması gerekmeyen bir deneme veritabanı; değişiklikler geri alınır)
import test from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;

test('ürün tetikleyicileri: elle kararlar eşitlemede korunur', { skip: !url && 'TEST_DATABASE_URL yok' }, async () => {
  const pg = (await import('pg')).default;
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  const row = async (sku) => (await c.query('SELECT price::float AS price, in_stock, pending, source_price::float AS sp, source_in_stock AS ss FROM products WHERE sku = $1', [sku])).rows[0];
  try {
    await c.query('BEGIN');
    const g = (await c.query("SELECT slug FROM categories LIMIT 1")).rows[0]?.slug;
    assert.ok(g, 'deneme veritabanında en az bir kategori olmalı');
    for (const s of ['TT1', 'TT2', 'TT3']) await c.query("INSERT INTO products (sku, slug, source, name, group_slug, price, in_stock, pending) VALUES ($1, lower($1), 'kadmec', $1, $2, 100, true, false)", [s, g]);

    // Fiyat ve stok aynı komutta gelir; elle stok kaynağı bozmaz.
    await c.query("UPDATE products SET admin_stock = true WHERE sku = 'TT1'");
    await c.query("UPDATE products SET price = 110, in_stock = false WHERE sku = 'TT1'");
    assert.deepEqual(await row('TT1'), { price: 110, in_stock: true, pending: false, sp: 110, ss: false });
    await c.query("UPDATE products SET admin_stock = null WHERE sku = 'TT1'");
    assert.equal((await row('TT1')).in_stock, false);

    // Kaynak fiyatı 0: elle fiyat ve stok girilse de satışa açılmaz; kaynak düzelince açılır.
    await c.query("UPDATE products SET price = 0 WHERE sku = 'TT2'");
    await c.query("UPDATE products SET admin_price = 150, admin_stock = true WHERE sku = 'TT2'");
    assert.equal((await row('TT2')).in_stock, false);
    await c.query("UPDATE products SET price = 90 WHERE sku = 'TT2'");
    assert.deepEqual(await row('TT2'), { price: 150, in_stock: true, pending: false, sp: 90, ss: true });

    // Gizleme: eşitleme pending=false yazsa da gizli kalır; kaldırınca kaynak kararı döner.
    await c.query("UPDATE products SET admin_hidden = true WHERE sku = 'TT3'");
    await c.query("UPDATE products SET pending = false WHERE sku = 'TT3'");
    assert.equal((await row('TT3')).pending, true);
    await c.query("UPDATE products SET admin_hidden = false WHERE sku = 'TT3'");
    assert.equal((await row('TT3')).pending, false);
  } finally {
    await c.query('ROLLBACK').catch(() => {});
    await c.end();
  }
});
