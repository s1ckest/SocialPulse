import { describe, expect, it } from 'vitest';
import { buildAnalytics } from '../src/shared/analytics.ts';
import { CORRELATION_CAVEAT } from '../src/shared/insights.ts';
import type { Account, Daily, Post } from '../src/shared/types.ts';

const accounts: Account[] = [
  { id: 1, name: 'Shop IG', platform: 'instagram', createdAt: '' },
  { id: 2, name: 'Shop TT', platform: 'tiktok', createdAt: '' },
];
let nextId = 1;
const post = (o: Partial<Post>): Post => ({
  id: nextId++, accountId: 1, datasetId: 1, externalId: null, publishedAt: '2026-03-02T10:00', format: null, caption: null, url: null,
  campaign: null, impressions: null, reach: null, likes: null, comments: null, shares: null, saves: null, ...o,
});
const daily = (accountId: number, date: string, followers: number): Daily => ({ id: nextId++, accountId, datasetId: 1, date, followers, newFollowers: null, impressions: null, reach: null, profileViews: null });

const range = { from: '2026-03-01', to: '2026-03-14' };
const compare = { from: '2026-02-15', to: '2026-02-28' };

describe('buildAnalytics', () => {
  // Current period: 6 Reels (Mon 09:00, 50 eng / 1000 reach) and 6 Images (Wed 18:00, 20 eng / 1000 reach).
  // Previous period: 5 Images, 10 eng / 1000 reach.
  const posts: Post[] = [
    ...Array.from({ length: 6 }, (_, i) => post({ publishedAt: `2026-03-0${i % 2 ? 2 : 9}T09:00`, format: 'Reel', reach: 1000, impressions: 1500, likes: 40, comments: 10, campaign: 'Spring' })),
    ...Array.from({ length: 6 }, (_, i) => post({ publishedAt: `2026-03-${i % 2 ? '04' : '11'}T18:00`, format: 'Image', reach: 1000, impressions: 1200, likes: 20, accountId: 2 })),
    ...Array.from({ length: 5 }, () => post({ publishedAt: '2026-02-20T12:00', format: 'Image', reach: 1000, likes: 10 })),
    post({ publishedAt: '2026-04-01', likes: 999, reach: 1 }), // outside both periods
  ];
  const d = [daily(1, '2026-03-01', 1000), daily(1, '2026-03-14', 1100), daily(2, '2026-03-01', 500), daily(2, '2026-03-14', 450), daily(1, '2026-02-15', 900), daily(1, '2026-02-28', 1000)];
  const a = buildAnalytics({ accounts, posts, daily: d, range, compare });

  it('summarises only posts inside the range', () => {
    expect(a.current.posts).toBe(12);
    expect(a.current.engagements).toEqual({ value: 6 * 50 + 6 * 20, n: 12 });
    expect(a.current.reach).toEqual({ value: 12000, n: 12 });
    expect(a.current.erReach.value).toBeCloseTo(420 / 12000 * 100, 10);
    expect(a.current.erImpressions.value).toBeCloseTo(420 / (6 * 1500 + 6 * 1200) * 100, 10);
    expect(a.current.avgEngagements).toBe(35);
    expect(a.current.saves).toEqual({ value: null, n: 0 });
    expect(a.current.postsPerWeek).toBe(6);
  });

  it('compares with the previous period', () => {
    expect(a.previous!.posts).toBe(5);
    expect(a.deltas.posts).toEqual({ current: 12, previous: 5, diff: 7, pct: 140 });
    expect(a.deltas.erReach.previous).toBe(1);
    expect(a.deltas.erReach.diff).toBeCloseTo(2.5, 10);
    expect(a.deltas.saves.pct).toBeNull();
  });

  it('adds follower growth across accounts', () => {
    expect(a.current.followerChange).toBe(100 - 50);
    expect(a.current.followersEnd).toBe(1550);
    expect(a.current.followerGrowthPct).toBeCloseTo(50 / 1500 * 100, 10);
    expect(a.growth.map((g) => [g.name, g.current.change, g.previous?.change])).toEqual([['Shop IG', 100, 100], ['Shop TT', -50, null]]);
    expect(a.current.erFollowers.n).toBe(12);
  });

  it('breaks down by format, weekday and time block', () => {
    expect(a.formats.map((f) => [f.key, f.posts, f.erReach])).toEqual([['Image', 6, 2], ['Reel', 6, 5]]);
    expect(a.weekdays.find((w) => w.key === 'Monday')!.posts).toBe(6);
    expect(a.weekdays.find((w) => w.key === 'Wednesday')!.posts).toBe(6);
    expect(a.timeBlocks.map((t) => t.posts)).toEqual([0, 0, 6, 0, 6, 0]);
    expect(a.campaigns).toHaveLength(1);
    expect(a.topByRate[0].format).toBe('Reel');
    expect(a.topByRate[0].accountName).toBe('Shop IG');
  });

  it('reports which metrics exist', () => {
    expect(a.availability).toMatchObject({ reach: true, saves: false, shares: false, postTimes: true, formats: true, followers: true, profileViews: false });
  });

  it('writes deterministic insights with a correlation caveat', () => {
    const byId = Object.fromEntries(a.insights.map((i) => [i.id, i]));
    expect(byId.period.kind).toBe('finding');
    expect(byId.period.title).toBe('Engagement rate by reach rose: 3.50% vs 1.00%');
    expect(byId.format.title).toBe('Reel posts had the highest engagement rate by reach');
    expect(byId.format.caveat).toBe(CORRELATION_CAVEAT);
    expect(byId.weekday.title).toBe('Posts published on Monday had the highest engagement rate by reach');
    expect(byId.followers.title).toBe('Followers grew by 50 (+3.3%)');
    expect(byId.campaigns.title).toBe('Campaign posts: 5.00% vs 2.00% for other posts');
    expect(buildAnalytics({ accounts, posts, daily: d, range, compare }).insights).toEqual(a.insights);
  });

  it('flags a comparison where an account has no posts in one period', () => {
    expect(a.coverage).toEqual([{ accountId: 1, name: 'Shop IG', current: 6, previous: 5 }, { accountId: 2, name: 'Shop TT', current: 6, previous: 0 }]);
    const c = a.insights.find((i) => i.id === 'coverage')!;
    expect(c.kind).toBe('limit');
    expect(c.detail).toContain('No posts in the comparison period for: Shop TT.');
    const one = buildAnalytics({ accounts: [accounts[0]], posts: posts.filter((p) => p.accountId === 1), daily: d, range, compare });
    expect(one.insights.some((i) => i.id === 'coverage')).toBe(false);
  });

  it('says when there is not enough data instead of guessing', () => {
    const thin = buildAnalytics({ accounts, posts: posts.slice(0, 3), daily: [], range, compare });
    const byId = Object.fromEntries(thin.insights.map((i) => [i.id, i]));
    expect(byId.period).toMatchObject({ kind: 'limit', title: 'Not enough posts to compare periods' });
    expect(byId.format.kind).toBe('limit');
    expect(byId.weekday.kind).toBe('limit');
    expect(byId.followers.kind).toBe('limit');
    expect(thin.insights.some((i) => i.kind === 'finding' && i.id !== 'top-post')).toBe(false);
  });

  it('handles an empty range', () => {
    const empty = buildAnalytics({ accounts, posts: [], daily: [], range, compare: null });
    expect(empty.previous).toBeNull();
    expect(empty.current.erReach.value).toBeNull();
    expect(empty.insights).toEqual([expect.objectContaining({ id: 'no-posts', kind: 'limit' })]);
    expect(empty.trend.points).toHaveLength(14);
  });

  it('defaults the comparison to the previous period of equal length', () => {
    expect(buildAnalytics({ accounts, posts, daily: d, range }).compare).toEqual({ from: '2026-02-15', to: '2026-02-28' });
  });
});
