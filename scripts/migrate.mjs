// Şemayı uygular. Tekrar çalıştırmak güvenlidir.
import { readFile } from 'node:fs/promises';
import { pool } from '../lib/db.js';

// Büyük tablolarda yazmayı kilitlememesi için ayrı (işlem dışı) CONCURRENTLY ile oluşturulan indeksler.
// Yarıda kalmış (geçersiz) bir oluşturma varsa önce kaldırılır, sonra yeniden oluşturulur.
export const CONCURRENT_INDEXES = [
  ['orders_guest_email', 'ON orders (email_bidx) WHERE user_id IS NULL'],
  ['orders_bidx_missing', 'ON orders (created_at) WHERE email_bidx IS NULL AND user_id IS NULL'],
  ['products_name_low', 'ON products (lower(name))'], // aynı adlı ürünler (lib/catalog.js sameNameProducts)
];

export async function migrate() {
  const sql = await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8');
  await pool().query(sql);
  for (const [name, def] of CONCURRENT_INDEXES) {
    const r = await pool().query('SELECT i.indisvalid FROM pg_class c JOIN pg_index i ON i.indexrelid = c.oid WHERE c.relname = $1', [name]);
    if (r.rows[0]?.indisvalid) continue;
    if (r.rows.length) await pool().query(`DROP INDEX CONCURRENTLY IF EXISTS ${name}`);
    await pool().query(`CREATE INDEX CONCURRENTLY IF NOT EXISTS ${name} ${def}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await migrate();
  console.log('Şema uygulandı.');
  await pool().end();
}
