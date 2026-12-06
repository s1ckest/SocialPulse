export const PLATFORMS = ['instagram', 'facebook', 'tiktok', 'linkedin', 'x', 'youtube', 'other'] as const;
export type Platform = (typeof PLATFORMS)[number];
export const PLATFORM_LABELS: Record<Platform, string> = {
  instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', linkedin: 'LinkedIn', x: 'X', youtube: 'YouTube', other: 'Other',
};

export type DatasetKind = 'posts' | 'daily';
export const KIND_LABELS: Record<DatasetKind, string> = { posts: 'Post performance', daily: 'Daily account metrics' };

export interface Account { id: number; name: string; platform: Platform; createdAt: string }

/** One post after mapping and validation. A null metric means "not in the file", never zero. */
export interface PostRecord {
  externalId: string | null;
  /** Wall-clock time as exported: "YYYY-MM-DD" or "YYYY-MM-DDTHH:mm". No time zone conversion. */
  publishedAt: string;
  format: string | null;
  caption: string | null;
  url: string | null;
  campaign: string | null;
  impressions: number | null;
  reach: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
}

export interface DailyRecord {
  date: string;
  followers: number | null;
  newFollowers: number | null;
  impressions: number | null;
  reach: number | null;
  profileViews: number | null;
}

export interface Post extends PostRecord { id: number; accountId: number; datasetId: number }
export interface Daily extends DailyRecord { id: number; accountId: number; datasetId: number }

export interface Dataset {
  id: number; accountId: number; kind: DatasetKind; fileName: string; importedAt: string;
  rowCount: number; inserted: number; updated: number; skipped: number; warnings: number;
}

export type DateFormat = 'auto' | 'ymd' | 'mdy' | 'dmy';

export interface DateRange { from: string; to: string }

export const REPORT_SECTIONS = ['summary', 'insights', 'audience', 'trend', 'topPosts', 'formats', 'timing', 'campaigns'] as const;
export type ReportSection = (typeof REPORT_SECTIONS)[number];
export const REPORT_SECTION_LABELS: Record<ReportSection, string> = {
  summary: 'KPI summary and period comparison',
  insights: 'Data-based insights',
  audience: 'Follower growth',
  trend: 'Reach and engagement trend',
  topPosts: 'Top posts',
  formats: 'Performance by content format',
  timing: 'Posting day and time',
  campaigns: 'Campaign results',
};

export interface ReportConfig {
  title: string;
  preparedFor: string;
  accountIds: number[];
  range: DateRange;
  compare: DateRange | null;
  campaign: string | null;
  sections: ReportSection[];
  notes: string;
}

export interface ReportSummary { id: number; title: string; createdAt: string; config: ReportConfig }
