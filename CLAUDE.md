# pesinkaca.com – çalışma kuralları

Çalışma dili Türkçedir; commit mesajları ve raporlar Türkçe yazılır.

## Yapı
- Next.js (App Router) + Node.js + PostgreSQL (şifreli). GitHub `emreatalar-hue/pesinkaca` → Easypanel (otomatik dağıtım). Servis bellek limiti 1024 MB.
- `main`'e her gönderim otomatik olarak yayına çıkar.

## Site kuralları (Emre'nin kararları)
- Ödeme yalnızca havale/EFT'dir; kartla ödeme eklenmez.
- Fiyatlar KDV dahil gösterilir. Birim fiyatı 1.500 TL ve üzeri ürünlerde kargo ücretsizdir ("kargo ve KDV dahil"). 1.500 TL altındaki her sepet satırı (her farklı ürün) için 300 TL kargo ücreti eklenir; adet ücreti çoğaltmaz (Emre'nin kararı, 2026-12-12). Eşik/ücret `KARGO_ESIK` / `KARGO_UCRETI`; kuralın merkezi `lib/shipping.js`. Kargo firmaları DHL, Yurtiçi ve Aras; ürün tedarikçisine göre satıcı belirler, müşteriye seçtirilmez. Sitede "200.000 altı" ifadesi kullanılmaz.
- Ana sayfada stokta olmayan, 200.000 üzeri ve yedek parça kategorisindeki ürünler gösterilmez; ana sayfa sırası karışık ve değişkendir. Her kategori tüm ürünlerini gösterir.
- Ürün kaynakları: kadmec.com XML, sualtiscooter.com, magaza.atalarmakina.com (yalnız belirli markalar; Kadıoğlu/Kadmec/Nutmec için yalnız fotoğraf), batiteknoloji.com, irhaltarim.com.tr (Suca).
- Suca marka ürünleri irhaltarim.com.tr baz alınır (Emre'nin kararı, 2026-12-12; sucagarden.com.tr artık kullanılmaz). `lib/sync/irhal.js`: ürün listesi sitemap.xml'den (adında "suca" geçen /urun/ adresleri), ürün sayfaları sırayla ~1,2 sn arayla okunur (robots.txt'te yasak yollar istenmez; en sık `IRHAL_INTERVAL_HOURS`=2 saatte bir). Fiyat: sayfada gösterilen fiyattan düşük havale fiyatı varsa o; yoksa (ya da eşitse) gösterilen fiyat - %`IRHAL_INDIRIM` (varsayılan 5). Liste (üstü çizili) fiyat gösterilmez. Stok irhaltarim'den ("Sepete Ekle" var, "Stoklar Tükendi" yok). Fiyat önceliği solardepo → dalle → irhaltarim; mevcut fiyatın %50'sinin altı / %200'ünün üstü yazılmaz; 0 fiyat yazılmaz. Eşlenen ürünlerin fotoğrafları korunur, yalnız hiç fotoğrafı olmayana irhaltarim fotoğrafı yazılır (sunucuya bir kez indirilir, hotlink yok; elle girilen fotoğraf korunur). irhaltarim fotoğrafları birebir kopya kullanılmaz: sunucuya inerken `lib/photo-restyle.js` ile yeniden düzenlenir (1200×1200 kare, %8 boşluk, açık nötr zemin #FAFAF8→#F3F3F0, beyaz zeminde hafif gölge, hafif normalize/keskinlik, WebP 82, üst veri silinir; filigran/logo eklenmez; Emre'nin kararı, 2026-12-12). Durum `image_cache.restyled` (0 asıl, N sürüm N, -N düzenlenemedi → asıl fotoğraf saklı); `RESTYLE_VERSION` artırılırsa eskiler warmImages'ta turda en çok 40 tane kaynaktan yeniden indirilip düzenlenir. Diğer kaynakların fotoğraflarına dokunulmaz. Sitede karşılığı olmayan irhaltarim ürünleri `suca` kaynağıyla `IRHAL-<kimlik>` koduyla eklenir (marka SUCA olmalı); açıklama metni 200 karakteri aşan yeni ürünler açıklaması yeniden yazılana kadar gizli bekler. Önceden sucagarden'dan eklenmiş `suca` satırları karşılığı varsa aynı satırda (adres/slug, açıklama ve fotoğraf korunarak) fiyat/stok irhaltarim'den güncellenir, karşılığı yoksa satıştan kalkar (silinmez). Elle eşlemeler `IRHAL_MANUAL_MATCH` tablosundadır (bizim kod → irhaltarim kimliği). Sahibine sorusu açık olası mükerrerler `IRHAL_NO_ADD` tablosundadır (karar verilene kadar eklenmez). Sayfası geçici olarak okunamayan ürünler son çekimdeki gibi korunur (`stats.irhalMap`). Eşleme belirsizse eşlenmez/eklenmez. irhaltarim okunamazsa son eşleme korunur, yeni ürün eklenmez, Suca ürünü satıştan kalkmaz. Kapatmak için `SUCA=0`. Kadıoğlu kuralları: görseller sunucuya bir kez indirilir (hotlink yok), günde ~3 çekim, ürün sayfası taranmaz.
- KBK Makine (Bornova) otomotiv yedek parçaları (Emre'nin kararı, 2026-12-14): tedarikçinin resimli PDF fiyat listesinden `scripts/kbk-import.py` ile `data/kbk-products.json` (ham satırlar, sabit `KBK-<kod>` ürün kodları) ve `scripts/kbk-photos.mjs` ile `public/kbk/<kod>.webp` (600×600, `lib/photo-restyle.js` görünümü) üretilir; eşitlemede `kbk` kaynağı (`lib/sync/kbk.js`). Kurallar: fiyat = PDF fiyatı × 1,5 × 1,2 (KDV); adında civata/cıvata geçenler eklenmez (istisna KOD.1020, keçedir); fiyatı 0 / yazmayan satırlar eklenmez ("SİPARİŞ AL" damgalı ama fiyatlı satırlar eklenir); enjektör ve külbütör ürünleri 4'lü paket (fiyat × 4, ad sonu " (4'lü Paket)"; "(DÖRT ADET)" yazanlar yeniden çarpılmaz), "Enjektör Bakır Pul" ve "Enjektör Fiberi" 100'lü paket (fiyat × 100, " (100'lü Paket)"); ad "KBK " ile başlar ve OEM kodunu içerir (arama ad + koddan yapılır). Kategori Yedek Parça → `otomotiv` (Otomotiv yedek parça); her zaman stokta, JSON'dan çıkan satıştan kalkar. Açıklamaları yeniden yazılmaz ve bekletilmez. Ayrı kargo kuralı için KBK ürünleri `source='kbk'` ve `subgroup='otomotiv'` ile ayırt edilir. Kapatmak için `KBK=0`.
- Tomking deniz motorlarının açıklamasında "Liman kaydı yapılmaz" notu bulunur.
- Yönetici panelinde 2FA zorunlu ve IP kısıtlaması desteklenir; güvenlik zayıflatılmaz.
- Dağıtımdan önce hatalar denetlenir; uygulama 1024 MB belleği aşmamalıdır.

<!-- EKIP-MODU:BASLANGIC -->
## Ekip modu (Emre'nin kalıcı kuralı)

Bu depodaki her iş aşağıdaki zincirle yapılır. Ana oturum **şef ajandır**; alt ajanlar `.claude/agents/` altındadır.

1. **Şef:** İşin boyutunu belirler. Küçük iş (tek metin, tek düzeltme) → PM atlanır. Büyük iş (birden çok sayfa, yeni bölüm, yeniden tasarım, veri/entegrasyon) → tam zincir. Geri alınması zor kararlar Emre'ye sorulur.
2. **PM (`pm`):** Görevleri, sorumlu uzmanı, ölçülebilir kabul kriterlerini ve paralel çalışabilecek işleri çıkarır.
3. **Uzmanlar:** `gelistirici` (kod, veri, yönlendirme), `icerik-seo` (metin, SEO, çeviri), `tasarim` (düzen, görsel, mobil). Birbirinden bağımsız görevler paralel yürütülür. Uzmanlar yayınlamaz.
4. **Kontrol (`kontrol`), zorunlu:** İşi yapan ajandan ayrı, onun çalışmasını görmemiş taze bir ajan; yalnız talep, kabul kriterleri ve değişiklik verilir. **ONAY** ya da **RET + gerekçe** döner. RET → uzmana geri, düzelt, yeni bir kontrol ajanıyla tekrar. En çok 3 tur; geçmezse Emre'ye bildirilir.
5. **Yayın:** Yalnız ONAY alan değişiklik `main`'e gönderilir (her push otomatik yayına çıkar). Gönderimden önce depo kontrolü: `npm install && npm test && npm run build`.
6. **Kapanış:** Emre'ye kısa özet: ne değişti, kontrol sonucu, yayında mı.

Her ajan sıfırdan başlar: ona bu dosyadaki site kurallarını ve görevi eksiksiz ama öz ver. Kontrol aşaması hiçbir zaman atlanmaz.
<!-- EKIP-MODU:BITIS -->
- Otomotiv yedek parçaları (source='kbk', lib/shipping.js AUTO_SOURCES) tek gönderi sayılır: bu satırların toplamı 1.500 TL altıysa sepete bir kez `KARGO_UCRETI_OTOMOTIV` (varsayılan `KARGO_UCRETI`) eklenir, 1.500 TL ve üzeriyse ücretsizdir. Diğer ürünlerde satır başı kural aynen geçerlidir.
