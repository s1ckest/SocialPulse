import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { join } from 'node:path';
import Papa from 'papaparse';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/server/app.ts';
import { openDb } from '../src/server/db.ts';
import { closeBrowser } from '../src/server/report.ts';
import { suggestKind, suggestMapping } from '../src/shared/fields.ts';
import type { Analytics, PostRow } from '../src/shared/analytics.ts';

const root = join(import.meta.dirname, '..');
let server: Server;
let base = '';
const db = openDb(':memory:');

beforeAll(async () => {
  server = createApp({ db, samplesDir: join(root, 'src/web/public/samples') }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => { server.close(); await closeBrowser(); db.close(); });

const api = async (path: string, init?: { method?: string; body?: unknown }) => {
  const res = await fetch(base + path, { method: init?.method ?? 'GET', headers: { 'content-type': 'application/json' }, body: init?.body ? JSON.stringify(init.body) : undefined });
  const type = res.headers.get('content-type') ?? '';
  return { status: res.status, type, body: type.includes('json') ? await res.json() : type.includes('pdf') ? Buffer.from(await res.arrayBuffer()) : await res.text() };
};

/** What the browser does: parse with Papa Parse, suggest a mapping, post the rows. */
function fixture(name: string) {
  const parsed = Papa.parse<Record<string, string>>(readFileSync(join(root, 'fixtures', name), 'utf8'), { header: true, skipEmptyLines: 'greedy' });
  const headers = parsed.meta.fields!;
  const kind = suggestKind(headers);
  return { headers, rows: parsed.data, kind, mapping: suggestMapping(headers, kind), fileName: name, dateFormat: 'auto' };
}

describe('API', () => {
  let igId = 0;

  it('imports a Meta Instagram export with suggested mapping into a new account', async () => {
    const f = fixture('instagram-meta-business-suite-posts.csv');
    const r = await api('/api/import', { method: 'POST', body: { ...f, newAccount: { name: 'Studio IG', platform: 'instagram' } } });
    expect(r.status).toBe(201);
    expect(r.body.result).toMatchObject({ total: 51, skipped: 0 });
    expect(r.body.dataset).toMatchObject({ inserted: 51, updated: 0, kind: 'posts' });
    igId = r.body.dataset.accountId;
  });

  it('updates instead of duplicating when the same export is imported again', async () => {
    const f = fixture('instagram-meta-business-suite-posts.csv');
    const r = await api('/api/import', { method: 'POST', body: { ...f, accountId: igId } });
    expect(r.body.dataset).toMatchObject({ inserted: 0, updated: 51 });
    const state = await api('/api/state');
    expect(state.body.counts.posts).toBe(51);
    expect(state.body.datasets).toHaveLength(1); // the emptied first dataset is removed
  });

  it('imports Facebook, TikTok content and TikTok follower history', async () => {
    const fb = await api('/api/import', { method: 'POST', body: { ...fixture('facebook-meta-business-suite-posts.csv'), newAccount: { name: 'Studio FB', platform: 'facebook' } } });
    expect(fb.status).toBe(201);
    const tt = fixture('tiktok-studio-content.csv');
    expect(tt.mapping).toMatchObject({ publishedAt: 'Post time', impressions: 'Total views', likes: 'Total likes' });
    const ttr = await api('/api/import', { method: 'POST', body: { ...tt, defaultFormat: 'Video', newAccount: { name: 'Studio TT', platform: 'tiktok' } } });
    expect(ttr.status).toBe(201);
    const hist = fixture('tiktok-follower-history.csv');
    expect(hist.kind).toBe('daily');
    const h = await api('/api/import', { method: 'POST', body: { ...hist, accountId: ttr.body.dataset.accountId } });
    expect(h.body.dataset).toMatchObject({ kind: 'daily', inserted: 92 });
  });

  it('imports a messy custom export through a manual mapping and reports problems', async () => {
    const f = fixture('messy-custom-export.csv');
    expect(f.mapping.publishedAt).toBeUndefined();
    const mapping = { publishedAt: 'When', format: 'Kind', caption: 'Text', reach: 'Seen by', impressions: 'Shown', likes: 'Hearts', comments: 'Replies', shares: 'Reshares' };
    const r = await api('/api/import', { method: 'POST', body: { ...f, kind: 'posts', mapping, newAccount: { name: 'Messy', platform: 'other' } } });
    expect(r.status).toBe(201);
    expect(r.body.result).toMatchObject({ skipped: 2, dateOrder: 'dmy' });
    expect(r.body.result.warnings).toBeGreaterThanOrEqual(2);
    expect(r.body.dataset.inserted).toBe(18);
  });

  it('rejects invalid imports without creating an account', async () => {
    const before = (await api('/api/state')).body.accounts.length;
    const f = fixture('messy-custom-export.csv');
    const noDate = await api('/api/import', { method: 'POST', body: { ...f, kind: 'posts', mapping: { likes: 'Hearts' }, newAccount: { name: 'X', platform: 'other' } } });
    expect(noDate.status).toBe(400);
    expect(noDate.body.error).toContain('Published date');
    const allBad = await api('/api/import', { method: 'POST', body: { ...f, kind: 'posts', mapping: { publishedAt: 'Text', likes: 'Hearts' }, newAccount: { name: 'X', platform: 'other' } } });
    expect(allBad.status).toBe(400);
    expect(allBad.body.error).toContain('No rows could be imported');
    expect((await api('/api/import', { method: 'POST', body: { kind: 'posts', rows: [], headers: [] } })).status).toBe(400);
    expect((await api('/api/import', { method: 'POST', body: { ...f, accountId: 9999 } })).status).toBe(404);
    expect((await api('/api/state')).body.accounts.length).toBe(before);
  });

  it('computes analytics for one account and validates the query', async () => {
    const r = await api(`/api/analytics?accounts=${igId}&from=2026-09-01&to=2026-10-31`);
    expect(r.status).toBe(200);
    const a = r.body as Analytics;
    expect(a.current.posts).toBeGreaterThan(0);
    expect(a.compare).toEqual({ from: '2026-07-02', to: '2026-08-31' });
    expect(a.formats.map((f) => f.key).sort()).toEqual(['Carousel', 'Image', 'Reel']);
    expect(a.availability.postTimes).toBe(true);
    expect((await api('/api/analytics?from=2026-10-01&to=2026-09-01')).status).toBe(400);
    expect((await api('/api/analytics?from=nope&to=2026-09-01')).status).toBe(400);
    expect((await api('/api/analytics?accounts=777&from=2026-09-01&to=2026-09-30')).status).toBe(404);
    const none = await api(`/api/analytics?from=2026-09-01&to=2026-09-30&compare=none`);
    expect(none.body.previous).toBeNull();
  });

  it('tags posts with a campaign and filters by it', async () => {
    const posts = (await api(`/api/posts?accounts=${igId}`)).body as PostRow[];
    const ids = posts.slice(0, 6).map((p) => p.id);
    expect((await api('/api/posts/campaign', { method: 'POST', body: { ids, campaign: 'Launch' } })).body.updated).toBe(6);
    const tagged = (await api(`/api/posts?accounts=${igId}&campaign=Launch`)).body as PostRow[];
    expect(tagged.map((p) => p.id).sort()).toEqual([...ids].sort());
    const untagged = (await api(`/api/posts?accounts=${igId}&campaign=__untagged__`)).body as PostRow[];
    expect(untagged).toHaveLength(posts.length - 6);
    expect((await api('/api/state')).body.campaigns).toContainEqual({ name: 'Launch', posts: 6 });
    expect((await api('/api/posts/campaign', { method: 'POST', body: { ids: [], campaign: 'x' } })).status).toBe(400);
  });

  it('exports filtered posts as CSV', async () => {
    const r = await api(`/api/posts?accounts=${igId}&campaign=Launch&format=csv`);
    expect(r.type).toContain('text/csv');
    const lines = (r.body as string).trim().split('\r\n');
    expect(lines[0]).toContain('Engagement rate by reach (%)');
    expect(lines).toHaveLength(7);
  });

  it('loads the synthetic example dataset', async () => {
    const r = await api('/api/example', { method: 'POST' });
    expect(r.status).toBe(201);
    expect(r.body.account.name).toContain('synthetic');
    expect(r.body.datasets.map((d: { kind: string }) => d.kind)).toEqual(['posts', 'daily']);
  });

  let reportId = 0;
  it('saves a report and exports it as CSV, HTML and PDF', async () => {
    const config = { title: 'Q3 <Review>', preparedFor: 'Acme', accountIds: [igId], range: { from: '2026-09-01', to: '2026-10-31' }, compare: { from: '2026-08-01', to: '2026-08-31' }, campaign: null, sections: ['summary', 'insights', 'audience', 'trend', 'topPosts', 'formats', 'timing', 'campaigns'], notes: 'Line one' };
    const r = await api('/api/reports', { method: 'POST', body: config });
    expect(r.status).toBe(201);
    reportId = r.body.id;
    expect(r.body.snapshot.analytics.current.posts).toBeGreaterThan(0);

    const csv = await api(`/api/reports/${reportId}/csv`);
    expect(csv.body).toContain('Summary');
    expect(csv.body).toContain('Formulas');

    const html = await api(`/api/reports/${reportId}/html`);
    expect(html.body).toContain('Q3 &lt;Review&gt;');
    expect(html.body).not.toContain('<Review>');

    const pdf = await api(`/api/reports/${reportId}/pdf`);
    expect(pdf.type).toBe('application/pdf');
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    expect((pdf.body as Buffer).length).toBeGreaterThan(20_000);
  });

  it('validates report configs and lists saved reports', async () => {
    const bad = await api('/api/reports', { method: 'POST', body: { title: '', range: { from: '2026-09-01', to: '2026-09-30' }, sections: ['summary'] } });
    expect(bad.status).toBe(400);
    const noSections = await api('/api/reports', { method: 'POST', body: { title: 'x', range: { from: '2026-09-01', to: '2026-09-30' }, sections: ['bogus'] } });
    expect(noSections.body.error).toContain('section');
    expect((await api('/api/reports')).body).toHaveLength(1);
    expect((await api(`/api/reports/${reportId}`, { method: 'DELETE' })).status).toBe(200);
    expect((await api(`/api/reports/${reportId}/pdf`)).status).toBe(404);
  });

  it('deletes a dataset and an account with all their rows', async () => {
    const state = (await api('/api/state')).body;
    const tt = state.accounts.find((a: { name: string }) => a.name === 'Studio TT');
    const ttPosts = (await api(`/api/posts?accounts=${tt.id}`)).body.length;
    expect(ttPosts).toBe(70);
    const daily = state.datasets.find((d: { accountId: number; kind: string }) => d.accountId === tt.id && d.kind === 'daily');
    expect((await api(`/api/datasets/${daily.id}`, { method: 'DELETE' })).status).toBe(200);
    expect((await api(`/api/accounts/${tt.id}`, { method: 'DELETE' })).status).toBe(200);
    const after = (await api('/api/state')).body;
    expect(after.accounts.find((a: { id: number }) => a.id === tt.id)).toBeUndefined();
    expect(after.counts.posts).toBe(state.counts.posts - ttPosts);
    expect(after.counts.daily).toBe(state.counts.daily - 92);
    expect((await api('/api/nope')).status).toBe(404);
  });
});
