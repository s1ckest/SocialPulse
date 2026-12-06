import { describe, expect, it } from 'vitest';
import {
  audienceSeries, byFormat, byTimeBlock, byWeekday, engagementRate, engagementRateByFollowers, engagements, followerGrowth,
  followersOn, groupStats, percentChange, postTrend, ratio, sumMetric, topPosts,
} from '../src/shared/metrics.ts';
import { previousPeriod, rangeDays, weekStart, weekdayIndex } from '../src/shared/dates.ts';
import type { DailyRecord, PostRecord } from '../src/shared/types.ts';

const post = (o: Partial<PostRecord>): PostRecord => ({
  externalId: null, publishedAt: '2026-03-02T10:00', format: null, caption: null, url: null, campaign: null,
  impressions: null, reach: null, likes: null, comments: null, shares: null, saves: null, ...o,
});
const day = (date: string, o: Partial<DailyRecord> = {}): DailyRecord => ({ date, followers: null, newFollowers: null, impressions: null, reach: null, profileViews: null, ...o });

describe('engagements', () => {
  it('adds likes, comments, shares and saves', () => {
    expect(engagements(post({ likes: 10, comments: 2, shares: 3, saves: 5 }))).toBe(20);
  });
  it('adds only the interactions present', () => {
    expect(engagements(post({ likes: 10, comments: 2 }))).toBe(12);
  });
  it('is null, not zero, when no interaction is present', () => {
    expect(engagements(post({ reach: 100 }))).toBeNull();
    expect(engagements(post({ likes: 0 }))).toBe(0);
  });
});

describe('ratio and percentChange', () => {
  it('computes percentages and refuses a zero or missing denominator', () => {
    expect(ratio(5, 200)).toBe(2.5);
    expect(ratio(5, 0)).toBeNull();
    expect(ratio(null, 10)).toBeNull();
    expect(ratio(5, null)).toBeNull();
  });
  it('percentChange', () => {
    expect(percentChange(100, 125)).toBe(25);
    expect(percentChange(200, 150)).toBe(-25);
    expect(percentChange(0, 10)).toBeNull();
    expect(percentChange(null, 10)).toBeNull();
    expect(percentChange(-10, -5)).toBe(50);
  });
});

describe('engagement rates', () => {
  const posts = [
    post({ likes: 30, comments: 10, reach: 1000, impressions: 2000 }), // 40 engagements
    post({ likes: 50, shares: 10, reach: 1000, impressions: 1000 }),   // 60
    post({ likes: 99 }),                                               // no reach: excluded
    post({ reach: 500 }),                                              // no engagements: excluded
  ];
  it('by reach is weighted: Σ engagements ÷ Σ reach', () => {
    expect(engagementRate(posts, 'reach')).toEqual({ value: 5, n: 2 }); // 100 / 2000
  });
  it('by impressions', () => {
    expect(engagementRate(posts, 'impressions').value).toBeCloseTo(100 / 3000 * 100, 10);
  });
  it('is null when no post has both values', () => {
    expect(engagementRate([post({ likes: 5 })], 'reach')).toEqual({ value: null, n: 0 });
  });
  it('by followers uses the follower count on or before the publish date', () => {
    const daily = [day('2026-03-01', { followers: 1000 }), day('2026-03-03', { followers: 2000 })];
    expect(followersOn(daily, '2026-03-02')).toBe(1000);
    expect(followersOn(daily, '2026-02-28')).toBeNull();
    const r = engagementRateByFollowers([post({ publishedAt: '2026-03-02T09:00', likes: 20 }), post({ publishedAt: '2026-03-04', likes: 20 }), post({ publishedAt: '2026-02-01', likes: 5 })], daily);
    expect(r).toEqual({ value: (2 + 1) / 2, n: 2 });
  });
});

describe('followerGrowth', () => {
  const range = { from: '2026-03-01', to: '2026-03-31' };
  it('uses first and last totals in the range', () => {
    const g = followerGrowth([day('2026-03-31', { followers: 1100 }), day('2026-02-28', { followers: 900 }), day('2026-03-01', { followers: 1000 }), day('2026-03-15', { followers: null })], range);
    expect(g).toEqual({ start: 1000, end: 1100, change: 100, pct: 10, method: 'totals', days: 2 });
  });
  it('falls back to summing daily net change', () => {
    const g = followerGrowth([day('2026-03-01', { newFollowers: 5 }), day('2026-03-02', { newFollowers: -2 }), day('2026-03-03', {})], range);
    expect(g).toMatchObject({ change: 3, method: 'net', days: 2, pct: null, start: null });
  });
  it('net change with one total gives a start value and percent', () => {
    const g = followerGrowth([day('2026-03-01', { newFollowers: 10 }), day('2026-03-02', { newFollowers: 10, followers: 220 })], range);
    expect(g).toMatchObject({ start: 200, end: 220, change: 20, pct: 10, method: 'net' });
  });
  it('reports none when there is no data', () => {
    expect(followerGrowth([], range)).toMatchObject({ change: null, method: 'none' });
  });
});

describe('grouping', () => {
  const mk = (n: number, o: Partial<PostRecord>) => Array.from({ length: n }, () => post(o));
  it('groupStats averages only posts with values and flags small samples', () => {
    const g = groupStats('x', [post({ likes: 10, reach: 100 }), post({ likes: 20, reach: 300 }), post({})]);
    expect(g).toMatchObject({ posts: 3, engagements: 30, avgEngagements: 15, avgReach: 200, erReach: 7.5, sufficient: false });
  });
  it('byFormat skips posts without a format and sorts by post count', () => {
    const g = byFormat([...mk(2, { format: 'Image' }), ...mk(5, { format: 'Reel' }), post({})]);
    expect(g.map((x) => [x.key, x.posts, x.sufficient])).toEqual([['Reel', 5, true], ['Image', 2, false]]);
  });
  it('byWeekday always returns Monday–Sunday in order', () => {
    const g = byWeekday([post({ publishedAt: '2026-03-01' }), post({ publishedAt: '2026-03-02T08:00' })]); // Sunday, Monday
    expect(g.map((x) => x.key)).toEqual(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']);
    expect(g[0].posts).toBe(1);
    expect(g[6].posts).toBe(1);
  });
  it('byTimeBlock ignores date-only posts', () => {
    const g = byTimeBlock([post({ publishedAt: '2026-03-02T03:59' }), post({ publishedAt: '2026-03-02T20:00' }), post({ publishedAt: '2026-03-02' })]);
    expect(g.map((x) => x.posts)).toEqual([1, 0, 0, 0, 0, 1]);
  });
});

describe('topPosts', () => {
  it('ranks by the metric and leaves out posts missing it', () => {
    const a = post({ likes: 10, reach: 100, caption: 'a' }); // 10%
    const b = post({ likes: 50, reach: 1000, caption: 'b' }); // 5%
    const c = post({ likes: 80, caption: 'c' }); // no reach
    expect(topPosts([a, b, c], 'erReach').map((p) => p.caption)).toEqual(['a', 'b']);
    expect(topPosts([a, b, c], 'engagements').map((p) => p.caption)).toEqual(['c', 'b', 'a']);
    expect(topPosts([a, b, c], 'engagements', 1)).toHaveLength(1);
  });
});

describe('trends and dates', () => {
  it('rangeDays, previousPeriod, weekday and weekStart', () => {
    expect(rangeDays({ from: '2026-03-01', to: '2026-03-31' })).toBe(31);
    expect(previousPeriod({ from: '2026-03-01', to: '2026-03-31' })).toEqual({ from: '2026-01-29', to: '2026-02-28' });
    expect(weekdayIndex('2026-03-02')).toBe(0);
    expect(weekStart('2026-03-08')).toBe('2026-03-02');
  });
  it('daily trend fills empty days and attributes posts to publish day', () => {
    const t = postTrend([post({ publishedAt: '2026-03-02T10:00', reach: 100, likes: 5 }), post({ publishedAt: '2026-03-02', reach: 300, likes: 15 })], { from: '2026-03-01', to: '2026-03-03' });
    expect(t.granularity).toBe('day');
    expect(t.points).toHaveLength(3);
    expect(t.points[0]).toMatchObject({ posts: 0, reach: 0, engagements: 0, erReach: null });
    expect(postTrend([post({ publishedAt: '2026-03-01' })], { from: '2026-03-01', to: '2026-03-01' }).points[0].reach).toBeNull();
    expect(t.points[1]).toMatchObject({ date: '2026-03-02', posts: 2, reach: 400, engagements: 20, erReach: 5 });
  });
  it('switches to weekly buckets past 31 days', () => {
    const t = postTrend([], { from: '2026-01-01', to: '2026-06-30' });
    expect(t.granularity).toBe('week');
    expect(t.points[0].date).toBe('2025-12-29');
  });
  it('sumMetric counts contributors', () => {
    expect(sumMetric([1, null, 3], (x) => x)).toEqual({ value: 4, n: 2 });
    expect(sumMetric([null], (x) => x)).toEqual({ value: null, n: 0 });
  });
});

describe('audienceSeries', () => {
  const range = { from: '2026-03-01', to: '2026-03-02' };
  it('sums accounts, but only reports follower totals on days every account has one', () => {
    const a = [day('2026-03-01', { followers: 100, newFollowers: 2 }), day('2026-03-02', { followers: 102 })];
    const b = [day('2026-03-01', { followers: 50, reach: 7 })];
    const s = audienceSeries([a, b], range);
    expect(s[0]).toMatchObject({ followers: 150, newFollowers: 2, reach: 7 });
    expect(s[1]).toMatchObject({ followers: null, newFollowers: null });
  });
});
