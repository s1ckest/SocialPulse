import { useState } from 'react';
import { fmtInt, fmtPct } from '../../shared/format.ts';
import { MIN_SAMPLE } from '../../shared/metrics.ts';
import { api } from '../api.ts';
import type { SectionProps } from '../App.tsx';
import { BarList } from '../charts.tsx';
import { Confirm, Empty, Icon, Panel, useToast } from '../ui.tsx';
import { PageHead, WithAnalytics, rateName, rateOf, scopeLine, toBars } from './common.tsx';
import { InsightList } from './Overview.tsx';
import { PostTable } from './Content.tsx';

function ManageCampaigns({ p }: { p: SectionProps }) {
  const toast = useToast();
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [removing, setRemoving] = useState<string | null>(null);
  const rename = async (from: string) => {
    if (!name.trim() || name.trim() === from) { setEditing(null); return; }
    try { const r = await api.renameCampaign(from, name.trim()); toast(`Renamed to “${name.trim()}” on ${r.updated} posts.`); setEditing(null); p.refresh(); }
    catch (e) { toast((e as Error).message, true); }
  };
  const remove = async (c: string) => {
    try { const r = await api.renameCampaign(c, null); toast(`Removed “${c}” from ${r.updated} posts.`); p.refresh(); } catch (e) { toast((e as Error).message, true); }
  };
  return (
    <Panel title="All campaigns" desc="Across every account and date">
      {p.state.campaigns.map((c) => (
        <div key={c.name} className="list-row">
          {editing === c.name ? (
            <form className="grow actions" onSubmit={(e) => { e.preventDefault(); void rename(c.name); }}>
              <input className="input" autoFocus value={name} maxLength={120} aria-label={`New name for ${c.name}`} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setEditing(null)} />
              <button type="submit" className="btn btn-primary btn-sm">Save</button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(null)}>Cancel</button>
            </form>
          ) : (
            <>
              <div className="grow"><div className="title">{c.name}</div><div className="meta">{c.posts} post{c.posts === 1 ? '' : 's'}</div></div>
              <button type="button" className="btn btn-ghost btn-icon" aria-label={`Rename ${c.name}`} title="Rename" onClick={() => { setEditing(c.name); setName(c.name); }}><Icon name="edit" size={14} /></button>
              <button type="button" className="btn btn-ghost btn-icon" aria-label={`Remove ${c.name} from all posts`} title="Remove from posts" onClick={() => setRemoving(c.name)}><Icon name="trash" size={14} /></button>
            </>
          )}
        </div>
      ))}
      <Confirm open={removing != null} title={`Remove “${removing}”?`} confirmLabel="Remove campaign" danger onClose={() => setRemoving(null)} onConfirm={() => removing && remove(removing)}>
        The campaign label is removed from its posts. The posts and their metrics stay.
      </Confirm>
    </Panel>
  );
}

export function Campaigns(p: SectionProps) {
  return (
    <div className="page">
      <WithAnalytics p={p}>{(a) => {
        const rate = rateOf(a);
        const campaignInsight = a.insights.filter((i) => i.id === 'campaigns');
        return (
          <div className="stack">
            <PageHead title="Campaign analytics" sub={scopeLine(p, a)} />
            {!p.state.campaigns.length ? (
              <div className="panel">
                <Empty title="No campaigns yet">
                  Tag posts below by selecting them and entering a campaign name, or map a campaign column when importing a CSV.
                </Empty>
              </div>
            ) : (
              <div className="grid grid-3">
                <Panel title="Campaign comparison" desc={`${rateName(a)} for posts in this period. Faded bars have fewer than ${MIN_SAMPLE} posts.`}>
                  {a.campaigns.length ? (
                    <>
                      <div className="panel-body"><BarList data={toBars(a.campaigns, rate)} format={(v) => fmtPct(v)} valueName={rateName(a)} /></div>
                      <div className="table-wrap"><table className="table">
                        <thead><tr><th scope="col">Campaign</th><th scope="col" className="r">Posts</th><th scope="col" className="r">Total engagements</th><th scope="col" className="r">Avg. reach</th><th scope="col" className="r">Eng. rate (reach)</th><th scope="col" className="r">Eng. rate (impr.)</th></tr></thead>
                        <tbody>{a.campaigns.map((c) => (
                          <tr key={c.key} className={c.sufficient ? undefined : 'weak'}>
                            <td>{c.key}</td><td className="r">{c.posts}</td><td className="r">{fmtInt(c.engagements)}</td><td className="r">{fmtInt(c.avgReach)}</td><td className="r">{fmtPct(c.erReach)}</td><td className="r">{fmtPct(c.erImpressions)}</td>
                          </tr>
                        ))}</tbody>
                      </table></div>
                    </>
                  ) : <Empty title="No campaign posts in this period">Widen the date range or choose another account.</Empty>}
                  {campaignInsight.length > 0 && <div style={{ borderTop: '1px solid var(--border)' }}><InsightList a={{ ...a, insights: campaignInsight }} /></div>}
                </Panel>
                <ManageCampaigns p={p} />
              </div>
            )}
            <PostTable p={p} onTagged={p.refresh} />
          </div>
        );
      }}</WithAnalytics>
    </div>
  );
}
