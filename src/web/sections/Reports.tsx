import { useState } from 'react';
import { previousPeriod } from '../../shared/dates.ts';
import { fmtRange } from '../../shared/format.ts';
import { PLATFORM_LABELS, REPORT_SECTIONS, REPORT_SECTION_LABELS, type ReportConfig, type ReportSection } from '../../shared/types.ts';
import { api } from '../api.ts';
import type { SectionProps } from '../App.tsx';
import { Confirm, Empty, ErrorNote, Icon, Loading, Panel, useAsync, useToast } from '../ui.tsx';
import { NoData, PageHead } from './common.tsx';

/** Fetches the PDF first so the button can show progress and errors, then hands the file to the browser. */
function PdfButton({ id, title }: { id: number; title: string }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/reports/${id}/pdf`);
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? 'PDF export failed.');
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url; a.download = `${title.replace(/[^\w-]+/g, '-').toLowerCase()}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      toast('PDF downloaded.');
    } catch (e) { toast((e as Error).message, true); } finally { setBusy(false); }
  };
  return <button type="button" className="btn btn-sm" onClick={download} disabled={busy}>{busy ? <Icon name="spinner" size={14} className="spin" /> : <Icon name="download" size={14} />}{busy ? 'Rendering…' : 'PDF'}</button>;
}

function Builder({ p, onCreated }: { p: SectionProps; onCreated: (id: number) => void }) {
  const toast = useToast();
  const f = p.filters;
  const [title, setTitle] = useState('Social media performance report');
  const [preparedFor, setPreparedFor] = useState('');
  const [accountIds, setAccountIds] = useState<number[]>(f.accountIds);
  const [range, setRange] = useState(f.range);
  const [compareMode, setCompareMode] = useState(f.compareMode);
  const [compare, setCompare] = useState(f.compareMode === 'custom' ? f.compare : previousPeriod(f.range));
  const [campaign, setCampaign] = useState(f.campaign === '__untagged__' ? '' : f.campaign);
  const [sections, setSections] = useState<ReportSection[]>([...REPORT_SECTIONS]);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rangeBad = range.from > range.to, cmpBad = compareMode === 'custom' && compare.from > compare.to;
  const submit = async () => {
    setError(null);
    if (!title.trim()) return setError('Give the report a title.');
    if (rangeBad || cmpBad) return setError('Check the dates: a start date is after its end date.');
    if (!sections.length) return setError('Choose at least one section.');
    const config: ReportConfig = {
      title: title.trim(), preparedFor: preparedFor.trim(), accountIds, range,
      compare: compareMode === 'none' ? null : compareMode === 'custom' ? compare : previousPeriod(range),
      campaign: campaign || null, sections, notes: notes.trim(),
    };
    setBusy(true);
    try { const r = await api.createReport(config); toast('Report saved.'); onCreated(r.id); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <Panel title="New report" desc="Numbers are calculated when you save, and the saved report keeps them even if you import more data later.">
      <form className="panel-body stack" onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate>
        <div className="form-row">
          <label className="field"><span>Title</span><input className="input" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} aria-invalid={!title.trim()} required /></label>
          <label className="field"><span>Prepared for (optional)</span><input className="input" value={preparedFor} maxLength={120} onChange={(e) => setPreparedFor(e.target.value)} placeholder="Client or team name" /></label>
        </div>
        <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend style={{ fontWeight: 500, marginBottom: 4 }}>Accounts</legend>
          <div className="sections-pick">
            {p.state.accounts.map((a) => (
              <label key={a.id} className="check"><input type="checkbox" checked={accountIds.includes(a.id)} onChange={(e) => setAccountIds(e.target.checked ? [...accountIds, a.id] : accountIds.filter((x) => x !== a.id))} />{a.name} <span className="subtle">{PLATFORM_LABELS[a.platform]}</span></label>
            ))}
          </div>
          <span className="field-hint">{accountIds.length ? `${accountIds.length} selected` : 'None selected: the report covers all accounts.'}</span>
        </fieldset>
        <div className="form-row">
          <label className="field"><span>From</span><input type="date" className="input" value={range.from} aria-invalid={rangeBad} onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })} /></label>
          <label className="field"><span>To</span><input type="date" className="input" value={range.to} aria-invalid={rangeBad} onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })} /></label>
          <label className="field"><span>Compare with</span>
            <select className="select" value={compareMode} onChange={(e) => setCompareMode(e.target.value as typeof compareMode)}>
              <option value="previous">Previous period</option><option value="custom">Custom range</option><option value="none">No comparison</option>
            </select>
          </label>
          <label className="field"><span>Campaign</span>
            <select className="select" value={campaign} onChange={(e) => setCampaign(e.target.value)}>
              <option value="">All posts</option>{p.state.campaigns.map((c) => <option key={c.name}>{c.name}</option>)}
            </select>
          </label>
        </div>
        {compareMode === 'custom' && (
          <div className="form-row">
            <label className="field"><span>Comparison from</span><input type="date" className="input" value={compare.from} aria-invalid={cmpBad} onChange={(e) => e.target.value && setCompare({ ...compare, from: e.target.value })} /></label>
            <label className="field"><span>Comparison to</span><input type="date" className="input" value={compare.to} aria-invalid={cmpBad} onChange={(e) => e.target.value && setCompare({ ...compare, to: e.target.value })} /></label>
          </div>
        )}
        <span className="field-hint">{rangeBad ? 'The start date is after the end date.' : `Period: ${fmtRange(range)}${compareMode === 'previous' ? `, compared with ${fmtRange(previousPeriod(range))}` : ''}`}</span>
        <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend style={{ fontWeight: 500, marginBottom: 4 }}>Sections</legend>
          <div className="sections-pick">
            {REPORT_SECTIONS.map((s) => (
              <label key={s} className="check"><input type="checkbox" checked={sections.includes(s)} onChange={(e) => setSections(e.target.checked ? REPORT_SECTIONS.filter((x) => x === s || sections.includes(x)) : sections.filter((x) => x !== s))} />{REPORT_SECTION_LABELS[s]}</label>
            ))}
          </div>
        </fieldset>
        <label className="field"><span>Notes (optional)</span><textarea className="textarea" value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} placeholder="Context for the reader, such as a paid campaign that ran this month." /></label>
        {error && <ErrorNote message={error} />}
        <div className="actions"><button type="submit" className="btn btn-primary" disabled={busy}>{busy ? <Icon name="spinner" className="spin" /> : <Icon name="check" />}Save report</button></div>
      </form>
    </Panel>
  );
}

export function Reports(p: SectionProps) {
  const toast = useToast();
  const list = useAsync(api.reports, []);
  const [preview, setPreview] = useState<number | null>(null);
  const [removing, setRemoving] = useState<number | null>(null);
  if (!p.state.counts.posts && !p.state.counts.daily) return <div className="page"><PageHead title="Report builder" /><NoData p={p} /></div>;

  const remove = async (id: number) => {
    try { await api.deleteReport(id); toast('Report deleted.'); if (preview === id) setPreview(null); list.reload(); } catch (e) { toast((e as Error).message, true); }
  };
  const previewing = list.data?.find((r) => r.id === preview);

  return (
    <div className="page stack">
      <PageHead title="Report builder" sub="Build a report from your imported data, then download it as PDF or CSV." />
      <div className="grid grid-2" style={{ alignItems: 'start' }}>
        <Builder p={p} onCreated={(id) => { list.reload(); setPreview(id); }} />
        <Panel title="Saved reports" desc="Stored on this computer">
          {list.error ? <div className="panel-body"><ErrorNote message={list.error} onRetry={list.reload} /></div>
            : !list.data ? <Loading />
            : !list.data.length ? <Empty title="No saved reports">Fill in the form and save to create your first report.</Empty>
            : list.data.map((r) => (
              <div key={r.id} className="list-row">
                <div className="grow">
                  <div className="title">{r.title}</div>
                  <div className="meta">{fmtRange(r.config.range)} · saved {new Date(r.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</div>
                </div>
                <div className="actions">
                  <button type="button" className="btn btn-sm" aria-pressed={preview === r.id} onClick={() => setPreview(preview === r.id ? null : r.id)}>{preview === r.id ? 'Hide' : 'Preview'}</button>
                  <PdfButton id={r.id} title={r.title} />
                  <a className="btn btn-sm" href={`/api/reports/${r.id}/csv`} download><Icon name="download" size={14} />CSV</a>
                  <button type="button" className="btn btn-ghost btn-icon" aria-label={`Delete ${r.title}`} title="Delete" onClick={() => setRemoving(r.id)}><Icon name="trash" size={14} /></button>
                </div>
              </div>
            ))}
        </Panel>
      </div>
      {previewing && (
        <Panel title={`Preview: ${previewing.title}`} desc="This is the same document the PDF is made from.">
          <div className="panel-body"><iframe className="report-frame" title={`Preview of ${previewing.title}`} src={`/api/reports/${previewing.id}/html`} sandbox="" /></div>
        </Panel>
      )}
      <Confirm open={removing != null} title="Delete this report?" confirmLabel="Delete report" danger onClose={() => setRemoving(null)} onConfirm={() => removing != null && remove(removing)}>
        The saved report is removed from this computer. Your imported data is not affected.
      </Confirm>
    </div>
  );
}
