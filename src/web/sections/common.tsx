import type { ReactNode } from 'react';
import { KPI_LABELS, type Analytics, type KpiKey, type PostRow } from '../../shared/analytics.ts';
import { fmtDate, fmtDec, fmtInt, fmtPct, fmtRange, fmtSignedInt } from '../../shared/format.ts';
import type { GroupStat } from '../../shared/metrics.ts';
import { PLATFORM_LABELS } from '../../shared/types.ts';
import type { SectionProps } from '../App.tsx';
import type { BarDatum, TrendDatum } from '../charts.tsx';
import { Delta, Empty, ErrorNote, Icon, Kpi, Loading } from '../ui.tsx';

export const fmtKpi = (k: KpiKey, v: number | null) => (k === 'followerChange' ? fmtSignedInt(v) : KPI_LABELS[k].kind === 'rate' ? fmtPct(v) : KPI_LABELS[k].kind === 'dec' ? fmtDec(v) : fmtInt(v));

export function KpiStrip({ a, keys, showEmpty = [] }: { a: Analytics; keys: KpiKey[]; showEmpty?: KpiKey[] }) {
  const visible = keys.filter((k) => a.deltas[k].current != null || a.deltas[k].previous != null || showEmpty.includes(k));
  return (
    // Even rows: 4 or fewer side by side, 5–6 as rows of 3, more as rows of 4.
    <div className="kpis" style={{ ['--cols' as string]: visible.length <= 4 ? visible.length : visible.length <= 6 ? 3 : 4 }}>
      {visible.map((k) => {
        const d = a.deltas[k];
        const rate = KPI_LABELS[k].kind === 'rate';
        return (
          <Kpi key={k} label={KPI_LABELS[k].label} help={KPI_LABELS[k].help} value={d.current == null ? null : fmtKpi(k, d.current)}
            delta={a.compare && k !== 'followerChange' ? <Delta pct={d.pct} diff={d.diff} unit={rate ? 'pts' : undefined} /> : undefined}
            foot={a.compare && d.previous != null ? <span>vs {k === 'followerChange' ? fmtSignedInt(d.previous) : fmtKpi(k, d.previous)}</span> : a.compare ? <span>no comparison data</span> : undefined} />
        );
      })}
    </div>
  );
}

export function PageHead({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-head">
      <div><h1 className="page-title">{title}</h1>{sub && <div className="page-sub">{sub}</div>}</div>
      {actions && <div className="actions">{actions}</div>}
    </div>
  );
}

export const scopeLine = (p: SectionProps, a?: Analytics | null) => {
  const names = p.filters.accountIds.length
    ? p.state.accounts.filter((x) => p.filters.accountIds.includes(x.id)).map((x) => `${x.name} (${PLATFORM_LABELS[x.platform]})`).join(', ')
    : p.state.accounts.length === 1 ? '1 account' : `All ${p.state.accounts.length} accounts`;
  const cmp = a?.compare ? `, compared with ${fmtRange(a.compare)}` : '';
  const camp = p.filters.campaign === '__untagged__' ? ', posts not in a campaign' : p.filters.campaign ? `, campaign “${p.filters.campaign}”` : '';
  return `${names}: ${fmtRange(p.filters.range)}${cmp}${camp}`;
};

/** Shared wrapper: shows the import prompt, loading and errors so each section only renders real data. */
export function WithAnalytics({ p, children }: { p: SectionProps; children: (a: Analytics) => ReactNode }) {
  const hasData = p.state.counts.posts > 0 || p.state.counts.daily > 0;
  if (!hasData) return <NoData p={p} />;
  const { data, error, loading, reload } = p.analytics;
  if (error) return <ErrorNote message={error} onRetry={reload} />;
  if (!data) return loading ? <Loading label="Calculating…" /> : <ErrorNote message="Fix the date filter to see results." />;
  return <div className={loading ? 'is-refreshing' : undefined} aria-busy={loading}>{children(data)}</div>;
}

export function NoData({ p }: { p: SectionProps }) {
  return (
    <div className="panel">
      <Empty title="No data yet" actions={<button type="button" className="btn btn-primary" onClick={() => p.go('data')}><Icon name="upload" />Import data</button>}>
        Import a CSV export from Instagram, Facebook, TikTok or another platform, or load the synthetic example dataset.
      </Empty>
    </div>
  );
}

export const rateOf = (a: Analytics) => (a.availability.reach ? 'erReach' : 'erImpressions') as 'erReach' | 'erImpressions';
export const rateName = (a: Analytics) => (a.availability.reach ? 'Engagement rate (reach)' : 'Engagement rate (impressions)');

export const toBars = (groups: GroupStat[], key: 'erReach' | 'erImpressions' | 'avgEngagements' | 'avgReach'): BarDatum[] =>
  groups.filter((g) => g.posts > 0).map((g) => ({ label: g.key, value: g[key], posts: g.posts, weak: !g.sufficient }));

/** Aligns the comparison series by position so day 1 sits over day 1. */
export function trendData(a: Analytics, get: (p: Analytics['trend']['points'][number]) => number | null): TrendDatum[] {
  return a.trend.points.map((p, i) => {
    const prev = a.previousTrend?.[i];
    return { date: p.date, current: get(p), previous: prev ? get(prev) : null, previousDate: prev?.date };
  });
}

export function GroupTable({ title, groups, empty }: { title: string; groups: GroupStat[]; empty?: string }) {
  if (!groups.some((g) => g.posts)) return <Empty title={empty ?? 'No posts'} />;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead><tr><th scope="col">{title}</th><th scope="col" className="r">Posts</th><th scope="col" className="r">Avg. reach</th><th scope="col" className="r">Avg. engagements</th><th scope="col" className="r">Eng. rate (reach)</th><th scope="col" className="r">Eng. rate (impr.)</th></tr></thead>
        <tbody>
          {groups.map((g) => (
            <tr key={g.key} className={g.sufficient ? undefined : 'weak'}>
              <td>{g.key}{!g.sufficient && g.posts > 0 && <span className="subtle small"> · fewer than 5 posts</span>}</td>
              <td className="r">{g.posts}</td><td className="r">{fmtInt(g.avgReach)}</td><td className="r">{fmtDec(g.avgEngagements)}</td>
              <td className="r">{fmtPct(g.erReach)}</td><td className="r">{fmtPct(g.erImpressions)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const postTitle = (p: PostRow) => p.caption || (p.externalId ? `Post ${p.externalId}` : 'Untitled post');

export function PostCell({ p }: { p: PostRow }) {
  return (
    <td className="caption-cell">
      <div className="cap">{p.url ? <a href={p.url} target="_blank" rel="noreferrer noopener">{postTitle(p)}</a> : postTitle(p)}</div>
      <div className="small subtle">{fmtDate(p.publishedAt)} · {p.accountName}</div>
    </td>
  );
}
