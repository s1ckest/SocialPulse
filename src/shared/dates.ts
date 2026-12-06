import type { DateRange } from './types.ts';

// All dates are "YYYY-MM-DD" strings handled in UTC so results never depend on the machine's time zone.
const toUtc = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const fromUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const DAY = 86_400_000;

export const addDays = (iso: string, n: number) => fromUtc(toUtc(iso) + n * DAY);
/** Inclusive day count of a range. */
export const rangeDays = (r: DateRange) => Math.round((toUtc(r.to) - toUtc(r.from)) / DAY) + 1;
/** 0 = Monday … 6 = Sunday. */
export const weekdayIndex = (iso: string) => (new Date(toUtc(iso)).getUTCDay() + 6) % 7;
export const weekStart = (iso: string) => addDays(iso, -weekdayIndex(iso));
export const inRange = (iso: string, r: DateRange) => { const d = iso.slice(0, 10); return d >= r.from && d <= r.to; };
export const isIsoDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && fromUtc(toUtc(s)) === s;

/** The period of equal length that ends the day before `r` starts. */
export function previousPeriod(r: DateRange): DateRange {
  const to = addDays(r.from, -1);
  return { from: addDays(to, -(rangeDays(r) - 1)), to };
}

export function eachDay(r: DateRange): string[] {
  const out: string[] = [];
  for (let d = r.from; d <= r.to; d = addDays(d, 1)) out.push(d);
  return out;
}

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** Four-hour blocks: enough posts land in each to compare, unlike 24 hourly buckets. */
export const TIME_BLOCKS = ['00:00–03:59', '04:00–07:59', '08:00–11:59', '12:00–15:59', '16:00–19:59', '20:00–23:59'];
export const timeBlockIndex = (publishedAt: string) => (publishedAt.length > 10 ? Math.floor(+publishedAt.slice(11, 13) / 4) : -1);
