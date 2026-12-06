import type { Analytics } from './analytics.ts';
import { fmtDate, fmtInt, fmtPct, fmtSignedPct } from './format.ts';
import { MIN_SAMPLE, engagementRate, type GroupStat } from './metrics.ts';
import type { PostRecord } from './types.ts';

export interface Insight {
  id: string;
  /** "finding" states a measured result; "limit" explains what the data cannot show. */
  kind: 'finding' | 'limit';
  title: string;
  detail: string;
  caveat?: string;
}

export const CORRELATION_CAVEAT =
  'This is a pattern in your data, not proof of cause. Topic, audience, paid promotion and timing can also explain it.';
const SMALL_GAP = 'The gap is under 10%, which is small enough to be normal variation.';

type Input = Omit<Analytics, 'insights'>;

/** Compares the best and worst groups that have enough posts. Returns null when fewer than two qualify. */
function compareGroups(groups: GroupStat[], rate: 'erReach' | 'erImpressions') {
  const ok = groups.filter((g) => g.sufficient && g[rate] != null).sort((a, b) => b[rate]! - a[rate]!);
  if (ok.length < 2) return null;
  const best = ok[0], worst = ok.at(-1)!;
  return { best, worst, small: (best[rate]! - worst[rate]!) / worst[rate]! < 0.1, qualifying: ok.length };
}

/**
 * Plain-language statements derived deterministically from the analytics. Every sentence is built from computed
 * numbers; when the data is too thin the insight says so instead of guessing.
 */
export function buildInsights(a: Input, posts?: PostRecord[]): Insight[] {
  const out: Insight[] = [];
  const rate = a.availability.reach ? 'erReach' : 'erImpressions';
  const rateLabel = rate === 'erReach' ? 'engagement rate by reach' : 'engagement rate by impressions';
  const cur = a.current, prev = a.previous;

  if (cur.posts === 0) {
    return [{ id: 'no-posts', kind: 'limit', title: 'No posts in this period', detail: 'Choose a wider date range or import post data for the selected accounts.' }];
  }
  if (!a.availability.engagements) {
    out.push({ id: 'no-engagement', kind: 'limit', title: 'No interaction columns', detail: 'Likes, comments, shares and saves are all missing, so engagement cannot be calculated. Map at least one of them when importing.' });
  }

  // Period comparison
  const missingBefore = a.compare ? a.coverage.filter((c) => c.current > 0 && c.previous === 0) : [];
  const missingNow = a.compare ? a.coverage.filter((c) => c.current === 0 && c.previous > 0) : [];
  if (missingBefore.length || missingNow.length) {
    const names = (cs: typeof missingBefore) => cs.map((c) => c.name).join(', ');
    out.push({ id: 'coverage', kind: 'limit', title: 'The periods do not cover the same accounts',
      detail: `${missingBefore.length ? `No posts in the comparison period for: ${names(missingBefore)}. ` : ''}${missingNow.length ? `No posts in this period for: ${names(missingNow)}. ` : ''}Period-over-period changes partly reflect which data was imported, not only performance. Filter to one account for a like-for-like comparison.` });
  }
  if (prev && a.compare) {
    const c = cur[rate].value, p = prev[rate].value;
    if (cur.posts < MIN_SAMPLE || prev.posts < MIN_SAMPLE) {
      out.push({ id: 'period', kind: 'limit', title: 'Not enough posts to compare periods',
        detail: `This period has ${cur.posts} post${cur.posts === 1 ? '' : 's'} and the comparison period has ${prev.posts}. Each needs at least ${MIN_SAMPLE} for a fair comparison.` });
    } else if (c != null && p != null) {
      const pct = ((c - p) / p) * 100;
      out.push({ id: 'period', kind: 'finding',
        title: `${rateLabel[0].toUpperCase()}${rateLabel.slice(1)} ${Math.abs(pct) < 0.05 ? 'held steady' : pct > 0 ? 'rose' : 'fell'}: ${fmtPct(c)} vs ${fmtPct(p)}`,
        detail: `${fmtPct(c)} across ${cur[rate].n} posts from ${fmtDate(a.range.from)} to ${fmtDate(a.range.to)}, compared with ${fmtPct(p)} across ${prev[rate].n} posts from ${fmtDate(a.compare.from)} to ${fmtDate(a.compare.to)} (${fmtSignedPct(pct)}).` });
    }
    const rc = cur.reach.value, rp = prev.reach.value;
    if (rc != null && rp != null && rp > 0 && cur.posts >= MIN_SAMPLE && prev.posts >= MIN_SAMPLE) {
      out.push({ id: 'reach', kind: 'finding',
        title: `Total post reach ${rc >= rp ? 'grew' : 'fell'} by ${Math.abs(((rc - rp) / rp) * 100).toFixed(1)}%`,
        detail: `${fmtInt(rc)} vs ${fmtInt(rp)} across ${cur.reach.n} and ${prev.reach.n} posts. Average reach per post was ${fmtInt(rc / cur.reach.n)} vs ${fmtInt(rp / prev.reach.n)}.` });
    }
  }

  // Followers
  const grown = a.growth.filter((g) => g.current.change != null);
  if (grown.length) {
    const change = cur.followerChange!;
    out.push({ id: 'followers', kind: 'finding',
      title: `Followers ${change >= 0 ? 'grew by' : 'fell by'} ${fmtInt(Math.abs(change))}${cur.followerGrowthPct != null ? ` (${fmtSignedPct(cur.followerGrowthPct)})` : ''}`,
      detail: grown.length > 1
        ? grown.map((g) => `${g.name}: ${g.current.change! >= 0 ? '+' : '−'}${fmtInt(Math.abs(g.current.change!))}`).join(' · ')
        : `Based on ${grown[0].current.method === 'totals' ? `follower totals on ${grown[0].current.days} days` : `daily net follower changes on ${grown[0].current.days} days`} in this period.` });
  } else {
    out.push({ id: 'followers', kind: 'limit', title: 'No follower data for this period', detail: 'Import a daily account metrics file with follower totals or daily new followers to see audience growth.' });
  }

  // Content format
  if (!a.availability.formats) {
    out.push({ id: 'format', kind: 'limit', title: 'Content format not in your data', detail: 'Map a post type column, or set a default format when importing, to compare formats.' });
  } else {
    const cmp = compareGroups(a.formats, rate);
    out.push(cmp
      ? { id: 'format', kind: 'finding', title: `${cmp.best.key} posts had the highest ${rateLabel}`,
          detail: `${cmp.best.key}: ${fmtPct(cmp.best[rate])} across ${cmp.best.posts} posts. Lowest: ${cmp.worst.key} at ${fmtPct(cmp.worst[rate])} across ${cmp.worst.posts} posts.${cmp.small ? ` ${SMALL_GAP}` : ''}`,
          caveat: CORRELATION_CAVEAT }
      : { id: 'format', kind: 'limit', title: 'Not enough data to compare formats', detail: `At least two formats need ${MIN_SAMPLE} or more posts each in this period.` });
  }

  // Posting day
  const day = compareGroups(a.weekdays, rate);
  out.push(day
    ? { id: 'weekday', kind: 'finding', title: `Posts published on ${day.best.key} had the highest ${rateLabel}`,
        detail: `${day.best.key}: ${fmtPct(day.best[rate])} across ${day.best.posts} posts. Lowest: ${day.worst.key} at ${fmtPct(day.worst[rate])} across ${day.worst.posts} posts. ${day.qualifying} of 7 days had enough posts to compare.${day.small ? ` ${SMALL_GAP}` : ''}`,
        caveat: CORRELATION_CAVEAT }
    : { id: 'weekday', kind: 'limit', title: 'Not enough data to compare posting days', detail: `At least two weekdays need ${MIN_SAMPLE} or more posts each in this period.` });

  // Posting time
  if (!a.availability.postTimes) {
    out.push({ id: 'time', kind: 'limit', title: 'Post times not in your data', detail: 'The published date column has no time of day, so posting time cannot be analysed.' });
  } else {
    const t = compareGroups(a.timeBlocks, rate);
    out.push(t
      ? { id: 'time', kind: 'finding', title: `Posts published ${t.best.key} had the highest ${rateLabel}`,
          detail: `${fmtPct(t.best[rate])} across ${t.best.posts} posts, vs ${fmtPct(t.worst[rate])} across ${t.worst.posts} posts published ${t.worst.key}. Times are as written in your export.${t.small ? ` ${SMALL_GAP}` : ''}`,
          caveat: CORRELATION_CAVEAT }
      : { id: 'time', kind: 'limit', title: 'Not enough data to compare posting times', detail: `At least two four-hour time blocks need ${MIN_SAMPLE} or more posts each.` });
  }

  // Concentration of engagement
  const total = cur.engagements.value;
  if (total && cur.engagements.n >= MIN_SAMPLE && a.topByEngagements.length) {
    const top = a.topByEngagements[0];
    const share = (top.engagements! / total) * 100;
    out.push({ id: 'top-post', kind: 'finding', title: `Your top post earned ${fmtPct(share, 1)} of all engagements`,
      detail: `${fmtInt(top.engagements)} of ${fmtInt(total)} engagements came from the post published ${fmtDate(top.publishedAt)}${top.format ? ` (${top.format})` : ''}.` });
  }

  // Campaign vs untagged
  if (posts && a.availability.campaigns) {
    const tagged = posts.filter((p) => p.campaign), untagged = posts.filter((p) => !p.campaign);
    const tr = engagementRate(tagged, rate === 'erReach' ? 'reach' : 'impressions'), ur = engagementRate(untagged, rate === 'erReach' ? 'reach' : 'impressions');
    if (tagged.length >= MIN_SAMPLE && untagged.length >= MIN_SAMPLE && tr.value != null && ur.value != null) {
      out.push({ id: 'campaigns', kind: 'finding', title: `Campaign posts: ${fmtPct(tr.value)} vs ${fmtPct(ur.value)} for other posts`,
        detail: `${rateLabel[0].toUpperCase()}${rateLabel.slice(1)} for ${tagged.length} campaign-tagged posts compared with ${untagged.length} untagged posts.`, caveat: CORRELATION_CAVEAT });
    } else {
      out.push({ id: 'campaigns', kind: 'limit', title: 'Not enough data to compare campaign and other posts',
        detail: `${tagged.length} tagged and ${untagged.length} untagged posts in this period; each group needs at least ${MIN_SAMPLE}.` });
    }
  }
  return out;
}
