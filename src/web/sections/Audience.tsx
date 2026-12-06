import { fmtCompact, fmtInt, fmtSignedInt, fmtSignedPct } from '../../shared/format.ts';
import type { AudiencePoint } from '../../shared/metrics.ts';
import { PLATFORM_LABELS, type Platform } from '../../shared/types.ts';
import type { SectionProps } from '../App.tsx';
import { TrendChart } from '../charts.tsx';
import { Empty, FormulaList, Icon, Panel } from '../ui.tsx';
import { KpiStrip, PageHead, WithAnalytics, scopeLine } from './common.tsx';

const series = (pts: AudiencePoint[], k: keyof Omit<AudiencePoint, 'date'>) => pts.map((p) => ({ date: p.date, current: p[k] }));

export function Audience(p: SectionProps) {
  return (
    <div className="page">
      <WithAnalytics p={p}>{(a) => {
        const av = a.availability;
        const anyDaily = av.followers || av.newFollowers || av.accountReach || av.accountImpressions || av.profileViews;
        return (
          <div className="stack">
            <PageHead title="Audience" sub={scopeLine(p, a)} />
            {!anyDaily ? (
              <div className="panel">
                <Empty title="No daily account data in this period" actions={<button type="button" className="btn btn-primary" onClick={() => p.go('data')}><Icon name="upload" />Import account data</button>}>
                  Audience analytics need a daily account metrics file, such as a follower history export with a date and a follower count or daily new followers.
                </Empty>
              </div>
            ) : (
              <>
                <KpiStrip a={a} keys={['followersEnd', 'followerChange', 'erFollowers']} />
                {av.followers && (
                  <Panel title="Total followers" desc="End-of-day follower count. Across several accounts, days where any account has no count are left blank.">
                    <div className="panel-body"><TrendChart data={series(a.audience, 'followers')} name="Followers" /></div>
                  </Panel>
                )}
                <div className="grid grid-2">
                  {av.newFollowers && <Panel title="Net new followers per day"><div className="panel-body"><TrendChart data={series(a.audience, 'newFollowers')} name="Net new followers" format={(v) => (v == null ? '–' : fmtSignedInt(v))} height={200} /></div></Panel>}
                  {av.accountReach && <Panel title="Account reach per day"><div className="panel-body"><TrendChart data={series(a.audience, 'reach')} name="Reach" height={200} /></div></Panel>}
                  {av.accountImpressions && <Panel title="Account impressions / views per day"><div className="panel-body"><TrendChart data={series(a.audience, 'impressions')} name="Impressions" height={200} /></div></Panel>}
                  {av.profileViews && <Panel title="Profile visits per day"><div className="panel-body"><TrendChart data={series(a.audience, 'profileViews')} name="Profile visits" format={fmtCompact} height={200} /></div></Panel>}
                </div>
                <Panel title="Growth by account" help="Uses the first and last follower totals in the period. When totals are missing, daily net new followers are added up instead.">
                  <div className="table-wrap"><table className="table">
                    <thead><tr><th scope="col">Account</th><th scope="col" className="r">Start</th><th scope="col" className="r">End</th><th scope="col" className="r">Change</th><th scope="col" className="r">Growth</th>{a.compare && <th scope="col" className="r">Comparison change</th>}<th scope="col">Based on</th></tr></thead>
                    <tbody>{a.growth.map((g) => (
                      <tr key={g.accountId}>
                        <td>{g.name} <span className="subtle small">{PLATFORM_LABELS[g.platform as Platform]}</span></td>
                        <td className="r">{fmtInt(g.current.start)}</td><td className="r">{fmtInt(g.current.end)}</td>
                        <td className="r">{fmtSignedInt(g.current.change)}</td><td className="r">{fmtSignedPct(g.current.pct)}</td>
                        {a.compare && <td className="r subtle">{fmtSignedInt(g.previous?.change)}</td>}
                        <td className="small subtle">{g.current.method === 'totals' ? `Totals on ${g.current.days} days` : g.current.method === 'net' ? `Net change on ${g.current.days} days` : 'No data in period'}</td>
                      </tr>
                    ))}</tbody>
                  </table></div>
                </Panel>
              </>
            )}
            <FormulaList keys={['followerGrowth', 'erFollowers', 'change']} />
          </div>
        );
      }}</WithAnalytics>
    </div>
  );
}
