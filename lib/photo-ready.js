// Fotoğrafı henüz sunucumuza inmemiş Saçar ürünleri (fotoğraflar 30 sn aralıkla iner; lib/sync/sacar-store.js prefetchThumbs) Google
// feed'ine, ana sayfaya ve vitrinlere girmez; ürün sayfası ve kategoride görünür, satın alınabilir. Saf modül (SQL parçası).
/** t: tablo öneki ("p." gibi). Kapak fotoğrafı (thumb = /img/<kimlik>) image_cache'te indirilmişse ya da ürün Saçar'dan değilse doğru. */
export const PHOTO_READY_SQL = (t = '') =>
  `(${t}source <> 'sacar' OR EXISTS (SELECT 1 FROM image_cache ic WHERE ic.fetched_at IS NOT NULL AND ${t}thumb = '/img/' || ic.id))`;
