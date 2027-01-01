-- pesinkaca.com veritabanı şeması (PostgreSQL 14+). scripts/migrate.mjs her açılışta çalıştırır; tekrar çalıştırmak güvenlidir.
-- "_enc" ile biten sütunlar uygulama tarafında AES-256-GCM ile şifrelenir; veritabanında açık hâlleri yoktur.

CREATE TABLE IF NOT EXISTS users (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email_enc      text NOT NULL,
  email_bidx     text NOT NULL UNIQUE,          -- e-postayı açmadan aramak için anahtarlı özet
  name_enc       text,
  phone_enc      text,
  password_hash  text NOT NULL,                 -- scrypt
  totp_enabled   boolean NOT NULL DEFAULT false,
  totp_secret_enc text,
  totp_pending_enc text,
  totp_last_step bigint NOT NULL DEFAULT 0,     -- aynı kodun ikinci kez kullanılmasını önler
  failed_logins  integer NOT NULL DEFAULT 0,
  locked_until   timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS admins (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username       text NOT NULL UNIQUE,
  password_hash  text NOT NULL,
  totp_enabled   boolean NOT NULL DEFAULT false,
  totp_secret_enc text,
  totp_pending_enc text,
  totp_last_step bigint NOT NULL DEFAULT 0,
  failed_logins  integer NOT NULL DEFAULT 0,
  locked_until   timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS backup_codes (
  id         bigserial PRIMARY KEY,
  kind       text NOT NULL CHECK (kind IN ('customer', 'admin')),
  subject_id uuid NOT NULL,
  code_hash  text NOT NULL,
  used_at    timestamptz
);
CREATE INDEX IF NOT EXISTS backup_codes_subject ON backup_codes (kind, subject_id);

CREATE TABLE IF NOT EXISTS sessions (
  id          bigserial PRIMARY KEY,
  token_hash  text NOT NULL UNIQUE,             -- çerezdeki belirtecin SHA-256 özeti; belirtecin kendisi saklanmaz
  kind        text NOT NULL CHECK (kind IN ('customer', 'admin')),
  subject_id  uuid NOT NULL,
  mfa_passed  boolean NOT NULL DEFAULT false,   -- false: parola doğru, ikinci adım bekleniyor
  ip          text,
  user_agent  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  last_seen   timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_subject ON sessions (kind, subject_id);

CREATE TABLE IF NOT EXISTS admin_ip_allowlist (
  id         bigserial PRIMARY KEY,
  rule       text NOT NULL UNIQUE,              -- tek IP ya da CIDR
  note       text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rate_limits (
  key          text NOT NULL,
  window_start timestamptz NOT NULL,
  count        integer NOT NULL DEFAULT 1,
  PRIMARY KEY (key, window_start)
);

CREATE TABLE IF NOT EXISTS audit_log (
  id         bigserial PRIMARY KEY,
  at         timestamptz NOT NULL DEFAULT now(),
  actor_kind text,
  actor_id   uuid,
  action     text NOT NULL,
  ip         text,
  meta       jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS audit_log_at ON audit_log (at DESC);

CREATE TABLE IF NOT EXISTS categories (
  slug             text PRIMARY KEY,
  name             text NOT NULL,
  description_html text NOT NULL DEFAULT '',
  position         integer NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS products (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku              text NOT NULL UNIQUE,
  slug             text NOT NULL UNIQUE,
  source           text NOT NULL,               -- kadmec | su | at
  name             text NOT NULL,
  brand            text,
  group_slug       text NOT NULL REFERENCES categories (slug),
  subcategories    jsonb NOT NULL DEFAULT '[]',
  description_html text NOT NULL DEFAULT '',
  short_html       text NOT NULL DEFAULT '',
  source_desc_html text NOT NULL DEFAULT '',    -- kaynak metin; özgün açıklama bundan yeniden yazılır
  rewritten        boolean NOT NULL DEFAULT false,
  attrs            jsonb NOT NULL DEFAULT '{}',
  images           jsonb NOT NULL DEFAULT '[]',
  thumb            text,
  photo_source     text,                        -- 'at': fotoğraflar magaza.atalarmakina.com'dan
  price            numeric(12,2) NOT NULL,      -- sitede gösterilen fiyat (KDV dahil; kargo kuralı lib/shipping.js)
  list_price       numeric(12,2),
  price_label      text NOT NULL DEFAULT '',    -- ör. "havale fiyatı"
  in_stock         boolean NOT NULL DEFAULT true,
  content_hash     text NOT NULL DEFAULT '',
  source_url       text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  synced_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS products_group ON products (group_slug);
CREATE INDEX IF NOT EXISTS products_home ON products (in_stock, price);

CREATE TABLE IF NOT EXISTS orders (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_no        text NOT NULL UNIQUE,
  user_id         uuid REFERENCES users (id),
  status          text NOT NULL DEFAULT 'bekliyor',
  payment_method  text NOT NULL,                -- havale | paytr | iyzico | paynkolay
  payment_status  text NOT NULL DEFAULT 'bekliyor',
  total           numeric(12,2) NOT NULL,
  customer_enc    text NOT NULL,                -- ad, e-posta, telefon, adres (şifreli JSON)
  provider_ref    text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  paid_at         timestamptz
);

CREATE TABLE IF NOT EXISTS order_items (
  id         bigserial PRIMARY KEY,
  order_id   uuid NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  product_id uuid REFERENCES products (id),
  sku        text NOT NULL,
  name       text NOT NULL,
  unit_price numeric(12,2) NOT NULL,
  quantity   integer NOT NULL CHECK (quantity > 0)
);

CREATE TABLE IF NOT EXISTS payment_events (
  id          bigserial PRIMARY KEY,
  order_id    uuid REFERENCES orders (id),
  provider    text NOT NULL,
  status      text NOT NULL,
  amount      numeric(12,2),
  payload_enc text,                             -- sağlayıcıdan gelen bildirim (şifreli)
  at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sync_runs (
  id          bigserial PRIMARY KEY,
  started_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  ok          boolean,
  stats       jsonb NOT NULL DEFAULT '{}',
  log         text NOT NULL DEFAULT ''
);

-- Özgün açıklamalar: elle yazılmış metnin özeti ve yeniden yazım hata sayacı.
ALTER TABLE products ADD COLUMN IF NOT EXISTS rewrite_hash text;
ALTER TABLE products ADD COLUMN IF NOT EXISTS rewrite_fail integer NOT NULL DEFAULT 0;
-- Yeniden deneme ve zenginleştirme (Emre'nin onayı, 2026-12-30; lib/rewrite.js): son red nedeni (sonraki denemede modele söylenir),
-- son başarısız deneme zamanı ve 3'lük deneme turu sayısı (REWRITE_RETRY_DAYS gün sonra, en çok REWRITE_RETRY_MAX kez yeniden denenir);
-- kısa metnin zenginleştirme sırasına alındığı (bir kez) ve zenginleştirildiği/bırakıldığı zaman.
ALTER TABLE products ADD COLUMN IF NOT EXISTS rewrite_error text;
ALTER TABLE products ADD COLUMN IF NOT EXISTS rewrite_failed_at timestamptz;
ALTER TABLE products ADD COLUMN IF NOT EXISTS rewrite_retries integer NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN IF NOT EXISTS enrich_queued_at timestamptz;
ALTER TABLE products ADD COLUMN IF NOT EXISTS enriched_at timestamptz;

-- Havale ile sipariş: sipariş sayfasına erişim anahtarı (özeti), kargo takip ve yönetici notu.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS access_hash text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX IF NOT EXISTS orders_user ON orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS orders_created ON orders (created_at DESC);

-- Yönetici panelinden istenen elle eşitleme: web süreci yalnızca istek yazar, eşitlemeyi işçi süreci yapar.
CREATE TABLE IF NOT EXISTS sync_requests (
  id           bigserial PRIMARY KEY,
  requested_at timestamptz NOT NULL DEFAULT now(),
  taken_at     timestamptz
);
-- Sipariş bildirimi (e-posta) ve Bizimhesap aktarımı
ALTER TABLE orders ADD COLUMN IF NOT EXISTS notified_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS notify_tries integer NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS bh_guid text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS bh_url text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS bh_error text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS bh_tries integer NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS notify_retry_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS bh_retry_at timestamptz;
-- Açıklaması yeniden yazılana kadar sitede gösterilmeyen ürünler (yeni kadmec ürünleri)
ALTER TABLE products ADD COLUMN IF NOT EXISTS pending boolean NOT NULL DEFAULT false;
-- Alt kategori (ürün başlığından, her eşitlemede yeniden hesaplanır)
ALTER TABLE products ADD COLUMN IF NOT EXISTS subgroup text NOT NULL DEFAULT 'diger';
CREATE INDEX IF NOT EXISTS products_group_sub ON products (group_slug, subgroup);

-- Ürün soru-cevap: soru yönetici cevaplayıp yayınlayana kadar sitede görünmez.
-- Soranın e-postası yalnızca cevap bildirimi için şifreli tutulur; bildirim gönderilince ya da soru gizlenince silinir.
CREATE TABLE IF NOT EXISTS product_questions (
  id               bigserial PRIMARY KEY,
  product_id       uuid NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  display_name     text NOT NULL DEFAULT '',
  email_enc        text,
  question         text NOT NULL,
  answer           text,
  status           text NOT NULL DEFAULT 'bekliyor' CHECK (status IN ('bekliyor', 'yayinda', 'gizli')),
  created_at       timestamptz NOT NULL DEFAULT now(),
  answered_at      timestamptz,
  admin_notified_at timestamptz,                -- yeni soru bildirimi (destek adresine)
  admin_tries      integer NOT NULL DEFAULT 0,
  admin_retry_at   timestamptz,
  asker_notified_at timestamptz,                -- cevap bildirimi (soran kişiye)
  asker_tries      integer NOT NULL DEFAULT 0,
  asker_retry_at   timestamptz
);
CREATE INDEX IF NOT EXISTS product_questions_public ON product_questions (product_id, created_at DESC) WHERE status = 'yayinda';
CREATE INDEX IF NOT EXISTS product_questions_status ON product_questions (status, created_at);

-- Stok / fiyat bildirimi. E-posta şifreli; aynı e-postanın aynı ürün için ikinci kaydını önlemek üzere anahtarlı özeti tutulur.
-- İptal belirtecinin yalnızca özeti saklanır.
CREATE TABLE IF NOT EXISTS product_alerts (
  id          bigserial PRIMARY KEY,
  product_id  uuid NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('stok', 'fiyat')),
  email_enc   text,
  email_bidx  text NOT NULL,
  price_at    numeric(12,2) NOT NULL,           -- kayıt anındaki fiyat
  token_hash  text NOT NULL UNIQUE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  notified_at timestamptz,
  tries       integer NOT NULL DEFAULT 0,
  retry_at    timestamptz,
  UNIQUE (product_id, kind, email_bidx)
);
CREATE INDEX IF NOT EXISTS product_alerts_open ON product_alerts (product_id) WHERE notified_at IS NULL;
CREATE INDEX IF NOT EXISTS product_alerts_created ON product_alerts (created_at);

-- Kurumsal / toplu alım teklif talepleri (iletişim bilgileri şifreli JSON).
CREATE TABLE IF NOT EXISTS quote_requests (
  id            bigserial PRIMARY KEY,
  product_id    uuid REFERENCES products (id) ON DELETE SET NULL,
  product_name  text,
  quantity      integer NOT NULL CHECK (quantity > 0),
  data_enc      text NOT NULL,
  status        text NOT NULL DEFAULT 'yeni' CHECK (status IN ('yeni', 'islendi')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  handled_at    timestamptz,
  notified_at   timestamptz,
  notify_tries  integer NOT NULL DEFAULT 0,
  notify_retry_at timestamptz
);
CREATE INDEX IF NOT EXISTS quote_requests_created ON quote_requests (created_at DESC);
-- Ürün fiyat teklifi (2026-12-23): kind 'urun' = fiyatı gösterilmeyen ürünün "Fiyat teklifi al" formu (lib/quote-only.js), 'kurumsal' =
-- /teklif toplu alım formu. Kişisel veriler data_enc'de şifreli (ad, telefon, e-posta, mesaj). Durumlar: yeni → arandi → kapandi
-- (eski 'islendi' kayıtları 'kapandi' sayılır). Satıcı bildirim e-postasında kişisel veri yoktur (lib/engage-mail.js productQuoteMail).
ALTER TABLE quote_requests ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'kurumsal';
ALTER TABLE quote_requests ADD COLUMN IF NOT EXISTS product_sku text;
ALTER TABLE quote_requests ADD COLUMN IF NOT EXISTS status_at timestamptz;
-- Ürün fiyat teklifi formunda KVKK aydınlatma metni onay kutusu (Emre'nin kararı, 2026-12-23; yalnız bu form): onay zamanı.
ALTER TABLE quote_requests ADD COLUMN IF NOT EXISTS consent_at timestamptz;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'quote_requests_status_check2') THEN
    ALTER TABLE quote_requests DROP CONSTRAINT IF EXISTS quote_requests_status_check;
    ALTER TABLE quote_requests ADD CONSTRAINT quote_requests_status_check2 CHECK (status IN ('yeni', 'arandi', 'kapandi', 'islendi'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'quote_requests_kind_check') THEN
    ALTER TABLE quote_requests ADD CONSTRAINT quote_requests_kind_check CHECK (kind IN ('kurumsal', 'urun'));
  END IF;
END $$;
UPDATE quote_requests SET status = 'kapandi', status_at = coalesce(status_at, handled_at) WHERE status = 'islendi';
CREATE INDEX IF NOT EXISTS quote_requests_status ON quote_requests (status, created_at DESC);

-- Kupon / kampanya. Kod büyük harf (A-Z, 0-9, "-"). used_count sipariş işlemi içinde koşullu artırılır.
CREATE TABLE IF NOT EXISTS coupons (
  id          bigserial PRIMARY KEY,
  code        text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9-]{3,30}$'),
  kind        text NOT NULL CHECK (kind IN ('yuzde', 'tutar')),
  value       numeric(12,2) NOT NULL CHECK (value > 0),
  min_total   numeric(12,2) NOT NULL DEFAULT 0 CHECK (min_total >= 0),
  starts_at   timestamptz,
  ends_at     timestamptz,
  max_uses    integer CHECK (max_uses IS NULL OR max_uses > 0),
  used_count  integer NOT NULL DEFAULT 0,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (kind <> 'yuzde' OR value <= 50)
);
-- Siparişte kupon: total = subtotal − discount. Eski siparişlerde ara toplam toplamla aynıdır.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS coupon_code text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount numeric(12,2) NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS subtotal numeric(12,2);
UPDATE orders SET subtotal = total WHERE subtotal IS NULL;
-- Kargo ücreti (2026-12): birim fiyatı KARGO_ESIK (1.500 TL) altındaki her sepet satırı için KARGO_UCRETI (300 TL).
-- total = subtotal − discount + shipping. Kargo indirimden etkilenmez; kuponun en az tutarı ürün ara toplamına bakar.
-- Eski siparişlerde shipping = 0 (o dönemde kargo fiyatlara dahildi), toplamları değişmez.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipping numeric(12,2) NOT NULL DEFAULT 0;
-- Kategori yazılarındaki eski "kargo dahil" cümlesi yeni kargo kuralıyla değiştirilir (yalnız eski cümle varsa; tekrar çalışınca değişmez).
UPDATE categories SET description_html = replace(description_html, 'Sayfadaki tüm fiyatlara kargo ve KDV dahildir; gördüğünüz tutar ödeyeceğiniz tutardır.', 'Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir.')
 WHERE description_html LIKE '%tüm fiyatlara kargo ve KDV dahildir%';
-- Kaynak sitelerden (kadmec.com) indirilip bizde saklanan ürün fotoğrafları. Site bunları /img/<id> adresinden sunar.
CREATE TABLE IF NOT EXISTS image_cache (
  id            text PRIMARY KEY,
  url           text NOT NULL,
  content_type  text,
  bytes         bytea,
  size          integer,
  fail          integer NOT NULL DEFAULT 0,
  last_error    text,
  fetched_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE image_cache ADD COLUMN IF NOT EXISTS etag text;
ALTER TABLE image_cache ADD COLUMN IF NOT EXISTS last_modified text;
ALTER TABLE image_cache ADD COLUMN IF NOT EXISTS checked_at timestamptz;
-- true: fotoğraf IMAGE_DIR klasöründe dosya olarak duruyor (bytes boş).
ALTER TABLE image_cache ADD COLUMN IF NOT EXISTS in_file boolean NOT NULL DEFAULT false;
-- Saklanan fotoğrafın boyutu (dosya başlığından, lib/image-size.js); teklif fotoğrafı kalite kuralı kullanır. Boşsa ilk gerektiğinde okunur.
ALTER TABLE image_cache ADD COLUMN IF NOT EXISTS width integer;
ALTER TABLE image_cache ADD COLUMN IF NOT EXISTS height integer;
DROP INDEX IF EXISTS image_cache_pending_idx;
CREATE INDEX IF NOT EXISTS image_cache_new_idx ON image_cache (created_at) WHERE fetched_at IS NULL AND fail < 3;
-- irhaltarim.com.tr fotoğraflarının düzenleme durumu (lib/photo-restyle.js): 0 = asıl fotoğraf, N = N. sürümle düzenlendi,
-- -N = N. sürümde düzenlenemedi (asıl fotoğraf saklı). Diğer kaynaklarda hep 0.
ALTER TABLE image_cache ADD COLUMN IF NOT EXISTS restyled smallint NOT NULL DEFAULT 0;

-- Giriş kilidi: hatalı denemeler hesap + istemci adresi (IPv4 adresi / IPv6 /64) başına, müşteride ayrıca hesap genelinde sayılır (lib/login-lock.js).
-- Başka adresten yapılan denemeler hesabın sahibini kilitlemez. users/admins.failed_logins ve locked_until artık kullanılmaz.
CREATE TABLE IF NOT EXISTS login_locks (
  key          text PRIMARY KEY,
  fails        integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  window_start timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE login_locks ADD COLUMN IF NOT EXISTS window_start timestamptz NOT NULL DEFAULT now();

-- Müşteriye giden sipariş e-postaları (2026-12): sipariş onayı, ödeme hatırlatma ve durum e-postaları.
-- Her sipariş ve tür için tek satır (UNIQUE): aynı e-posta iki kez gönderilmez. İşçi (scripts/sync.mjs, dakikada bir)
-- 'bekliyor' satırlarını gönderir; hata olursa tries artar, retry_at katlanarak ertelenir, sınırda 'hata' olur.
CREATE TABLE IF NOT EXISTS order_mails (
  id          bigserial PRIMARY KEY,
  order_id    uuid NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('onay', 'hatirlatma', 'odeme-alindi', 'kargoda', 'teslim-edildi', 'iptal')),
  status      text NOT NULL DEFAULT 'bekliyor' CHECK (status IN ('bekliyor', 'gonderildi', 'hata', 'atlandi')),
  tries       integer NOT NULL DEFAULT 0,
  retry_at    timestamptz,
  last_error  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  sent_at     timestamptz,
  UNIQUE (order_id, kind)
);
CREATE INDEX IF NOT EXISTS order_mails_due ON order_mails (created_at) WHERE status = 'bekliyor';
-- Sipariş sayfası erişim anahtarı (e-postadaki bağlantı için, şifreli; veritabanında ayrıca yalnız özeti access_hash'te).
ALTER TABLE orders ADD COLUMN IF NOT EXISTS access_key_enc text;
-- Kargo firması (lib/shipping.js CARRIERS: dhl | yurtici | aras); takip numarası tracking sütunundadır.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS carrier text;
-- Sipariş durumları (Emre'nin kararı, 2026-12-28; tek kaynak lib/order-status.js, test/siparis-durum.test.mjs bu listeyi
-- order-status.js ile karşılaştırır). Eski kayıtlar denetlenmez (NOT VALID); 'bekliyor' eski varsayılandır.
-- order_mails: 'iade' (İade Edildi e-postası) türü. tracking_url: lojistik firmasının takip bağlantısı (yalnız https, ≤300).
ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_url text;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_status_check') THEN
    ALTER TABLE orders ADD CONSTRAINT orders_status_check CHECK (status IN ('bekliyor',
      'odeme-bekleniyor', 'onay-bekliyor', 'telefon-onayi', 'onaylandi', 'uretimde', 'montajda', 'tedarikte', 'beklemede', 'odeme-alindi',
      'magazada-hazir', 'kargoda', 'dagitimda', 'sevk-edildi', 'teslim-edildi', 'magazadan-teslim', 'iptal', 'iade-edildi')) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'order_mails_kind_check2') THEN
    ALTER TABLE order_mails DROP CONSTRAINT IF EXISTS order_mails_kind_check;
    ALTER TABLE order_mails ADD CONSTRAINT order_mails_kind_check2 CHECK (kind IN ('onay', 'hatirlatma', 'odeme-alindi', 'kargoda', 'teslim-edildi', 'iptal', 'iade'));
  END IF;
END $$;
-- Operatör notları: yalnız yönetici görür; metin şifreli (bağlam order_notes:<order_id>); eklenir, silinmez. Müşteriye,
-- e-postalara, satıcı bildirimine ve Bizimhesap'a girmez; audit kaydında metin yoktur.
CREATE TABLE IF NOT EXISTS order_notes (
  id          bigserial PRIMARY KEY,
  order_id    uuid NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  admin_id    uuid,
  body_enc    text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS order_notes_order ON order_notes (order_id, id);
-- Müşterinin ödeme adımında onayladığı, siparişe özel doldurulmuş ön bilgilendirme formu ve mesafeli satış sözleşmesi
-- (lib/legal-docs.js), metinlerin özeti ve onay zamanı. Bir kez yazılır; aşağıdaki tetikleyici sonradan değiştirilmesini engeller.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS pre_info_html text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS contract_html text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS legal_hash text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS consent_at timestamptz;
CREATE OR REPLACE FUNCTION orders_legal_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.pre_info_html IS NOT NULL AND NEW.pre_info_html IS DISTINCT FROM OLD.pre_info_html)
     OR (OLD.contract_html IS NOT NULL AND NEW.contract_html IS DISTINCT FROM OLD.contract_html)
     OR (OLD.legal_hash IS NOT NULL AND NEW.legal_hash IS DISTINCT FROM OLD.legal_hash)
     OR (OLD.consent_at IS NOT NULL AND NEW.consent_at IS DISTINCT FROM OLD.consent_at) THEN
    RAISE EXCEPTION 'Onaylanmış sözleşme metni değiştirilemez (sipariş %).', OLD.order_no;
  END IF;
  RETURN NEW;
END $$;
DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'orders_legal_immutable' AND tgrelid = 'orders'::regclass) THEN
    CREATE TRIGGER orders_legal_immutable BEFORE UPDATE OF pre_info_html, contract_html, legal_hash, consent_at ON orders
      FOR EACH ROW EXECUTE FUNCTION orders_legal_immutable();
  END IF;
END $do$;
-- Havale dekontu (2026-12): müşteri sipariş sayfasından yükler (JPEG/PNG/WebP/PDF, en çok 5 MB, sipariş başına en çok 5).
-- Dosya uygulamada AES-256-GCM ile şifrelenir (data_enc = iv + etiket + şifreli veri; anahtar kimliği key_id; bağlam sipariş + dekont kimliği).
-- digest: dosya özetinin anahtarlı özeti (aynı dosyanın aynı siparişe ikinci kez yüklenmesini önler). Yalnız yönetici panelinden açılır.
CREATE TABLE IF NOT EXISTS order_receipts (
  id            uuid PRIMARY KEY,
  order_id      uuid NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  content_type  text NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size          integer NOT NULL CHECK (size > 0 AND size <= 5242880),
  key_id        text NOT NULL,
  data_enc      bytea NOT NULL,
  digest        text NOT NULL,
  ip            text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  notified_at   timestamptz,
  UNIQUE (order_id, digest)
);
CREATE INDEX IF NOT EXISTS order_receipts_order ON order_receipts (order_id, created_at);
-- Ürünün içeriği gerçekten değiştiğinde güncellenen zaman (site haritası lastmod). Eşitleme yalnız içerik (content_hash),
-- fiyat, stok ya da fotoğraf değişince, açıklama yeniden yazımı da açıklama değişince yazar. İlk kurulumda bir kez synced_at'ten
-- doldurulur (sütun boşken); sonraki çalıştırmalarda UPDATE hiçbir satıra dokunmaz.
ALTER TABLE products ADD COLUMN IF NOT EXISTS updated_at timestamptz;
UPDATE products SET updated_at = synced_at WHERE updated_at IS NULL;
ALTER TABLE products ALTER COLUMN updated_at SET DEFAULT now();
ALTER TABLE products ALTER COLUMN updated_at SET NOT NULL;
-- Yönetici panelinden ürün düzenleme (2026-12): elle fiyat, stok zorlaması ve sitede gizleme. Eşitleme bunları ezmez:
-- kaynaktan gelen değer source_price / source_in_stock / hold_pending sütunlarına yazılır, sitede kullanılan price / in_stock /
-- pending ise yönetici değeri varsa ondan hesaplanır. Tetikleyiciler sütuna özeldir (UPDATE OF): bir sorgu price'ı yazıyorsa
-- yazılan değer her zaman kaynak değeridir (yönetici sorguları yalnız admin_* sütunlarını yazar). Adlar alfabetik sırayla çalışır:
-- önce yönetici değeri, sonra fiyat, stok, gizlilik. Yönetici değeri kaldırılınca son kaynak değerine dönülür.
ALTER TABLE products ADD COLUMN IF NOT EXISTS admin_price numeric(12,2) CHECK (admin_price IS NULL OR admin_price > 0);
ALTER TABLE products ADD COLUMN IF NOT EXISTS admin_stock boolean;               -- NULL: kaynağa göre
ALTER TABLE products ADD COLUMN IF NOT EXISTS admin_hidden boolean NOT NULL DEFAULT false;
ALTER TABLE products ADD COLUMN IF NOT EXISTS admin_changed_at timestamptz;
ALTER TABLE products ADD COLUMN IF NOT EXISTS source_price numeric(12,2);
ALTER TABLE products ADD COLUMN IF NOT EXISTS source_in_stock boolean;
ALTER TABLE products ADD COLUMN IF NOT EXISTS hold_pending boolean;
-- Teklif ürünü (2026-12-23, lib/quote-only.js; lib/sync/teklif.js): fiyatı gösterilmez (price = 0), "fiyat teklifi al" ile satılır; satışta
-- sayılır (in_stock), sepete eklenemez, feed / ana sayfa / vitrin dışıdır. Elle fiyat (admin_price) girilemez. Fiyat listesi gelince false olur.
ALTER TABLE products ADD COLUMN IF NOT EXISTS quote_only boolean NOT NULL DEFAULT false;
-- Kaynağa özel ek bilgi (teklif kataloğu: representativeImage, seoTitle, images = tüm fotoğraf listesi; lib/sync/run.js releaseTeklifPhotos).
ALTER TABLE products ADD COLUMN IF NOT EXISTS meta jsonb NOT NULL DEFAULT '{}';
-- Sipariş satırında müşteriye gösterilen kod (sipariş anındaki; teklif kataloğu "Yamaha F20GMHS", lib/quote-only.js shownCode). Boşsa sku.
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS shown_code text;
-- İlk kurulumda bir kez doldurulur (boşken); tetikleyici sütunlarına dokunmadığı için tetikleyici çalışmaz.
UPDATE products SET source_price = price WHERE source_price IS NULL;
UPDATE products SET source_in_stock = in_stock WHERE source_in_stock IS NULL;
UPDATE products SET hold_pending = pending WHERE hold_pending IS NULL;
CREATE INDEX IF NOT EXISTS products_admin_changed ON products (admin_changed_at) WHERE admin_price IS NOT NULL OR admin_stock IS NOT NULL OR admin_hidden;

CREATE OR REPLACE FUNCTION products_ov_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.source_price := NEW.price;
  NEW.source_in_stock := NEW.in_stock;
  NEW.hold_pending := NEW.pending;
  NEW.admin_price := NULL;
  NEW.admin_stock := NULL;
  NEW.admin_hidden := false;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION products_ov_admin() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.quote_only THEN NEW.admin_price := NULL; END IF;  -- teklif ürününe elle fiyat yazılmaz (fiyat yalnız fiyat listesinden)
  NEW.price := COALESCE(NEW.admin_price, NEW.source_price, NEW.price);
  NEW.in_stock := COALESCE(NEW.admin_stock, NEW.source_in_stock, NEW.in_stock) AND (NEW.price > 0 OR NEW.quote_only);  -- elle karar varsa ov_9 yeniden hesaplar
  NEW.pending := NEW.admin_hidden OR COALESCE(NEW.hold_pending, NEW.pending);
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION products_ov_price() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.source_price := NEW.price;
  IF NEW.admin_price IS NOT NULL THEN NEW.price := NEW.admin_price; END IF;
  RETURN NEW;  -- in_stock'a dokunmaz: aynı komut stoğu da yazıyorsa ov_3 kaynak değerini görmeli
END $$;
CREATE OR REPLACE FUNCTION products_ov_stock() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.source_in_stock := NEW.in_stock;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION products_ov_pending() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.hold_pending := NEW.pending;
  IF NEW.admin_hidden THEN NEW.pending := true; END IF;
  RETURN NEW;
END $$;
-- Son adım (her güncellemede, ad sırasıyla en sonda): elle fiyat ya da stok kararı olan üründe stok yeniden hesaplanır.
-- Kaynak fiyatı ya da geçerli fiyatı 0 olan ürün, elle "stokta" yapılsa ve elle fiyat girilse de satışa açılmaz (lib/price-guard.js).
-- Kaynak sütunlarına dokunmaz. Elle karar yoksa eşitlemenin yazdığı değer olduğu gibi kalır.
CREATE OR REPLACE FUNCTION products_ov_final() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.admin_stock IS NOT NULL OR NEW.admin_price IS NOT NULL THEN
    NEW.in_stock := COALESCE(NEW.admin_stock, NEW.source_in_stock, NEW.in_stock)
      AND ((NEW.price > 0 AND COALESCE(NEW.source_price, NEW.price) > 0) OR NEW.quote_only);
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER products_ov_0_insert BEFORE INSERT ON products FOR EACH ROW EXECUTE FUNCTION products_ov_insert();
CREATE OR REPLACE TRIGGER products_ov_1_admin BEFORE UPDATE OF admin_price, admin_stock, admin_hidden ON products FOR EACH ROW EXECUTE FUNCTION products_ov_admin();
CREATE OR REPLACE TRIGGER products_ov_2_price BEFORE UPDATE OF price ON products FOR EACH ROW EXECUTE FUNCTION products_ov_price();
CREATE OR REPLACE TRIGGER products_ov_3_stock BEFORE UPDATE OF in_stock ON products FOR EACH ROW EXECUTE FUNCTION products_ov_stock();
CREATE OR REPLACE TRIGGER products_ov_4_pending BEFORE UPDATE OF pending ON products FOR EACH ROW EXECUTE FUNCTION products_ov_pending();
CREATE OR REPLACE TRIGGER products_ov_9_final BEFORE UPDATE ON products FOR EACH ROW EXECUTE FUNCTION products_ov_final();

-- Müşteri "Şifremi unuttum" belirteçleri (2026-12, lib/password-reset.js). Belirtecin kendisi saklanmaz; yalnız SHA-256 özeti.
-- 30 dakika geçerli, tek kullanımlık (used_at); yeni istek ve başarılı yenileme kullanıcının diğer satırlarını siler.
-- Not: login_locks artık yöneticide de hesap genelinde sayar (15 dakikada 10 hata → 15 dk; lib/login-lock.js ADMIN_ACCOUNT_RULE).
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash text PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS password_resets_user ON password_resets (user_id);
-- Merchant feed tanımlayıcıları (lib/merchant-feed.js): gtin = kaynak listesindeki denetim basamağı doğru barkod (eşitleme yazar),
-- mpn = üreticinin parça numarası (yalnız üretici kaynağında; dağıtıcı stok kodları yazılmaz).
ALTER TABLE products ADD COLUMN IF NOT EXISTS gtin text;
ALTER TABLE products ADD COLUMN IF NOT EXISTS mpn text;
-- Dış fotoğraf varyantlarında adresin ürün verisinde olup olmadığı denetimi (app/img/v: thumb = $1 OR images ? $1) tam tablo
-- taramasına düşmesin. thumb için hash (uzun adreslerde btree sınırı yok).
CREATE INDEX IF NOT EXISTS products_images_gin ON products USING gin (images);
CREATE INDEX IF NOT EXISTS products_thumb_hash ON products USING hash (thumb);
-- Site araması (lib/search.js): Türkçe harf ve büyük/küçük harf katlama. lib/search.js FOLD_FROM/FOLD_TO ile aynı eşleme
-- (önce Türkçe harfler sadeleşir, sonra küçük harfe çevrilir; 'I' açıkça 'i' olur, tr_TR yerel ayarında da aynı sonuç).
-- plpgsql (satır içine açılmaz): COST planlayıcıya katlamanın pahalı olduğunu söyler, böylece trigram indeksi tam taramaya
-- tercih edilir (SQL işlevi açılınca translate maliyeti 1 sayılıyor ve indeks kullanılmıyordu).
CREATE OR REPLACE FUNCTION pk_fold(text) RETURNS text LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE COST 100
  AS $$ BEGIN RETURN lower(translate($1, 'ıİIişŞğĞüÜöÖçÇâÂîÎûÛ', 'iiiissgguuooccaaiiuu')); END $$;
-- Trigram indeksi (pg_trgm): "%kelime%" aramaları indeksle yapılır. Uzantı kurulamazsa (yetki yoksa) şema yine uygulanır;
-- arama indekssiz (tam tarama) çalışmaya devam eder, yalnız benzer yazım (yazım hatası) önerisi kapalı kalır.
DO $$
BEGIN
  BEGIN
    CREATE EXTENSION IF NOT EXISTS pg_trgm;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'pg_trgm kurulamadı (%); arama indekssiz çalışır', SQLERRM;
  END;
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
    EXECUTE $i$CREATE INDEX IF NOT EXISTS products_search_trgm ON products USING gin (pk_fold(name || ' ' || coalesce(brand, '') || ' ' || sku) gin_trgm_ops)$i$;
  END IF;
END $$;

-- Doğrulanmış alıcı yorumları (2026-12, lib/reviews.js). Yalnız "teslim edildi" durumundaki siparişin sahibi, o siparişteki
-- ürün için yazabilir; sipariş + ürün başına tek yorum. Yönetici onayından sonra yayınlanır; düzenlenince yeniden onaya düşer.
-- Yorumda e-posta tutulmaz; görünen ad (varsayılan ad + soyadın baş harfi) yayınlanır.
CREATE TABLE IF NOT EXISTS product_reviews (
  id            bigserial PRIMARY KEY,
  product_id    uuid NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  order_id      uuid NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  rating        smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  title         text NOT NULL DEFAULT '',
  body          text NOT NULL,
  display_name  text NOT NULL,
  status        text NOT NULL DEFAULT 'bekliyor' CHECK (status IN ('bekliyor', 'yayinda', 'reddedildi')),
  reply         text,                           -- isteğe bağlı satıcı yanıtı
  replied_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  edited_at     timestamptz,                    -- müşteri son düzenleme (30 gün içinde)
  published_at  timestamptz,
  decided_at    timestamptz,
  UNIQUE (order_id, product_id)
);
CREATE INDEX IF NOT EXISTS product_reviews_public ON product_reviews (product_id, published_at DESC) WHERE status = 'yayinda';
CREATE INDEX IF NOT EXISTS product_reviews_status ON product_reviews (status, created_at);
-- Ürün kartı ve sayfası için yayındaki yorumların özeti (yorum onay/ret/düzenlemesinde aynı işlemde yeniden hesaplanır).
ALTER TABLE products ADD COLUMN IF NOT EXISTS review_count integer NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN IF NOT EXISTS review_avg numeric(3,2);
-- Sepet paylaşımı (2026-12, lib/cart-share.js): yalnız ürün kodu + adet (kişisel veri yok), 30 gün geçerli.
-- Kod rastgele 12 karakterdir (72 bit); aynı içerik için geçerliliği uzun süren kod yeniden kullanılır (items_hash).
CREATE TABLE IF NOT EXISTS cart_shares (
  code       text PRIMARY KEY,
  items      jsonb NOT NULL,
  items_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS cart_shares_hash ON cart_shares (items_hash);
CREATE INDEX IF NOT EXISTS cart_shares_expires ON cart_shares (expires_at);
-- Terk edilen sepet hatırlatması (2026-12, lib/cart-remind.js): yalnız ödeme sayfasındaki işaretsiz kutuyla verilen açık rızayla.
-- Her rıza kendi satırıdır: satırın anahtarı tarayıcının ürettiği rastgele belirtecin özetidir (token_hash UNIQUE); bir tarayıcı
-- yalnız kendi belirteciyle kendi satırını günceller / siler (aynı e-postayı yazan başka biri o satıra dokunamaz).
-- E-posta şifreli (cart_reminders.email) ve kör indeksli (email_bidx); aynı e-posta için en çok 5 bekleyen satır.
-- Rıza kaydı: consent_at (zaman), consent_version (metin sürümü), consent_hash (metnin SHA-256 özeti).
-- Gönderilince e-posta ve sepet silinir; satır (kör indeks, belirteç özeti, rıza kaydı, tarihler) gönderimden 7 gün sonra silinir.
-- Sipariş oluşunca o e-postanın bekleyen satırları silinir. Tüm satırlar en geç 7 gün sonra silinir.
CREATE TABLE IF NOT EXISTS cart_reminders (
  id              bigserial PRIMARY KEY,
  token_hash      text NOT NULL UNIQUE,
  email_bidx      text NOT NULL,
  email_enc       text,
  items           jsonb NOT NULL DEFAULT '[]'::jsonb,
  consent_at      timestamptz NOT NULL,
  consent_version text NOT NULL,
  consent_hash    text NOT NULL,
  remind_at       timestamptz NOT NULL,
  status          text NOT NULL DEFAULT 'bekliyor' CHECK (status IN ('bekliyor', 'gonderildi', 'atlandi', 'hata')),
  sent_at         timestamptz,
  tries           int NOT NULL DEFAULT 0,
  retry_at        timestamptz,
  last_error      text,
  created_at      timestamptz NOT NULL DEFAULT now()
);
-- İlk taslakta e-posta başına tek satır (email_bidx UNIQUE) vardı: kaldırılır, belirteç tekil olur.
ALTER TABLE cart_reminders DROP CONSTRAINT IF EXISTS cart_reminders_email_bidx_key;
DROP INDEX IF EXISTS cart_reminders_token;
CREATE UNIQUE INDEX IF NOT EXISTS cart_reminders_token_u ON cart_reminders (token_hash);
CREATE INDEX IF NOT EXISTS cart_reminders_email ON cart_reminders (email_bidx);
CREATE INDEX IF NOT EXISTS cart_reminders_due ON cart_reminders (remind_at) WHERE status = 'bekliyor';
-- Aynı e-postaya 7 günde en çok bir hatırlatma: gönderim öncesi bu tabloda e-posta (kör indeks) başına yer ayrılır.
CREATE TABLE IF NOT EXISTS cart_reminder_sent (
  email_bidx text PRIMARY KEY,
  sent_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cart_shares_created ON cart_shares (created_at);
-- Favoriler (2026-12, lib/favorites.js): üyenin favori ürünleri. Misafirde liste tarayıcıda tutulur (localStorage);
-- giriş yapınca yereldekiler buraya birleştirilir. Kullanıcı başına en çok 100 ürün (uygulama sınırı).
CREATE TABLE IF NOT EXISTS favorites (
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, product_id)
);
-- Kayıtlı teslimat adresleri ve fatura bilgisi (2026-12, lib/saved-info.js). Tüm alanlar tek şifreli JSON'dadır
-- (DATA_KEYS; bağlam kullanıcı kimliğine bağlı: başka kullanıcının satırına kopyalanırsa çözülmez). Kullanıcı başına en çok 5 adres.
CREATE TABLE IF NOT EXISTS customer_addresses (
  id         bigserial PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  data_enc   text NOT NULL,
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_addresses_user ON customer_addresses (user_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS customer_addresses_one_default ON customer_addresses (user_id) WHERE is_default;
CREATE TABLE IF NOT EXISTS customer_invoices (
  user_id    uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  data_enc   text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- Misafir siparişlerin hesaba bağlanması (2026-12, lib/guest-orders.js). orders.email_bidx: siparişteki e-postanın anahtarlı
-- özeti (INDEX_KEY, bağlam 'orders.email'); yeni siparişte yazılır, eskiler ilk kullanımda parça parça doldurulur.
-- Kayıtta e-posta doğrulanmadığı için bağlama otomatik yapılmaz: hesabın e-postasına 30 dk geçerli, tek kullanımlık bağlantı
-- gönderilir (yalnız SHA-256 özeti saklanır) ve bağlantı aynı hesapla giriş yapılmış tarayıcıda onaylanır.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS email_bidx text;
-- orders_guest_email ve orders_bidx_missing indeksleri burada değil: scripts/migrate.mjs CONCURRENTLY ile ayrı oluşturur
-- (bu dosya tek işlemde çalışır; sipariş tablosu yazmaya kilitlenmesin).
CREATE TABLE IF NOT EXISTS order_link_tokens (
  token_hash text PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS order_link_tokens_user ON order_link_tokens (user_id);
-- Misafir sipariş bağlama istekleri: eski siparişlerin e-posta özeti doldurulması bitmeden gelen istekler burada bekler;
-- işçi doldurmayı bitirince sipariş varsa bağlantıyı gönderir (lib/guest-orders.js processGuestOrderTasks). 24 saatte düşer.
CREATE TABLE IF NOT EXISTS order_link_requests (
  user_id      uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  requested_at timestamptz NOT NULL DEFAULT now()
);

-- marintek.store tam katalog taraması (lib/sync/marintek-store.js; Pzt/Çar/Cum 15:00 İstanbul). Her tarama bir satır; status:
-- 'running' | 'done' (geçerli) | 'invalid' (eşik aşıldı / yarıda kaldı: ürünlere uygulanmaz). applied_at: eşitlemeye işlendiği an.
CREATE TABLE IF NOT EXISTS marintek_scans (
  id          bigserial PRIMARY KEY,
  started_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status      text NOT NULL DEFAULT 'running',
  total       integer NOT NULL DEFAULT 0,
  ok          integer NOT NULL DEFAULT 0,
  gone        integer NOT NULL DEFAULT 0,
  failed      integer NOT NULL DEFAULT 0,
  variants    integer NOT NULL DEFAULT 0,
  note        text NOT NULL DEFAULT '',
  applied_at  timestamptz
);
-- Ürün sayfası başına son GEÇERLİ taramadaki durum (ayrıştırılmış, sade JSON; fotoğraflar adres olarak). status: 'ok' (data bu
-- taramadan), 'failed' (okunamadı; data son başarılı okumadan), 'gone' (kaldırılmış); scan_id: son geçerli taramanın kimliği
-- (daha eski scan_id: o taramada listede yoktu). Sürmekte olan taramanın sonuçları new_* sütunlarında bekler; tarama geçerli bitince
-- birlikte aktarılır, geçersiz biterse silinir (geçersiz tarama son geçerli durumu bozmaz).
CREATE TABLE IF NOT EXISTS marintek_pages (
  slug       text PRIMARY KEY,
  scan_id    bigint NOT NULL,
  status     text NOT NULL,
  data       jsonb,
  fetched_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE marintek_pages ADD COLUMN IF NOT EXISTS new_scan bigint;
ALTER TABLE marintek_pages ADD COLUMN IF NOT EXISTS new_status text;
ALTER TABLE marintek_pages ADD COLUMN IF NOT EXISTS new_data jsonb;
CREATE INDEX IF NOT EXISTS marintek_pages_scan ON marintek_pages (scan_id);
CREATE INDEX IF NOT EXISTS marintek_pages_new ON marintek_pages (new_scan) WHERE new_scan IS NOT NULL;

-- www.sacarmakina.com.tr (Saçar Makina) taraması (lib/sync/sacar-store.js; Pzt/Çar/Cum 15:00 İstanbul). Fiyat/stok yalnız giriş yapılmış
-- liste sayfalarından okunur. Tarama tamamı okunup doğrulanmadan hiçbir satır yazılmaz (tek işlemde aktarılır); geçersiz tarama
-- (giriş yok, eksik sayfa ...) son geçerli durumu bozmaz. status: 'running' | 'done' | 'invalid'. applied_at: eşitlemeye işlendiği an.
CREATE TABLE IF NOT EXISTS sacar_scans (
  id          bigserial PRIMARY KEY,
  started_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status      text NOT NULL DEFAULT 'running',
  total       integer NOT NULL DEFAULT 0,
  priced      integer NOT NULL DEFAULT 0,
  in_stock    integer NOT NULL DEFAULT 0,
  pages       integer NOT NULL DEFAULT 0,
  note        text NOT NULL DEFAULT '',
  applied_at  timestamptz
);
-- Saçar ürünü başına son geçerli taramadaki liste kaydı (kod, başlık, net fiyat, stok, kategoriler). scan_id: son göründüğü geçerli
-- tarama (son taramadan eskiyse ürün artık ana kategorilerde listelenmiyor → satıştan kalkar).
CREATE TABLE IF NOT EXISTS sacar_items (
  code     text PRIMARY KEY,
  scan_id  bigint NOT NULL,
  data     jsonb NOT NULL,
  seen_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sacar_items_scan ON sacar_items (scan_id);
-- Yeni ürünlerin ürün sayfaları (her biri bir kez okunur; kalınan yerden sürdürülür). status: 'ok' | 'gone' | 'failed'.
CREATE TABLE IF NOT EXISTS sacar_details (
  code      text PRIMARY KEY,
  url       text NOT NULL,
  status    text NOT NULL,
  data      jsonb,
  fail      integer NOT NULL DEFAULT 0,
  tried_at  timestamptz NOT NULL DEFAULT now()
);
-- www.solarpanelim.com taraması (lib/sync/solarpanelim-store.js; her gün 05:40 İstanbul): Lexron / Soleron / Pantec / Chisage / Deye marka liste
-- sayfalarındaki ürünler (kimlik, stok kodu, ad, marka, gösterilen KDV dahil TL fiyat). Yalnız tamamı okunup doğrulanan tarama 'done' olur
-- (items yalnız o zaman yazılır); geçersiz tarama son geçerli durumu bozmaz. status: 'running' | 'done' | 'invalid'.
CREATE TABLE IF NOT EXISTS solarpanelim_scans (
  id          bigserial PRIMARY KEY,
  started_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status      text NOT NULL DEFAULT 'running',
  total       integer NOT NULL DEFAULT 0,
  priced      integer NOT NULL DEFAULT 0,
  pages       integer NOT NULL DEFAULT 0,
  totals      jsonb NOT NULL DEFAULT '{}'::jsonb,
  items       jsonb,
  note        text NOT NULL DEFAULT ''
);
-- Süreçler arası istek aralığı kapısı (Saçar robots.txt Crawl-delay 30: tarayıcı ve gösterildikçe inen fotoğraflar aynı kapıdan geçer).
CREATE TABLE IF NOT EXISTS source_gates (
  host     text PRIMARY KEY,
  last_at  timestamptz NOT NULL DEFAULT 'epoch'
);
-- Ürün kodu takma adları (lib/sku-alias.js): kodu değişen ürünün eski kodu (BÜYÜK) → ürün. Saçar'la kesin eşleşen Atalar ürünlerinin kodu
-- Saçar stok koduna çevrilince eski Atalar kodu burada kalır: Atalar listesi o ürünü bir daha eklemez/yazmaz; sepet, paylaşılan sepet ve
-- data/*.json dosyalarındaki eski kod aynı ürüne yönlenir. code_key: önek/soneksiz kod (lib/sync/sacar.js codeKey).
CREATE TABLE IF NOT EXISTS sku_aliases (
  old_key    text PRIMARY KEY,
  old_sku    text NOT NULL,
  product_id uuid NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  new_sku    text NOT NULL,
  code_key   text NOT NULL DEFAULT '',
  source     text NOT NULL DEFAULT 'sacar',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sku_aliases_product ON sku_aliases (product_id);
-- Google Merchant feed kimliği (g:id): boşsa ürün kodu. Kodu değişen ürünlerde eski kod kalır (Merchant Center geçmişi sıfırlanmasın).
ALTER TABLE products ADD COLUMN IF NOT EXISTS feed_id text;
-- Ürün adresi yönlendirmeleri (app/urun/[slug]/page.js): kaldırılıp yerine yeni ürün eklenen ürünün eski adresi kalıcı olarak yeni ürüne
-- yönlenir (Saçar SACAR_REPLACE; lib/sync/sacar-apply.js).
CREATE TABLE IF NOT EXISTS slug_redirects (
  old_slug   text PRIMARY KEY,
  new_slug   text NOT NULL,
  reason     text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Yerine yeni ürün eklenen eski ürünün kimliği (tarayıcıda kimlikle tutulan misafir favorileri yeni ürüne çözülür; lib/sku-alias.js).
ALTER TABLE sku_aliases ADD COLUMN IF NOT EXISTS old_product_id uuid;
-- Kategori yazıları (2026-12-24, Tarım Makineleri › Diğer dağıtımı): Kurutma'ya nem ölçüm cihazları, Meyve, Zeytin ve Pres'e üzüm makinesi
-- tamamlayıcıları ve fermantasyon/şişeleme ürünleri eklendi (lib/sync/groups.js). Yazı yalnız boşken yazıldığı için mevcut cümlenin ardına
-- eklenir; yeni cümle zaten varsa değişmez.
UPDATE categories SET description_html = replace(description_html, 'katlı ve kazan tipi kurutma makineleri farklı litre kapasiteleriyle listelenir.', 'katlı ve kazan tipi kurutma makineleri farklı litre kapasiteleriyle listelenir. Kurutmanın ne zaman bittiğini ve ürünün depolamaya hazır olup olmadığını görmek için ceviz, fındık, badem ve tahıl nem ölçüm cihazları da bu kategoridedir.')
 WHERE slug = 'kurutma' AND description_html NOT LIKE '%nem ölçüm cihazları da bu kategoridedir%';
UPDATE categories SET description_html = replace(description_html, 'zeytin kırma ve çizme aletleri bu kategoride bir aradadır.', 'zeytin kırma ve çizme aletleri bu kategoride bir aradadır. Üzüm makinelerinin tahliye sehpaları ve hazne büyütme kasaları ile şarap ve sirke yapımında kullanılan fermantasyon tankları, hava kilitleri ve şişe tıpalama aletleri de burada yer alır.')
 WHERE slug = 'meyve-pres' AND description_html NOT LIKE '%şişe tıpalama aletleri de burada yer alır%';
-- PEKA yapay zekâ alışveriş asistanı (Emre'nin isteği, 2026-12-24; lib/peka-*.js). Yazışma metinleri müşteri kişisel bilgi yazabileceği için
-- şifrelidir (lib/crypto.js; bağlam peka_messages.text / peka_conversations.first). Tarayıcıdaki konuşma belirtecinin yalnız özeti saklanır.
-- Saklama süresi PEKA_SAKLAMA_GUN (varsayılan 90 gün; son mesajdan itibaren); süre dolan konuşma mesajlarıyla birlikte silinir.
-- IP adresi saklanmaz (hız sınırı rate_limits'te IP anahtarıyla, 1 gün).
CREATE TABLE IF NOT EXISTS peka_conversations (
  id             bigserial PRIMARY KEY,
  token_hash     text NOT NULL UNIQUE,
  ref            text NOT NULL UNIQUE,
  created_at     timestamptz NOT NULL DEFAULT now(),
  last_at        timestamptz NOT NULL DEFAULT now(),
  user_turns     int NOT NULL DEFAULT 0,
  message_count  int NOT NULL DEFAULT 0,
  first_enc      text,
  handoff_at     timestamptz,
  support_at     timestamptz,
  budget_hit_at  timestamptz,
  cost_usd       numeric(12,6) NOT NULL DEFAULT 0,
  searches       int NOT NULL DEFAULT 0,
  fetches        int NOT NULL DEFAULT 0,
  page_path      text
);
CREATE INDEX IF NOT EXISTS peka_conversations_last ON peka_conversations (last_at DESC);
CREATE TABLE IF NOT EXISTS peka_messages (
  id              bigserial PRIMARY KEY,
  conversation_id bigint NOT NULL REFERENCES peka_conversations (id) ON DELETE CASCADE,
  role            text NOT NULL CHECK (role IN ('user', 'assistant')),
  text_enc        text NOT NULL,
  meta            jsonb NOT NULL DEFAULT '{}',
  cost_usd        numeric(12,6) NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS peka_messages_conv ON peka_messages (conversation_id, id);
-- Destek talepleri (sohbet içi form; KVKK onayı zorunlu, onay zamanı consent_at). Kişisel veri data_enc içinde şifreli.
-- Kapanan talepler kapanıştan PEKA_SAKLAMA_GUN gün sonra silinir; açık talepler silinmez.
CREATE TABLE IF NOT EXISTS peka_support (
  id               bigserial PRIMARY KEY,
  conversation_id  bigint REFERENCES peka_conversations (id) ON DELETE SET NULL,
  conv_ref         text,
  data_enc         text NOT NULL,
  consent_at       timestamptz NOT NULL,
  status           text NOT NULL DEFAULT 'yeni' CHECK (status IN ('yeni', 'arandi', 'kapandi')),
  status_at        timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  notified_at      timestamptz,
  notify_tries     int NOT NULL DEFAULT 0,
  notify_retry_at  timestamptz
);
CREATE INDEX IF NOT EXISTS peka_support_created ON peka_support (created_at DESC);
-- Günlük harcama (İstanbul günü; kişisel veri yok, silinmez). Bütçe kapısı ve yönetim sayfası bu tabloyu okur.
CREATE TABLE IF NOT EXISTS peka_spend (
  day          date PRIMARY KEY,
  cost_usd     numeric(12,6) NOT NULL DEFAULT 0,
  calls        int NOT NULL DEFAULT 0,
  input_tokens bigint NOT NULL DEFAULT 0,
  output_tokens bigint NOT NULL DEFAULT 0,
  cache_write  bigint NOT NULL DEFAULT 0,
  cache_read   bigint NOT NULL DEFAULT 0,
  searches     int NOT NULL DEFAULT 0,
  fetches      int NOT NULL DEFAULT 0,
  budget_hits  int NOT NULL DEFAULT 0
);
-- Günlük özet e-postası (09:00 İstanbul) gönderim kaydı: aynı gün iki kez gönderilmez.
CREATE TABLE IF NOT EXISTS peka_daily_mail (
  day      date PRIMARY KEY,
  sent_at  timestamptz NOT NULL DEFAULT now()
);

-- karfoshop.com (Karfo Karacasulu, resmi distribütör; Ticimax) taraması (lib/sync/karfo-store.js; Emre'nin kararları, 2026-12-28). Liste
-- taraması (fiyat/stok) eşitlemede en sık KARFO_INTERVAL_HOURS saatte bir; tamamı okunup doğrulanmadan hiçbir satır yazılmaz (tek işlemde
-- aktarılır), geçersiz tarama son geçerli durumu bozmaz. status: 'running' | 'done' | 'invalid'.
CREATE TABLE IF NOT EXISTS karfo_scans (
  id          bigserial PRIMARY KEY,
  started_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status      text NOT NULL DEFAULT 'running',
  total       integer NOT NULL DEFAULT 0,
  priced      integer NOT NULL DEFAULT 0,
  in_stock    integer NOT NULL DEFAULT 0,
  pages       integer NOT NULL DEFAULT 0,
  note        text NOT NULL DEFAULT ''
);
-- karfoshop ürünü (Ticimax ürün kimliği) başına son geçerli taramadaki liste kaydı. scan_id son taramadan eskiyse ürün artık listelenmiyor
-- (satıştan kalkar).
CREATE TABLE IF NOT EXISTS karfo_items (
  id       bigint PRIMARY KEY,
  scan_id  bigint NOT NULL,
  data     jsonb NOT NULL,
  seen_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS karfo_items_scan ON karfo_items (scan_id);
-- Ürün sayfaları (barkod, kategori yolu, fotoğraflar, açıklama kaynağı). status: 'ok' | 'gone' | 'failed'; okunamayan sayfada önceki veri kalır.
CREATE TABLE IF NOT EXISTS karfo_details (
  id        bigint PRIMARY KEY,
  url       text NOT NULL,
  status    text NOT NULL,
  data      jsonb,
  fail      integer NOT NULL DEFAULT 0,
  tried_at  timestamptz NOT NULL DEFAULT now()
);

-- dekamarine.com (Deka Marine; Ticimax) taraması (lib/sync/deka-store.js; Emre'nin kararı, 2026-12-30: tüm ürünler, fiyat %5 indirimli,
-- stok marintek gibi). Tablolar karfo_* ile aynı biçimde: liste taraması ayrı iş (DEKA_INTERVAL_HOURS), tamamı okunup doğrulanmadan hiçbir
-- satır yazılmaz; ürün sayfaları yeni ürünler ve eski sayfalar için. status: 'running' | 'done' | 'invalid'. total: Ticimax'ın bildirdiği
-- ürün sayısı, listed: okunan tekil ürün (total'dan azsa listede görünmeyen ürünlere o taramada dokunulmaz).
CREATE TABLE IF NOT EXISTS deka_scans (
  id          bigserial PRIMARY KEY,
  started_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status      text NOT NULL DEFAULT 'running',
  total       integer NOT NULL DEFAULT 0,
  priced      integer NOT NULL DEFAULT 0,
  in_stock    integer NOT NULL DEFAULT 0,
  pages       integer NOT NULL DEFAULT 0,
  listed      integer NOT NULL DEFAULT 0,
  note        text NOT NULL DEFAULT ''
);
ALTER TABLE deka_scans ADD COLUMN IF NOT EXISTS listed integer NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS deka_items (
  id       bigint PRIMARY KEY,
  scan_id  bigint NOT NULL,
  data     jsonb NOT NULL,
  seen_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS deka_items_scan ON deka_items (scan_id);
CREATE TABLE IF NOT EXISTS deka_details (
  id        bigint PRIMARY KEY,
  url       text NOT NULL,
  status    text NOT NULL,
  data      jsonb,
  fail      integer NOT NULL DEFAULT 0,
  tried_at  timestamptz NOT NULL DEFAULT now()
);

-- Arama motoru ve yapay zekâ tarayıcılarının günlük ziyaret sayısı (lib/crawlers.js, lib/crawler-store.js; /admin/tarayicilar). Yalnız sayı:
-- IP, adres ya da tarayıcı kimliği metni tutulmaz. 90 günden eski satırlar silinir. kind: 'urun' | 'kategori' | 'rehber' | 'diger'.
CREATE TABLE IF NOT EXISTS crawler_hits (
  day   date NOT NULL,
  bot   text NOT NULL,
  kind  text NOT NULL,
  hits  integer NOT NULL DEFAULT 0,
  PRIMARY KEY (day, bot, kind)
);
