// Süreç içi kısa süreli önbellek (veritabanına bağlanmaz; testler doğrudan kullanır).
// Aynı anahtar için aynı anda gelen istekler tek hesaplamayı bekler; hata olursa sonuç saklanmaz.

/**
 * load(key) sonucunu ttlMs boyunca saklayan fonksiyon döner. max: en çok tutulan anahtar sayısı (en eski atılır).
 * now: test için saat fonksiyonu.
 */
export function memoize(load, { ttlMs = 60_000, max = 100, now = Date.now } = {}) {
  const cache = new Map(); // anahtar → { at, value?, loading? }
  return function cached(key = '') {
    const hit = cache.get(key);
    if (hit && 'value' in hit && now() - hit.at < ttlMs) return Promise.resolve(hit.value);
    if (hit?.loading) return hit.loading;
    const loading = Promise.resolve()
      .then(() => load(key))
      .then((value) => {
        cache.delete(key);
        cache.set(key, { at: now(), value });
        while (cache.size > max) cache.delete(cache.keys().next().value);
        return value;
      })
      .catch((err) => {
        if (cache.get(key)?.loading === loading) cache.delete(key);
        throw err;
      });
    cache.set(key, { ...(hit && 'value' in hit ? hit : {}), loading });
    return loading;
  };
}
