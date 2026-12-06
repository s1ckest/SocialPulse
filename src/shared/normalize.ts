import { fieldsFor, type Mapping } from './fields.ts';
import { detectDateOrder, normalizeFormat, parseCount, parseDate, parseSigned, textOrNull } from './parse.ts';
import type { DailyRecord, DatasetKind, DateFormat, PostRecord } from './types.ts';

export type Row = Record<string, unknown>;

export interface Issue {
  /** Spreadsheet row number: the header is row 1, so the first data row is row 2. */
  row: number;
  field: string;
  message: string;
  severity: 'error' | 'warning';
}

export interface ImportOptions {
  kind: DatasetKind;
  mapping: Mapping;
  dateFormat: DateFormat;
  /** Applied to posts whose format cell is empty (TikTok exports have no type column). */
  defaultFormat?: string | null;
  /** Applied to posts whose campaign cell is empty. */
  defaultCampaign?: string | null;
}

export interface NormalizeResult<T> {
  records: T[];
  /** First issues only; counts below are complete. */
  issues: Issue[];
  total: number;
  skipped: number;
  blank: number;
  duplicates: number;
  warnings: number;
  /** Rows imported with this metric empty, per field key. */
  missing: Record<string, number>;
  /** The day order actually used for numeric dates. */
  dateOrder: 'ymd' | 'mdy' | 'dmy' | 'ambiguous' | 'none';
}

export const MAX_ROWS = 100_000;
const MAX_ISSUES = 200;
const COUNT_FIELDS = { posts: ['impressions', 'reach', 'likes', 'comments', 'shares', 'saves'], daily: ['followers', 'impressions', 'reach', 'profileViews'] };

export class ImportError extends Error {}

/** Checks that a mapping names real columns and covers the required fields. */
export function validateMapping(kind: DatasetKind, mapping: Mapping, headers: string[]): string[] {
  const errors: string[] = [];
  const fields = fieldsFor(kind);
  for (const f of fields) {
    const h = mapping[f.key];
    if (f.required && !h) errors.push(`Choose a column for "${f.label}".`);
    if (h && !headers.includes(h)) errors.push(`Column "${h}" for "${f.label}" is not in the file.`);
  }
  const used = fields.map((f) => mapping[f.key]).filter(Boolean);
  const dupes = used.filter((h, i) => used.indexOf(h) !== i);
  for (const h of new Set(dupes)) errors.push(`Column "${h}" is mapped to more than one field.`);
  const metrics = COUNT_FIELDS[kind].concat(kind === 'daily' ? ['newFollowers'] : []);
  if (!metrics.some((k) => mapping[k])) errors.push('Map at least one metric column.');
  return errors;
}

/** Applies a column mapping to raw CSV rows, validates every value and reports what was skipped or missing. */
export function normalizeRows(rows: Row[], opts: ImportOptions): NormalizeResult<PostRecord | DailyRecord> {
  if (rows.length > MAX_ROWS) throw new ImportError(`The file has ${rows.length.toLocaleString('en-US')} rows. The limit is ${MAX_ROWS.toLocaleString('en-US')}.`);
  const { kind, mapping } = opts;
  const dateKey = kind === 'posts' ? 'publishedAt' : 'date';
  const col = (row: Row, key: string) => (mapping[key] ? row[mapping[key]!] : undefined);

  const detected = detectDateOrder(rows.map((r) => col(r, dateKey)));
  const order = opts.dateFormat !== 'auto' ? opts.dateFormat : detected === 'dmy' ? 'dmy' : 'mdy';

  const issues: Issue[] = [];
  let warnings = 0, skipped = 0, blank = 0;
  const issue = (i: Issue) => { if (i.severity === 'warning') warnings++; if (issues.length < MAX_ISSUES) issues.push(i); };
  const missing: Record<string, number> = {};
  const byKey = new Map<string, PostRecord | DailyRecord>();
  let duplicates = 0;

  rows.forEach((raw, index) => {
    const rowNo = index + 2;
    if (Object.values(raw).every((v) => v == null || String(v).trim() === '')) { blank++; return; }

    const rawDate = col(raw, dateKey);
    const parsed = parseDate(rawDate, order);
    if (!parsed) {
      skipped++;
      issue({ row: rowNo, field: dateKey, severity: 'error', message: rawDate == null || String(rawDate).trim() === '' ? 'Missing date: row skipped.' : `Unreadable date "${String(rawDate).trim()}": row skipped.` });
      return;
    }

    const counts: Record<string, number | null> = {};
    for (const key of COUNT_FIELDS[kind]) {
      if (!mapping[key]) { counts[key] = null; continue; }
      const r = parseCount(col(raw, key));
      if (r.error) issue({ row: rowNo, field: key, severity: 'warning', message: `${r.error}: kept as missing.` });
      counts[key] = r.value;
      if (r.value == null) missing[key] = (missing[key] ?? 0) + 1;
    }
    if (counts.reach != null && counts.impressions != null && counts.reach > counts.impressions) {
      issue({ row: rowNo, field: 'reach', severity: 'warning', message: 'Reach is higher than impressions. Check that the columns are mapped correctly.' });
    }

    let record: PostRecord | DailyRecord;
    let key: string;
    if (kind === 'posts') {
      const caption = textOrNull(col(raw, 'caption'));
      const post: PostRecord = {
        externalId: textOrNull(col(raw, 'externalId')),
        publishedAt: parsed.time ? `${parsed.date}T${parsed.time}` : parsed.date,
        format: normalizeFormat(textOrNull(col(raw, 'format')) ?? (opts.defaultFormat?.trim() || null)),
        caption: caption && caption.length > 2000 ? caption.slice(0, 2000) : caption,
        url: textOrNull(col(raw, 'url')),
        campaign: textOrNull(col(raw, 'campaign')) ?? (opts.defaultCampaign?.trim() || null),
        impressions: counts.impressions, reach: counts.reach, likes: counts.likes,
        comments: counts.comments, shares: counts.shares, saves: counts.saves,
      };
      if (post.url && !/^https?:\/\//i.test(post.url)) post.url = null;
      record = post;
      key = postKey(post);
    } else {
      let net: number | null = null;
      if (mapping.newFollowers) {
        const r = parseSigned(col(raw, 'newFollowers'));
        if (r.error) issue({ row: rowNo, field: 'newFollowers', severity: 'warning', message: `${r.error}: kept as missing.` });
        net = r.value;
        if (net == null) missing.newFollowers = (missing.newFollowers ?? 0) + 1;
      }
      record = { date: parsed.date, followers: counts.followers, newFollowers: net, impressions: counts.impressions, reach: counts.reach, profileViews: counts.profileViews };
      key = parsed.date;
    }
    if (byKey.has(key)) {
      duplicates++;
      issue({ row: rowNo, field: dateKey, severity: 'warning', message: 'Duplicate of an earlier row: the later row was kept.' });
    }
    byKey.set(key, record);
  });

  return {
    records: [...byKey.values()], issues, total: rows.length, skipped, blank, duplicates, warnings, missing,
    dateOrder: detected === 'none' ? 'none' : opts.dateFormat !== 'auto' ? opts.dateFormat : detected === 'ambiguous' ? 'ambiguous' : order,
  };
}

/** Identity of a post across imports: the platform ID when present, otherwise publish time plus caption. */
export const postKey = (p: Pick<PostRecord, 'externalId' | 'publishedAt' | 'caption'>) =>
  p.externalId ? `id:${p.externalId}` : `t:${p.publishedAt}|${(p.caption ?? '').slice(0, 80)}`;
