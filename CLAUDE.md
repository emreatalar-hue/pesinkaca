# pesinkaca.com – çalışma kuralları

Çalışma dili Türkçedir; commit mesajları ve raporlar Türkçe yazılır.

## Yapı
- Next.js (App Router) + Node.js + PostgreSQL (şifreli). GitHub `emreatalar-hue/pesinkaca` → Easypanel (otomatik dağıtım). Servis bellek limiti 1024 MB.
- `main`'e her gönderim otomatik olarak yayına çıkar.

## Site kuralları (Emre'nin kararları)
- Ödeme yalnızca havale/EFT'dir; kartla ödeme eklenmez.
- Fiyatlar KDV dahil gösterilir. Birim fiyatı 1.500 TL ve üzeri ürünlerde kargo ücretsizdir ("kargo ve KDV dahil"). 1.500 TL altındaki her sepet satırı (her farklı ürün) için 300 TL kargo ücreti eklenir; adet ücreti çoğaltmaz (Emre'nin kararı, 2026-12-12). Eşik/ücret `KARGO_ESIK` / `KARGO_UCRETI`; kuralın merkezi `lib/shipping.js`. Kargo firmaları DHL, Yurtiçi ve Aras; ürün tedarikçisine göre satıcı belirler, müşteriye seçtirilmez. Sitede "200.000 altı" ifadesi kullanılmaz.
- Ana sayfada stokta olmayan, 200.000 üzeri ve yedek parça kategorisindeki ürünler gösterilmez; ana sayfa sırası karışık ve değişkendir. Her kategori tüm ürünlerini gösterir.
- Ürün kaynakları: kadmec.com XML, sualtiscooter.com, magaza.atalarmakina.com (yalnız belirli markalar; Kadıoğlu/Kadmec/Nutmec için yalnız fotoğraf), batiteknoloji.com, sucagarden.com.tr (Suca).
- Suca ürünleri sucagarden.com.tr baz alınır (`lib/sync/suca.js`, Store API liste sayfaları; ürün sayfası taranmaz): fiyat = sucagarden fiyatı - %`SUCA_INDIRIM` (varsayılan 8), stok ve fotoğraflar oradan (fotoğraflar sunucuya bir kez indirilir, hotlink yok; elle girilen fotoğraf korunur). Sitede eşleşmesi olmayan sucagarden ürünleri `suca` kaynağıyla eklenir; açıklama metni 200 karakteri aşan yeni ürünler (kadmec gibi) açıklaması yeniden yazılana kadar gizli bekler. Elle eşlemeler `SUCA_MANUAL_MATCH` tablosundadır. Eşleme belirsizse eşlenmez/eklenmez. Kapatmak için `SUCA=0`. Kadıoğlu kuralları: görseller sunucuya bir kez indirilir (hotlink yok), günde ~3 çekim, ürün sayfası taranmaz.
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
