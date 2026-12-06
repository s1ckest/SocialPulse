import { useCallback, useEffect, useMemo, useState } from 'react';
import { addDays, previousPeriod } from '../shared/dates.ts';
import { fmtRange } from '../shared/format.ts';
import { PLATFORM_LABELS } from '../shared/types.ts';
import { api, type AppState, type Filters } from './api.ts';
import { Icon, Loading, ErrorNote, ToastProvider, useAsync, type IconName } from './ui.tsx';
import { Overview } from './sections/Overview.tsx';
import { Audience } from './sections/Audience.tsx';
import { Content } from './sections/Content.tsx';
import { Campaigns } from './sections/Campaigns.tsx';
import { Reports } from './sections/Reports.tsx';
import { DataManager } from './sections/DataManager.tsx';
import type { Analytics } from '../shared/analytics.ts';

const SECTIONS: { id: string; label: string; icon: IconName; filters: boolean }[] = [
  { id: 'overview', label: 'Overview', icon: 'overview', filters: true },
  { id: 'audience', label: 'Audience', icon: 'audience', filters: true },
  { id: 'content', label: 'Content', icon: 'content', filters: true },
  { id: 'campaigns', label: 'Campaigns', icon: 'campaign', filters: true },
  { id: 'reports', label: 'Report builder', icon: 'report', filters: false },
  { id: 'data', label: 'Data import', icon: 'data', filters: false },
];

type Preset = '7' | '30' | '90' | '365' | 'all' | 'custom';
const PRESETS: [Preset, string][] = [['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['365', '12 months'], ['all', 'All data'], ['custom', 'Custom']];

export interface SectionProps {
  state: AppState;
  filters: Filters;
  setFilters: (f: Filters) => void;
  analytics: { data: Analytics | null; error: string | null; loading: boolean; reload: () => void };
  refresh: () => void;
  go: (section: string) => void;
}

const today = () => new Date().toISOString().slice(0, 10);

/** Ranges are anchored on the latest date in the data, not today: exports are often weeks old. */
function presetRange(preset: Preset, state: AppState | null, accountIds: number[]) {
  const b = (state?.bounds ?? []).filter((x) => !accountIds.length || accountIds.includes(x.accountId));
  const max = b.length ? b.map((x) => x.max).sort().at(-1)! : today();
  const min = b.length ? b.map((x) => x.min).sort()[0] : addDays(max, -29);
  if (preset === 'all') return { from: min, to: max };
  return { from: addDays(max, -(Number(preset) - 1)), to: max };
}

function useHashRoute() {
  const read = () => { const h = location.hash.replace(/^#\/?/, ''); return SECTIONS.some((s) => s.id === h) ? h : 'overview'; };
  const [route, setRoute] = useState(read);
  useEffect(() => { const on = () => setRoute(read()); addEventListener('hashchange', on); return () => removeEventListener('hashchange', on); }, []);
  return [route, (id: string) => { location.hash = `/${id}`; }] as const;
}

function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark');
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    try { localStorage.setItem('socialpulse-theme', dark ? 'dark' : 'light'); } catch { /* storage may be disabled */ }
  }, [dark]);
  return (
    <button type="button" className="btn btn-ghost btn-icon" onClick={() => setDark(!dark)} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} title={dark ? 'Light mode' : 'Dark mode'}>
      <Icon name={dark ? 'sun' : 'moon'} />
    </button>
  );
}

function FilterBar({ state, filters, setFilters, preset, setPreset }: { state: AppState; filters: Filters; setFilters: (f: Filters) => void; preset: Preset; setPreset: (p: Preset) => void }) {
  const set = (patch: Partial<Filters>) => setFilters({ ...filters, ...patch });
  const invalid = filters.range.from > filters.range.to;
  const cmpInvalid = filters.compareMode === 'custom' && filters.compare.from > filters.compare.to;
  return (
    <div className="filterbar" role="region" aria-label="Filters">
      <div className="filterbar-inner">
        <label className="filter"><span className="sr-only">Account</span>
          <select className="select" value={filters.accountIds.join(',')} onChange={(e) => {
            const accountIds = e.target.value ? e.target.value.split(',').map(Number) : [];
            setFilters({ ...filters, accountIds, ...(preset !== 'custom' ? { range: presetRange(preset, state, accountIds) } : {}) });
          }}>
            <option value="">All accounts ({state.accounts.length})</option>
            {state.accounts.map((a) => <option key={a.id} value={a.id}>{a.name} · {PLATFORM_LABELS[a.platform]}</option>)}
          </select>
        </label>
        <div className="segmented" role="group" aria-label="Date range">
          {PRESETS.map(([p, label]) => (
            <button key={p} type="button" aria-pressed={preset === p} onClick={() => { setPreset(p); if (p !== 'custom') set({ range: presetRange(p, state, filters.accountIds) }); }}>{label}</button>
          ))}
        </div>
        {preset === 'custom' && (
          <>
            <label className="filter"><span className="sr-only">From</span><input type="date" className="input" value={filters.range.from} aria-invalid={invalid} onChange={(e) => e.target.value && set({ range: { ...filters.range, from: e.target.value } })} /></label>
            <span className="subtle">to</span>
            <label className="filter"><span className="sr-only">To</span><input type="date" className="input" value={filters.range.to} aria-invalid={invalid} onChange={(e) => e.target.value && set({ range: { ...filters.range, to: e.target.value } })} /></label>
          </>
        )}
        <label className="filter">Compare
          <select className="select" value={filters.compareMode} onChange={(e) => {
            const compareMode = e.target.value as Filters['compareMode'];
            set({ compareMode, compare: compareMode === 'custom' ? previousPeriod(filters.range) : filters.compare });
          }}>
            <option value="previous">Previous period</option>
            <option value="custom">Custom range</option>
            <option value="none">No comparison</option>
          </select>
        </label>
        {filters.compareMode === 'custom' && (
          <>
            <input type="date" className="input" aria-label="Comparison from" value={filters.compare.from} aria-invalid={cmpInvalid} onChange={(e) => e.target.value && set({ compare: { ...filters.compare, from: e.target.value } })} />
            <span className="subtle">to</span>
            <input type="date" className="input" aria-label="Comparison to" value={filters.compare.to} aria-invalid={cmpInvalid} onChange={(e) => e.target.value && set({ compare: { ...filters.compare, to: e.target.value } })} />
          </>
        )}
        <label className="filter">Campaign
          <select className="select" value={filters.campaign} onChange={(e) => set({ campaign: e.target.value })}>
            <option value="">All posts</option>
            <option value="__untagged__">Not in a campaign</option>
            {state.campaigns.map((c) => <option key={c.name} value={c.name}>{c.name} ({c.posts})</option>)}
          </select>
        </label>
        <span className="spacer" />
        <span className="range-label num" aria-live="polite">
          {invalid ? 'Start date is after end date' : cmpInvalid ? 'Comparison start is after its end' : fmtRange(filters.range)}
        </span>
      </div>
    </div>
  );
}

export function App() {
  return <ToastProvider><Shell /></ToastProvider>;
}

function Shell() {
  const [route, go] = useHashRoute();
  const app = useAsync(api.state, []);
  const [preset, setPreset] = useState<Preset>('30');
  const [filters, setFilters] = useState<Filters | null>(null);

  // Initialise filters once the data bounds are known, and drop accounts or campaigns that no longer exist.
  useEffect(() => {
    if (!app.data) return;
    setFilters((f) => {
      if (!f) { const range = presetRange('30', app.data, []); return { accountIds: [], range, compareMode: 'previous', compare: previousPeriod(range), campaign: '' }; }
      const accountIds = f.accountIds.filter((id) => app.data!.accounts.some((a) => a.id === id));
      const campaign = !f.campaign || f.campaign === '__untagged__' || app.data!.campaigns.some((c) => c.name === f.campaign) ? f.campaign : '';
      return { ...f, accountIds, campaign, range: preset === 'custom' ? f.range : presetRange(preset, app.data, accountIds) };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.data]);

  const valid = !!filters && filters.range.from <= filters.range.to && (filters.compareMode !== 'custom' || filters.compare.from <= filters.compare.to);
  const key = filters ? JSON.stringify(filters) : '';
  const hasData = !!app.data && (app.data.counts.posts > 0 || app.data.counts.daily > 0);
  const analytics = useAsync(() => (filters && valid && hasData ? api.analytics(filters) : Promise.resolve(null)), [key, app.data]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest('input, textarea, select, [contenteditable]')) return;
      const n = Number(e.key);
      if (n >= 1 && n <= SECTIONS.length) go(SECTIONS[n - 1].id);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [go]);

  const section = SECTIONS.find((s) => s.id === route)!;
  useEffect(() => { document.title = `${section.label} · SocialPulse`; }, [section]);
  const refresh = useCallback(() => app.reload(), [app]);

  const body = useMemo(() => {
    if (app.error && !app.data) return <div className="page"><ErrorNote message={app.error} onRetry={app.reload} /></div>;
    if (!app.data || !filters) return <Loading />;
    const props: SectionProps = { state: app.data, filters, setFilters, analytics, refresh, go };
    switch (route) {
      case 'audience': return <Audience {...props} />;
      case 'content': return <Content {...props} />;
      case 'campaigns': return <Campaigns {...props} />;
      case 'reports': return <Reports {...props} />;
      case 'data': return <DataManager {...props} />;
      default: return <Overview {...props} />;
    }
  }, [app, filters, analytics, route, refresh, go]);

  return (
    <div className="app">
      <a href="#main" className="skip-link">Skip to content</a>
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-name"><img src="/favicon.svg" alt="" />SocialPulse</span>
          <ThemeToggle />
        </div>
        <nav className="nav" aria-label="Sections">
          {SECTIONS.map((s, i) => (
            <a key={s.id} href={`#/${s.id}`} className="nav-item" aria-current={route === s.id ? 'page' : undefined}>
              <Icon name={s.icon} />{s.label}<kbd aria-hidden="true">{i + 1}</kbd>
            </a>
          ))}
        </nav>
        <div className="sidebar-foot">All data stays on this computer. Press 1–6 to switch sections.</div>
      </aside>
      <div className="main">
        {section.filters && app.data && filters && hasData && <FilterBar state={app.data} filters={filters} setFilters={setFilters} preset={preset} setPreset={setPreset} />}
        <main id="main" tabIndex={-1}>{body}</main>
      </div>
    </div>
  );
}
