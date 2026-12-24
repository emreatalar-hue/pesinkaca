// PEKA arka plan işleri (eşitleme işçisinde dakikada bir; scripts/sync.mjs):
// - yeni destek talebi → satıcıya kişisel verisiz bildirim (SIPARIS_BILDIRIM_EPOSTA), başarısızlıkta katlanan bekleme;
// - saatte bir saklama süresi temizliği (PEKA_SAKLAMA_GUN; SMTP'den bağımsız);
// - her gün 09:00 (İstanbul) sonrası bir kez önceki günün özeti (yalnız sayılar ve panel bağlantısı; o gün hiç konuşma ve talep yoksa gönderilmez).
// - IP anahtarlı PEKA hız sınırı satırları iki günden eskiyse silinir.
// Bildirim ve özet yalnız asistan açıkken (PEKA=1); temizlik her zaman.
import { many, query, one } from './db.js';
import { mailConfigured, sendMail } from './mailer.js';
import { supportMail, dailySummaryMail } from './peka-mail.js';
import { purgeOld, daySummary, spendSummary } from './peka-store.js';
import { dailyLimitUsd, istanbulDate, istanbulHHMM, retentionDays, pekaEnabled } from './peka-config.js';

const MAX_TRIES = 8;
const notifyTo = () => String(process.env.SIPARIS_BILDIRIM_EPOSTA || 'destek@zentra.com.tr').split(',').map((s) => s.trim()).filter(Boolean);
export const SUMMARY_AT = '09:00';

/** Önceki İstanbul günü (YYYY-MM-DD). */
export const previousDay = (now = new Date()) => {
  const [y, m, d] = istanbulDate(now).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
};

async function notifySupport(log) {
  const list = await many(
    `SELECT id, conv_ref, conversation_id, created_at FROM peka_support
      WHERE notified_at IS NULL AND notify_tries < $1 AND created_at > now() - interval '7 days' AND (notify_retry_at IS NULL OR notify_retry_at <= now())
      ORDER BY created_at LIMIT 20`,
    [MAX_TRIES]
  );
  for (const r of list) {
    try {
      await sendMail({ to: notifyTo(), ...supportMail(r) });
      await query('UPDATE peka_support SET notified_at = now() WHERE id = $1', [r.id]);
      log(`PEKA destek talebi #${r.id} bildirimi gönderildi.`);
    } catch (err) {
      await query('UPDATE peka_support SET notify_tries = notify_tries + 1, notify_retry_at = now() + make_interval(mins => power(2, notify_tries)::int) WHERE id = $1', [r.id]);
      log(`HATA PEKA destek talebi #${r.id}: ${err.message}`);
      return false;
    }
  }
  return true;
}

/**
 * Günlük özet: 09:00'dan sonra, önceki gün için bir kez. Dönüş: gönderildiyse gün, yoksa null. Gönderilecek bir şey yoksa kayıt
 * yazılmaz; aynı gün bellekte işaretlenir (yeniden açılışta bir kez daha sayılır, e-posta gitmez).
 */
let checkedDay = '';
export async function dailySummary(log = () => {}, now = new Date()) {
  if (istanbulHHMM(now) < SUMMARY_AT) return null;
  const day = previousDay(now);
  if (checkedDay === day) return null;
  if (await one('SELECT 1 FROM peka_daily_mail WHERE day = $1', [day])) {
    checkedDay = day;
    return null;
  }
  const s = await daySummary(day);
  if (!s.conversations && !s.active && !s.support && !s.budgetHits) {
    checkedDay = day;
    return null;
  }
  const { month } = await spendSummary(now);
  await sendMail({ to: notifyTo(), ...dailySummaryMail(s, { month, limit: dailyLimitUsd(), retention: retentionDays() }) });
  await query('INSERT INTO peka_daily_mail (day) VALUES ($1) ON CONFLICT DO NOTHING', [day]);
  checkedDay = day;
  log(`PEKA günlük özeti (${day}) gönderildi.`);
  return day;
}
/** Yalnız testler için. */
export const resetSummaryMemoryForTests = () => {
  checkedDay = '';
};

/** PEKA hız sınırı satırları (IP anahtarlı) en çok iki gün tutulur (KVKK metnindeki söz; lib/security.js rastgele temizliğe ek). */
export const purgeRateLimits = () => query("DELETE FROM rate_limits WHERE key LIKE 'peka-%' AND window_start < now() - interval '2 days'");

let lastPurge = 0;
export async function processPekaTasks(log = console.log) {
  // Saklama süresi temizliği ve IP'li hız sınırı satırlarının silinmesi asistan kapalıyken de saatte bir çalışır.
  if (Date.now() - lastPurge > 3600_000) {
    lastPurge = Date.now();
    const r = await purgeOld();
    if (r.conversations || r.support) log(`PEKA: saklama süresi dolan ${r.conversations} konuşma ve ${r.support} kapalı destek talebi silindi.`);
    await purgeRateLimits();
  }
  // Asistan kapalıyken (varsayılan) bildirim ve özet işleri hiç çalışmaz (veritabanı sorgusu, kayıt yok).
  if (!pekaEnabled() || !mailConfigured()) return;
  if (!(await notifySupport(log))) return;
  try {
    await dailySummary(log);
  } catch (err) {
    log(`HATA PEKA günlük özeti: ${err.message}`);
  }
}
