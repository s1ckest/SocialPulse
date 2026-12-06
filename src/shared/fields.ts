import type { DatasetKind } from './types.ts';

export interface FieldDef {
  key: string;
  label: string;
  type: 'date' | 'number' | 'text';
  required?: boolean;
  help: string;
  /** Normalized header names (lowercase, letters and digits only), most specific first. */
  synonyms: string[];
}

export const POST_FIELDS: FieldDef[] = [
  { key: 'publishedAt', label: 'Published date', type: 'date', required: true, help: 'When the post was published. Rows without a valid date are skipped.',
    synonyms: ['publishtime', 'posttime', 'publishedat', 'publishedtime', 'published', 'publishdate', 'datepublished', 'postdate', 'dateposted', 'postedat', 'createdtime', 'createdat', 'created', 'timestamp', 'date', 'time'] },
  { key: 'externalId', label: 'Post ID', type: 'text', help: 'Used to update a post instead of duplicating it when you re-import a newer export.',
    synonyms: ['postid', 'videoid', 'mediaid', 'contentid', 'id'] },
  { key: 'format', label: 'Content format', type: 'text', help: 'Post type such as Reel, Image, Carousel or Video.',
    synonyms: ['posttype', 'mediatype', 'contenttype', 'mediaproducttype', 'format', 'type'] },
  { key: 'caption', label: 'Caption or title', type: 'text', help: 'Shown in tables so you can recognise the post.',
    synonyms: ['description', 'caption', 'videotitle', 'posttitle', 'title', 'message', 'text', 'content'] },
  { key: 'url', label: 'Post link', type: 'text', help: 'Permalink to the post.',
    synonyms: ['permalink', 'postlink', 'videolink', 'url', 'link'] },
  { key: 'campaign', label: 'Campaign', type: 'text', help: 'Optional campaign label. You can also tag posts after import.',
    synonyms: ['campaign', 'campaignname', 'customlabels', 'label', 'tags', 'tag'] },
  { key: 'impressions', label: 'Impressions / views', type: 'number', help: 'Times the post was shown. Several platforms now call this "Views".',
    synonyms: ['impressions', 'totalimpressions', 'views', 'totalviews', 'videoviews', 'plays'] },
  { key: 'reach', label: 'Reach', type: 'number', help: 'Unique accounts that saw the post.',
    synonyms: ['reach', 'totalreach', 'accountsreached', 'uniqueviewers'] },
  { key: 'likes', label: 'Likes / reactions', type: 'number', help: 'Likes, or reactions on Facebook.',
    synonyms: ['likes', 'totallikes', 'likecount', 'reactions', 'hearts'] },
  { key: 'comments', label: 'Comments', type: 'number', help: 'Number of comments.',
    synonyms: ['comments', 'totalcomments', 'commentcount'] },
  { key: 'shares', label: 'Shares', type: 'number', help: 'Shares, reposts or sends.',
    synonyms: ['shares', 'totalshares', 'sharecount', 'reposts'] },
  { key: 'saves', label: 'Saves', type: 'number', help: 'Saves or bookmarks.',
    synonyms: ['saves', 'totalsaves', 'saved', 'bookmarks', 'favorites'] },
];

export const DAILY_FIELDS: FieldDef[] = [
  { key: 'date', label: 'Date', type: 'date', required: true, help: 'The day the metrics belong to. Rows without a valid date are skipped.',
    synonyms: ['date', 'day', 'reportdate'] },
  { key: 'followers', label: 'Total followers', type: 'number', help: 'Follower count at the end of the day.',
    synonyms: ['followers', 'totalfollowers', 'followercount', 'followerstotal', 'lifetimefollowers'] },
  { key: 'newFollowers', label: 'Net new followers', type: 'number', help: 'Followers gained minus lost that day. Used for growth when totals are missing.',
    synonyms: ['newfollowers', 'netfollowers', 'netnewfollowers', 'differenceinfollowersfrompreviousday', 'followerchange', 'followersgained', 'follows', 'newfollows'] },
  { key: 'impressions', label: 'Impressions / views', type: 'number', help: 'Account-level impressions or views that day.',
    synonyms: ['impressions', 'views', 'videoviews', 'totalviews'] },
  { key: 'reach', label: 'Reach', type: 'number', help: 'Account-level reach that day.',
    synonyms: ['reach', 'accountsreached'] },
  { key: 'profileViews', label: 'Profile visits', type: 'number', help: 'Profile or page visits that day.',
    synonyms: ['profileviews', 'profilevisits', 'pageviews', 'pagevisits'] },
];

export const fieldsFor = (kind: DatasetKind) => (kind === 'posts' ? POST_FIELDS : DAILY_FIELDS);

export type Mapping = Record<string, string | undefined>;

export const normalizeHeader = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Exact-name matching only: a fuzzy "contains" match would map columns like "Link clicks" to the post link. */
export function suggestMapping(headers: string[], kind: DatasetKind): Mapping {
  const used = new Set<string>();
  const mapping: Mapping = {};
  for (const field of fieldsFor(kind)) {
    for (const syn of field.synonyms) {
      const header = headers.find((h) => !used.has(h) && normalizeHeader(h) === syn);
      if (header) { mapping[field.key] = header; used.add(header); break; }
    }
  }
  return mapping;
}

/** Post-level columns win; a file with follower counts and no post columns is daily account data. */
export function suggestKind(headers: string[]): DatasetKind {
  const posts = suggestMapping(headers, 'posts');
  if (posts.caption || posts.url || posts.externalId || posts.format) return 'posts';
  const daily = suggestMapping(headers, 'daily');
  return daily.followers || daily.newFollowers || daily.profileViews ? 'daily' : 'posts';
}
