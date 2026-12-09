import pg from 'pg';

// Geliştirmede sıcak yeniden yüklemede havuzun çoğalmaması için tek örnek globalde tutulur.
const g = globalThis;

export function pool() {
  if (!g.__pkPool) {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL tanımlı değil.');
    g.__pkPool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      max: Number(process.env.PG_POOL_MAX || 10),
      // Veritabanı ayrı bir sunucudaysa PGSSL=require ile bağlantı şifrelenir.
      ssl: process.env.PGSSL === 'require' ? { rejectUnauthorized: process.env.PGSSL_INSECURE !== '1' } : undefined,
    });
    // Boşta bekleyen bağlantı koparsa süreç düşmesin.
    g.__pkPool.on('error', (err) => console.error('[pg]', err.message));
  }
  return g.__pkPool;
}

// Tüm sorgular parametrelidir ($1, $2 ...); kullanıcı girdisi SQL metnine hiçbir yerde eklenmez.
export const query = (text, params) => pool().query(text, params);
export const one = async (text, params) => (await query(text, params)).rows[0] ?? null;
export const many = async (text, params) => (await query(text, params)).rows;

export async function tx(fn) {
  const client = await pool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
