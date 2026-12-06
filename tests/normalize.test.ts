import { describe, expect, it } from 'vitest';
import { ImportError, normalizeRows, postKey, validateMapping } from '../src/shared/normalize.ts';
import type { DailyRecord, PostRecord } from '../src/shared/types.ts';

const mapping = { publishedAt: 'Date', caption: 'Caption', format: 'Type', likes: 'Likes', reach: 'Reach', impressions: 'Impressions', externalId: 'ID', url: 'Link', campaign: 'Campaign' };
const row = (o: Record<string, string>) => ({ Date: '2026-03-02 10:00', Caption: 'Hello', Type: 'IG reel', Likes: '10', Reach: '100', Impressions: '150', ID: '', Link: '', Campaign: '', ...o });

describe('normalizeRows (posts)', () => {
  it('maps, converts and keeps missing metrics as null', () => {
    const r = normalizeRows([row({ Likes: '', Reach: '1.2K' })], { kind: 'posts', mapping, dateFormat: 'auto' });
    const p = r.records[0] as PostRecord;
    expect(p).toMatchObject({ publishedAt: '2026-03-02T10:00', format: 'Reel', likes: null, reach: 1200, comments: null });
    expect(r.missing).toEqual({ likes: 1 });
    expect(r.skipped).toBe(0);
  });

  it('skips rows with missing or invalid dates and reports spreadsheet row numbers', () => {
    const r = normalizeRows([row({}), row({ Date: '' }), row({ Date: 'soon' })], { kind: 'posts', mapping, dateFormat: 'auto' });
    expect(r.records).toHaveLength(1);
    expect(r.skipped).toBe(2);
    expect(r.issues.map((i) => [i.row, i.severity])).toEqual([[3, 'error'], [4, 'error']]);
    expect(r.issues[1].message).toContain('"soon"');
  });

  it('keeps the row but warns on an invalid number', () => {
    const r = normalizeRows([row({ Likes: 'lots' })], { kind: 'posts', mapping, dateFormat: 'auto' });
    expect(r.records).toHaveLength(1);
    expect((r.records[0] as PostRecord).likes).toBeNull();
    expect(r.warnings).toBe(1);
    expect(r.issues[0]).toMatchObject({ field: 'likes', severity: 'warning' });
  });

  it('warns when reach exceeds impressions', () => {
    const r = normalizeRows([row({ Reach: '500', Impressions: '100' })], { kind: 'posts', mapping, dateFormat: 'auto' });
    expect(r.issues[0].message).toContain('Reach is higher');
  });

  it('ignores blank rows and de-duplicates by post ID (last wins)', () => {
    const r = normalizeRows([row({ ID: 'a', Likes: '1' }), { Date: '', Caption: '' }, row({ ID: 'a', Likes: '9' })], { kind: 'posts', mapping, dateFormat: 'auto' });
    expect(r.blank).toBe(1);
    expect(r.duplicates).toBe(1);
    expect(r.records).toHaveLength(1);
    expect((r.records[0] as PostRecord).likes).toBe(9);
  });

  it('detects day-first dates across the column', () => {
    const r = normalizeRows([row({ Date: '03/04/2026' }), row({ Date: '25/04/2026', Caption: 'x' })], { kind: 'posts', mapping, dateFormat: 'auto' });
    expect(r.dateOrder).toBe('dmy');
    expect((r.records[0] as PostRecord).publishedAt).toBe('2026-04-03');
  });

  it('flags ambiguous numeric dates and assumes month first', () => {
    const r = normalizeRows([row({ Date: '03/04/2026' })], { kind: 'posts', mapping, dateFormat: 'auto' });
    expect(r.dateOrder).toBe('ambiguous');
    expect((r.records[0] as PostRecord).publishedAt).toBe('2026-03-04');
  });

  it('applies default format and campaign only to empty cells, and drops non-http links', () => {
    const r = normalizeRows([row({ Type: '', Link: 'javascript:alert(1)' }), row({ Type: 'Photos', Campaign: 'Spring', Caption: 'b', Link: 'https://x.test/p/1' })],
      { kind: 'posts', mapping, dateFormat: 'auto', defaultFormat: 'Video', defaultCampaign: 'Launch' });
    const [a, b] = r.records as PostRecord[];
    expect([a.format, a.campaign, a.url]).toEqual(['Video', 'Launch', null]);
    expect([b.format, b.campaign, b.url]).toEqual(['Image', 'Spring', 'https://x.test/p/1']);
  });

  it('rejects files over the row limit', () => {
    expect(() => normalizeRows(new Array(100_001).fill({}), { kind: 'posts', mapping, dateFormat: 'auto' })).toThrow(ImportError);
  });

  it('postKey prefers the platform ID', () => {
    expect(postKey({ externalId: '9', publishedAt: 'x', caption: null })).toBe('id:9');
    expect(postKey({ externalId: null, publishedAt: '2026-03-02', caption: 'hi' })).toBe('t:2026-03-02|hi');
  });
});

describe('normalizeRows (daily)', () => {
  it('parses signed net follower changes', () => {
    const r = normalizeRows([{ Day: 'Mar 1, 2026', F: '1,000', N: '-4' }, { Day: 'Mar 2, 2026', F: '', N: '+6' }],
      { kind: 'daily', mapping: { date: 'Day', followers: 'F', newFollowers: 'N' }, dateFormat: 'auto' });
    expect(r.records as DailyRecord[]).toEqual([
      { date: '2026-03-01', followers: 1000, newFollowers: -4, impressions: null, reach: null, profileViews: null },
      { date: '2026-03-02', followers: null, newFollowers: 6, impressions: null, reach: null, profileViews: null },
    ]);
    expect(r.missing).toEqual({ followers: 1 });
  });
});

describe('validateMapping', () => {
  const headers = ['Date', 'Likes', 'Reach'];
  it('requires the date and at least one metric', () => {
    expect(validateMapping('posts', {}, headers)).toEqual(['Choose a column for "Published date".', 'Map at least one metric column.']);
  });
  it('rejects unknown and duplicate columns', () => {
    const e = validateMapping('posts', { publishedAt: 'Date', likes: 'Reach', reach: 'Reach', saves: 'Nope' }, headers);
    expect(e).toContain('Column "Nope" for "Saves" is not in the file.');
    expect(e).toContain('Column "Reach" is mapped to more than one field.');
  });
  it('accepts a valid mapping', () => {
    expect(validateMapping('posts', { publishedAt: 'Date', likes: 'Likes' }, headers)).toEqual([]);
  });
});
