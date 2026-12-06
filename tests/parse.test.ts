import { describe, expect, it } from 'vitest';
import { detectDateOrder, normalizeFormat, parseCount, parseDate, parseSigned, textOrNull } from '../src/shared/parse.ts';
import { suggestKind, suggestMapping } from '../src/shared/fields.ts';
import { csvCell, toCsv } from '../src/shared/csv.ts';

describe('parseCount', () => {
  it.each([
    ['1234', 1234], ['1,234', 1234], [' 12 500 ', 12500], ['1.2K', 1200], ['3.45m', 3450000], ['0', 0], [42, 42], ['7.6', 8],
  ])('%s → %s', (raw, value) => expect(parseCount(raw)).toEqual({ value }));

  it.each(['', '  ', '-', '--', 'N/A', 'null', undefined, null])('treats %s as missing, not zero', (raw) => {
    expect(parseCount(raw)).toEqual({ value: null });
  });

  it('rejects text and negatives with a reason', () => {
    expect(parseCount('abc')).toMatchObject({ value: null, error: expect.stringContaining('not a number') });
    expect(parseCount('-5')).toMatchObject({ value: null, error: 'cannot be negative' });
    expect(parseCount('12%')).toMatchObject({ value: null });
  });

  it('parseSigned allows negative net changes', () => {
    expect(parseSigned('-12')).toEqual({ value: -12 });
    expect(parseSigned('+8')).toEqual({ value: 8 });
    expect(parseSigned('−3')).toEqual({ value: -3 });
    expect(parseSigned('')).toEqual({ value: null });
  });

  it('textOrNull trims and drops placeholders', () => {
    expect(textOrNull('  hi ')).toBe('hi');
    expect(textOrNull('N/A')).toBeNull();
  });
});

describe('parseDate', () => {
  it.each([
    ['2026-03-05', 'auto', '2026-03-05', null],
    ['2026-03-05T14:30:00Z', 'auto', '2026-03-05', '14:30'],
    ['2026-03-05 09:05', 'auto', '2026-03-05', '09:05'],
    ['03/05/2026 14:30', 'mdy', '2026-03-05', '14:30'],
    ['03/05/2026 14:30', 'dmy', '2026-05-03', '14:30'],
    ['25/12/2026', 'auto', '2026-12-25', null],
    ['12/25/26 2:15 PM', 'auto', '2026-12-25', '14:15'],
    ['12/25/2026 12:05 am', 'auto', '2026-12-25', '00:05'],
    ['Mar 5, 2026', 'auto', '2026-03-05', null],
    ['March 5th 2026 8:00 PM', 'auto', '2026-03-05', '20:00'],
    ['5 Mar 2026', 'auto', '2026-03-05', null],
    ['1772720000', 'auto', '2026-03-05', '14:13'],
  ] as const)('%s (%s)', (raw, fmt, date, time) => {
    expect(parseDate(raw, fmt)).toEqual({ date, time });
  });

  it.each(['', 'yesterday', '2026-02-30', '13/13/2026', '2026-03-05 25:00', '1850-01-01', 'Foo 5, 2026'])('rejects %s', (raw) => {
    expect(parseDate(raw)).toBeNull();
  });

  it('detects day order from unambiguous values', () => {
    expect(detectDateOrder(['01/02/2026', '25/02/2026'])).toBe('dmy');
    expect(detectDateOrder(['02/25/2026', '01/02/2026'])).toBe('mdy');
    expect(detectDateOrder(['01/02/2026', '03/04/2026'])).toBe('ambiguous');
    expect(detectDateOrder(['2026-01-02'])).toBe('none');
  });
});

describe('normalizeFormat', () => {
  it.each([['IG reel', 'Reel'], ['Photos', 'Image'], ['IG carousel', 'Carousel'], ['Videos', 'Video'], ['Links', 'Link'], ['status', 'Text'], ['podcast', 'Podcast']])(
    '%s → %s', (raw, out) => expect(normalizeFormat(raw)).toBe(out));
  it('keeps null', () => expect(normalizeFormat(null)).toBeNull());
});

describe('column mapping suggestions', () => {
  it('maps a Meta Business Suite Instagram export', () => {
    const headers = ['Post ID', 'Account username', 'Description', 'Publish time', 'Permalink', 'Post type', 'Date', 'Views', 'Reach', 'Likes', 'Shares', 'Follows', 'Comments', 'Saves'];
    expect(suggestMapping(headers, 'posts')).toEqual({
      publishedAt: 'Publish time', externalId: 'Post ID', format: 'Post type', caption: 'Description', url: 'Permalink',
      impressions: 'Views', reach: 'Reach', likes: 'Likes', comments: 'Comments', shares: 'Shares', saves: 'Saves',
    });
    expect(suggestKind(headers)).toBe('posts');
  });

  it('maps Facebook reactions to likes and does not map "Link clicks" to the post link', () => {
    const m = suggestMapping(['Post ID', 'Publish time', 'Permalink', 'Impressions', 'Reach', 'Reactions', 'Comments', 'Shares', 'Link clicks'], 'posts');
    expect(m.likes).toBe('Reactions');
    expect(m.url).toBe('Permalink');
    expect(Object.values(m)).not.toContain('Link clicks');
  });

  it('recognises a TikTok follower history file as daily data', () => {
    const headers = ['Date', 'Followers', 'Difference in followers from previous day'];
    expect(suggestKind(headers)).toBe('daily');
    expect(suggestMapping(headers, 'daily')).toEqual({ date: 'Date', followers: 'Followers', newFollowers: 'Difference in followers from previous day' });
  });
});

describe('csv', () => {
  it('quotes, escapes and neutralises formulas', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell(1 / 3)).toBe('0.3333');
    expect(csvCell(null)).toBe('');
    expect(toCsv([['a', 1], ['b', null]])).toBe('a,1\r\nb,\r\n');
  });
});
