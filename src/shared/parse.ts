import type { DateFormat } from './types.ts';

const MISSING = new Set(['', '-', '--', '—', 'n/a', 'na', 'null', 'none', 'nan', 'undefined']);

export type NumberResult = { value: number | null; error?: string };

/**
 * Parses a count from a CSV cell. Accepts "1,234", "1 234", "12.5K", "1.2M".
 * Empty and placeholder cells are missing (null), not zero.
 */
export function parseCount(raw: unknown): NumberResult {
  if (raw == null) return { value: null };
  if (typeof raw === 'number') return Number.isFinite(raw) && raw >= 0 ? { value: Math.round(raw) } : { value: null, error: 'must be a non-negative number' };
  const s = String(raw).trim().toLowerCase();
  if (MISSING.has(s)) return { value: null };
  const m = /^(-?)(\d+(?:\.\d+)?)\s*([kmb]?)$/.exec(s.replace(/[,\s_]/g, '').replace(/^"|"$/g, ''));
  if (!m) return { value: null, error: `"${String(raw).trim()}" is not a number` };
  if (m[1]) return { value: null, error: 'cannot be negative' };
  const mult = m[3] === 'k' ? 1e3 : m[3] === 'm' ? 1e6 : m[3] === 'b' ? 1e9 : 1;
  return { value: Math.round(Number(m[2]) * mult) };
}

/** Like parseCount but allows negatives (net follower change can drop below zero). */
export function parseSigned(raw: unknown): NumberResult {
  const s = raw == null ? '' : String(raw).trim();
  if (/^[-−]/.test(s)) {
    const r = parseCount(s.slice(1));
    return r.value == null ? r : { value: r.value === 0 ? 0 : -r.value };
  }
  return parseCount(s.replace(/^\+/, ''));
}

export const textOrNull = (raw: unknown) => {
  const s = raw == null ? '' : String(raw).trim();
  return MISSING.has(s.toLowerCase()) ? null : s;
};

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad = (n: number) => String(n).padStart(2, '0');

export interface ParsedDate { date: string; time: string | null }

function validYmd(y: number, m: number, d: number): string | null {
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCMonth() === m - 1 ? `${y}-${pad(m)}-${pad(d)}` : null;
}

function parseTime(rest: string): string | null | undefined {
  const t = rest.trim().replace(/^t/i, '').trim();
  if (!t) return null;
  const m = /^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*(am|pm|a\.m\.|p\.m\.)?\s*(z|[+-]\d{2}:?\d{2}|utc|gmt)?$/i.exec(t);
  if (!m) return undefined;
  let h = Number(m[1]);
  const min = Number(m[2]);
  const ap = m[3]?.toLowerCase().replace(/\./g, '');
  if (ap) { if (h < 1 || h > 12) return undefined; h = (h % 12) + (ap === 'pm' ? 12 : 0); }
  if (h > 23 || min > 59) return undefined;
  return `${pad(h)}:${pad(min)}`;
}

/**
 * Parses the date formats found in platform exports into wall-clock date and time.
 * Times are kept as written (no time zone conversion), so weekday and hour match what the export shows.
 */
export function parseDate(raw: unknown, format: DateFormat = 'auto'): ParsedDate | null {
  if (raw == null) return null;
  const s = String(raw).trim().replace(/,/g, ' ').replace(/\s+/g, ' ');
  if (!s) return null;

  // Unix timestamps (seconds or milliseconds) are UTC.
  if (/^\d{10}(\d{3})?$/.test(s)) {
    const d = new Date(s.length === 10 ? Number(s) * 1000 : Number(s));
    return { date: d.toISOString().slice(0, 10), time: d.toISOString().slice(11, 16) };
  }

  let ymd: string | null = null;
  let rest = '';
  let m: RegExpExecArray | null;
  if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(.*)$/.exec(s))) {
    ymd = validYmd(+m[1], +m[2], +m[3]); rest = m[4];
  } else if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?!\d)(.*)$/.exec(s))) {
    const a = +m[1], b = +m[2], y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    const order = format === 'dmy' ? 'dmy' : format === 'mdy' ? 'mdy' : a > 12 ? 'dmy' : 'mdy';
    ymd = order === 'dmy' ? validYmd(y, b, a) : validYmd(y, a, b); rest = m[4];
  } else if ((m = /^([a-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)? (\d{4})(.*)$/i.exec(s))) {
    const mi = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase());
    ymd = mi < 0 ? null : validYmd(+m[3], mi + 1, +m[2]); rest = m[4];
  } else if ((m = /^(\d{1,2})[ -]([a-z]{3,9})\.?[ -](\d{4})(.*)$/i.exec(s))) {
    const mi = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase());
    ymd = mi < 0 ? null : validYmd(+m[3], mi + 1, +m[1]); rest = m[4];
  }
  if (!ymd) return null;
  const time = parseTime(rest);
  if (time === undefined) return null;
  return { date: ymd, time };
}

/** Looks at numeric "a/b/yyyy" dates to tell US (month first) from day-first order. */
export function detectDateOrder(values: unknown[]): 'mdy' | 'dmy' | 'ambiguous' | 'none' {
  let numeric = 0, firstBig = false, secondBig = false;
  for (const v of values) {
    const m = /^\s*(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/.exec(String(v ?? ''));
    if (!m) continue;
    numeric++;
    if (+m[1] > 12) firstBig = true;
    if (+m[2] > 12) secondBig = true;
  }
  if (!numeric) return 'none';
  if (firstBig && !secondBig) return 'dmy';
  if (secondBig && !firstBig) return 'mdy';
  return 'ambiguous';
}

const FORMAT_RULES: [RegExp, string][] = [
  [/reel/i, 'Reel'], [/carousel|album/i, 'Carousel'], [/stor(y|ies)/i, 'Story'], [/short/i, 'Short'],
  [/live/i, 'Live'], [/video/i, 'Video'], [/image|photo|picture/i, 'Image'], [/link/i, 'Link'], [/text|status/i, 'Text'],
];

/** Maps platform-specific post types ("IG reel", "Photos") onto a shared vocabulary. */
export function normalizeFormat(raw: string | null): string | null {
  if (!raw) return null;
  for (const [re, label] of FORMAT_RULES) if (re.test(raw)) return label;
  const t = raw.trim();
  return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
}
