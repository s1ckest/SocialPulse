import { useMemo, useRef, useState } from 'react';
import Papa from 'papaparse';
import { fieldsFor, suggestKind, suggestMapping, type Mapping } from '../../shared/fields.ts';
import { MAX_ROWS, normalizeRows, validateMapping, type NormalizeResult, type Row } from '../../shared/normalize.ts';
import { fmtDate, fmtInt } from '../../shared/format.ts';
import { KIND_LABELS, PLATFORM_LABELS, PLATFORMS, type DailyRecord, type DatasetKind, type DateFormat, type Platform, type PostRecord } from '../../shared/types.ts';
import { api } from '../api.ts';
import type { SectionProps } from '../App.tsx';
import { Confirm, Empty, ErrorNote, Icon, Panel, Tooltip, useToast } from '../ui.tsx';
import { PageHead } from './common.tsx';

const MAX_BYTES = 30 * 1024 * 1024;

interface Parsed { fileName: string; headers: string[]; rows: Row[]; parseWarnings: string[] }

async function parseFile(file: File): Promise<Parsed> {
  if (!/\.(csv|tsv|txt)$/i.test(file.name)) throw new Error('Choose a .csv file. Excel files need to be saved as CSV first.');
  if (file.size > MAX_BYTES) throw new Error('The file is larger than 30 MB.');
  if (file.size === 0) throw new Error('The file is empty.');
  // Strip a byte-order mark and Excel's "sep=," hint line, both common in exported CSVs.
  const text = (await file.text()).replace(/^﻿/, '').replace(/^sep=.\r?\n/i, '');
  const res = Papa.parse<Row>(text, { header: true, skipEmptyLines: 'greedy', transformHeader: (h) => h.trim() });
  const headers = (res.meta.fields ?? []).filter((h) => h !== '');
  if (headers.length < 2) throw new Error('No column headers were found. The first row of the file must contain column names.');
  if (new Set(headers).size !== headers.length) throw new Error('Two columns have the same name. Rename one of them and try again.');
  if (!res.data.length) throw new Error('The file has column headers but no data rows.');
  if (res.data.length > MAX_ROWS) throw new Error(`The file has more than ${MAX_ROWS.toLocaleString('en-US')} rows.`);
  const parseWarnings = [...new Set(res.errors.slice(0, 50).map((e) => `Row ${(e.row ?? 0) + 2}: ${e.message}`))].slice(0, 5);
  return { fileName: file.name, headers, rows: res.data, parseWarnings };
}

const DATE_FORMATS: [DateFormat, string][] = [['auto', 'Detect automatically'], ['ymd', 'Year-month-day (2026-03-25)'], ['mdy', 'Month/day/year (03/25/2026)'], ['dmy', 'Day/month/year (25/03/2026)']];

function Importer({ p }: { p: SectionProps }) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [file, setFile] = useState<Parsed | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [kind, setKind] = useState<DatasetKind>('posts');
  const [mapping, setMapping] = useState<Mapping>({});
  const [dateFormat, setDateFormat] = useState<DateFormat>('auto');
  const [accountChoice, setAccountChoice] = useState<string>('new');
  const [newName, setNewName] = useState('');
  const [newPlatform, setNewPlatform] = useState<Platform>('instagram');
  const [defaultFormat, setDefaultFormat] = useState('');
  const [defaultCampaign, setDefaultCampaign] = useState('');
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const open = async (f: File | undefined) => {
    if (!f) return;
    setFileError(null); setSubmitError(null);
    try {
      const parsed = await parseFile(f);
      const k = suggestKind(parsed.headers);
      setFile(parsed); setKind(k); setMapping(suggestMapping(parsed.headers, k)); setDateFormat('auto');
      setAccountChoice(p.state.accounts.length ? String(p.filters.accountIds[0] ?? p.state.accounts[0].id) : 'new');
      const guess = /tiktok/i.test(f.name) ? 'tiktok' : /facebook|fb/i.test(f.name) ? 'facebook' : /instagram|ig/i.test(f.name) ? 'instagram' : /linkedin/i.test(f.name) ? 'linkedin' : 'other';
      setNewPlatform(guess as Platform);
      setDefaultFormat(guess === 'tiktok' && k === 'posts' && !suggestMapping(parsed.headers, k).format ? 'Video' : '');
    } catch (e) { setFile(null); setFileError((e as Error).message); }
    if (input.current) input.current.value = '';
  };

  const mappingErrors = useMemo(() => (file ? validateMapping(kind, mapping, file.headers) : []), [file, kind, mapping]);
  const preview: NormalizeResult<PostRecord | DailyRecord> | null = useMemo(() => {
    if (!file || mappingErrors.length) return null;
    try { return normalizeRows(file.rows, { kind, mapping, dateFormat, defaultFormat, defaultCampaign }); } catch { return null; }
  }, [file, kind, mapping, dateFormat, defaultFormat, defaultCampaign, mappingErrors]);

  const reset = () => { setFile(null); setMapping({}); setSubmitError(null); setNewName(''); setDefaultCampaign(''); };
  const submit = async () => {
    if (!file || !preview) return;
    setSubmitError(null);
    if (accountChoice === 'new' && !newName.trim()) { setSubmitError('Enter a name for the new account.'); return; }
    setBusy(true);
    try {
      const r = await api.importRows({
        kind, mapping, dateFormat, defaultFormat, defaultCampaign, fileName: file.fileName, headers: file.headers, rows: file.rows,
        ...(accountChoice === 'new' ? { newAccount: { name: newName.trim(), platform: newPlatform } } : { accountId: Number(accountChoice) }),
      });
      toast(`Imported ${r.dataset.inserted} new and updated ${r.dataset.updated} existing ${kind === 'posts' ? 'posts' : 'days'}.`);
      reset(); p.refresh();
    } catch (e) { setSubmitError((e as Error).message); } finally { setBusy(false); }
  };

  const fields = fieldsFor(kind);
  const sample = (h: string | undefined) => (h && file ? file.rows.slice(0, 3).map((r) => String(r[h] ?? '').trim()).filter(Boolean).join(' · ') : '');

  if (!file) {
    return (
      <Panel title="Import a CSV file" desc="Post exports (one row per post) or daily account exports (one row per day)">
        <div className="panel-body stack">
          <label className={`dropzone${over ? ' over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); void open(e.dataTransfer.files[0]); }}>
            <Icon name="upload" size={20} />
            <span><strong>Choose a CSV file</strong> or drop it here</span>
            <span className="subtle small">Instagram, Facebook, TikTok, LinkedIn or any other CSV up to 30 MB. The file is read in your browser and stored only on this computer.</span>
            <input ref={input} type="file" accept=".csv,.tsv,.txt,text/csv" className="sr-only" onChange={(e) => open(e.target.files?.[0])} />
          </label>
          {fileError && <ErrorNote message={fileError} />}
        </div>
      </Panel>
    );
  }

  const missingEntries = preview ? Object.entries(preview.missing).filter(([, n]) => n > 0) : [];
  return (
    <Panel title={<><Icon name="file" size={14} />{file.fileName}</>} desc={`${fmtInt(file.rows.length)} rows, ${file.headers.length} columns`}
      actions={<button type="button" className="btn btn-ghost btn-sm" onClick={reset}>Choose another file</button>}>
      <form className="panel-body stack" onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate>
        {file.parseWarnings.length > 0 && (
          <div className="alert alert-warning" role="status"><Icon name="warning" /><div>Some rows did not match the header and may be incomplete: {file.parseWarnings.join('; ')}</div></div>
        )}
        <div className="form-row">
          <label className="field"><span>The file contains</span>
            <select className="select" value={kind} onChange={(e) => { const k = e.target.value as DatasetKind; setKind(k); setMapping(suggestMapping(file.headers, k)); }}>
              <option value="posts">{KIND_LABELS.posts} (one row per post)</option>
              <option value="daily">{KIND_LABELS.daily} (one row per day)</option>
            </select>
          </label>
          <label className="field"><span>Account</span>
            <select className="select" value={accountChoice} onChange={(e) => setAccountChoice(e.target.value)}>
              {p.state.accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({PLATFORM_LABELS[a.platform]})</option>)}
              <option value="new">New account…</option>
            </select>
          </label>
          {accountChoice === 'new' && (
            <>
              <label className="field"><span>Account name</span><input className="input" value={newName} maxLength={80} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Studio Instagram" aria-invalid={!!submitError && !newName.trim()} /></label>
              <label className="field"><span>Platform</span>
                <select className="select" value={newPlatform} onChange={(e) => setNewPlatform(e.target.value as Platform)}>{PLATFORMS.map((x) => <option key={x} value={x}>{PLATFORM_LABELS[x]}</option>)}</select>
              </label>
            </>
          )}
        </div>
        <div className="form-row">
          <label className="field"><span>Date format</span>
            <select className="select" value={dateFormat} onChange={(e) => setDateFormat(e.target.value as DateFormat)}>{DATE_FORMATS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          </label>
          {kind === 'posts' && (
            <>
              <label className="field"><span>Format for rows without one</span><input className="input" value={defaultFormat} maxLength={40} onChange={(e) => setDefaultFormat(e.target.value)} placeholder="e.g. Video (optional)" /></label>
              <label className="field"><span>Campaign for rows without one</span><input className="input" value={defaultCampaign} maxLength={120} onChange={(e) => setDefaultCampaign(e.target.value)} placeholder="Optional" list="import-campaigns" />
                <datalist id="import-campaigns">{p.state.campaigns.map((c) => <option key={c.name} value={c.name} />)}</datalist></label>
            </>
          )}
        </div>

        <div>
          <h3 className="panel-title" style={{ marginBottom: 8 }}>Match columns<Tooltip text="Common export columns are matched automatically. Check each one, and choose 'Not in file' for anything your export does not have. Missing metrics are left blank, never treated as zero." /></h3>
          <div className="mapping">
            <div className="head">SocialPulse field</div><div className="head">Column in your file</div><div className="head">First values</div>
            {fields.map((f) => (
              <div key={f.key} style={{ display: 'contents' }}>
                <label htmlFor={`map-${f.key}`}>{f.label}{f.required && <span className="req" aria-label="required">*</span>}<Tooltip text={f.help} label={`About ${f.label}`} /></label>
                <select id={`map-${f.key}`} className="select" value={mapping[f.key] ?? ''} aria-invalid={f.required && !mapping[f.key]}
                  onChange={(e) => setMapping({ ...mapping, [f.key]: e.target.value || undefined })}>
                  <option value="">Not in file</option>
                  {file.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                </select>
                <div className="sample" title={sample(mapping[f.key])}>{sample(mapping[f.key]) || <span>–</span>}</div>
              </div>
            ))}
          </div>
        </div>

        {mappingErrors.length > 0 ? (
          <div className="alert alert-note" role="status"><Icon name="info" /><div>{mappingErrors.join(' ')}</div></div>
        ) : preview && (
          <div className="stack" aria-live="polite">
            <div className="stats">
              <div><strong>{fmtInt(preview.records.length)}</strong><span>{kind === 'posts' ? 'posts' : 'days'} ready to import</span></div>
              <div><strong>{fmtInt(preview.skipped)}</strong><span>rows skipped</span></div>
              <div><strong>{fmtInt(preview.warnings)}</strong><span>warnings</span></div>
              {preview.duplicates > 0 && <div><strong>{fmtInt(preview.duplicates)}</strong><span>duplicate rows merged</span></div>}
              {preview.blank > 0 && <div><strong>{fmtInt(preview.blank)}</strong><span>blank rows ignored</span></div>}
            </div>
            {preview.dateOrder === 'ambiguous' && (
              <div className="alert alert-warning" role="status"><Icon name="warning" /><div>Dates like 03/04/2026 could be month-first or day-first, and nothing in this file settles it. They are read as month/day/year. If that is wrong, change the date format above.</div></div>
            )}
            {missingEntries.length > 0 && (
              <div className="alert alert-note"><Icon name="info" /><div>Empty values are kept as missing, not zero: {missingEntries.map(([k, n]) => `${fields.find((f) => f.key === k)?.label ?? k} in ${n} row${n === 1 ? '' : 's'}`).join(', ')}.</div></div>
            )}
            {preview.records.length > 0 && (
              <div className="small muted">
                First imported {kind === 'posts' ? 'post' : 'day'}: {fmtDate(kind === 'posts' ? (preview.records[0] as PostRecord).publishedAt : (preview.records[0] as DailyRecord).date)}.
                Check that dates and times look right before importing.
              </div>
            )}
            {preview.issues.length > 0 && (
              <div className="issues"><table>
                <thead><tr><th>Row</th><th>Field</th><th>Problem</th></tr></thead>
                <tbody>{preview.issues.map((i, n) => (
                  <tr key={n}><td className="num">{i.row}</td><td>{fields.find((f) => f.key === i.field)?.label ?? i.field}</td><td><span className={`sev-${i.severity}`}>{i.severity === 'error' ? 'Skipped' : 'Warning'}</span> {i.message}</td></tr>
                ))}</tbody>
              </table></div>
            )}
          </div>
        )}
        {submitError && <ErrorNote message={submitError} />}
        <div className="actions">
          <button type="submit" className="btn btn-primary" disabled={busy || !preview || !preview.records.length}>{busy ? <Icon name="spinner" className="spin" /> : <Icon name="upload" />}Import {preview ? fmtInt(preview.records.length) : ''} {kind === 'posts' ? 'posts' : 'days'}</button>
          <button type="button" className="btn btn-ghost" onClick={reset}>Cancel</button>
        </div>
      </form>
    </Panel>
  );
}

function AccountRow({ p, id }: { p: SectionProps; id: number }) {
  const toast = useToast();
  const a = p.state.accounts.find((x) => x.id === id)!;
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(a.name);
  const [platform, setPlatform] = useState(a.platform);
  const [confirm, setConfirm] = useState(false);
  const sets = p.state.datasets.filter((d) => d.accountId === id);
  const b = p.state.bounds.find((x) => x.accountId === id);
  const save = async () => {
    try { await api.updateAccount(id, name.trim(), platform); toast('Account updated.'); setEditing(false); p.refresh(); } catch (e) { toast((e as Error).message, true); }
  };
  const remove = async () => {
    try { await api.deleteAccount(id); toast(`Deleted ${a.name} and its data.`); p.refresh(); } catch (e) { toast((e as Error).message, true); }
  };
  return (
    <div className="list-row">
      {editing ? (
        <form className="grow form-row" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <input className="input" value={name} maxLength={80} aria-label="Account name" onChange={(e) => setName(e.target.value)} autoFocus />
          <select className="select" value={platform} aria-label="Platform" onChange={(e) => setPlatform(e.target.value as Platform)}>{PLATFORMS.map((x) => <option key={x} value={x}>{PLATFORM_LABELS[x]}</option>)}</select>
          <button type="submit" className="btn btn-primary btn-sm" disabled={!name.trim()}>Save</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>Cancel</button>
        </form>
      ) : (
        <>
          <div className="grow">
            <div className="title">{a.name} <span className="tag">{PLATFORM_LABELS[a.platform]}</span></div>
            <div className="meta">{sets.length} file{sets.length === 1 ? '' : 's'}{b ? `, data from ${fmtDate(b.min)} to ${fmtDate(b.max)}` : ', no data yet'}</div>
          </div>
          <button type="button" className="btn btn-ghost btn-icon" aria-label={`Edit ${a.name}`} title="Edit" onClick={() => setEditing(true)}><Icon name="edit" size={14} /></button>
          <button type="button" className="btn btn-ghost btn-icon" aria-label={`Delete ${a.name}`} title="Delete" onClick={() => setConfirm(true)}><Icon name="trash" size={14} /></button>
        </>
      )}
      <Confirm open={confirm} title={`Delete ${a.name}?`} confirmLabel="Delete account and data" danger onClose={() => setConfirm(false)} onConfirm={remove}>
        This permanently deletes the account and every post and daily record imported for it. Saved reports keep their numbers. This cannot be undone.
      </Confirm>
    </div>
  );
}

export function DataManager(p: SectionProps) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<number | null>(null);
  const names = new Map(p.state.accounts.map((a) => [a.id, a.name]));
  const loadExample = async () => {
    setBusy(true);
    try { await api.loadExample(); toast('Synthetic example data loaded.'); p.refresh(); } catch (e) { toast((e as Error).message, true); } finally { setBusy(false); }
  };
  const removeDataset = async (id: number) => {
    try { await api.deleteDataset(id); toast('File and its rows deleted.'); p.refresh(); } catch (e) { toast((e as Error).message, true); }
  };

  return (
    <div className="page stack">
      <PageHead title="Data import and management" sub={`${fmtInt(p.state.counts.posts)} posts and ${fmtInt(p.state.counts.daily)} daily records across ${p.state.accounts.length} account${p.state.accounts.length === 1 ? '' : 's'}, stored in a local SQLite file.`} />
      <Importer p={p} />
      <div className="grid grid-2" style={{ alignItems: 'start' }}>
        <Panel title="Accounts">
          {p.state.accounts.length ? p.state.accounts.map((a) => <AccountRow key={`${a.id}-${a.name}-${a.platform}`} p={p} id={a.id} />)
            : <Empty title="No accounts yet">An account is created when you import your first file.</Empty>}
        </Panel>
        <Panel title="Example data" desc="Synthetic: generated by a script, not taken from any real account">
          <div className="panel-body stack">
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>Six months of made-up posts and daily follower counts for a fictional studio. Use them to explore the app or as a template for your own CSV files. A few values are deliberately left blank to show how missing data is handled.</p>
            <div className="actions">
              <button type="button" className="btn btn-primary" onClick={loadExample} disabled={busy}>{busy ? <Icon name="spinner" className="spin" /> : <Icon name="file" />}Load into SocialPulse</button>
              <a className="btn" href="/samples/socialpulse-example-posts-SYNTHETIC.csv" download><Icon name="download" />Posts CSV</a>
              <a className="btn" href="/samples/socialpulse-example-daily-SYNTHETIC.csv" download><Icon name="download" />Daily CSV</a>
            </div>
          </div>
        </Panel>
      </div>
      <Panel title="Imported files" desc="Re-importing a newer export updates existing posts instead of duplicating them. A file whose rows were all replaced by a newer import is removed from this list.">
        {p.state.datasets.length ? (
          <div className="table-wrap"><table className="table">
            <thead><tr><th scope="col">File</th><th scope="col">Account</th><th scope="col">Type</th><th scope="col">Imported</th><th scope="col" className="r">Rows</th><th scope="col" className="r">New</th><th scope="col" className="r">Updated</th><th scope="col" className="r">Skipped</th><th scope="col" className="r">Warnings</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{p.state.datasets.map((d) => (
              <tr key={d.id}>
                <td style={{ wordBreak: 'break-all' }}>{d.fileName}</td><td>{names.get(d.accountId)}</td><td>{KIND_LABELS[d.kind]}</td>
                <td className="small">{new Date(d.importedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</td>
                <td className="r">{fmtInt(d.rowCount)}</td><td className="r">{fmtInt(d.inserted)}</td><td className="r">{fmtInt(d.updated)}</td><td className="r">{fmtInt(d.skipped)}</td><td className="r">{fmtInt(d.warnings)}</td>
                <td className="r"><button type="button" className="btn btn-ghost btn-icon" aria-label={`Delete ${d.fileName}`} title="Delete file and its rows" onClick={() => setRemoving(d.id)}><Icon name="trash" size={14} /></button></td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : <Empty title="No files imported yet" />}
      </Panel>
      <Confirm open={removing != null} title="Delete this file’s data?" confirmLabel="Delete file data" danger onClose={() => setRemoving(null)} onConfirm={() => removing != null && removeDataset(removing)}>
        Every post or daily record currently stored from this file is permanently deleted. Posts that a later import updated belong to that later file and are kept.
      </Confirm>
    </div>
  );
}
