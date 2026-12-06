import { useMemo, useState } from 'react';
import type { PostRow } from '../../shared/analytics.ts';
import { fmtInt, fmtPct } from '../../shared/format.ts';
import { MIN_SAMPLE } from '../../shared/metrics.ts';
import { api } from '../api.ts';
import type { SectionProps } from '../App.tsx';
import { BarList } from '../charts.tsx';
import { Empty, ErrorNote, FormulaList, Icon, Loading, Panel, useAsync, useToast } from '../ui.tsx';
import { GroupTable, KpiStrip, PageHead, PostCell, WithAnalytics, rateName, rateOf, scopeLine, toBars } from './common.tsx';

type SortKey = 'publishedAt' | 'reach' | 'impressions' | 'likes' | 'comments' | 'shares' | 'saves' | 'engagements' | 'erReach' | 'erImpressions';
const COLS: [SortKey, string][] = [['reach', 'Reach'], ['impressions', 'Impr.'], ['likes', 'Likes'], ['comments', 'Comm.'], ['shares', 'Shares'], ['saves', 'Saves'], ['engagements', 'Eng.'], ['erReach', 'ER reach'], ['erImpressions', 'ER impr.']];
const PAGE = 25;

/** Every post in the filtered period with sorting, search, campaign tagging and CSV export. */
export function PostTable({ p, onTagged }: { p: SectionProps; onTagged: () => void }) {
  const toast = useToast();
  const posts = useAsync(() => api.posts(p.filters), [JSON.stringify(p.filters), p.state]);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'publishedAt', dir: -1 });
  const [query, setQuery] = useState('');
  const [format, setFormat] = useState('');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [campaign, setCampaign] = useState('');
  const [busy, setBusy] = useState(false);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = (posts.data ?? []).filter((r) => (!format || r.format === format) && (!q || `${r.caption ?? ''} ${r.campaign ?? ''} ${r.externalId ?? ''}`.toLowerCase().includes(q)));
    // Missing values always sort last, whichever the direction.
    return list.sort((a, b) => {
      const x = a[sort.key], y = b[sort.key];
      if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
  }, [posts.data, query, format, sort]);
  const formats = useMemo(() => [...new Set((posts.data ?? []).map((r) => r.format).filter(Boolean) as string[])].sort(), [posts.data]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const view = rows.slice(Math.min(page, pages - 1) * PAGE, Math.min(page, pages - 1) * PAGE + PAGE);
  const allOnPage = view.length > 0 && view.every((r) => selected.has(r.id));

  const toggle = (id: number) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const header = (key: SortKey, label: string, right = true) => (
    <th key={key} scope="col" className={right ? 'r' : undefined} aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="sort-btn" onClick={() => { setSort({ key, dir: sort.key === key ? (sort.dir === 1 ? -1 : 1) : -1 }); setPage(0); }}>
        {label}{sort.key === key && <Icon name={sort.dir === 1 ? 'arrowUp' : 'arrowDown'} size={11} />}
      </button>
    </th>
  );

  const tag = async (name: string | null) => {
    setBusy(true);
    try {
      const r = await api.tag([...selected], name);
      toast(name ? `Tagged ${r.updated} post${r.updated === 1 ? '' : 's'} with “${name}”.` : `Removed the campaign from ${r.updated} post${r.updated === 1 ? '' : 's'}.`);
      setSelected(new Set()); setCampaign(''); onTagged();
    } catch (e) { toast((e as Error).message, true); } finally { setBusy(false); }
  };

  return (
    <Panel title="All posts" desc={posts.data ? `${rows.length} of ${posts.data.length} posts in this period` : undefined}
      actions={<>
        <input className="input" type="search" placeholder="Search captions" aria-label="Search posts" value={query} onChange={(e) => { setQuery(e.target.value); setPage(0); }} style={{ width: 180 }} />
        {formats.length > 0 && <select className="select" aria-label="Filter by format" value={format} onChange={(e) => { setFormat(e.target.value); setPage(0); }}><option value="">All formats</option>{formats.map((f) => <option key={f}>{f}</option>)}</select>}
        <a className="btn" href={api.postsCsvUrl(p.filters)} download><Icon name="download" />Export CSV</a>
      </>}>
      {selected.size > 0 && (
        <div className="bulkbar" role="region" aria-label="Bulk actions">
          <strong>{selected.size} selected</strong>
          <form className="actions" onSubmit={(e) => { e.preventDefault(); if (campaign.trim()) void tag(campaign.trim()); }}>
            <input className="input" list="campaign-names" placeholder="Campaign name" aria-label="Campaign name" value={campaign} onChange={(e) => setCampaign(e.target.value)} maxLength={120} />
            <datalist id="campaign-names">{p.state.campaigns.map((c) => <option key={c.name} value={c.name} />)}</datalist>
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !campaign.trim()}><Icon name="tag" size={14} />Tag campaign</button>
            <button type="button" className="btn btn-sm" disabled={busy} onClick={() => tag(null)}>Remove campaign</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelected(new Set())}>Clear selection</button>
          </form>
        </div>
      )}
      {posts.error ? <div className="panel-body"><ErrorNote message={posts.error} onRetry={posts.reload} /></div>
        : !posts.data ? <Loading />
        : rows.length === 0 ? <Empty title={posts.data.length ? 'No posts match the search' : 'No posts in this period'} />
        : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead><tr>
                  <th scope="col" style={{ width: 32 }}><input type="checkbox" aria-label="Select all posts on this page" checked={allOnPage}
                    onChange={() => setSelected((s) => { const n = new Set(s); view.forEach((r) => (allOnPage ? n.delete(r.id) : n.add(r.id))); return n; })} /></th>
                  {header('publishedAt', 'Post', false)}<th scope="col">Format</th><th scope="col">Campaign</th>
                  {COLS.map(([k, l]) => header(k, l))}
                </tr></thead>
                <tbody>{view.map((r: PostRow) => (
                  <tr key={r.id}>
                    <td><input type="checkbox" aria-label={`Select post from ${r.publishedAt.slice(0, 10)}`} checked={selected.has(r.id)} onChange={() => toggle(r.id)} /></td>
                    <PostCell p={r} />
                    <td>{r.format ?? <span className="subtle">–</span>}</td>
                    <td>{r.campaign ? <span className="tag tag-accent">{r.campaign}</span> : <span className="subtle">–</span>}</td>
                    {COLS.map(([k]) => <td key={k} className="r">{k.startsWith('er') ? fmtPct(r[k] as number | null) : fmtInt(r[k] as number | null)}</td>)}
                  </tr>
                ))}</tbody>
              </table>
            </div>
            <div className="pager">
              <span>Page {Math.min(page, pages - 1) + 1} of {pages}. A dash means the value is not in your data.</span>
              <span className="actions">
                <button type="button" className="btn btn-sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
                <button type="button" className="btn btn-sm" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Next</button>
              </span>
            </div>
          </>
        )}
    </Panel>
  );
}

export function Content(p: SectionProps) {
  return (
    <div className="page">
      <WithAnalytics p={p}>{(a) => {
        const rate = rateOf(a);
        const fmt = (v: number | null) => fmtPct(v, 2);
        const note = `Faded bars have fewer than ${MIN_SAMPLE} posts. Differences show association, not cause.`;
        return (
          <div className="stack">
            <PageHead title="Content performance" sub={scopeLine(p, a)} />
            <KpiStrip a={a} keys={['posts', 'avgEngagements', 'likes', 'comments', 'shares', 'saves']} showEmpty={['posts']} />
            {a.current.posts > 0 && (
              <>
                <Panel title="By content format" desc={`${rateName(a)}. ${note}`}>
                  {a.availability.formats ? (
                    <><div className="panel-body"><BarList data={toBars(a.formats, rate)} format={fmt} valueName={rateName(a)} /></div><GroupTable title="Format" groups={a.formats} /></>
                  ) : <Empty title="Content format is not in your data">Map a post type column when importing, or set a default format for the file.</Empty>}
                </Panel>
                <div className="grid grid-2">
                  <Panel title="By posting day" desc={`${rateName(a)} by weekday published`}>
                    <div className="panel-body"><BarList data={toBars(a.weekdays, rate)} format={fmt} valueName={rateName(a)} /></div>
                    <GroupTable title="Weekday" groups={a.weekdays} />
                  </Panel>
                  <Panel title="By posting time" desc="Four-hour blocks, using the time written in your export">
                    {a.availability.postTimes ? (
                      <><div className="panel-body"><BarList data={toBars(a.timeBlocks, rate)} format={fmt} valueName={rateName(a)} /></div><GroupTable title="Time" groups={a.timeBlocks} /></>
                    ) : <Empty title="Post times are not in your data">The published date column has dates only, so time of day cannot be analysed.</Empty>}
                  </Panel>
                </div>
              </>
            )}
            <PostTable p={p} onTagged={p.refresh} />
            <FormulaList keys={['engagements', 'erReach', 'erImpressions']} />
          </div>
        );
      }}</WithAnalytics>
    </div>
  );
}
