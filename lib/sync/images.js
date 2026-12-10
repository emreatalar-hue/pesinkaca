// Kaynak listelerindeki bozuk fotoğraf adreslerini düzeltir.
// Örnek: https://platincdn.com/4528/pictures/https%3A/platincdn.com/4528/pictures/X.jpg -> https://platincdn.com/4528/pictures/X.jpg
//        https://platincdn.com/4528/http:/arena.platinmarket.com/img/Y.jpg -> https://arena.platinmarket.com/img/Y.jpg
export function fixImageUrl(raw) {
  let u = String(raw || '').trim();
  if (!u) return '';
  const nested = /^https?:\/\/[^/]+\/.*?\/(https?)(?:%3A|:)\/+(.+)$/i.exec(u);
  if (nested) u = `https://${nested[2]}`;
  if (u.startsWith('http://')) u = `https://${u.slice(7)}`;
  return /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\//i.test(u) ? u : '';
}
