// Fixed locale so reports, CSVs and tests read the same on every machine.
const nf0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

export const fmtInt = (v: number | null | undefined) => (v == null ? '–' : nf0.format(v));
export const fmtCompact = (v: number | null | undefined) => (v == null ? '–' : Math.abs(v) < 10_000 ? nf0.format(v) : compact.format(v));
export const fmtDec = (v: number | null | undefined) => (v == null ? '–' : nf1.format(v));
export const fmtPct = (v: number | null | undefined, digits = 2) => (v == null ? '–' : `${v.toFixed(digits)}%`);
export const fmtSignedPct = (v: number | null | undefined) => (v == null ? '–' : `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toFixed(1)}%`);
export const fmtSignedInt = (v: number | null | undefined) => (v == null ? '–' : `${v > 0 ? '+' : v < 0 ? '−' : '±'}${nf0.format(Math.abs(v))}`);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2026-03-05" → "Mar 5, 2026"; with time → "Mar 5, 2026, 14:30". */
export function fmtDate(iso: string | null | undefined, withYear = true): string {
  if (!iso) return '–';
  const s = `${MONTHS[+iso.slice(5, 7) - 1]} ${+iso.slice(8, 10)}${withYear ? `, ${iso.slice(0, 4)}` : ''}`;
  return iso.length > 10 ? `${s}, ${iso.slice(11, 16)}` : s;
}
export const fmtRange = (r: { from: string; to: string }) => `${fmtDate(r.from)} – ${fmtDate(r.to)}`;
