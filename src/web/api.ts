import type { Analytics, PostRow, ReportSnapshot } from '../shared/analytics.ts';
import type { Account, Dataset, DateRange, ReportConfig, ReportSummary } from '../shared/types.ts';

export interface AppState {
  accounts: Account[];
  datasets: Dataset[];
  bounds: { accountId: number; min: string; max: string }[];
  campaigns: { name: string; posts: number }[];
  counts: { posts: number; daily: number };
}

export interface Filters {
  accountIds: number[];
  range: DateRange;
  compareMode: 'previous' | 'none' | 'custom';
  compare: DateRange;
  /** '' = all posts, '__untagged__' = posts without a campaign, otherwise a campaign name. */
  campaign: string;
}

async function request<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { method: init?.method ?? 'GET', headers: init?.body ? { 'content-type': 'application/json' } : undefined, body: init?.body ? JSON.stringify(init.body) : undefined });
  } catch {
    throw new Error('Cannot reach the SocialPulse server. Is it still running?');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? `Request failed (${res.status}).`);
  return data as T;
}

export const filterQuery = (f: Filters, withCompare = true) => {
  const q = new URLSearchParams({ from: f.range.from, to: f.range.to });
  if (f.accountIds.length) q.set('accounts', f.accountIds.join(','));
  if (f.campaign) q.set('campaign', f.campaign);
  if (withCompare) {
    q.set('compare', f.compareMode);
    if (f.compareMode === 'custom') { q.set('cfrom', f.compare.from); q.set('cto', f.compare.to); }
  }
  return q.toString();
};

export const api = {
  state: () => request<AppState>('/api/state'),
  analytics: (f: Filters) => request<Analytics>(`/api/analytics?${filterQuery(f)}`),
  posts: (f: Filters) => request<PostRow[]>(`/api/posts?${filterQuery(f, false)}`),
  postsCsvUrl: (f: Filters) => `/api/posts?${filterQuery(f, false)}&format=csv`,
  tag: (ids: number[], campaign: string | null) => request<{ updated: number }>('/api/posts/campaign', { method: 'POST', body: { ids, campaign } }),
  renameCampaign: (from: string, to: string | null) => request<{ updated: number }>('/api/campaigns/rename', { method: 'POST', body: { from, to } }),
  createAccount: (name: string, platform: string) => request<Account>('/api/accounts', { method: 'POST', body: { name, platform } }),
  updateAccount: (id: number, name: string, platform: string) => request('/api/accounts/' + id, { method: 'PATCH', body: { name, platform } }),
  deleteAccount: (id: number) => request(`/api/accounts/${id}`, { method: 'DELETE' }),
  deleteDataset: (id: number) => request(`/api/datasets/${id}`, { method: 'DELETE' }),
  importRows: (body: unknown) => request<{ dataset: Dataset; result: { total: number; skipped: number; blank: number; duplicates: number; warnings: number } }>('/api/import', { method: 'POST', body }),
  loadExample: () => request<{ account: Account }>('/api/example', { method: 'POST' }),
  reports: () => request<ReportSummary[]>('/api/reports'),
  report: (id: number) => request<ReportSummary & { snapshot: ReportSnapshot }>(`/api/reports/${id}`),
  createReport: (config: ReportConfig) => request<ReportSummary & { snapshot: ReportSnapshot }>('/api/reports', { method: 'POST', body: config }),
  deleteReport: (id: number) => request(`/api/reports/${id}`, { method: 'DELETE' }),
};
