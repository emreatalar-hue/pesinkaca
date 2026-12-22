// Saçar Makina tarama takvimi (Emre'nin kararı, 2026-12-22): Pazartesi, Çarşamba, Cuma 15:00 (Europe/Istanbul). SACAR_SCHEDULE ile
// değiştirilebilir ("1,3,5@15:00"). Kaçırılan dilim, deneme sayısı ve telafi kuralları marintek ile aynıdır (lib/sync/marintek-schedule.js).
import { parseSchedule, marintekDue, TZ } from './marintek-schedule.js';

export const DEFAULT_SCHEDULE = '1,3,5@15:00';
export const sacarSchedule = (s = process.env.SACAR_SCHEDULE) => parseSchedule(s || DEFAULT_SCHEDULE);
/** Tarama zamanı geldi mi: { due, slot, reason } (scans: son taramalar, yeniden eskiye). */
export const sacarDue = (now = new Date(), scans = [], sched = sacarSchedule(), tz = TZ) => marintekDue(now, scans, sched, tz);
