// Tahmini kargoya veriliş tarihi (ürün sayfası): "Bugün havale ederseniz en geç 21 Aralık, Pazartesi kargoda."
// Kural lib/shipping.js handlingDays().max'a dayanır (varsayılan 3 iş günü): bugünden (Europe/Istanbul) sonraki iş günleri
// sayılır; hafta sonları, resmi tatiller ve arife / 28 Ekim yarım günleri atlanır (yarım gün ihtiyaten iş günü sayılmaz).
// Teslim tarihi değil, yalnız kargoya verilme tarihidir. Tatil tablosunda olmayan bir yıla düşen tarih için null döner
// (dini bayram tarihi bilinmeden tarih vaat edilmez); yeni yıl eklenince RELIGIOUS'a girilir.
// Saf modül: veritabanına dokunmaz.
import { HANDLING_DAYS } from './shipping.js';

// Sabit tarihli resmi tatiller (AA-GG) ve yarım günler.
const FIXED = ['01-01', '04-23', '05-01', '05-19', '07-15', '08-30', '10-29'];
const FIXED_HALF = ['10-28'];
// Dini bayramlar (arife yarım gün dahil). Kaynak: 2026 İş Bankası resmi tatil takvimi, 2027 CNN Türk (Diyanet takvimi).
export const RELIGIOUS = {
  2026: [
    '2026-03-19', '2026-03-20', '2026-03-21', '2026-03-22', // Ramazan Bayramı (19 Mart arife)
    '2026-05-26', '2026-05-27', '2026-05-28', '2026-05-29', '2026-05-30', // Kurban Bayramı (26 Mayıs arife)
  ],
  2027: [
    '2027-03-08', '2027-03-09', '2027-03-10', '2027-03-11', // Ramazan Bayramı (8 Mart arife)
    '2027-05-15', '2027-05-16', '2027-05-17', '2027-05-18', '2027-05-19', // Kurban Bayramı (15 Mayıs arife)
  ],
};

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const DAYS = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

/** Verilen anın İstanbul'daki takvim günü (UTC gece yarısı Date olarak). */
export function istanbulDay(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(now).map((x) => [x.type, x.value])
  );
  return new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)));
}

/** Gün iş günü mü? Tatil tablosu olmayan yıl için null (bilinmiyor). */
export function isBusinessDay(d) {
  const y = d.getUTCFullYear();
  if (!RELIGIOUS[y]) return null;
  const wd = d.getUTCDay();
  if (wd === 0 || wd === 6) return false;
  const md = iso(d).slice(5);
  return !FIXED.includes(md) && !FIXED_HALF.includes(md) && !RELIGIOUS[y].includes(iso(d));
}

/** Bugünden sonraki `days`'inci iş günü (Date, UTC gece yarısı) ya da null. */
export function shipByDate(now = new Date(), days = HANDLING_DAYS.max) {
  const d = istanbulDay(now);
  let left = days;
  for (let guard = 0; left > 0 && guard < 60; guard++) {
    d.setUTCDate(d.getUTCDate() + 1);
    const b = isBusinessDay(d);
    if (b === null) return null;
    if (b) left--;
  }
  return left > 0 ? null : d;
}

/** "21 Aralık, Pazartesi" */
export const shipDateText = (d) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${DAYS[d.getUTCDay()]}`;

/** Ürün sayfası satırı ya da (tarih hesaplanamazsa) null. */
export function shipBySentence(now = new Date(), days = HANDLING_DAYS.max) {
  const d = shipByDate(now, days);
  return d ? { lead: 'Bugün havale ederseniz en geç', date: shipDateText(d), tail: 'kargoda.' } : null;
}
