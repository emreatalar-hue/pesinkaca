// Kargo kuralı (Emre'nin kararı, 2026-12): birim fiyatı KARGO_ESIK (varsayılan 1.500 TL) altında olan HER sepet satırı
// (her farklı ürün) için ayrı KARGO_UCRETI (varsayılan 300 TL) alınır; aynı ürünün adedi ücreti çoğaltmaz.
// Eşik ve üzerindeki ürünlerde kargo ücretsizdir ("kargo ve KDV dahil").
// Saf modül: veritabanına ve Node'a özgü API'lere dokunmaz; hem sunucuda hem tarayıcıda (ürün kartları, sepet) kullanılır.
//
// Ortam değişkenleri: KARGO_ESIK, KARGO_UCRETI. next.config.mjs bunları derleme anında hem sunucu hem tarayıcı paketine
// yazar (sepette görünen tutar ile sunucunun hesapladığı tutar aynı kalsın diye). Değer değiştirildiğinde yeniden
// derleme (yeniden dağıtım) gerekir. Geçersiz değer yok sayılır, varsayılan kullanılır.
// Kupon: indirim yalnız ürün ara toplamına uygulanır; kuponun "en az tutar" koşulu da ürün ara toplamına bakar.
// Kargo indirimden etkilenmez: toplam = ara toplam − indirim + kargo.

export const DEFAULT_THRESHOLD = 1500;
export const DEFAULT_FEE = 300;

/** "1500", "1.500", "1500,50" gibi değerleri sayıya çevirir; boş/geçersiz/aralık dışıysa varsayılan döner. */
export function parseAmount(v, def, { min = 0, max = 1_000_000 } = {}) {
  if (v === undefined || v === null) return def;
  let s = String(v).trim().replace(/\s+/g, '');
  if (!s) return def;
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return def;
  const n = Number(s);
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 100) / 100 : def;
}

/** Ortamdan kargo ayarı. process.env.X yazımı bilerek açık bırakıldı (derlemede değerle değiştirilir). */
export function shippingConfig(env = { KARGO_ESIK: process.env.KARGO_ESIK, KARGO_UCRETI: process.env.KARGO_UCRETI }) {
  return {
    threshold: parseAmount(env.KARGO_ESIK, DEFAULT_THRESHOLD, { min: 0, max: 10_000_000 }),
    fee: parseAmount(env.KARGO_UCRETI, DEFAULT_FEE, { min: 0, max: 100_000 }),
  };
}

const CFG = shippingConfig();
export const SHIPPING_THRESHOLD = CFG.threshold;
export const SHIPPING_FEE = CFG.fee;

/** Bu birim fiyattaki ürüne ayrıca kargo ücreti eklenir mi? (fiyat > 0 ve eşiğin altında; eşik dahil değildir) */
export function isShippingExtra(price, cfg = CFG) {
  const n = Number(price);
  return cfg.fee > 0 && Number.isFinite(n) && n > 0 && n < cfg.threshold;
}

/**
 * Sepet satırlarının kargo ücreti. lines: [{ sku, price, qty?, inStock? }]. inStock === false olan satırlar hesaba katılmaz
 * (siparişe giremez). Dönüş: { lines: [{ sku, fee }], total, count } — count: kargo ücreti alınan satır sayısı.
 * Tutarlar kuruş hassasiyetindedir.
 */
export function shippingFor(lines, cfg = CFG) {
  const out = [];
  let kurus = 0;
  let count = 0;
  for (const l of Array.isArray(lines) ? lines : []) {
    if (!l || l.inStock === false) continue;
    const fee = isShippingExtra(l.price, cfg) ? cfg.fee : 0;
    if (fee) count++;
    kurus += Math.round(fee * 100);
    out.push({ sku: l.sku, fee });
  }
  return { lines: out, total: kurus / 100, count };
}

/** Toplam = ara toplam − indirim + kargo (kuruş hassasiyetinde). */
export const grandTotal = (subtotal, discount, shipping) =>
  (Math.round(Number(subtotal || 0) * 100) - Math.round(Number(discount || 0) * 100) + Math.round(Number(shipping || 0) * 100)) / 100;

const tl = (n) => Number(n).toLocaleString('tr-TR', { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 }) + ' TL';

/** Fiyatın yanındaki kısa not: ürün kartı, karşılaştırma, mobil sepet çubuğu vb. */
export function priceNote(price, cfg = CFG) {
  return isShippingExtra(price, cfg) ? `KDV dahil, kargo hariç (+${tl(cfg.fee)} kargo)` : 'kargo ve KDV dahil';
}

/** Site geneli metinler için: "1.500 TL ve üzeri ürünlerde kargo ve KDV dahil". */
export const thresholdText = (cfg = CFG) => tl(cfg.threshold);
export const feeText = (cfg = CFG) => tl(cfg.fee);

/**
 * Kargo firmaları (müşteri seçmez; ürünün tedarikçisine göre satıcı belirler).
 * Logo dosyaları (resmi dosyalar; README.md "Kargo") public/kargo/ altına <id>.svg / .png / .webp adıyla konur; sunucu bileşenleri lib/carrier-logos.js ile
 * hangi dosyaların bulunduğunu belirleyip <Carriers logos={...}> bileşenine verir. Dosya yoksa ad rozeti gösterilir.
 */
export const CARRIERS = [
  { id: 'dhl', name: 'DHL' },
  { id: 'yurtici', name: 'Yurtiçi Kargo' },
  { id: 'aras', name: 'Aras Kargo' },
];
export const CARRIER_NOTE = 'Ürün tedarikçisine göre bu firmalardan biriyle gönderilir; kargo firması seçilemez.';
