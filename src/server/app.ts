import { readFileSync } from 'node:fs';
import express, { type NextFunction, type Request, type Response } from 'express';
import Papa from 'papaparse';
import { buildAnalytics, toPostRow } from '../shared/analytics.ts';
import { isIsoDate, previousPeriod } from '../shared/dates.ts';
import { fieldsFor, suggestMapping, type Mapping } from '../shared/fields.ts';
import { ImportError, normalizeRows, validateMapping, type Row } from '../shared/normalize.ts';
import { PLATFORMS, REPORT_SECTIONS, type DatasetKind, type DateFormat, type DateRange, type Platform, type ReportConfig } from '../shared/types.ts';
import type { Db } from './db.ts';
import { buildSnapshot, postsCsv, renderPdf, renderReportHtml, reportCsv } from './report.ts';

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export interface AppOptions { db: Db; samplesDir: string }

const UNTAGGED = '__untagged__';

const int = (v: unknown, what: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, `Invalid ${what}.`);
  return n;
};
const text = (v: unknown, what: string, max = 120, required = true) => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (required && !s) throw new HttpError(400, `${what} is required.`);
  if (s.length > max) throw new HttpError(400, `${what} must be ${max} characters or fewer.`);
  return s;
};
const platform = (v: unknown): Platform => {
  if (!PLATFORMS.includes(v as Platform)) throw new HttpError(400, 'Choose a platform.');
  return v as Platform;
};
const range = (from: unknown, to: unknown, what = 'date range'): DateRange => {
  if (!isIsoDate(from) || !isIsoDate(to)) throw new HttpError(400, `Invalid ${what}: use YYYY-MM-DD dates.`);
  if (from > to) throw new HttpError(400, `Invalid ${what}: the start is after the end.`);
  return { from, to };
};
const idList = (v: unknown): number[] =>
  typeof v === 'string' && v ? v.split(',').map((x) => int(x, 'account')) : Array.isArray(v) ? v.map((x) => int(x, 'account')) : [];
const campaignFilter = (v: unknown) => (typeof v !== 'string' || !v ? undefined : v === UNTAGGED ? '' : v);

export function createApp({ db, samplesDir }: AppOptions) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '40mb' }));

  const route = (fn: (req: Request, res: Response) => unknown) => (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve().then(() => fn(req, res)).catch(next);
  };

  /** Accounts in the filter, or all accounts; unknown ids are an error rather than silently empty. */
  function accountsFor(ids: number[]) {
    const all = db.listAccounts();
    if (!ids.length) return all;
    const picked = all.filter((a) => ids.includes(a.id));
    if (picked.length !== ids.length) throw new HttpError(404, 'Account not found.');
    return picked;
  }

  function analyticsFor(accountIds: number[], r: DateRange, compare: DateRange | null, campaign: string | undefined) {
    const accounts = accountsFor(accountIds);
    const ids = accounts.map((a) => a.id);
    const span = compare ? { from: compare.from < r.from ? compare.from : r.from, to: compare.to > r.to ? compare.to : r.to } : r;
    const posts = ids.length ? db.posts({ accountIds: ids, range: span, campaign }) : [];
    // All daily rows: engagement rate by followers looks up the latest follower count before each post.
    const daily = ids.length ? db.daily({ accountIds: ids }) : [];
    return { accounts, analytics: buildAnalytics({ accounts, posts, daily, range: r, compare }) };
  }

  function parseConfig(body: Record<string, unknown>): ReportConfig {
    const r = range((body.range as DateRange)?.from, (body.range as DateRange)?.to);
    const c = body.compare as DateRange | null | undefined;
    const sections = Array.isArray(body.sections) ? body.sections.filter((s) => REPORT_SECTIONS.includes(s)) : [];
    if (!sections.length) throw new HttpError(400, 'Choose at least one report section.');
    const accountIds = idList(body.accountIds);
    accountsFor(accountIds);
    return {
      title: text(body.title, 'Report title'),
      preparedFor: text(body.preparedFor, 'Prepared for', 120, false),
      accountIds, range: r,
      compare: c ? range(c.from, c.to, 'comparison range') : null,
      campaign: typeof body.campaign === 'string' && body.campaign ? text(body.campaign, 'Campaign') : null,
      sections, notes: text(body.notes, 'Notes', 2000, false),
    };
  }

  app.get('/api/health', (_req, res) => { res.json({ ok: true }); });

  app.get('/api/state', route((_req, res) => {
    res.json({ accounts: db.listAccounts(), datasets: db.listDatasets(), bounds: db.bounds(), campaigns: db.campaigns(), counts: db.counts() });
  }));

  app.post('/api/accounts', route((req, res) => {
    res.status(201).json(db.createAccount(text(req.body?.name, 'Account name', 80), platform(req.body?.platform)));
  }));
  app.patch('/api/accounts/:id', route((req, res) => {
    if (!db.updateAccount(int(req.params.id, 'account'), text(req.body?.name, 'Account name', 80), platform(req.body?.platform))) throw new HttpError(404, 'Account not found.');
    res.json({ ok: true });
  }));
  app.delete('/api/accounts/:id', route((req, res) => {
    if (!db.deleteAccount(int(req.params.id, 'account'))) throw new HttpError(404, 'Account not found.');
    res.json({ ok: true });
  }));
  app.delete('/api/datasets/:id', route((req, res) => {
    if (!db.deleteDataset(int(req.params.id, 'dataset'))) throw new HttpError(404, 'Dataset not found.');
    res.json({ ok: true });
  }));

  app.post('/api/import', route((req, res) => {
    const b = req.body ?? {};
    const kind: DatasetKind = b.kind === 'daily' ? 'daily' : b.kind === 'posts' ? 'posts' : (() => { throw new HttpError(400, 'Choose what the file contains.'); })();
    const newAccount = b.newAccount ? { name: text(b.newAccount.name, 'Account name', 80), platform: platform(b.newAccount.platform) } : null;
    if (!newAccount) accountsFor([int(b.accountId, 'account')]);

    if (!Array.isArray(b.rows) || !b.rows.length) throw new HttpError(400, 'The file has no data rows.');
    if (!Array.isArray(b.headers)) throw new HttpError(400, 'Missing column headers.');
    const mapping: Mapping = {};
    for (const f of fieldsFor(kind)) if (typeof b.mapping?.[f.key] === 'string' && b.mapping[f.key]) mapping[f.key] = b.mapping[f.key];
    const errors = validateMapping(kind, mapping, b.headers.map(String));
    if (errors.length) throw new HttpError(400, errors.join(' '));
    const dateFormat: DateFormat = ['ymd', 'mdy', 'dmy'].includes(b.dateFormat) ? b.dateFormat : 'auto';

    let result;
    try {
      result = normalizeRows(b.rows as Row[], {
        kind, mapping, dateFormat,
        defaultFormat: typeof b.defaultFormat === 'string' ? b.defaultFormat.slice(0, 40) : null,
        defaultCampaign: typeof b.defaultCampaign === 'string' ? b.defaultCampaign.slice(0, 120) : null,
      });
    } catch (e) {
      if (e instanceof ImportError) throw new HttpError(400, e.message);
      throw e;
    }
    if (!result.records.length) throw new HttpError(400, `No rows could be imported: ${result.skipped} skipped, ${result.blank} blank. Check the date column and date format.`);
    // The account is created only once the file is known to contain importable rows.
    const accountId = newAccount ? db.createAccount(newAccount.name, newAccount.platform).id : Number(b.accountId);
    const dataset = db.importRecords(accountId, kind, text(b.fileName, 'File name', 200, false) || 'upload.csv', result.total, result.skipped, result.warnings, result.records);
    res.status(201).json({ dataset, result: { ...result, records: undefined } });
  }));

  /** Imports the bundled synthetic example files into a clearly named example account. */
  app.post('/api/example', route((_req, res) => {
    const name = 'Example Studio (synthetic data)';
    const account = db.listAccounts().find((a) => a.name === name) ?? db.createAccount(name, 'instagram');
    const out = [];
    for (const [file, kind] of [['socialpulse-example-posts-SYNTHETIC.csv', 'posts'], ['socialpulse-example-daily-SYNTHETIC.csv', 'daily']] as const) {
      const parsed = Papa.parse<Row>(readFileSync(`${samplesDir}/${file}`, 'utf8'), { header: true, skipEmptyLines: 'greedy' });
      const result = normalizeRows(parsed.data, { kind, mapping: suggestMapping(parsed.meta.fields ?? [], kind), dateFormat: 'auto' });
      out.push(db.importRecords(account.id, kind, file, result.total, result.skipped, result.warnings, result.records));
    }
    res.status(201).json({ account, datasets: out });
  }));

  app.get('/api/analytics', route((req, res) => {
    const q = req.query;
    const r = range(q.from, q.to);
    const compare = q.compare === 'none' ? null : q.compare === 'custom' ? range(q.cfrom, q.cto, 'comparison range') : previousPeriod(r);
    res.json(analyticsFor(idList(q.accounts), r, compare, campaignFilter(q.campaign)).analytics);
  }));

  app.get('/api/posts', route((req, res) => {
    const q = req.query;
    const accounts = accountsFor(idList(q.accounts));
    const names = new Map(accounts.map((a) => [a.id, a.name]));
    const posts = accounts.length ? db.posts({ accountIds: accounts.map((a) => a.id), range: q.from || q.to ? range(q.from, q.to) : undefined, campaign: campaignFilter(q.campaign) }) : [];
    const rows = posts.map((p) => toPostRow(p, names.get(p.accountId) ?? ''));
    if (q.format === 'csv') {
      res.type('text/csv').attachment('socialpulse-posts.csv').send(postsCsv(rows));
      return;
    }
    res.json(rows);
  }));

  app.post('/api/posts/campaign', route((req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map((x: unknown) => int(x, 'post')) : [];
    if (!ids.length) throw new HttpError(400, 'Select at least one post.');
    if (ids.length > 10_000) throw new HttpError(400, 'Too many posts selected.');
    const campaign = req.body?.campaign == null ? null : text(req.body.campaign, 'Campaign name') || null;
    res.json({ updated: db.tagPosts(ids, campaign) });
  }));
  app.post('/api/campaigns/rename', route((req, res) => {
    const from = text(req.body?.from, 'Campaign');
    const to = req.body?.to == null ? null : text(req.body.to, 'New campaign name');
    res.json({ updated: db.renameCampaign(from, to) });
  }));

  app.get('/api/reports', route((_req, res) => { res.json(db.listReports()); }));
  app.post('/api/reports', route((req, res) => {
    const config = parseConfig(req.body ?? {});
    const { accounts, analytics } = analyticsFor(config.accountIds, config.range, config.compare, config.campaign ?? undefined);
    const id = db.saveReport(config, buildSnapshot(config, accounts, analytics));
    res.status(201).json(db.getReport(id));
  }));
  const report = (req: Request) => {
    const r = db.getReport(int(req.params.id, 'report'));
    if (!r) throw new HttpError(404, 'Report not found.');
    return r;
  };
  const fileBase = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'report';
  app.get('/api/reports/:id', route((req, res) => { res.json(report(req)); }));
  app.get('/api/reports/:id/html', route((req, res) => { res.type('html').send(renderReportHtml(report(req).snapshot)); }));
  app.get('/api/reports/:id/pdf', route(async (req, res) => {
    const r = report(req);
    const pdf = await renderPdf(renderReportHtml(r.snapshot));
    res.type('application/pdf').attachment(`${fileBase(r.title)}.pdf`).send(pdf);
  }));
  app.get('/api/reports/:id/csv', route((req, res) => {
    const r = report(req);
    res.type('text/csv').attachment(`${fileBase(r.title)}.csv`).send(reportCsv(r.snapshot));
  }));
  app.delete('/api/reports/:id', route((req, res) => {
    if (!db.deleteReport(int(req.params.id, 'report'))) throw new HttpError(404, 'Report not found.');
    res.json({ ok: true });
  }));

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found.')));
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) { res.status(err.status).json({ error: err.message }); return; }
    const e = err as { type?: string; status?: number };
    if (e?.type === 'entity.too.large') { res.status(413).json({ error: 'The file is too large to import (limit about 40 MB).' }); return; }
    if (e?.type === 'entity.parse.failed') { res.status(400).json({ error: 'The request body is not valid JSON.' }); return; }
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on the server. Check the terminal for details.' });
  });
  return app;
}
