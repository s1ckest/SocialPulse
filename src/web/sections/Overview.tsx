import { useState } from 'react';
import type { Analytics } from '../../shared/analytics.ts';
import { fmtCompact, fmtInt, fmtPct, fmtRange } from '../../shared/format.ts';
import type { SectionProps } from '../App.tsx';
import { TrendChart } from '../charts.tsx';
import { FormulaList, Icon, Panel, useToast } from '../ui.tsx';
import { KpiStrip, PageHead, PostCell, WithAnalytics, rateName, scopeLine, trendData } from './common.tsx';
import { api } from '../api.ts';

type TrendMetric = 'reach' | 'impressions' | 'engagements' | 'erReach' | 'posts';

export function InsightList({ a }: { a: Analytics }) {
  return (
    <ul className="insights">
      {a.insights.map((i) => (
        <li key={i.id} className={`insight ${i.kind}`}>
          <Icon name={i.kind === 'finding' ? 'insight' : 'limit'} />
          <div>
            <div className="insight-title">{i.title}</div>
            <div className="insight-detail">{i.detail}</div>
            {i.caveat && <div className="insight-caveat">{i.caveat}</div>}
          </div>
        </li>
      ))}
    </ul>
  );
}

function Welcome({ p }: { p: SectionProps }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const load = async () => {
    setBusy(true);
    try { await api.loadExample(); toast('Synthetic example data loaded.'); p.refresh(); } catch (e) { toast((e as Error).message, true); } finally { setBusy(false); }
  };
  return (
    <div className="welcome">
      <h1>Understand what your social content is doing</h1>
      <p>SocialPulse turns the CSV exports from Instagram, Facebook, TikTok and other platforms into clear reports. No account connections or API keys are needed, and your data never leaves this computer.</p>
      <div className="actions">
        <button type="button" className="btn btn-primary" onClick={() => p.go('data')}><Icon name="upload" />Import a CSV</button>
        <button type="button" className="btn" onClick={load} disabled={busy}>{busy ? <Icon name="spinner" className="spin" /> : <Icon name="file" />}Try with synthetic example data</button>
      </div>
      <ol>
        <li>Export post or account data as CSV from your platform’s insights or analytics page.</li>
        <li>Import it and match its columns to SocialPulse fields. Common export formats are matched automatically.</li>
        <li>Explore the dashboard, compare periods, tag campaigns and export a PDF or CSV report.</li>
      </ol>
    </div>
  );
}

export function Overview(p: SectionProps) {
  const [metric, setMetric] = useState<TrendMetric>('reach');
  if (p.state.counts.posts === 0 && p.state.counts.daily === 0) return <div className="page"><Welcome p={p} /></div>;
  return (
    <div className="page">
      <WithAnalytics p={p}>{(a) => {
        const metrics: [TrendMetric, string, boolean][] = [
          ['reach', 'Reach', a.availability.reach], ['impressions', 'Impressions', a.availability.impressions],
          ['engagements', 'Engagements', a.availability.engagements], ['erReach', 'Eng. rate (reach)', a.availability.reach && a.availability.engagements], ['posts', 'Posts', true],
        ];
        const avail = metrics.filter((m) => m[2]);
        const m = avail.find((x) => x[0] === metric) ?? avail[0];
        const fmt = m[0] === 'erReach' ? (v: number | null) => fmtPct(v, 1) : fmtCompact;
        const top = (a.availability.reach ? a.topByRate : a.topByEngagements).slice(0, 5);
        return (
          <div className="stack">
            <PageHead title="Overview" sub={scopeLine(p, a)} />
            <KpiStrip a={a} keys={['posts', 'reach', 'impressions', 'engagements', 'erReach', 'erImpressions', 'followerChange', 'followersEnd']} showEmpty={['posts']} />
            <div className="grid grid-3">
              <Panel title="Trend" desc={`Post metrics by ${a.trend.granularity === 'week' ? 'week (weeks start Monday)' : 'day'} of publish date`}
                actions={<div className="segmented" role="group" aria-label="Trend metric">{avail.map(([k, label]) => <button key={k} type="button" aria-pressed={m[0] === k} onClick={() => setMetric(k)}>{label}</button>)}</div>}>
                <div className="panel-body">
                  {a.current.posts === 0 ? <div className="empty">No posts in this period.</div> :
                    <TrendChart data={trendData(a, (pt) => pt[m[0]])} name={m[1]} format={fmt} compareLabel={a.compare ? fmtRange(a.compare) : undefined} />}
                </div>
              </Panel>
              <Panel title="Insights" desc="Calculated from your data only">
                <InsightList a={a} />
              </Panel>
            </div>
            <Panel title={a.availability.reach ? 'Top posts by engagement rate' : 'Top posts by engagements'} desc={a.availability.reach ? 'Engagements ÷ reach. Posts with very small reach can rank high, so check the reach column.' : undefined}
              actions={<button type="button" className="btn btn-sm" onClick={() => p.go('content')}>All posts</button>}>
              {top.length ? (
                <div className="table-wrap"><table className="table">
                  <thead><tr><th scope="col">Post</th><th scope="col">Format</th><th scope="col" className="r">Reach</th><th scope="col" className="r">Engagements</th><th scope="col" className="r">{rateName(a)}</th></tr></thead>
                  <tbody>{top.map((x) => (
                    <tr key={x.id}><PostCell p={x} /><td>{x.format ?? <span className="subtle">–</span>}</td><td className="r">{fmtInt(x.reach)}</td><td className="r">{fmtInt(x.engagements)}</td><td className="r">{fmtPct(a.availability.reach ? x.erReach : x.erImpressions)}</td></tr>
                  ))}</tbody>
                </table></div>
              ) : <div className="empty">No posts with the needed metrics in this period.</div>}
            </Panel>
            <FormulaList />
          </div>
        );
      }}</WithAnalytics>
    </div>
  );
}
