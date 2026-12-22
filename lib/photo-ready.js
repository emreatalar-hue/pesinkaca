// Kapak fotoğrafı Saçar'dan gelip henüz sunucumuza inmemiş Saçar ürünleri (fotoğraflar 30 sn aralıkla iner; lib/sync/sacar-store.js
// prefetchThumbs) Google feed'ine, ana sayfaya ve vitrinlere girmez; ürün sayfası ve kategoride görünür, satın alınabilir. Atalar'dan
// Saçar'a geçmiş ürünlerin kendi (Saçar dışı) fotoğrafları bu koşula takılmaz. Saf modül (SQL parçası).
/** t: tablo öneki ("p." gibi). Kapak fotoğrafı (thumb = /img/<kimlik>) image_cache'te indirilmişse ya da ürün Saçar'dan değilse doğru (birincil anahtarla arar). */
export const PHOTO_READY_SQL = (t = '') =>
  `(${t}source <> 'sacar' OR ${t}thumb IS NULL OR ${t}thumb NOT LIKE '/img/%' OR EXISTS (SELECT 1 FROM sku_aliases sa WHERE sa.product_id = ${t}id AND sa.source = 'sacar') OR EXISTS (SELECT 1 FROM image_cache ic WHERE ic.id = substr(${t}thumb, 6) AND (ic.fetched_at IS NOT NULL OR ic.url NOT LIKE 'https://www.sacarmakina.com.tr/%')))`;
