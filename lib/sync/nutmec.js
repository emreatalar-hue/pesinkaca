// nutmec.com ürün listesi okunamadığında (27.12.2026'dan beri API 404 veriyor) kullanılacak yedek ve yeniden deneme zamanlaması.
// Liste yalnız kadmec ürünlerinin vitrin grubu ve Atalar fotoğraf eşleşmesi içindir; fiyat ve stok ondan gelmez (Emre'nin kararı, 2026-12-30).

/** Yedek liste için gereken en az kayıtlı kadmec ürünü; altında kadmec ve atalarmakina eskisi gibi atlanır. */
export const NUTMEC_FALLBACK_MIN = 100;

/** Sitedeki kayıtlı kadmec ürünlerinden BÜYÜK KOD → bugünkü vitrin grubu. Yeterli kayıt yoksa null. */
export function savedKadmecGroups(rows, min = NUTMEC_FALLBACK_MIN) {
  const map = new Map();
  for (const r of rows) if (r.source === 'kadmec' && r.group_slug) map.set(String(r.sku).trim().toUpperCase(), r.group_slug);
  return map.size >= min ? map : null;
}

/** NUTMEC_RETRY_HOURS (varsayılan 3; geçersiz ya da 1'den küçükse varsayılan / 1). */
export const nutmecRetryMs = (env = process.env) => Math.max(1, Number(env.NUTMEC_RETRY_HOURS) || 3) * 3600_000;

/**
 * İşçinin nutmec denemesi: son denemeden (eşitleme ya da hafif yoklama) NUTMEC_RETRY_HOURS sonra tek isteklik yoklama; yanıt gelirse tam
 * eşitleme. Yoklama ya da eşitleme sürerken yenisi başlamaz. Açılışta eşitleme zaten çalıştığı için zaman bellekte tutulur.
 */
export function nutmecRetry({ probe, sync, isRunning = () => false, now = Date.now, every = nutmecRetryMs(), log = () => {} }) {
  let nextAt = now() + every; // ilk eşitlemenin sonucu alınamadıysa (kilit başkasındaysa) da denenir
  let busy = false;
  return {
    get nextAt() {
      return nextAt;
    },
    /** Biten eşitlemenin stats'ı: nutmec okunduysa deneme durur, okunamadıysa süre yeniden başlar. */
    note(stats) {
      if (!stats?.nutmec) return;
      nextAt = stats.nutmec.ok ? Infinity : now() + every;
    },
    async tick() {
      if (busy || isRunning() || now() < nextAt) return false;
      busy = true;
      nextAt = now() + every;
      try {
        await probe();
        if (isRunning()) return false; // yoklama sırasında başlayan eşitleme nutmec'i zaten kendisi okur
        log('nutmec.com yeniden yanıt veriyor; tam eşitleme başlıyor.');
        await sync();
        return true;
      } catch (err) {
        log(`nutmec.com hâlâ okunamıyor (${err.message}); ${Math.round(every / 360_000) / 10} saat sonra yeniden denenecek.`);
        return false;
      } finally {
        busy = false;
      }
    },
  };
}
