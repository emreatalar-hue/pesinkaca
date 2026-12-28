# Sipariş durumları – taşıma notu (atalarmarine, batımarine)

Emre'nin isteği (2026-12-28): "e-ticaret altyapılı sitelerimizde yönetici panelinde sipariş süreciyle ilgili durumları ekle".
Peşinkaça'da uygulanan yapı diğer sitelere şu sırayla taşınır:

1. **`lib/order-status.js`** (saf modül, bağımlılığı yok) olduğu gibi kopyalanır. Tek kaynaktır: 17 durum, 3 grup, panel/müşteri
   adları, `paid` / `needsPaid` / `unpaidOnly` / `shipped` / `delivered` / `closed` / `pickup` bayrakları, adım çizelgesi,
   `canMove`, `mailKindFor`, `mailStillValid`, takip bağlantısı ve operatör notu doğrulaması. Sitenin eski durum kodları farklıysa
   kodlar değiştirilmez; modüldeki anahtarlar o sitenin kodlarına göre yazılır (göç yerine).
2. **Şema** (`db/schema.sql`'deki blok): `orders_status_check` (NOT VALID, eski varsayılan değer dahil), `order_mails` tür
   CHECK'ine `iade`, `orders.tracking_url`, `order_notes` tablosu. Hepsi idempotenttir.
3. **Ödeme durumu**: durum değişikliği SQL'inde sabit liste yerine `paymentAfter(hedef, mevcut)` parametresi kullanılır
   (Peşinkaça'daki eski `CASE WHEN $2 IN (...)` ödenmiş siparişi "beklemede"de 'bekliyor'a düşürüyordu).
4. **Bağlanacak yerler** (Peşinkaça'daki karşılıkları): durum değişikliği ve takip/not uçları (`lib/shop.js`
   `setOrderStatus` / `setOrderTracking` / `addOrderNote`, `app/api/admin/[action]` `order-status` / `order-tracking` /
   `order-note`), panel (`components/AdminOrders.js`, `app/admin/siparisler/page.js`), müşteri sayfası adımları
   (`app/siparis/[no]/page.js`), e-posta kuyruğu (`lib/customer-mail.js` `mailDecision`, `iade` metni), muhasebe aktarımı
   (`payment_status = 'odendi'` ve kapalı olmayan durum), yorum (iki teslim durumu), dekont (`RECEIPT_STATUSES`), satış
   sayımları (`NOT_SOLD_STATUSES`), kupon sayımı (`COUPON_FREE_STATUSES`).
5. **Testler**: `test/siparis-durum.test.mjs` (sabit durum listesi taraması, şema listesi karşılaştırması, geçiş ve e-posta
   kuralları, gerçek PostgreSQL denemesi) kopyalanıp dosya yolları uyarlanır.

Site farkları: mağazadan teslim iki durumu yalnız müşteriyle anlaşmalı elden teslimde kullanılır (sepet ve sözleşme
değişmez); SMS altyapısı olmayan sitede SMS kutusu gösterilmez; kartla ödemesi olan sitede `paid` bayrağı ödeme sağlayıcısının
bildirimiyle birlikte düşünülmelidir (Peşinkaça yalnız havale/EFT).
