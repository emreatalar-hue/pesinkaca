// marintek.store tam tarama takvimi (Emre'nin kararı, 2026-12-21): Pazartesi, Çarşamba, Cuma 15:00 (Europe/Istanbul).
// MARINTEK_SCHEDULE ile değiştirilebilir: "1,3,5@15:00" (gün numaraları: 1 = Pazartesi ... 7 = Pazar).
// Kaçırılan dilim (sunucu o saatte kapalıydı): açılışta / bir sonraki kontrolde bir kez çalışır; sonraki dilime CATCHUP_GAP_H
// saatten az kaldıysa telafi yapılmaz, sonraki dilim beklenir. Başarısız (geçersiz) tarama aynı
// dilim için en çok MAX_ATTEMPTS kez, en az RETRY_MIN dakika arayla yeniden denenir. Saf işlevler (testler doğrudan kullanır).

export const TZ = 'Europe/Istanbul';
export const DEFAULT_SCHEDULE = '1,3,5@15:00';
export const MAX_ATTEMPTS = 3;
export const RETRY_MIN = 60;
// Kaçırılan dilimin telafi taraması, sonraki dilime bundan az kaldıysa başlamaz (iki ~2 saatlik tarama üst üste gelmesin).
export const CATCHUP_GAP_H = 4;

/** "1,3,5@15:00" → { days: [1, 3, 5], hour: 15, minute: 0 }; geçersizse varsayılan. */
export function parseSchedule(s = process.env.MARINTEK_SCHEDULE) {
  const m = /^\s*([1-7](?:\s*,\s*[1-7])*)\s*@\s*([01]?\d|2[0-3]):([0-5]\d)\s*$/.exec(String(s || ''));
  if (!m) return parseSchedule(DEFAULT_SCHEDULE);
  return { days: [...new Set(m[1].split(',').map((d) => Number(d.trim())))].sort(), hour: Number(m[2]), minute: Number(m[3]) };
}

// İstanbul yerel tarih parçaları (yıl, ay, gün, ISO gün numarası) ve UTC farkı (dakika).
const parts = (date, tz) => {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, weekday: 'short' });
  const o = Object.fromEntries(f.formatToParts(date).map((p) => [p.type, p.value]));
  const wd = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 }[o.weekday];
  const hour = Number(o.hour) % 24;
  const asUtc = Date.UTC(Number(o.year), Number(o.month) - 1, Number(o.day), hour, Number(o.minute), Number(o.second));
  return { y: Number(o.year), mo: Number(o.month), d: Number(o.day), wd, offsetMin: Math.round((asUtc - date.getTime()) / 60000) };
};

/** Yerel (tz) tarih + saat → Date. */
function localToDate(y, mo, d, hour, minute, tz) {
  const guess = new Date(Date.UTC(y, mo - 1, d, hour, minute));
  const off = parts(guess, tz).offsetMin;
  return new Date(guess.getTime() - off * 60000);
}

/** now'dan önceki (ya da now'a eşit) en son takvim dilimi (Date). */
export function lastSlot(now = new Date(), sched = parseSchedule(), tz = TZ) {
  for (let back = 0; back <= 8; back++) {
    const day = new Date(now.getTime() - back * 86400000);
    const p = parts(day, tz);
    if (!sched.days.includes(p.wd)) continue;
    const slot = localToDate(p.y, p.mo, p.d, sched.hour, sched.minute, tz);
    if (slot.getTime() <= now.getTime()) return slot;
  }
  return null;
}

/** now'dan sonraki ilk takvim dilimi (Date). */
export function nextSlot(now = new Date(), sched = parseSchedule(), tz = TZ) {
  for (let fwd = 0; fwd <= 8; fwd++) {
    const day = new Date(now.getTime() + fwd * 86400000);
    const p = parts(day, tz);
    if (!sched.days.includes(p.wd)) continue;
    const slot = localToDate(p.y, p.mo, p.d, sched.hour, sched.minute, tz);
    if (slot.getTime() > now.getTime()) return slot;
  }
  return null;
}

/**
 * Tarama zamanı geldi mi? scans: son taramalar [{ started_at, status }] (yeniden eskiye). Son dilimden sonra başlamış 'done' ya da
 * sürmekte olan ('running', son 6 saat) bir tarama varsa hayır; dilimden sonra MAX_ATTEMPTS deneme yapılmışsa ya da son deneme
 * RETRY_MIN dakikadan yeniyse hayır. Dönüş: { due, slot, reason }.
 */
export function marintekDue(now = new Date(), scans = [], sched = parseSchedule(), tz = TZ) {
  const slot = lastSlot(now, sched, tz);
  if (!slot) return { due: false, slot: null, reason: 'takvim dilimi yok' };
  const since = (scans || []).filter((s) => new Date(s.started_at).getTime() >= slot.getTime());
  if (since.some((s) => s.status === 'done')) return { due: false, slot, reason: 'bu dilimin taraması yapıldı' };
  if (since.some((s) => s.status === 'running' && now.getTime() - new Date(s.started_at).getTime() < 6 * 3600_000)) return { due: false, slot, reason: 'tarama sürüyor' };
  if (since.length >= MAX_ATTEMPTS) return { due: false, slot, reason: `bu dilimde ${since.length} deneme yapıldı` };
  const last = since.reduce((t, s) => Math.max(t, new Date(s.started_at).getTime()), 0);
  if (last && now.getTime() - last < RETRY_MIN * 60_000) return { due: false, slot, reason: 'son denemeden beri bekleniyor' };
  const late = now.getTime() - slot.getTime() > 10 * 60_000;
  if (late) {
    const next = nextSlot(now, sched, tz);
    if (next && next.getTime() - now.getTime() < CATCHUP_GAP_H * 3600_000) return { due: false, slot, reason: `sonraki dilim ${CATCHUP_GAP_H} saatten yakın (${next.toISOString()}); o beklenir` };
  }
  return { due: true, slot, reason: since.length ? `yeniden deneme (${since.length + 1}. deneme)` : late ? 'kaçırılan dilim' : 'takvim' };
}
