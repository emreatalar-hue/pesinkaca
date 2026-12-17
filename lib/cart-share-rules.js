// Sepet paylaşımı ve sepet hatırlatması kuralları (saf işlevler: tarayıcıda, sunucuda ve testlerde kullanılır).
// Paylaşım bağlantısı yalnız ürün kodu + adet taşır; kişisel veri içermez.

export const SHARE_MAX_LINES = 50;
export const SHARE_MAX_QTY = 10;
export const SHARE_DAYS = 30;
/** Genel üst sınırlar (adres başına hız sınırına ek): günde en çok 5.000 yeni paylaşım, en çok 50.000 geçerli kayıt. */
export const SHARE_DAILY_MAX = 5000;
export const SHARE_TOTAL_MAX = 50000;
/** Paylaşım kodu: 12 karakter base64url (9 rastgele bayt = 72 bit). */
export const SHARE_CODE_RE = /^[A-Za-z0-9_-]{12}$/;
export const validShareCode = (c) => typeof c === 'string' && SHARE_CODE_RE.test(c);
export const sharePath = (code) => `/sepet/p/${encodeURIComponent(code)}`;

/** İstemciden gelen sepet: [{ sku, qty }] → geçerli satırlar (aynı ürün birleştirilir, en çok 50 satır, adet 1–10). */
export function normalizeShareItems(items) {
  if (!Array.isArray(items)) return [];
  const map = new Map();
  for (const it of items.slice(0, 200)) {
    const sku = typeof it?.sku === 'string' ? it.sku.trim() : '';
    const qty = Math.floor(Number(it?.qty));
    if (!sku || sku.length > 80 || /[\u0000-\u001f\u007f]/.test(sku) || !Number.isFinite(qty) || qty < 1) continue;
    if (!map.has(sku) && map.size >= SHARE_MAX_LINES) continue;
    map.set(sku, Math.min(SHARE_MAX_QTY, (map.get(sku) || 0) + qty));
  }
  return [...map].map(([sku, qty]) => ({ sku, qty }));
}

/** İçerik özeti için kanonik metin (sıra bağımsız). */
export const canonicalItems = (items) => JSON.stringify(normalizeShareItems(items).sort((a, b) => (a.sku < b.sku ? -1 : a.sku > b.sku ? 1 : 0)).map((x) => [x.sku, x.qty]));

/**
 * Paylaşılan sepeti mevcut sepete uygular. mode 'merge': adetler toplanır (en çok 10); 'replace': sepet paylaşılanla değişir.
 * Yalnız `allowed` (stoktaki ürün kodları) kümesindeki satırlar eklenir.
 */
export function applyShared(current, shared, mode, allowed) {
  const ok = (sku) => !allowed || allowed.has(sku);
  const base = mode === 'replace' ? [] : (Array.isArray(current) ? current : []).filter((x) => x && typeof x.sku === 'string' && x.qty > 0).map((x) => ({ sku: x.sku, qty: x.qty }));
  for (const s of normalizeShareItems(shared)) {
    if (!ok(s.sku)) continue;
    const have = base.find((x) => x.sku === s.sku);
    if (have) have.qty = Math.min(SHARE_MAX_QTY, have.qty + s.qty);
    else base.push({ sku: s.sku, qty: s.qty });
  }
  return base;
}

/** Paylaşım metinleri: WhatsApp (wa.me/?text=) ve e-posta (mailto:). Sunucudan e-posta gönderilmez. */
export function shareLinks(url) {
  const text = `pesinkaca.com sepetim: ${url}`;
  return {
    whatsapp: `https://wa.me/?text=${encodeURIComponent(text)}`,
    mail: `mailto:?subject=${encodeURIComponent('pesinkaca.com sepetim')}&body=${encodeURIComponent(`Merhaba,\n\npesinkaca.com sepetimdeki ürünleri aşağıdaki bağlantıdan görebilirsiniz (fiyatlar açıldığı andaki güncel fiyattır):\n${url}\n`)}`,
  };
}

// ---------------------------------------------------------------- Sepet hatırlatması (açık rıza)

/** Rıza metninin sürümü: metin değişirse artırılır (kayıtta sürüm ve metnin özeti tutulur). */
export const REMIND_CONSENT_VERSION = 'sepet-hatirlatma-v1-2026-12';
export const REMIND_HOURS = 3;
export const REMIND_KEEP_DAYS = 7;
/** Kutunun yanında gösterilen metin (rıza metni). Kayıtta sürüm ve bu metnin SHA-256 özeti tutulur. */
export const REMIND_CONSENT_LABEL = 'Siparişi tamamlamazsam sepetimi bana e-postayla hatırlatın (bir kez).';
export const REMIND_CONSENT_DETAIL = `İsteğe bağlıdır; siparişiniz için gerekmez. İşaretlerseniz e-posta adresiniz ve sepetinizdeki ürünler bu amaçla en çok ${REMIND_KEEP_DAYS} gün saklanır ve ${REMIND_HOURS} saat içinde siparişi tamamlamazsanız size tek bir hatırlatma e-postası (ticari elektronik ileti) gönderilir; sipariş verirseniz kayıt silinir. Kutuyu kaldırarak rızanızı dilediğiniz an geri alabilirsiniz.`;
export const REMIND_CONSENT_TEXT = `${REMIND_CONSENT_LABEL} ${REMIND_CONSENT_DETAIL}`;
/** Hatırlatma zamanı bu kadar saatten fazla geçmişse (işçi ya da SMTP uzun süre kapalıydıysa) artık gönderilmez. */
export const REMIND_STALE_HOURS = 24;
/** Tarayıcı belirteci: base64url, 22–64 karakter. */
export const validRemindToken = (t) => typeof t === 'string' && /^[A-Za-z0-9_-]{22,64}$/.test(t);

/**
 * Özellik açık mı? Hepsi gerekir: SEPET_HATIRLATMA=acik (açık karar), SMTP ayarı, MUSTERI_EPOSTA_GONDEREN ve satıcının
 * ticari iletide bulunması gereken kimlik bilgileri (unvan ve MERSİS numarası; Ticari İletişim Yönetmeliği m. 8).
 * Biri eksikse kutu gösterilmez, sunucu kayıt almaz ve işçi göndermez.
 */
export function remindEnabled(env = process.env, seller = null) {
  if (String(env.SEPET_HATIRLATMA || '').trim().toLowerCase() !== 'acik') return false;
  if (!(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS)) return false;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(env.MUSTERI_EPOSTA_GONDEREN || '').trim())) return false;
  if (seller && !(String(seller.title || '').trim() && String(seller.mersis || '').trim())) return false;
  return true;
}
