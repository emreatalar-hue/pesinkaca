// Süreçler arası istek aralığı kapısı (source_gates tablosu): aynı tedarikçiye giden istekler (eşitleme işçisindeki tarayıcı ve web
// sürecinde gösterildikçe inen fotoğraflar) en az `ms` aralıklıdır. Saçar Makina robots.txt Crawl-delay 30 için (lib/sync/sacar-store.js).
import { query, one } from './db.js';

const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

/** Kapıyı almayı bir kez dener: alındıysa 0, alınamadıysa kalan bekleme (ms). */
export async function acquireGate(host, ms) {
  await query('INSERT INTO source_gates (host) VALUES ($1) ON CONFLICT DO NOTHING', [host]);
  const r = await one(
    `UPDATE source_gates SET last_at = clock_timestamp() WHERE host = $1 AND last_at <= clock_timestamp() - make_interval(secs => $2::float8 / 1000)
     RETURNING 1 AS ok`,
    [host, ms]
  );
  if (r) return 0;
  const w = await one('SELECT extract(epoch FROM (last_at + make_interval(secs => $2::float8 / 1000) - clock_timestamp())) * 1000 AS ms FROM source_gates WHERE host = $1', [host, ms]);
  return Math.max(50, Math.ceil(Number(w?.ms) || ms));
}

/** Bekleyen kapı: alınana kadar bekler. */
export const dbGate = (host, ms, sleep = sleepMs) => async () => {
  for (;;) {
    const w = await acquireGate(host, ms);
    if (!w) return;
    // En çok 2 sn uyuyup yeniden bakar (kapı başka süreçte değişebilir; bekleme süresi kısalırsa geç kalınmaz).
    await sleep(Math.min(w, 2000));
  }
};
