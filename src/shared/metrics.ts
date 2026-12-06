import { TIME_BLOCKS, WEEKDAYS, eachDay, inRange, rangeDays, timeBlockIndex, weekStart, weekdayIndex } from './dates.ts';
import type { DailyRecord, DateRange, PostRecord } from './types.ts';

/** Groups smaller than this are shown but never used to declare a "best" day, format or campaign. */
export const MIN_SAMPLE = 5;

export const INTERACTION_FIELDS = ['likes', 'comments', 'shares', 'saves'] as const;
export const COUNT_METRICS = ['impressions', 'reach', 'likes', 'comments', 'shares', 'saves'] as const;
export type CountMetric = (typeof COUNT_METRICS)[number];

export const FORMULAS = {
  engagements: 'Engagements = likes + comments + shares + saves (only the interaction columns present in your data are added)',
  erReach: 'Engagement rate by reach = total engagements ÷ total reach × 100, over posts that have both values',
  erImpressions: 'Engagement rate by impressions = total engagements ÷ total impressions × 100, over posts that have both values',
  erFollowers: 'Engagement rate by followers = average over posts of (post engagements ÷ followers on the day it was published × 100); needs daily follower data',
  followerGrowth: 'Follower growth = followers at the end of the period − followers at the start; growth % = change ÷ start × 100',
  change: 'Change % = (this period − comparison period) ÷ comparison period × 100',
} as const;

/** Sum of the interaction counts present on the post; null when none are present. */
export function engagements(p: Pick<PostRecord, (typeof INTERACTION_FIELDS)[number]>): number | null {
  let sum = 0, any = false;
  for (const k of INTERACTION_FIELDS) if (p[k] != null) { sum += p[k]!; any = true; }
  return any ? sum : null;
}

/** Percentage; null when the denominator is missing or zero, so no rate is ever invented. */
export const ratio = (num: number | null | undefined, den: number | null | undefined): number | null =>
  num == null || den == null || den <= 0 ? null : (num / den) * 100;

/** Percent change from `prev` to `curr`; null when there is no non-zero baseline. */
export const percentChange = (prev: number | null | undefined, curr: number | null | undefined): number | null =>
  prev == null || curr == null || prev === 0 ? null : ((curr - prev) / Math.abs(prev)) * 100;

export interface Sum { value: number | null; n: number }

/** Sum over posts that have the metric; `n` says how many contributed. */
export function sumMetric<T>(rows: T[], get: (r: T) => number | null): Sum {
  let value = 0, n = 0;
  for (const r of rows) { const v = get(r); if (v != null) { value += v; n++; } }
  return { value: n ? value : null, n };
}

/** Weighted engagement rate: Σ engagements ÷ Σ basis, over posts with both values. */
export function engagementRate(posts: PostRecord[], basis: 'reach' | 'impressions'): Sum {
  let eng = 0, den = 0, n = 0;
  for (const p of posts) {
    const e = engagements(p), d = p[basis];
    if (e != null && d != null && d > 0) { eng += e; den += d; n++; }
  }
  return { value: ratio(eng, den), n };
}

/** Follower count on or before `date` (latest earlier record) from a date-sorted series. */
export function followersOn(sortedDaily: DailyRecord[], date: string): number | null {
  let found: number | null = null;
  for (const d of sortedDaily) {
    if (d.date > date) break;
    if (d.followers != null) found = d.followers;
  }
  return found;
}

/** Average per-post engagements ÷ followers at publish time. Daily records must be one account's, sorted by date. */
export function engagementRateByFollowers(posts: PostRecord[], sortedDaily: DailyRecord[]): Sum {
  let total = 0, n = 0;
  for (const p of posts) {
    const r = ratio(engagements(p), followersOn(sortedDaily, p.publishedAt.slice(0, 10)));
    if (r != null) { total += r; n++; }
  }
  return { value: n ? total / n : null, n };
}

export interface Growth { start: number | null; end: number | null; change: number | null; pct: number | null; method: 'totals' | 'net' | 'none'; days: number }

/**
 * Follower growth inside a range for one account. Uses follower totals when the range has at least two,
 * otherwise sums daily net new followers. Never mixes the two.
 */
export function followerGrowth(daily: DailyRecord[], range: DateRange): Growth {
  const rows = daily.filter((d) => inRange(d.date, range)).sort((a, b) => a.date.localeCompare(b.date));
  const totals = rows.filter((d) => d.followers != null);
  if (totals.length >= 2) {
    const start = totals[0].followers!, end = totals.at(-1)!.followers!;
    return { start, end, change: end - start, pct: ratio(end - start, start), method: 'totals', days: totals.length };
  }
  const net = sumMetric(rows, (d) => d.newFollowers);
  if (net.n) {
    const end = totals.at(-1)?.followers ?? null;
    return { start: end != null ? end - net.value! : null, end, change: net.value, pct: end != null ? ratio(net.value, end - net.value!) : null, method: 'net', days: net.n };
  }
  return { start: null, end: totals.at(-1)?.followers ?? null, change: null, pct: null, method: 'none', days: 0 };
}

export interface GroupStat {
  key: string;
  posts: number;
  engagements: number | null;
  avgEngagements: number | null;
  avgReach: number | null;
  avgImpressions: number | null;
  erReach: number | null;
  erImpressions: number | null;
  /** True when the group has at least MIN_SAMPLE posts. */
  sufficient: boolean;
}

export function groupStats(key: string, posts: PostRecord[]): GroupStat {
  const eng = sumMetric(posts, engagements);
  const reach = sumMetric(posts, (p) => p.reach);
  const imp = sumMetric(posts, (p) => p.impressions);
  return {
    key, posts: posts.length,
    engagements: eng.value,
    avgEngagements: eng.n ? eng.value! / eng.n : null,
    avgReach: reach.n ? reach.value! / reach.n : null,
    avgImpressions: imp.n ? imp.value! / imp.n : null,
    erReach: engagementRate(posts, 'reach').value,
    erImpressions: engagementRate(posts, 'impressions').value,
    sufficient: posts.length >= MIN_SAMPLE,
  };
}

export function groupBy(posts: PostRecord[], keyOf: (p: PostRecord) => string | null, order?: string[]): GroupStat[] {
  const groups = new Map<string, PostRecord[]>();
  for (const k of order ?? []) groups.set(k, []);
  for (const p of posts) {
    const k = keyOf(p);
    if (k == null) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(p);
  }
  const stats = [...groups].map(([k, ps]) => groupStats(k, ps));
  return order ? stats : stats.sort((a, b) => b.posts - a.posts || a.key.localeCompare(b.key));
}

export const byFormat = (posts: PostRecord[]) => groupBy(posts, (p) => p.format);
export const byWeekday = (posts: PostRecord[]) => groupBy(posts, (p) => WEEKDAYS[weekdayIndex(p.publishedAt)], WEEKDAYS);
/** Only posts with a time of day count; date-only exports return all-empty blocks. */
export const byTimeBlock = (posts: PostRecord[]) => groupBy(posts, (p) => TIME_BLOCKS[timeBlockIndex(p.publishedAt)] ?? null, TIME_BLOCKS);
export const byCampaign = (posts: PostRecord[]) => groupBy(posts, (p) => p.campaign);

export type RankMetric = 'erReach' | 'erImpressions' | 'engagements' | 'reach' | 'impressions' | 'likes' | 'comments' | 'shares' | 'saves';

export function postValue(p: PostRecord, metric: RankMetric): number | null {
  if (metric === 'engagements') return engagements(p);
  if (metric === 'erReach') return ratio(engagements(p), p.reach);
  if (metric === 'erImpressions') return ratio(engagements(p), p.impressions);
  return p[metric];
}

/** Highest first; posts missing the metric are left out rather than ranked as zero. Ties keep the newer post first. */
export function topPosts<T extends PostRecord>(posts: T[], metric: RankMetric, limit = 10): T[] {
  return posts
    .filter((p) => postValue(p, metric) != null)
    .sort((a, b) => postValue(b, metric)! - postValue(a, metric)! || b.publishedAt.localeCompare(a.publishedAt))
    .slice(0, limit);
}

export interface TrendPoint {
  /** First day of the bucket. */
  date: string;
  posts: number;
  impressions: number | null;
  reach: number | null;
  engagements: number | null;
  erReach: number | null;
}

/** Post metrics per day (ranges up to 31 days) or per week, attributed to each post's publish date. */
export function postTrend(posts: PostRecord[], range: DateRange): { granularity: 'day' | 'week'; points: TrendPoint[] } {
  const granularity = rangeDays(range) > 31 ? 'week' : 'day';
  const bucket = (d: string) => (granularity === 'week' ? weekStart(d) : d);
  const keys = [...new Set(eachDay(range).map(bucket))];
  const groups = new Map(keys.map((k) => [k, [] as PostRecord[]]));
  for (const p of posts) if (inRange(p.publishedAt, range)) groups.get(bucket(p.publishedAt.slice(0, 10)))?.push(p);
  return {
    granularity,
    points: keys.map((date) => {
      const ps = groups.get(date)!;
      // A bucket with no posts contributed exactly zero; a bucket whose posts lack the metric stays unknown.
      const total = (get: (p: PostRecord) => number | null) => (ps.length ? sumMetric(ps, get).value : 0);
      return {
        date, posts: ps.length,
        impressions: total((p) => p.impressions),
        reach: total((p) => p.reach),
        engagements: total(engagements),
        erReach: engagementRate(ps, 'reach').value,
      };
    }),
  };
}

export interface AudiencePoint { date: string; followers: number | null; newFollowers: number | null; impressions: number | null; reach: number | null; profileViews: number | null }

/**
 * Daily account metrics summed across accounts. Follower totals are only summed on days where every
 * account in the series reports a total (carrying each account's latest known value forward would hide gaps).
 */
export function audienceSeries(dailyByAccount: DailyRecord[][], range: DateRange): AudiencePoint[] {
  const days = eachDay(range);
  const maps = dailyByAccount.map((rows) => new Map(rows.map((r) => [r.date, r])));
  const withTotals = maps.filter((m) => [...m.values()].some((r) => r.followers != null && inRange(r.date, range)));
  const sum = (date: string, k: keyof Omit<DailyRecord, 'date'>, from = maps) => sumMetric(from.map((m) => m.get(date)).filter(Boolean) as DailyRecord[], (r) => r[k]);
  return days.map((date) => {
    const f = sum(date, 'followers', withTotals);
    return {
      date,
      followers: withTotals.length && f.n === withTotals.length ? f.value : null,
      newFollowers: sum(date, 'newFollowers').value,
      impressions: sum(date, 'impressions').value,
      reach: sum(date, 'reach').value,
      profileViews: sum(date, 'profileViews').value,
    };
  });
}

/** Days with at least one post, and the median gap: tells a user how regularly they publish. */
export function postingCadence(posts: PostRecord[], range: DateRange) {
  const days = rangeDays(range);
  return { postsPerWeek: posts.length ? (posts.length / days) * 7 : 0, activeDays: new Set(posts.map((p) => p.publishedAt.slice(0, 10))).size, days };
}
