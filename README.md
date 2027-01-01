# pesinkaca.com

Next.js (App Router) + Node.js + PostgreSQL. Bu depo 1. aşamadır: altyapı, güvenlik çekirdeği, ürün eşitleme, vitrin, hesap ve yönetim girişi.

## Durum

| Bölüm | Durum |
|---|---|
| Şifreleme, parola, iki adımlı doğrulama, IP kuralları, sepet ve sipariş kuralları | Yazıldı, birim testleri geçiyor (`npm test`) |
| Veritabanı şeması, oturumlar, giriş/kayıt, yönetici girişi, IP kısıtlaması | Yazıldı; gerçek veritabanıyla henüz çalıştırılmadı |
| Ürün eşitleme (kadmec.com, sualtiscooter.com, magaza.atalarmakina.com) | WordPress eklentisinden taşındı; henüz çalıştırılmadı |
| irhaltarim.com.tr (Suca): fiyat (havale fiyatı ya da gösterilen fiyat - %`IRHAL_INDIRIM`, varsayılan %5), stok, eksik ürünler; fotoğraf yalnız fotoğrafsız ürüne; fotoğraflar sunucuya inerken bize özgü biçimde yeniden düzenlenir (`lib/photo-restyle.js`: 1200×1200, %8 boşluk, açık nötr zemin, hafif gölge, WebP, üst veri yok; filigran yok) | `lib/sync/irhal.js` (sayfa ayrıştırma, tarama, elle eşleme tablosu) ve `lib/sync/suca.js` (eşleme kuralları); her eşitleme saatinde (`SYNC_TIMES`, en sık `IRHAL_INTERVAL_HOURS` saatte bir) çalışır, `SUCA=0` kapatır. sucagarden.com.tr artık okunmaz |
| KBK Makine otomotiv yedek parçaları (PDF fiyat listesinden): `data/kbk-products.json` + `public/kbk/` fotoğrafları, `lib/sync/kbk.js` (× 1,5 × 1,2 KDV, civata hariç, enjektör/külbütör 4'lü, enjektör bakır pul/fiberi 100'lü paket), kendi ana kategorisi Otomotiv Yedek Parça (`otomotiv-yedek-parca`, menüde "Yedek Parça ve Hırdavat" altında; alt kategoriler araca göre: Ford Transit, Ford Connect, Ford Ranger, Ford Focus/Fiesta ve diğer binek, Renault/Dacia). Eski adres `/kategori/yedek-parca/otomotiv` → `/kategori/otomotiv-yedek-parca` (308, `next.config.mjs`) | Yeni liste gelince: `python3 -I scripts/kbk-import.py <liste.pdf> . <klasör>` ve `node scripts/kbk-photos.mjs <klasör>`; satır/fotoğraf eşlemesi gözle kontrol edilir. `KBK=0` kapatır |
| Saçar Makina (www.sacarmakina.com.tr, bayi girişiyle): yalnız ana ürünler (motor, su motoru, jeneratör, alternatör, model uçak, spot ürünler; yedek parçalar ayıklanır), fiyat = bayi net alış (KDV dahil) × 1,22, stok Saçar'dan; Saçar'la eşleşen Atalar ürünlerinde fiyat/stok Saçar'dan; yeni ürünler uygun kategoriye (güç ürünleri; model uçaklar yeni "Model Uçaklar" grubu, "Model Uçak ve İHA" bölümü) | `lib/sync/sacar*.js`; tarama Pzt/Çar/Cum 15:00 (`SACAR_SCHEDULE`), 30 sn aralıklı; `SACAR_EPOSTA` / `SACAR_SIFRE` Easypanel'de tanımlı değilse kapalı, `SACAR=0` kapatır; elle tarama `node scripts/sync.mjs --once --sacar` |
| Teklif kataloğu (Honda, Yamaha, Tohatsu, Parsun, Suzuki dıştan takma motorları; `data/marine-outboards.json`, `lib/sync/teklif.js`): fiyat gösterilmez, ürün sayfasında "Fiyat teklifi al" formu + WhatsApp (`WHATSAPP_NUMARA`, yoksa `SATICI_GSM`) + telefon (`SATICI_TELEFON`); talepler şifreli, `/admin/teklifler` | Fiyat listesi gelince: `node scripts/teklif-fiyat.mjs liste.csv` → `data/marine-outboard-prices.json` (fiyatı olan model fiyatlı ürüne döner; katalogda olmayan kodlar raporlanır). `TEKLIF=0` kapatır |
| Ana sayfa, kategori ve ürün sayfaları | Yazıldı; henüz derlenmedi |
| Sepet ve sipariş (ödeme yalnızca havale / EFT), yönetici sipariş takibi | Yazıldı |
| Yönetim paneli (`/admin`): özet, siparişler (havale onayı, kargo), ürünler (elle fiyat, stok, gizleme; eşitleme bunları ezmez), müşteriler (tam e-posta ile arama), soru/teklif/kupon, eşitleme durumu, e-posta ayar denetimi ve deneme e-postası, güvenlik (IP kuralları, oturumlar, parola değişikliği, denetim kaydı) | Yazıldı (2026-12) |
| Açıklamaların yeniden yazımı | 3. aşama |
| Güvenlik taraması ve açıkların kapatılması | Son aşama |

İlk kurulumda `npm install` ve `npm run build` çıktısındaki hatalar düzeltilmelidir; kod, paketlerin kurulamadığı bir ortamda yazıldı.

## Easypanel kurulumu

1. **PostgreSQL servisi** ekleyin (ör. `pesinkaca-db`), veritabanı ve kullanıcı oluşturun. Servisi dışarıya açmayın; yalnızca iç ağdan erişilsin.
2. Bu depoyu bir Git deposuna koyun ve Easypanel'de **App** servisi olarak ekleyin; derleme yöntemi **Dockerfile**.
3. Bilgisayarınızda `node scripts/gen-keys.mjs` çalıştırıp çıkan iki satırı ortam değişkenlerine ekleyin. `.env.example` dosyasındaki diğer zorunlu değerleri de girin.
4. Alan adını bağlayın, HTTPS'i açın, kapsayıcı portu `3000`.
5. İlk dağıtımdan sonra servis konsolunda yönetici oluşturun: `node scripts/create-admin.mjs <kullanıcı adı>` (parola gizli sorulur). Yöneticileri listelemek: `node scripts/admin-password.mjs liste`; parola yenilemek: `node scripts/admin-password.mjs <kullanıcı adı>`.
6. `https://pesinkaca.com/admin/giris` adresinden girin; giriş kullanıcı adı ve parolayladır. İki adımlı doğrulama varsayılan olarak kapalıdır; açmak için ortama `ADMIN_IKI_ADIM=acik` yazın.

**Kargo:** birim fiyatı `KARGO_ESIK` (varsayılan 1500 TL) altındaki her ürün için sepette `KARGO_UCRETI` (varsayılan 300 TL) eklenir; aynı ürünün adedi ücreti çoğaltmaz. Değerler derleme anında okunur (değiştirince yeniden dağıtın). Kargo firması logoları `public/kargo/` altına `dhl.svg`, `yurtici.svg`, `aras.svg` (ya da .png/.webp; .svg önceliklidir) olarak konur. Logolar elle çizilmez: firmaların resmi kurumsal kimlik / basın sayfalarından alınan dosyalar kullanılır (şeffaf zeminli, 28-40 px yükseklikte görünür). Dosya eklenip site yeniden dağıtılınca logolar ürün, sepet, ödeme ve sipariş sayfalarında kendiliğinden görünür (denetim `lib/carrier-logos.js`); dosya yoksa firma adı rozeti gösterilir. Klasördeki `.gitkeep` yalnızca klasörü depoda tutar, logo sayılmaz.

Paket sürümleri depodaki `package-lock.json` ile sabitlenir; Dockerfile `npm ci` kullanır. Paket eklerken ya da güncellerken `npm install` çalıştırın ve güncellenen `package-lock.json` dosyasını da depoya ekleyin.

**E-posta (destek@pesinkaca.com):** SMTP bilgileri yalnız Easypanel ortam değişkenlerinde tutulur: `SMTP_HOST`, `SMTP_PORT` (465 SSL ya da 587 STARTTLS), `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_FROM_NAME`, `MUSTERI_EPOSTA_GONDEREN`, isteğe bağlı `MUSTERI_EPOSTA_YANIT`, `SIPARIS_BILDIRIM_EPOSTA`. Alan adına posta sağlayıcısının verdiği MX, SPF (`v=spf1 …`), DKIM ve DMARC (`_dmarc`: `v=DMARC1; p=none; rua=mailto:destek@pesinkaca.com` ile başlanabilir) kayıtları eklenir. Değişkenleri girip yeniden dağıttıktan sonra Yönetim > E-posta sayfasından kayıtlar denetlenir ve deneme e-postası gönderilir.

**Arama:** `lib/search.js` (eş anlamlı/yazım tablosu `lib/search-words.js`). Şema `pg_trgm` uzantısını ve `products_search_trgm` indeksini kurmayı dener; veritabanı kullanıcısının yetkisi yoksa şema yine uygulanır, arama indekssiz çalışır (yalnız yazım hatası toleransı kapalı kalır). Yazarken öneri `/api/oneri?q=` (IP başına dakikada 60 istek, 60 sn önbellek).

**Ölçüm (GA4 + Google Ads):** Easypanel ortamına `GA4_ID` (G-…), `GOOGLE_ADS_ID` (AW-…) ve isteğe bağlı `GOOGLE_ADS_PURCHASE_LABEL` (Google Ads > Dönüşümler > satın alma dönüşümünün etiketi) yazıp yeniden başlatın. Boşsa sayfalarda hiçbir Google kodu bulunmaz ve İçerik Güvenlik Politikası değişmez. Doluysa gtag.js yalnız çerez penceresinde onay verilince yüklenir (Consent Mode v2 varsayılanı "denied"): analiz onayı → GA4, pazarlama onayı → Google Ads; CSP'ye yalnız gerekli Google alanları eklenir (`lib/analytics.js`). Olaylar: `view_item` (ürün sayfası), `add_to_cart` (Sepete ekle ve mobil yapışkan düğme), `begin_checkout` (/odeme), `purchase` (yeni siparişin sayfası ilk açıldığında bir kez; `transaction_id` = sipariş no, `value` = sipariş toplamı, TRY). Not: havale siparişi oluşturmak henüz ödenmiş satış değildir; GA4/Ads'teki `purchase` "sipariş oluştu" anlamındadır. Gerçek satış için ileride ödeme onaylanınca sunucudan gönderim (GA4 Measurement Protocol) ya da Google Ads çevrimdışı dönüşüm içe aktarımı (sipariş no ↔ gclid) eklenebilir.

**Elle ürün kararları:** yönetimde girilen fiyat, stok ve gizleme `products.admin_*` sütunlarında tutulur; tetikleyiciler (`products_ov_*`) eşitlemenin yazdığı değeri `source_*` sütunlarına alır ve geçerli değeri elle girilenle değiştirir. Kaynak fiyatı 0 olan ürün, elle fiyat ve "stokta" girilse de satışa açılmaz (`products_ov_9_final`).

## Güvenlik tasarımı

- **Şifreli veri:** e-posta, ad, telefon, sipariş müşteri bilgileri, ödeme bildirimleri ve doğrulama anahtarları AES-256-GCM ile şifrelenir. Anahtarlar yalnızca ortam değişkenlerindedir. Her şifreli değer sütununa bağlıdır; başka sütuna kopyalanırsa çözülmez. Anahtar değişimi: `DATA_KEYS` başına yeni anahtar eklenir, eskisi sonda kalır.
- **Parolalar:** scrypt; geri çözülemez.
- **Oturum:** çerezde rastgele belirteç, veritabanında yalnızca özeti. `HttpOnly`, `Secure`, `SameSite`, `__Host-` öneki. Girişte ve ikinci adımda belirteç yenilenir.
- **İki adımlı doğrulama:** doğrulama uygulaması (TOTP) ve 10 yedek kod. Yöneticide zorunlu ve kapatılamaz, müşteride isteğe bağlı. Aynı kod iki kez kabul edilmez.
- **Yönetici IP kısıtlaması:** `ADMIN_IP_ALLOWLIST` ve/veya panelden girilen liste. Liste dışındaki adreslere yönetim yolları 404 döner. Panel, sizi dışarıda bırakacak kuralı kabul etmez.
- **Kaba kuvvet:** IP başına hız sınırı; 5 hatalı parolada hesap 15 dakika kilitlenir.
- **Enjeksiyon:** tüm sorgular parametreli. Kaynak sitelerden gelen HTML kayıt öncesi temizlenir.
- **Tarayıcı:** istek başına nonce'lu İçerik Güvenlik Politikası, HSTS, çerçevelenme engeli; durum değiştiren isteklerde kaynak (Origin) denetimi.
- **Denetim kaydı:** giriş, hatalı giriş, 2FA, IP kuralı, ürün düzenleme, yönetici parola değişikliği ve deneme e-postası `audit_log` tablosuna yazılır; Yönetim > Güvenlik sayfasında görünür.

Uygulama yalnızca Easypanel'in vekili (Traefik) arkasında çalıştırılmalıdır; istemci adresi vekilin yazdığı `X-Forwarded-For` değerinden okunur. Önünde Cloudflare varsa `TRUSTED_PROXY_HOPS=2` yapın.

Veritabanı diskinin ve yedeklerin de şifreli olması sunucu tarafında ayrıca sağlanmalıdır; uygulama içi şifreleme ürün verisi gibi herkese açık alanları kapsamaz.

## PEKA yapay zekâ asistanı

Sitenin sağ altındaki PEKA, Claude (varsayılan `claude-sonnet-5-6`) ile çalışan alışveriş asistanıdır; müşteriye yapay zekâ olduğunu açıkça söyler. Varsayılan **kapalıdır**: yalnız `PEKA=1` ve `ANTHROPIC_API_KEY` tanımlıysa açılır (kapalıyken KVKK metninde PEKA bölümü de görünmez). Anonim modda çalışır: müşteriden kişisel bilgi yazmaması istenir, yapay zekâya giden metinde kişisel bilgiler otomatik gizlenir, istekte tanımlayıcı bilgi yoktur; böylece kişisel verinin yurt dışına aktarılmaması için önlem alınmıştır. Açmadan önce KVKK danışmanıyla teyit edilmesi önerilir.

| Değişken | Varsayılan | Anlamı |
|---|---|---|
| `PEKA` | (kapalı) | `1` → asistan açık; başka her değer kapalı |
| `PEKA_MODEL` | `claude-sonnet-5-6` | model kimliği |
| `PEKA_GUNLUK_LIMIT_USD` | `5` | günlük harcama tavanı (USD); dolunca API çağrılmaz, WhatsApp/telefon gösterilir |
| `PEKA_SAKLAMA_GUN` | `90` | yazışmaların saklama süresi (gün) |
| `PEKA_FIYAT_GIRDI`, `PEKA_FIYAT_CIKTI`, `PEKA_FIYAT_ONBELLEK_YAZ`, `PEKA_FIYAT_ONBELLEK_OKU` | model tablosu | milyon token başına USD |
| `PEKA_FIYAT_ARAMA` | `0.01` | web araması başına USD |
| `PEKA_API_URL` | Anthropic | yalnız test / ekran görüntüsü için sahte API |

Yazışmalar ve destek talepleri: **Yönetim › PEKA asistan** (`/admin/peka`; KVKK silme talebinde yazışma ayrıntısındaki "Yazışmayı sil"). Satıcıya yeni destek talebinde ve her gün 09:00'da kişisel veri içermeyen özet e-postası gider (`SIPARIS_BILDIRIM_EPOSTA`).

## Tarayıcı izleme

`/admin/tarayicilar`: Googlebot, Bingbot, OAI-SearchBot, ChatGPT-User, GPTBot, PerplexityBot, ClaudeBot, Applebot ve YandexBot'un günlük sayfa isteği sayısı (ürün / kategori / rehber / diğer). `proxy.js` bellekte sayar (`lib/crawlers.js`), `instrumentation.js` dakikada bir toplu yazar (`lib/crawler-store.js`, `crawler_hits`), 90 gün saklanır. IP ve kişisel veri tutulmaz; tarayıcı yalnız user-agent ile tanınır. Sunucu kapanırken en çok son bir dakikanın sayısı kaybolabilir.

## Rehber yazıları

`data/guides/<adres>.json` (biçim: `lib/guides.js`). Yeni rehberde: `answer` soruyu doğrudan cevaplayan 40–60 kelimelik kısa cevaptır ve yalnız yazıda geçen bilgiden çıkarılır; teknik, hukuki ve sayısal iddiaların doğrulanmış gerçek kaynağı (üretici, resmî kurum, akademik yayın) `sources` altında verilir, kaynak uydurulmaz. 1 Ocak 2027'den sonra yayınlanan rehberlerde ikisini de `test/rehber.test.mjs` denetler.

## Komutlar

```
npm test                 # güvenlik çekirdeği birim testleri
npm run migrate          # şemayı uygular
npm run sync             # ürünleri bir kez eşitler
npm run create-admin -- <kullanıcı adı>
```
