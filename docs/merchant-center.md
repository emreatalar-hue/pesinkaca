# Google Merchant Center ürün feed'i

Sitedeki ürünler Google'da ücretsiz listelemelerde ve Alışveriş (Shopping) reklamlarında gösterilebilsin diye otomatik bir ürün feed'i üretilir.

- **Feed adresi:** `https://pesinkaca.com/feed/google.xml`
- Biçim: RSS 2.0 + Google `g:` alanları. Saatte bir yeniden oluşturulur (sunucuda 1 saat önbellek).
- Kod: `app/feed/google.xml/route.js` (veriyi okur), `lib/merchant-feed.js` (ürün kuralları), testler `test/feed.test.mjs`.

## Feed'e hangi ürünler girer

- Sitede görünen ürünler: onay beklemeyen, fiyatı 0'dan büyük, sayfa adresi olan ve en az bir fotoğrafı olan ürünler.
- Stokta olmayan ürünler de girer ve "stokta yok" (`out_of_stock`) olarak işaretlenir. Google bunları göstermez; stoka girdiklerinde ürünü yeniden onaylatmak gerekmez.
- Ürün kimliği (`g:id`) ürün kodudur (SKU). 50 karakterden uzun kodlu ürünler Google kuralı gereği atlanır.
- Fiyat sitedeki fiyattır, KDV dahildir (ör. `1499.50 TRY`).
- Kargo ücreti sitedeki kuralla aynıdır: birim fiyatı 1.500 TL altındaki ürünlerde 300 TL, 1.500 TL ve üzerinde ücretsiz. Eşik ya da ücret `KARGO_ESIK` / `KARGO_UCRETI` ile değiştirilirse feed de kendiliğinden değişir.
- Durum: yeni. Marka: üründe marka varsa yazılır.
- Barkod (GTIN): veritabanında barkod alanı yok. Ürün özelliklerinde geçerli bir barkod/EAN varsa yazılır, yoksa "tanımlayıcı yok" (`identifier_exists = no`) bildirilir.
- Ürün türü: sitedeki kategori ve alt kategori adı (ör. "Enerji Sistemleri > Güneş paneli").
- Görseller (Google'ın 31.01.2027'den itibaren geçerli 500 × 500 px kuralı; `lib/feed-image-rule.js`): iki kenarı en az 500 px olan görsel olduğu gibi kullanılır. Kenarı küçük ana görselin yerine en az 500 px'lik ek görsel geçer; yoksa uzun kenarı en az 250 px ise feed'e özel kare sürüm (`/img/g/<kimlik>`, açık zemin, ürün en çok 2 kat büyütülür) kullanılır. Daha küçük görselli ürünler feed'e girmez (yönetim özetinde sayılır). Ek görsellerde 500 px altı atılır. Sitedeki görseller değişmez. Durum raporu: `node scripts/feed-gorsel-rapor.mjs`.
- Feed site haritasında yer almaz; robots.txt'te izinlidir.

## Merchant Center'a kayıt (bir kez yapılır)

1. https://merchants.google.com adresinden Merchant Center hesabı açın (yoksa). İşletme bilgileri: ülke **Türkiye**, web sitesi `https://pesinkaca.com`. Siteyi doğrulayıp sahiplenin (en kolayı aynı Google hesabıyla Search Console doğrulaması; olmazsa Merchant Center'ın verdiği HTML etiketi bize iletilir, siteye eklenir).
2. **Ürünler > Veri kaynakları > Ürün kaynağı ekle > Dosya ekle** (ya da "Programlanmış getirme / Scheduled fetch") seçin.
   - Dosya adresi: `https://pesinkaca.com/feed/google.xml`
   - Getirme sıklığı: **Günlük** (tercihen gece, ör. 03:00, saat dilimi İstanbul)
   - Kullanıcı adı / parola: boş bırakın.
   - Ülke (satış yapılan): **Türkiye** · Dil: **Türkçe** · Para birimi: **TRY**
   - Hedef: **Ücretsiz listelemeler** işaretli olsun; reklam verilecekse **Alışveriş reklamları** da.
3. **Kargo ve iade (Shipping and returns)** ayarı. Feed'deki her ürün kendi kargo ücretini taşır; yine de hesap düzeyinde aynı kuralı girin:
   - Kargo hizmeti adı: Standart · Ülke: Türkiye · Para birimi: TRY
   - Kargo ücreti: sipariş başına değil ürüne göre. Feed'deki ürün kargo ücreti (`g:shipping`) esas alınır: 1.500 TL altındaki ürün başına 300 TL, 1.500 TL ve üzeri ücretsiz.
   - Teslim süresi (tahmini): hazırlık 1–2 iş günü, taşıma 1–3 iş günü (gerçek sürelerinize göre düzeltin). Yasal üst sınır siparişten itibaren 30 gündür.
   - **İade politikası:** Ülke Türkiye; iade süresi **14 gün** (teslimden itibaren, cayma hakkı); iade yöntemi kargo ile; iade kargo ücreti satıcının bildirdiği anlaşmalı kargo firmasıyla gönderilirse satıcıya aittir (ücretsiz iade); bedel iadesi bildirimden itibaren 14 gün içinde. İade politikası adresi olarak `https://pesinkaca.com/mesafeli-satis-sozlesmesi` (Madde 5. Cayma hakkı) verilebilir.
4. Ödeme yöntemi bilgisi istenirse: **Banka havalesi / EFT** (kartla ödeme yok).
5. Kaydettikten sonra **Şimdi getir (Fetch now)** ile ilk çekimi başlatın. Ürünlerin incelenmesi birkaç gün sürebilir; **Ürünler > Teşhis (Diagnostics)** ekranında hata/uyarı olursa bize iletin.

## Merchant Center'ın aradığı site sayfaları

Google, sitede şu bilgilerin açıkça bulunmasını ister. Sitede bugün olanlar:

| Gereken | Sitede | Durum |
| --- | --- | --- |
| İletişim bilgileri (adres, telefon, e-posta) | Her sayfanın alt bilgisinde (satıcı bilgileri `SATICI_*` ortam değişkenlerinden ya da `lib/seller-config.js`), ayrıca ön bilgilendirme formunda | Var; ayrı bir **İletişim** sayfası yok |
| İade / cayma politikası | `/mesafeli-satis-sozlesmesi` (Madde 5) ve `/on-bilgilendirme` (Madde 5) | Var; ayrı bir **İade ve cayma** sayfası yok |
| Gizlilik politikası | `/kvkk` (KVKK aydınlatma metni) | Var; kişisel veri ve çerez bilgisini kapsadığından emin olun |
| Kargo/teslimat bilgisi | Ürün sayfaları, alt bilgi, mesafeli satış sözleşmesi | Var |
| Güvenli ödeme / ödeme yöntemleri | Ürün sayfası ve ödeme sayfası (havale/EFT) | Var |

Öneri: Onay sürecinde "yanlış beyan / eksik işletme bilgisi" uyarısı almamak için alt bilgideki satıcı unvanı, adresi, telefonu ve e-postasının dolu olduğunu kontrol edin (`SATICI_*` ortam değişkenleri ya da `lib/seller-config.js`). Ayrıca kısa bir **İletişim** sayfası ve sözleşmedeki cayma maddesini özetleyen bir **İade ve değişim** sayfası eklemek Google incelemesini kolaylaştırır (ayrı iş olarak yapılabilir).
