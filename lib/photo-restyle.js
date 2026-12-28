// irhaltarim.com.tr (Suca bayisi) fotoğraflarının bize özgü yeni sürümü (Emre'nin kararı, 2026-12-12: bayinin fotoğrafları
// birebir kopya olarak değil, düzenlenmiş hâliyle kullanılır). Yalnız isRestyleSource adresleri işlenir; başka kaynağa dokunulmaz.
// Adımlar (sharp, aynı girdi → aynı çıktı):
//   EXIF yönü → saydamlık beyaza → en çok 2400 px'e küçültme → zemin tespiti (kenar halkasının ≥%85'i beyaza yakınsa "beyaz zemin")
//   → kenar boşluğu kırpma (beyaz zeminde zeminin ölçülen tonuna; diğerlerinde kenar tek renkse sol üst piksele, değilse kırpma yok;
//   eşik 18) → beyaz zeminin tonu saf beyaza (kanal kazancı) → hafif normalize + keskinleştirme
//   → 1200×1200 kareye, her kenarda %8 boşlukla ortalanır. Zemin çok açık nötr gri, hafif ışık geçişli (#FAFAF8 → #F3F3F0).
//   Beyaz zeminli fotoğraf zemine "çarpma" ile konur (beyaz zemin bizim zemine dönüşür, kutu izi kalmaz) ve ürünün altına çok
//   hafif bir gölge eklenir; beyaz zeminli olmayan fotoğraf olduğu gibi ortalanır. Çıktı WebP (kalite 82), üst veri yok.
// Filigran / logo eklenmez. Bellek: girdi piksel sınırı, ara görüntü en çok 2400×2400, aynı anda tek iş, zaman aşımı.
// Hata olursa asıl fotoğraf saklanır (prepareForStore; lib/image-cache.js). Bu modül veritabanına bağlanmaz (testlenebilir).
import { loadSharp } from './image-variants.js';
import { feedImageRule, feedCanvasSize } from './feed-image-rule.js';

/** Düzenleme sürümü. Değişirse eski sürümle saklanan fotoğraflar warmImages'ta kaynaktan yeniden indirilip işlenir. */
export const RESTYLE_VERSION = 1;
export const RESTYLE_SIZE = 1200;
const PAD = 0.08;
const MAX_INPUT_PIXELS = 40_000_000;
const WORK_MAX = 2400;
const MAX_UPSCALE = 2.5;
const TRIM_THRESHOLD = 18;
const BG_CENTER = [250, 250, 248];
const BG_EDGE = [243, 243, 240];

/** Yalnız irhaltarim.com.tr ürün galerisi fotoğrafları (/Images/Urun/...). */
export function isRestyleSource(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.hostname.toLowerCase() === 'www.irhaltarim.com.tr' && /^\/images\/urun\//i.test(u.pathname);
  } catch {
    return false;
  }
}
/** Veritabanı seçimi için aynı kural (PostgreSQL ~*). */
export const RESTYLE_URL_SQL = '^https://www\\.irhaltarim\\.com\\.tr/images/urun/';

const nearWhite = (r, g, b) => Math.min(r, g, b) >= 232 && Math.max(r, g, b) - Math.min(r, g, b) <= 14;

/** Kenar halkasındaki (kenarın ~%1'i, en az 2 px) `match(r, g, b)` koşulunu sağlayan piksel oranı (varsayılan: beyaza yakın). */
export function borderWhiteRatio(data, w, h, ch, match = nearWhite) {
  const ring = Math.max(2, Math.round(Math.min(w, h) * 0.01));
  let white = 0;
  let total = 0;
  const step = Math.max(1, Math.floor(Math.max(w, h) / 600)); // büyük görüntüde seyrek örnek
  const rows = [];
  for (let y = 0; y < Math.min(ring, h); y++) rows.push(y, h - 1 - y);
  for (const y of rows) {
    for (let x = 0; x < w; x += step) {
      const i = (y * w + x) * ch;
      total++;
      if (match(data[i], data[i + 1], data[i + 2])) white++;
    }
  }
  for (let y = ring; y < h - ring; y += step) {
    for (const x0 of [0, w - ring]) {
      for (let x = x0; x < x0 + ring; x++) {
        const i = (y * w + x) * ch;
        total++;
        if (match(data[i], data[i + 1], data[i + 2])) white++;
      }
    }
  }
  return total ? white / total : 0;
}

/** Kenar halkasındaki beyaza yakın piksellerin ortalama rengi (beyaz zeminin gerçek tonu; ör. 254,252,251). */
export function borderWhiteMean(data, w, h, ch) {
  const sum = [0, 0, 0];
  let n = 0;
  borderWhiteRatio(data, w, h, ch, (r, g, b) => {
    if (!nearWhite(r, g, b)) return false;
    sum[0] += r;
    sum[1] += g;
    sum[2] += b;
    n++;
    return true;
  });
  return n ? sum.map((v) => Math.round(v / n)) : [255, 255, 255];
}

/** Zemin renginden `threshold`'dan fazla ayrılan piksellerin kutusu; hepsi zeminse null. */
export function contentBox(data, w, h, ch, ref, threshold = TRIM_THRESHOLD) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    let row = y * w * ch;
    for (let x = 0; x < w; x++, row += ch) {
      if (Math.abs(data[row] - ref[0]) > threshold || Math.abs(data[row + 1] - ref[1]) > threshold || Math.abs(data[row + 2] - ref[2]) > threshold) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  return x1 < 0 ? null : { left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

/** Zemin: merkezden kenara yumuşak geçiş; beyaz zeminde ürünün altına hafif, yumuşak kenarlı elips gölge. */
function paintCanvas(S, shadow) {
  const out = Buffer.alloc(S * S * 3);
  const c = (S - 1) / 2;
  const maxD = Math.hypot(c, c);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const t = Math.min(1, Math.hypot(x - c, y - c) / maxD);
      const k = t * t;
      let m = 1;
      if (shadow) {
        const dx = (x - shadow.cx) / shadow.rx;
        const dy = (y - shadow.cy) / shadow.ry;
        const d = dx * dx + dy * dy;
        if (d < 1) {
          const s = 1 - d;
          m = 1 - shadow.strength * s * s;
        }
      }
      const i = (y * S + x) * 3;
      for (let k2 = 0; k2 < 3; k2++) out[i + k2] = Math.round((BG_CENTER[k2] + (BG_EDGE[k2] - BG_CENTER[k2]) * k) * m);
    }
  }
  return out;
}

/**
 * Fotoğrafı yeniden düzenler. sharp: yüklenmiş sharp modülü. Dönüş: { buf, type: 'image/webp', width, height, whiteBg, box }
 * (box: ürünün tuvaldeki yeri). Bozuk / çok büyük girdide hata fırlatır.
 */
export async function restyleImage(sharp, input, { size = RESTYLE_SIZE, maxUpscale = MAX_UPSCALE } = {}) {
  const opts = { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' };
  // 1) Yön, saydamlık → beyaz, çalışma boyutu.
  const base = await sharp(input, opts)
    .rotate()
    .flatten({ background: '#ffffff' })
    .resize(WORK_MAX, WORK_MAX, { fit: 'inside', withoutEnlargement: true })
    .removeAlpha()
    .raw()
    .timeout({ seconds: 20 })
    .toBuffer({ resolveWithObject: true });
  const { width: w, height: h, channels: ch } = base.info;
  if (!w || !h || ch < 3) throw new Error('beklenmeyen görüntü');
  const data = base.data;

  // 2) Zemin ve kırpma.
  // Beyaz zemin: beyaza göre kırpılır. Diğerlerinde yalnız kenar halkası tek renkse (sol üst piksele ±eşik, ≥%85) o renge göre
  // kırpılır; değilse (fotoğraf / geçişli zemin) hiç kırpılmaz, görüntü bütün olarak ortalanır.
  const whiteBg = borderWhiteRatio(data, w, h, ch) >= 0.85;
  const ref = whiteBg ? borderWhiteMean(data, w, h, ch) : [data[0], data[1], data[2]];
  const flatBorder =
    whiteBg ||
    borderWhiteRatio(data, w, h, ch, (r, g, b) => Math.max(Math.abs(r - ref[0]), Math.abs(g - ref[1]), Math.abs(b - ref[2])) <= TRIM_THRESHOLD) >= 0.85;
  let box = flatBorder ? contentBox(data, w, h, ch, ref) : null;
  if (!box || box.width < 4 || box.height < 4) box = { left: 0, top: 0, width: w, height: h };

  // 3) Ürün: hafif normalize, iç kutuya sığdırma (en çok 2,5 kat büyütme; beslemeye özel sürümde maxUpscale), hafif keskinleştirme.
  const inner = Math.round(size * (1 - 2 * PAD));
  const scale = Math.min(inner / box.width, inner / box.height, maxUpscale);
  const pw = Math.max(1, Math.min(inner, Math.round(box.width * scale)));
  const ph = Math.max(1, Math.min(inner, Math.round(box.height * scale)));
  // Beyaz zeminin tonu (hafif sarı / gri) kanal kazancıyla saf beyaza çekilir; çarpmada zeminle birebir birleşir.
  const gain = whiteBg ? ref.map((v) => 255 / Math.max(200, v)) : [1, 1, 1];
  const prod = await sharp(data, { raw: { width: w, height: h, channels: ch } })
    .extract(box)
    .linear(gain, [0, 0, 0])
    .normalise({ lower: 0.5, upper: 99.5 })
    .resize(pw, ph, { fit: 'fill', kernel: 'lanczos3' })
    .sharpen({ sigma: 0.6 })
    .removeAlpha()
    .raw()
    .timeout({ seconds: 20 })
    .toBuffer({ resolveWithObject: true });
  const pc = prod.info.channels;
  const left = Math.floor((size - pw) / 2);
  const top = Math.floor((size - ph) / 2);

  // 4) Tuval + ürün (beyaz zeminde çarpma: beyaz → bizim zemin; değilse doğrudan).
  const shadow = whiteBg
    ? { cx: left + pw / 2, cy: top + ph - Math.max(4, size * 0.006), rx: Math.max(20, pw * 0.42), ry: Math.max(6, size * 0.022), strength: 0.1 }
    : null;
  const canvas = paintCanvas(size, shadow);
  const p = prod.data;
  for (let y = 0; y < ph; y++) {
    for (let x = 0; x < pw; x++) {
      const si = (y * pw + x) * pc;
      const di = ((top + y) * size + left + x) * 3;
      if (whiteBg) {
        canvas[di] = Math.round((canvas[di] * p[si]) / 255);
        canvas[di + 1] = Math.round((canvas[di + 1] * p[si + 1]) / 255);
        canvas[di + 2] = Math.round((canvas[di + 2] * p[si + 2]) / 255);
      } else {
        canvas[di] = p[si];
        canvas[di + 1] = p[si + 1];
        canvas[di + 2] = p[si + 2];
      }
    }
  }

  // 5) WebP; sharp üst veriyi (EXIF / ICC / XMP) varsayılan olarak yazmaz.
  const buf = await sharp(canvas, { raw: { width: size, height: size, channels: 3 } })
    .webp({ quality: 82, effort: 4, smartSubsample: true })
    .timeout({ seconds: 20 })
    .toBuffer();
  return { buf, type: 'image/webp', width: size, height: size, whiteBg, box: { left, top, width: pw, height: ph } };
}

/**
 * Google feed'ine özel kare sürüm (lib/feed-image-rule.js; Emre'nin kararı, 2026-12-28): kenarı 500 px altındaki fotoğraf aynı görünümle
 * (açık zemin, %8 boşluk) C × C tuvale konur; C = min(maxCanvas, max(min, maxUpscale × uzun kenar)), ürün en çok maxUpscale kat büyür.
 * irhaltarim düzenlemesinden bağımsızdır (RESTYLE_VERSION'a dokunmaz). Sürüm yapılamayan (çok küçük / zaten yeterli) görselde hata atar.
 * Dönüş restyleImage ile aynı ({ buf, type, width, height, box }).
 */
export async function feedCanvasImage(sharp, input, rule = feedImageRule()) {
  const meta = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' }).metadata();
  let w = meta.width;
  let h = meta.height;
  if (meta.orientation >= 5) [w, h] = [h, w];
  const size = feedCanvasSize(w, h, rule);
  if (!size) throw new Error(`beslemeye özel sürüm gerekmiyor ya da yapılamıyor (${w}×${h})`);
  return restyleQueued(sharp, input, { size, maxUpscale: rule.maxUpscale });
}

// Aynı anda tek düzenleme (site sürecinde ilk istekte indirme ve eşitleme aynı anda çalışabilir).
let chain = Promise.resolve();
/** restyleImage'ı sıraya koyar. */
export function restyleQueued(sharp, input, opts) {
  const run = chain.then(() => restyleImage(sharp, input, opts));
  chain = run.catch(() => {});
  return run;
}

let restyleWarned = false;
/**
 * İndirilen fotoğrafı saklanacak hâle getirir: irhaltarim fotoğrafları düzenlenir, diğerleri olduğu gibi kalır.
 * Dönüş: { type, buf, restyled } (restyled: 0 | RESTYLE_VERSION | -RESTYLE_VERSION; sharp yüklenemezse 0, sonra yeniden denenir).
 * Hiçbir zaman hata fırlatmaz; düzenlenemezse asıl fotoğraf döner ve süreç başına bir kez günlüğe yazılır.
 */
export async function prepareForStore(url, { type, buf }, { sharp = loadSharp } = {}) {
  if (!isRestyleSource(url)) return { type, buf, restyled: 0 };
  let s = false;
  try {
    s = await sharp();
  } catch {
    s = false;
  }
  if (!s) return { type, buf, restyled: 0 };
  try {
    const r = await restyleQueued(s, buf);
    return { type: r.type, buf: r.buf, restyled: RESTYLE_VERSION };
  } catch (err) {
    if (!restyleWarned) {
      restyleWarned = true;
      console.error(`[image-cache] irhaltarim fotoğrafı düzenlenemedi, asıl fotoğraf saklanıyor (${url}): ${err.message}`);
    }
    return { type, buf, restyled: -RESTYLE_VERSION };
  }
}

