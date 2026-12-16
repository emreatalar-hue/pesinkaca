// Süreç içi hız sınırı (veritabanına yazmaz): sık çağrılan hafif uç noktalar için (ör. yazarken öneri, /api/oneri).
// Sabit pencere; en çok `max` anahtar tutulur (en eski atılır). now: test için saat fonksiyonu.
export function memLimiter({ limit, windowMs, max = 5000, now = Date.now }) {
  const hits = new Map(); // anahtar → { start, n }
  return function allow(key) {
    const t = now();
    const h = hits.get(key);
    if (!h || t - h.start >= windowMs) {
      hits.delete(key);
      hits.set(key, { start: t, n: 1 });
      while (hits.size > max) hits.delete(hits.keys().next().value);
      return true;
    }
    h.n += 1;
    return h.n <= limit;
  };
}
