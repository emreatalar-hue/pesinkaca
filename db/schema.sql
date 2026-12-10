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
  price            numeric(12,2) NOT NULL,      -- sitede gösterilen fiyat (kargo ve KDV dahil)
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
