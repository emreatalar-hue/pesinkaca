// Genel bakış sayfasının saf metin yardımcıları (veritabanına dokunmaz; components/GenelBakis.js ve testler kullanır).
const TZ = 'Europe/Istanbul';
const RANGE_DASH = ' – ';
const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
// Ay adından sonra ayrılma eki ("1 Ocak'tan", "1 Nisan'dan", "1 Eylül'den").
const FROM_SUFFIX = ["'tan", "'tan", "'tan", "'dan", "'tan", "'dan", "'dan", "'tan", "'den", "'den", "'dan", "'tan"];
const ymd = (d) => String(d || '').split('-').map(Number);
/** "2027-01-02" → "2 Ocak" (İstanbul günü; saat dilimine göre kaymaz). */
export const dayName = (d) => {
  const [, m, day] = ymd(d);
  return m ? `${day} ${MONTHS[m - 1]}` : '';
};
export const shortDay = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', timeZone: TZ });
/** Dönem başlığı: "Bugün (2 Ocak)", "Bu hafta (28 Aralık – 2 Ocak)", "Bu ay (1 Ocak'tan)". */
export function periodTitle(kind, p) {
  if (kind === 'today') return `Bugün (${dayName(p.to)})`;
  if (kind === 'week') return p.from === p.to ? `Bu hafta (${dayName(p.to)})` : `Bu hafta (${dayName(p.from)}${RANGE_DASH}${dayName(p.to)})`;
  const [, m] = ymd(p.from);
  return `Bu ay (${dayName(p.from)}${FROM_SUFFIX[m - 1] || ''})`;
}
/** Tarama durumu: yalnız geçersiz / başarısız kırmızı; yarıda kalıp sürdürülecek olan nötr. */
export function scanStatus(s) {
  if (s === 'done') return { text: 'geçerli', bad: false };
  if (s === 'running') return { text: 'sürüyor', bad: false };
  if (s === 'paused') return { text: 'yarıda, sürdürülecek', bad: false };
  if (s === 'invalid' || s === 'failed') return { text: 'geçersiz', bad: true };
  return { text: s ? String(s) : 'yok', bad: false };
}
