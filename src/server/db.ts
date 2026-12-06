import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { postKey } from '../shared/normalize.ts';
import type { Account, Daily, DailyRecord, Dataset, DatasetKind, DateRange, Platform, Post, PostRecord, ReportConfig, ReportSummary } from '../shared/types.ts';

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, platform TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS datasets (
  id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, file_name TEXT NOT NULL, imported_at TEXT NOT NULL,
  row_count INTEGER NOT NULL, inserted INTEGER NOT NULL, updated INTEGER NOT NULL, skipped INTEGER NOT NULL, warnings INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  dataset_id INTEGER NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
  post_key TEXT NOT NULL, external_id TEXT, published_at TEXT NOT NULL, format TEXT, caption TEXT, url TEXT, campaign TEXT,
  impressions INTEGER, reach INTEGER, likes INTEGER, comments INTEGER, shares INTEGER, saves INTEGER,
  UNIQUE (account_id, post_key)
);
CREATE INDEX IF NOT EXISTS posts_published ON posts (account_id, published_at);
CREATE TABLE IF NOT EXISTS daily (
  id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  dataset_id INTEGER NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
  date TEXT NOT NULL, followers INTEGER, new_followers INTEGER, impressions INTEGER, reach INTEGER, profile_views INTEGER,
  UNIQUE (account_id, date)
);
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, created_at TEXT NOT NULL, config TEXT NOT NULL, snapshot TEXT NOT NULL
);
`;

type RowObj = Record<string, SQLInputValue>;

const toAccount = (r: RowObj): Account => ({ id: Number(r.id), name: String(r.name), platform: r.platform as Platform, createdAt: String(r.created_at) });
const toDataset = (r: RowObj): Dataset => ({
  id: Number(r.id), accountId: Number(r.account_id), kind: r.kind as DatasetKind, fileName: String(r.file_name), importedAt: String(r.imported_at),
  rowCount: Number(r.row_count), inserted: Number(r.inserted), updated: Number(r.updated), skipped: Number(r.skipped), warnings: Number(r.warnings),
});
const num = (v: SQLInputValue) => (v == null ? null : Number(v));
const str = (v: SQLInputValue) => (v == null ? null : String(v));
const toPost = (r: RowObj): Post => ({
  id: Number(r.id), accountId: Number(r.account_id), datasetId: Number(r.dataset_id), externalId: str(r.external_id),
  publishedAt: String(r.published_at), format: str(r.format), caption: str(r.caption), url: str(r.url), campaign: str(r.campaign),
  impressions: num(r.impressions), reach: num(r.reach), likes: num(r.likes), comments: num(r.comments), shares: num(r.shares), saves: num(r.saves),
});
const toDaily = (r: RowObj): Daily => ({
  id: Number(r.id), accountId: Number(r.account_id), datasetId: Number(r.dataset_id), date: String(r.date),
  followers: num(r.followers), newFollowers: num(r.new_followers), impressions: num(r.impressions), reach: num(r.reach), profileViews: num(r.profile_views),
});

export interface PostFilter { accountIds?: number[]; range?: DateRange; campaign?: string | null }

const now = () => new Date().toISOString();

export function openDb(file: string) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);

  const all = (sql: string, ...params: SQLInputValue[]) => db.prepare(sql).all(...params) as RowObj[];
  const get = (sql: string, ...params: SQLInputValue[]) => db.prepare(sql).get(...params) as RowObj | undefined;
  const tx = <T>(fn: () => T): T => {
    db.exec('BEGIN');
    try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
  };

  function accountWhere(f: PostFilter, dateCol: string) {
    const where: string[] = [];
    const params: SQLInputValue[] = [];
    if (f.accountIds?.length) { where.push(`account_id IN (${f.accountIds.map(() => '?').join(',')})`); params.push(...f.accountIds); }
    // Published timestamps start with the date, so "<= to + 'T99'" includes every time on the last day.
    if (f.range) { where.push(`${dateCol} >= ? AND ${dateCol} <= ?`); params.push(f.range.from, `${f.range.to}T99`); }
    return { where, params };
  }

  return {
    close: () => db.close(),

    listAccounts: () => all('SELECT * FROM accounts ORDER BY name COLLATE NOCASE').map(toAccount),
    getAccount: (id: number) => { const r = get('SELECT * FROM accounts WHERE id = ?', id); return r ? toAccount(r) : null; },
    createAccount(name: string, platform: Platform): Account {
      const r = db.prepare('INSERT INTO accounts (name, platform, created_at) VALUES (?, ?, ?)').run(name, platform, now());
      return this.getAccount(Number(r.lastInsertRowid))!;
    },
    updateAccount: (id: number, name: string, platform: Platform) => db.prepare('UPDATE accounts SET name = ?, platform = ? WHERE id = ?').run(name, platform, id).changes > 0,
    deleteAccount: (id: number) => db.prepare('DELETE FROM accounts WHERE id = ?').run(id).changes > 0,

    listDatasets: () => all('SELECT * FROM datasets ORDER BY imported_at DESC, id DESC').map(toDataset),
    deleteDataset: (id: number) => db.prepare('DELETE FROM datasets WHERE id = ?').run(id).changes > 0,

    /** Stores one validated import. Re-imported posts (same ID, or same time and caption) are updated in place. */
    importRecords(accountId: number, kind: DatasetKind, fileName: string, rowCount: number, skipped: number, warnings: number, records: (PostRecord | DailyRecord)[]): Dataset {
      return tx(() => {
        const ds = db.prepare('INSERT INTO datasets (account_id, kind, file_name, imported_at, row_count, inserted, updated, skipped, warnings) VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?)')
          .run(accountId, kind, fileName, now(), rowCount, skipped, warnings);
        const datasetId = Number(ds.lastInsertRowid);
        let inserted = 0, updated = 0;
        if (kind === 'posts') {
          const exists = db.prepare('SELECT id FROM posts WHERE account_id = ? AND post_key = ?');
          const upsert = db.prepare(`INSERT INTO posts (account_id, dataset_id, post_key, external_id, published_at, format, caption, url, campaign, impressions, reach, likes, comments, shares, saves)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (account_id, post_key) DO UPDATE SET dataset_id = excluded.dataset_id, external_id = excluded.external_id, published_at = excluded.published_at,
              format = excluded.format, caption = excluded.caption, url = excluded.url, campaign = COALESCE(excluded.campaign, posts.campaign),
              impressions = excluded.impressions, reach = excluded.reach, likes = excluded.likes, comments = excluded.comments, shares = excluded.shares, saves = excluded.saves`);
          for (const p of records as PostRecord[]) {
            const key = postKey(p);
            if (exists.get(accountId, key)) updated++; else inserted++;
            upsert.run(accountId, datasetId, key, p.externalId, p.publishedAt, p.format, p.caption, p.url, p.campaign, p.impressions, p.reach, p.likes, p.comments, p.shares, p.saves);
          }
        } else {
          const exists = db.prepare('SELECT id FROM daily WHERE account_id = ? AND date = ?');
          const upsert = db.prepare(`INSERT INTO daily (account_id, dataset_id, date, followers, new_followers, impressions, reach, profile_views) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (account_id, date) DO UPDATE SET dataset_id = excluded.dataset_id,
              followers = COALESCE(excluded.followers, daily.followers), new_followers = COALESCE(excluded.new_followers, daily.new_followers),
              impressions = COALESCE(excluded.impressions, daily.impressions), reach = COALESCE(excluded.reach, daily.reach), profile_views = COALESCE(excluded.profile_views, daily.profile_views)`);
          for (const d of records as DailyRecord[]) {
            if (exists.get(accountId, d.date)) updated++; else inserted++;
            upsert.run(accountId, datasetId, d.date, d.followers, d.newFollowers, d.impressions, d.reach, d.profileViews);
          }
        }
        db.prepare('UPDATE datasets SET inserted = ?, updated = ? WHERE id = ?').run(inserted, updated, datasetId);
        // A dataset whose rows were all taken over by this import holds nothing any more.
        db.exec(`DELETE FROM datasets WHERE id <> ${datasetId} AND kind = '${kind === 'posts' ? 'posts' : 'daily'}'
          AND NOT EXISTS (SELECT 1 FROM ${kind === 'posts' ? 'posts' : 'daily'} t WHERE t.dataset_id = datasets.id)`);
        return toDataset(get('SELECT * FROM datasets WHERE id = ?', datasetId)!);
      });
    },

    posts(f: PostFilter = {}): Post[] {
      const { where, params } = accountWhere(f, 'published_at');
      if (f.campaign === '') where.push('campaign IS NULL');
      else if (f.campaign) { where.push('campaign = ?'); params.push(f.campaign); }
      return all(`SELECT * FROM posts ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY published_at DESC, id DESC`, ...params).map(toPost);
    },
    daily(f: PostFilter = {}): Daily[] {
      const { where, params } = accountWhere(f, 'date');
      return all(`SELECT * FROM daily ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY date`, ...params).map(toDaily);
    },

    /** Earliest and latest date with data, per account. */
    bounds() {
      return all(`SELECT account_id, MIN(d) AS min, MAX(d) AS max FROM (
        SELECT account_id, substr(published_at, 1, 10) AS d FROM posts UNION ALL SELECT account_id, date AS d FROM daily) GROUP BY account_id`)
        .map((r) => ({ accountId: Number(r.account_id), min: String(r.min), max: String(r.max) }));
    },
    campaigns: () => all('SELECT campaign, COUNT(*) AS n FROM posts WHERE campaign IS NOT NULL GROUP BY campaign ORDER BY campaign COLLATE NOCASE')
      .map((r) => ({ name: String(r.campaign), posts: Number(r.n) })),
    counts: () => {
      const r = get('SELECT (SELECT COUNT(*) FROM posts) AS posts, (SELECT COUNT(*) FROM daily) AS daily')!;
      return { posts: Number(r.posts), daily: Number(r.daily) };
    },

    /** Sets (or clears, with null) the campaign of the given posts. */
    tagPosts(ids: number[], campaign: string | null): number {
      if (!ids.length) return 0;
      return Number(db.prepare(`UPDATE posts SET campaign = ? WHERE id IN (${ids.map(() => '?').join(',')})`).run(campaign, ...ids).changes);
    },
    renameCampaign: (from: string, to: string | null) => Number(db.prepare('UPDATE posts SET campaign = ? WHERE campaign = ?').run(to, from).changes),

    listReports: (): ReportSummary[] => all('SELECT id, title, created_at, config FROM reports ORDER BY created_at DESC, id DESC')
      .map((r) => ({ id: Number(r.id), title: String(r.title), createdAt: String(r.created_at), config: JSON.parse(String(r.config)) as ReportConfig })),
    getReport(id: number) {
      const r = get('SELECT * FROM reports WHERE id = ?', id);
      return r ? { id, title: String(r.title), createdAt: String(r.created_at), config: JSON.parse(String(r.config)) as ReportConfig, snapshot: JSON.parse(String(r.snapshot)) } : null;
    },
    saveReport(config: ReportConfig, snapshot: unknown) {
      const r = db.prepare('INSERT INTO reports (title, created_at, config, snapshot) VALUES (?, ?, ?, ?)').run(config.title, now(), JSON.stringify(config), JSON.stringify(snapshot));
      return Number(r.lastInsertRowid);
    },
    deleteReport: (id: number) => db.prepare('DELETE FROM reports WHERE id = ?').run(id).changes > 0,
  };
}

export type Db = ReturnType<typeof openDb>;
