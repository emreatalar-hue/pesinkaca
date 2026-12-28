// Google Merchant görsel kuralı (Emre'nin kararı, 2026-12-28: "merchantta görsel kuralı değiştiyse fotoları buna göre düzenle").
// Google 31.01.2027'den itibaren 500 × 500 px altındaki ürün görsellerini reddeder. Kuralın tek yeri burasıdır; feed
// (lib/merchant-feed.js), beslemeye özel görsel (lib/feed-image.js, /img/g/<kimlik>), yönetim sayacı (app/admin/page.js) ve rapor
// (scripts/feed-gorsel-rapor.mjs) buradan okur. Saf modül (veritabanı / Node API'si yok).
//
// Kural (eşikler ortam değişkeniyle ayarlanır; varsayılanlar parantez içinde):
//   min        FEED_IMG_MIN (500)          beslemedeki görselin iki kenarı da en az bu kadar olmalı.
//   maxUpscale FEED_IMG_MAX_UPSCALE (2)    ürün pikselleri en çok bu kat büyütülür.
//   maxCanvas  FEED_IMG_MAX_CANVAS (1200)  beslemeye özel tuvalin en büyük kenarı.
//   - Görselin iki kenarı ≥ min: olduğu gibi kullanılır (adres değişmez).
//   - Kenarlardan biri < min ama uzun kenar L ≥ minLong = ⌈min / maxUpscale⌉ (250): beslemeye özel kare sürüm üretilir. Tuval kenarı
//     C = min(maxCanvas, max(min, maxUpscale × L)); ürün lib/photo-restyle.js görünümüyle açık zemine, her kenarda %8 boşlukla
//     ortalanır (uzun kenarı 0,84 × C ≤ 1,68 × L; kenar boşluğu kırpılırsa da en çok maxUpscale kat). L ≥ minLong olduğu için C ≥ min.
//   - L < minLong: ürünü en çok maxUpscale kat büyütmek 500 px tuvali dolduramaz; görsel kullanılmaz.
//   - Ana görsel olduğu gibi kullanılamıyorsa (kenarı < min) ve iki kenarı ≥ min olan bir ek görsel varsa o ana görsel olur; yoksa ana
//     görselin beslemeye özel sürümü; o da olmuyorsa ürün beslemeye girmez ve sayılır (yönetim özeti).
//   - Ek görsellerde (additional_image_link) kenarı < min olanlar atılır.
//   - Boyutu bilinmeyen görseller (henüz inmemiş "gösterildikçe indir" fotoğrafları, dış adresler, public/ altındaki dosyalar) önceki
//     gibi olduğu gibi kullanılır; inmemiş olanlar işçide indirilir (lib/feed-photos.js) ve sonraki feed'de ölçülür.

const num = (v, d) => {
  const n = Number(v);
  return v !== undefined && v !== null && v !== '' && Number.isFinite(n) && n > 0 ? n : d;
};

/** Kural ayarları (ortamdan). */
export function feedImageRule(env = process.env) {
  const min = Math.max(1, Math.round(num(env.FEED_IMG_MIN, 500)));
  const maxUpscale = Math.max(1, num(env.FEED_IMG_MAX_UPSCALE, 2));
  const maxCanvas = Math.max(min, Math.round(num(env.FEED_IMG_MAX_CANVAS, 1200)));
  return { min, maxUpscale, maxCanvas, minLong: Math.ceil(min / maxUpscale), pad: 0.08 };
}

/** Beslemeye özel sürümün yolu: /img/g/<kimlik> (kimlik lib/image-cache.js imageId biçiminde). */
export const FEED_IMG_PATH = '/img/g/';
export const LOCAL_IMG_RE = /^\/img\/([a-f0-9]{24}\.(?:jpg|png|webp|gif))$/;
/** "/img/<kimlik>" adresinin kimliği; yerel fotoğraf değilse null. */
export const localImageId = (u) => LOCAL_IMG_RE.exec(String(u ?? '').trim())?.[1] ?? null;

/**
 * Boyuta göre sınıf: 'ok' (iki kenar ≥ min), 'small' (beslemeye özel sürüm yapılabilir), 'tiny' (kullanılamaz),
 * 'unknown' (boyut bilinmiyor; olduğu gibi kullanılır).
 */
export function imageClass(d, rule = feedImageRule()) {
  const w = Number(d?.width);
  const h = Number(d?.height);
  if (!(w > 0) || !(h > 0)) return 'unknown';
  if (Math.min(w, h) >= rule.min) return 'ok';
  if (Math.max(w, h) >= rule.minLong) return 'small';
  return 'tiny';
}

/** Beslemeye özel kare tuvalin kenarı; sürüm yapılamıyorsa (ya da gerekmiyorsa) null. */
export function feedCanvasSize(width, height, rule = feedImageRule()) {
  if (imageClass({ width, height }, rule) !== 'small') return null;
  const L = Math.max(width, height);
  return Math.min(rule.maxCanvas, Math.max(rule.min, Math.round(rule.maxUpscale * L)));
}

/**
 * Feed görsel seçimi. list: ürünün fotoğraf adresleri (sırayla, tekrarsız; "/img/<kimlik>", "/teklif-foto/…" ya da dış adres).
 * dims: Map(kimlik → { width, height }) yalnız inmiş yerel fotoğraflar; verilmezse her şey "bilinmiyor" sayılır (eski davranış).
 * Dönüş: { main, extras, scaled, swapped } ya da kullanılabilir görsel yoksa null. main: kullanılacak adres (beslemeye özel sürümde
 * /img/g/<kimlik>), extras: ek görseller (kenarı < min olanlar atılmış, sıra korunur).
 */
export function pickFeedImages(list, dims, rule = feedImageRule()) {
  const items = (list || []).map((u) => {
    const id = localImageId(u);
    const d = id && dims ? dims.get(id) : null;
    return { u, id, c: d ? imageClass(d, rule) : 'unknown' };
  });
  if (!items.length) return null;
  const usable = (x) => x.c === 'ok' || x.c === 'unknown';
  let idx = usable(items[0]) ? 0 : items.findIndex((x) => x.c === 'ok');
  let scaled = false;
  if (idx < 0) {
    idx = items.findIndex((x) => x.c === 'small' && x.id);
    scaled = idx >= 0;
  }
  if (idx < 0) idx = items.findIndex((x) => x.c === 'unknown');
  if (idx < 0) return null;
  const main = scaled ? `${FEED_IMG_PATH}${items[idx].id}` : items[idx].u;
  const extras = items.filter((x, i) => i !== idx && usable(x)).map((x) => x.u);
  return { main, extras, scaled, swapped: idx > 0 && !scaled };
}

/**
 * Yönetim sayacı için SQL koşulu: fotoğraflarının hiçbiri feed'de kullanılamayan (hepsi inmiş, ölçülmüş ve uzun kenarı < minLong)
 * ürünler. pickFeedImages ile aynı karar: ürünün fotoğraflarından biri bilinmiyor / ok / small ise ürün feed'e girer.
 * t: products tablosunun öneki ("products." / "p."). Eşik sayısı SQL'e sayı olarak yazılır (kullanıcı girdisi değildir).
 */
export function feedImageExcludedSql(t = 'products.', rule = feedImageRule()) {
  const minLong = Math.round(rule.minLong);
  return `NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(${t}images) = 'array' AND jsonb_array_length(${t}images) > 0 THEN ${t}images ELSE jsonb_build_array(coalesce(${t}thumb, '')) END) AS fe(v)
      CROSS JOIN LATERAL (SELECT btrim(CASE jsonb_typeof(fe.v) WHEN 'string' THEN fe.v #>> '{}' ELSE fe.v ->> 'url' END) AS u) fx
      LEFT JOIN image_cache fic ON fx.u ~ '^/img/[a-f0-9]{24}\\.(jpg|png|webp|gif)$' AND fic.id = substr(fx.u, 6) AND fic.fetched_at IS NOT NULL
     WHERE coalesce(fx.u, '') <> '' AND (fic.id IS NULL OR coalesce(fic.width, 0) <= 0 OR coalesce(fic.height, 0) <= 0 OR greatest(fic.width, fic.height) >= ${minLong}))`;
}
