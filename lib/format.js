export const priceText = (n) => Number(n).toLocaleString('tr-TR', { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 }) + ' TL';

/** Mobil şerit için kısa tarih: "14.12 21:20" (İstanbul saati). */
export function shortStamp(at) {
  const parts = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(at));
  const v = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${v.day}.${v.month} ${v.hour}:${v.minute}`;
}
