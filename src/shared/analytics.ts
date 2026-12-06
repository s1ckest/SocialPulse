import { previousPeriod, inRange, rangeDays } from './dates.ts';
import {
  audienceSeries, byCampaign, byFormat, byTimeBlock, byWeekday, engagementRate, engagementRateByFollowers, engagements,
  followerGrowth, percentChange, postTrend, ratio, sumMetric, topPosts,
  type AudiencePoint, type GroupStat, type Growth, type Sum, type TrendPoint,
} from './metrics.ts';
import { buildInsights, type Insight } from './insights.ts';
import type { Account, Daily, DateRange, Post } from './types.ts';

export interface PostRow extends Post { accountName: string; engagements: number | null; erReach: number | null; erImpressions: number | null }

export const toPostRow = (p: Post, accountName: string): PostRow => {
  const e = engagements(p);
  return { ...p, accountName, engagements: e, erReach: ratio(e, p.reach), erImpressions: ratio(e, p.impressions) };
};

export interface Summary {
  posts: number;
  postsPerWeek: number;
  impressions: Sum; reach: Sum; likes: Sum; comments: Sum; shares: Sum; saves: Sum;
  engagements: Sum;
  avgEngagements: number | null;
  erReach: Sum; erImpressions: Sum; erFollowers: Sum;
  followersEnd: number | null;
  followerChange: number | null;
  followerGrowthPct: number | null;
}

export const KPI_KEYS = ['posts', 'impressions', 'reach', 'engagements', 'likes', 'comments', 'shares', 'saves', 'avgEngagements', 'erReach', 'erImpressions', 'erFollowers', 'followerChange', 'followersEnd'] as const;
export type KpiKey = (typeof KPI_KEYS)[number];

export const kpiValue = (s: Summary, k: KpiKey): number | null => {
  const v = s[k];
  return typeof v === 'number' || v === null ? v : v.value;
};

export interface Delta { current: number | null; previous: number | null; diff: number | null; pct: number | null }

export interface AccountGrowth { accountId: number; name: string; platform: string; current: Growth; previous: Growth | null }

export interface Availability {
  impressions: boolean; reach: boolean; likes: boolean; comments: boolean; shares: boolean; saves: boolean;
  engagements: boolean; postTimes: boolean; formats: boolean; campaigns: boolean;
  followers: boolean; newFollowers: boolean; accountImpressions: boolean; accountReach: boolean; profileViews: boolean;
}

export interface Analytics {
  range: DateRange;
  compare: DateRange | null;
  current: Summary;
  previous: Summary | null;
  deltas: Record<KpiKey, Delta>;
  availability: Availability;
  trend: { granularity: 'day' | 'week'; points: TrendPoint[] };
  /** The comparison period's trend, bucketed the same way, aligned by position. */
  previousTrend: TrendPoint[] | null;
  audience: AudiencePoint[];
  growth: AccountGrowth[];
  formats: GroupStat[];
  weekdays: GroupStat[];
  timeBlocks: GroupStat[];
  campaigns: GroupStat[];
  topByRate: PostRow[];
  topByEngagements: PostRow[];
  /** Posts per account in each period: shows when a comparison is uneven because an account has no data in one period. */
  coverage: { accountId: number; name: string; current: number; previous: number }[];
  insights: Insight[];
}

export interface AnalyticsInput {
  accounts: Account[];
  posts: Post[];
  daily: Daily[];
  range: DateRange;
  /** null = no comparison; omitted = previous period of equal length. */
  compare?: DateRange | null;
}

function summarize(posts: Post[], dailyByAccount: Map<number, Daily[]>, range: DateRange): Summary {
  const eng = sumMetric(posts, engagements);
  const growths = [...dailyByAccount.values()].map((d) => followerGrowth(d, range));
  const changes = growths.filter((g) => g.change != null);
  const withStart = changes.filter((g) => g.start != null);
  const ends = growths.filter((g) => g.end != null);

  // Followers-based rate per account, then weighted by post count across accounts.
  let erfTotal = 0, erfN = 0;
  for (const [accountId, d] of dailyByAccount) {
    const r = engagementRateByFollowers(posts.filter((p) => p.accountId === accountId), d);
    if (r.value != null) { erfTotal += r.value * r.n; erfN += r.n; }
  }

  return {
    posts: posts.length,
    postsPerWeek: (posts.length / rangeDays(range)) * 7,
    impressions: sumMetric(posts, (p) => p.impressions),
    reach: sumMetric(posts, (p) => p.reach),
    likes: sumMetric(posts, (p) => p.likes),
    comments: sumMetric(posts, (p) => p.comments),
    shares: sumMetric(posts, (p) => p.shares),
    saves: sumMetric(posts, (p) => p.saves),
    engagements: eng,
    avgEngagements: eng.n ? eng.value! / eng.n : null,
    erReach: engagementRate(posts, 'reach'),
    erImpressions: engagementRate(posts, 'impressions'),
    erFollowers: { value: erfN ? erfTotal / erfN : null, n: erfN },
    followersEnd: ends.length ? ends.reduce((s, g) => s + g.end!, 0) : null,
    followerChange: changes.length ? changes.reduce((s, g) => s + g.change!, 0) : null,
    followerGrowthPct: withStart.length ? ratio(withStart.reduce((s, g) => s + g.change!, 0), withStart.reduce((s, g) => s + g.start!, 0)) : null,
  };
}

/** Every number on the dashboard and in reports comes from here, computed only from imported rows. */
export function buildAnalytics({ accounts, posts, daily, range, compare }: AnalyticsInput): Analytics {
  const cmp = compare === undefined ? previousPeriod(range) : compare;
  const names = new Map(accounts.map((a) => [a.id, a.name]));
  const dailyByAccount = new Map<number, Daily[]>();
  for (const a of accounts) dailyByAccount.set(a.id, []);
  for (const d of daily) dailyByAccount.get(d.accountId)?.push(d);
  for (const rows of dailyByAccount.values()) rows.sort((a, b) => a.date.localeCompare(b.date));

  const cur = posts.filter((p) => inRange(p.publishedAt, range));
  const prev = cmp ? posts.filter((p) => inRange(p.publishedAt, cmp)) : [];
  const current = summarize(cur, dailyByAccount, range);
  const previous = cmp ? summarize(prev, dailyByAccount, cmp) : null;

  const deltas = Object.fromEntries(KPI_KEYS.map((k) => {
    const c = kpiValue(current, k), p = previous ? kpiValue(previous, k) : null;
    return [k, { current: c, previous: p, diff: c != null && p != null ? c - p : null, pct: percentChange(p, c) }];
  })) as Record<KpiKey, Delta>;

  const dailyInRange = daily.filter((d) => inRange(d.date, range));
  const has = (k: keyof Post) => cur.some((p) => p[k] != null);
  const availability: Availability = {
    impressions: has('impressions'), reach: has('reach'), likes: has('likes'), comments: has('comments'), shares: has('shares'), saves: has('saves'),
    engagements: current.engagements.n > 0,
    postTimes: cur.some((p) => p.publishedAt.length > 10),
    formats: has('format'), campaigns: has('campaign'),
    followers: dailyInRange.some((d) => d.followers != null),
    newFollowers: dailyInRange.some((d) => d.newFollowers != null),
    accountImpressions: dailyInRange.some((d) => d.impressions != null),
    accountReach: dailyInRange.some((d) => d.reach != null),
    profileViews: dailyInRange.some((d) => d.profileViews != null),
  };

  const trend = postTrend(cur, range);
  const rows = cur.map((p) => toPostRow(p, names.get(p.accountId) ?? ''));

  const partial = {
    range, compare: cmp, current, previous, deltas, availability, trend,
    previousTrend: cmp ? postTrend(prev, cmp).points : null,
    audience: audienceSeries([...dailyByAccount.values()], range),
    growth: accounts.filter((a) => dailyByAccount.get(a.id)!.length).map((a) => ({
      accountId: a.id, name: a.name, platform: a.platform,
      current: followerGrowth(dailyByAccount.get(a.id)!, range),
      previous: cmp ? followerGrowth(dailyByAccount.get(a.id)!, cmp) : null,
    })),
    formats: byFormat(cur),
    weekdays: byWeekday(cur),
    timeBlocks: availability.postTimes ? byTimeBlock(cur) : [],
    campaigns: byCampaign(cur),
    topByRate: topPosts(rows, 'erReach', 10),
    topByEngagements: topPosts(rows, 'engagements', 10),
    coverage: accounts.map((a) => ({ accountId: a.id, name: a.name, current: cur.filter((p) => p.accountId === a.id).length, previous: prev.filter((p) => p.accountId === a.id).length })),
  };
  return { ...partial, insights: buildInsights(partial, cur) };
}

export interface ReportSnapshot {
  config: import('./types.ts').ReportConfig;
  generatedAt: string;
  accounts: Pick<Account, 'id' | 'name' | 'platform'>[];
  analytics: Analytics;
}

export const KPI_LABELS: Record<KpiKey, { label: string; kind: 'int' | 'rate' | 'dec'; help: string }> = {
  posts: { label: 'Posts published', kind: 'int', help: 'Posts with a publish date in the period.' },
  impressions: { label: 'Impressions / views', kind: 'int', help: 'Sum over posts that report impressions or views.' },
  reach: { label: 'Reach', kind: 'int', help: 'Sum of post reach. People who saw several posts are counted once per post.' },
  engagements: { label: 'Engagements', kind: 'int', help: 'Likes + comments + shares + saves, using the columns present in your data.' },
  likes: { label: 'Likes', kind: 'int', help: 'Sum of likes or reactions.' },
  comments: { label: 'Comments', kind: 'int', help: 'Sum of comments.' },
  shares: { label: 'Shares', kind: 'int', help: 'Sum of shares.' },
  saves: { label: 'Saves', kind: 'int', help: 'Sum of saves.' },
  avgEngagements: { label: 'Avg. engagements per post', kind: 'dec', help: 'Engagements ÷ posts that report at least one interaction.' },
  erReach: { label: 'Engagement rate (reach)', kind: 'rate', help: 'Total engagements ÷ total reach × 100, over posts with both values.' },
  erImpressions: { label: 'Engagement rate (impressions)', kind: 'rate', help: 'Total engagements ÷ total impressions × 100, over posts with both values.' },
  erFollowers: { label: 'Engagement rate (followers)', kind: 'rate', help: 'Average of each post’s engagements ÷ followers on its publish day × 100.' },
  followerChange: { label: 'Net follower change', kind: 'int', help: 'Followers at the end of the period minus the start, or the sum of daily net new followers.' },
  followersEnd: { label: 'Followers at period end', kind: 'int', help: 'Latest follower total in the period, summed across the accounts that have follower data.' },
};
