/**
 * Generates the SYNTHETIC example dataset and test fixtures. Every value is made up by a seeded random
 * generator, so the output is identical on every run. Nothing here comes from a real account.
 *
 *   node scripts/generate-sample.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toCsv, type Cell } from '../src/shared/csv.ts';
import { addDays, eachDay, weekdayIndex } from '../src/shared/dates.ts';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const NOTE = 'SYNTHETIC EXAMPLE DATA - not from a real account';

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface GenPost { id: string; date: string; time: string; format: string; caption: string; campaign: string | null; impressions: number; reach: number; likes: number; comments: number; shares: number; saves: number }

const TOPICS = ['Behind the scenes at the studio', 'New colourway preview', 'Customer spotlight', 'How we pack an order', 'Care guide: making it last',
  'Weekend restock', 'Meet the maker', 'Styling three ways', 'Sneak peek', 'Q&A: your questions answered', 'Workshop tour', 'Limited run announcement'];
const FORMAT_REACH: Record<string, number> = { Reel: 1.7, Carousel: 1.05, Image: 0.85, Video: 1.25 };
const FORMAT_ER: Record<string, number> = { Reel: 1.0, Carousel: 1.3, Image: 0.85, Video: 0.95 };
const DAY_FACTOR = [1.0, 1.1, 1.0, 1.12, 0.95, 0.85, 0.88];

/** Posts and daily follower history for one synthetic account. */
function generate(seed: number, from: string, to: string, startFollowers: number, formats: [string, number][]) {
  const r = rng(seed);
  const noise = (spread: number) => Math.exp((r() + r() + r() - 1.5) * spread);
  const pick = () => { let x = r(), acc = 0; for (const [f, w] of formats) { acc += w; if (x <= acc) return f; } return formats[0][0]; };
  const posts: GenPost[] = [];
  const daily: { date: string; followers: number; net: number; impressions: number; reach: number; profileViews: number }[] = [];
  let followers = startFollowers, n = 0;
  for (const date of eachDay({ from, to })) {
    const inSummer = date >= '2026-06-15' && date <= '2026-07-15', inAutumn = date >= '2026-09-20' && date <= '2026-10-20';
    const postsToday = r() < (inSummer || inAutumn ? 0.75 : 0.55) ? (r() < 0.12 ? 2 : 1) : 0;
    let dayImpr = 0, dayReach = 0;
    for (let k = 0; k < postsToday; k++) {
      const format = pick();
      const hour = [8, 9, 12, 13, 17, 18, 19, 20, 21, 7, 22][Math.floor(r() * 11)];
      const timeFactor = hour >= 17 && hour <= 20 ? 1.12 : hour >= 21 || hour < 8 ? 0.8 : 1;
      const reach = Math.round(followers * 0.28 * FORMAT_REACH[format] * DAY_FACTOR[weekdayIndex(date)] * timeFactor * noise(0.6));
      const impressions = Math.round(reach * (1.18 + r() * 0.45));
      const eng = Math.max(1, Math.round(reach * 0.045 * FORMAT_ER[format] * noise(0.5)));
      const campaign = inSummer && r() < 0.7 ? 'Summer Sale' : inAutumn && r() < 0.7 ? 'Autumn Launch' : null;
      n++;
      posts.push({
        id: `SP${String(seed).slice(-2)}${String(n).padStart(4, '0')}`, date, time: `${String(hour).padStart(2, '0')}:${String(Math.floor(r() * 60)).padStart(2, '0')}`, format,
        caption: `[Synthetic] ${TOPICS[Math.floor(r() * TOPICS.length)]}${campaign ? ` #${campaign.replace(' ', '')}` : ''}`, campaign, impressions, reach,
        likes: Math.round(eng * 0.78), comments: Math.round(eng * 0.07), shares: Math.round(eng * 0.06), saves: Math.round(eng * 0.09),
      });
      dayImpr += impressions; dayReach += reach;
    }
    const net = Math.round((followers * 0.0016 + dayReach * 0.004) * noise(0.5) - followers * 0.0006 * r());
    followers += net;
    daily.push({ date, followers, net, impressions: dayImpr + Math.round(followers * 0.15 * noise(0.3)), reach: Math.round((dayReach + followers * 0.1) * 0.8 * noise(0.2)), profileViews: Math.round(followers * 0.012 * noise(0.4) + dayReach * 0.01) });
  }
  return { posts, daily };
}

const mdy = (d: string, t: string) => `${d.slice(5, 7)}/${d.slice(8, 10)}/${d.slice(0, 4)} ${t}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const longDate = (d: string, t: string) => {
  const h = +t.slice(0, 2);
  return `${MONTHS[+d.slice(5, 7) - 1]} ${+d.slice(8, 10)}, ${d.slice(0, 4)} ${h % 12 || 12}:${t.slice(3)} ${h < 12 ? 'AM' : 'PM'}`;
};
const write = (path: string, rows: Cell[][]) => { mkdirSync(resolve(path, '..'), { recursive: true }); writeFileSync(path, toCsv(rows)); console.log(`wrote ${path.replace(root + '/', '')} (${rows.length - 1} rows)`); };

// 1. The downloadable example dataset (generic column names, a few deliberately missing values).
const ex = generate(20260501, '2026-05-01', '2026-10-31', 4800, [['Reel', 0.35], ['Carousel', 0.25], ['Image', 0.3], ['Video', 0.1]]);
const samples = join(root, 'src', 'web', 'public', 'samples');
write(join(samples, 'socialpulse-example-posts-SYNTHETIC.csv'), [
  ['Post ID', 'Published', 'Format', 'Caption', 'Permalink', 'Campaign', 'Impressions', 'Reach', 'Likes', 'Comments', 'Shares', 'Saves', 'Data note'],
  ...ex.posts.map((p, i) => [p.id, `${p.date} ${p.time}`, p.format, p.caption, `https://example.com/p/${p.id}`, p.campaign, i % 37 === 5 ? 'N/A' : p.impressions, p.reach, p.likes, p.comments, p.shares, i % 19 === 3 ? '' : p.saves, NOTE]),
]);
write(join(samples, 'socialpulse-example-daily-SYNTHETIC.csv'), [
  ['Date', 'Followers', 'New followers', 'Impressions', 'Reach', 'Profile visits', 'Data note'],
  ...ex.daily.map((d) => [d.date, d.followers, d.net, d.impressions, d.reach, d.profileViews, NOTE]),
]);

// 2. Fixtures that copy the column layouts of platform exports (values are synthetic).
const fx = join(root, 'fixtures');
const ig = generate(11, '2026-08-01', '2026-10-31', 12000, [['Reel', 0.45], ['Carousel', 0.3], ['Image', 0.25]]);
write(join(fx, 'instagram-meta-business-suite-posts.csv'), [
  ['Post ID', 'Account ID', 'Account username', 'Account name', 'Description', 'Duration (sec)', 'Publish time', 'Permalink', 'Post type', 'Data comment', 'Date', 'Views', 'Reach', 'Likes', 'Shares', 'Follows', 'Comments', 'Saves'],
  ...ig.posts.map((p) => [`1789${p.id.slice(2)}`, '17841400000000000', 'synthetic.studio', 'Synthetic Studio', p.caption, p.format === 'Reel' ? 24 : 0, mdy(p.date, p.time),
    `https://www.instagram.com/p/SYN${p.id}/`, `IG ${p.format.toLowerCase()}`, '', 'Lifetime', p.impressions, p.reach, p.likes, p.shares, Math.round(p.reach * 0.002), p.comments, p.saves]),
]);
const fb = generate(22, '2026-08-01', '2026-10-31', 8000, [['Image', 0.5], ['Video', 0.3], ['Link', 0.2]]);
write(join(fx, 'facebook-meta-business-suite-posts.csv'), [
  ['Post ID', 'Page ID', 'Page name', 'Title', 'Description', 'Duration (sec)', 'Publish time', 'Caption type', 'Permalink', 'Is crosspost', 'Is share', 'Post type', 'Languages', 'Custom labels', 'Funded content status', 'Data comment', 'Date', 'Impressions', 'Reach', 'Reactions, Comments and Shares', 'Reactions', 'Comments', 'Shares', 'Total clicks', 'Link clicks', 'Other Clicks'],
  ...fb.posts.map((p) => [`1000${p.id.slice(2)}`, '100000000000000', 'Synthetic Studio', '', p.caption, '', mdy(p.date, p.time), '', `https://www.facebook.com/synthetic/posts/${p.id}`, 'No', 'No',
    { Image: 'Photos', Video: 'Videos', Link: 'Links' }[p.format], 'en', p.campaign ?? '', '', '', 'Lifetime', p.impressions, p.reach, p.likes + p.comments + p.shares, p.likes, p.comments, p.shares, Math.round(p.reach * 0.03), p.format === 'Link' ? Math.round(p.reach * 0.02) : 0, Math.round(p.reach * 0.01)]),
]);
const tt = generate(33, '2026-08-01', '2026-10-31', 3000, [['Video', 1]]);
write(join(fx, 'tiktok-studio-content.csv'), [
  ['Video title', 'Video link', 'Post time', 'Total likes', 'Total comments', 'Total shares', 'Total views'],
  ...tt.posts.map((p) => [p.caption, `https://www.tiktok.com/@synthetic/video/7${p.id.slice(2)}000000000`, longDate(p.date, p.time), p.likes, p.comments, p.shares, p.impressions]),
]);
write(join(fx, 'tiktok-follower-history.csv'), [
  ['Date', 'Followers', 'Difference in followers from previous day'],
  ...tt.daily.map((d) => [d.date, d.followers, d.net]),
]);
// A deliberately messy file: day-first dates, unknown column names, K suffixes, blank and broken rows.
const messy = tt.posts.slice(0, 20);
writeFileSync(join(fx, 'messy-custom-export.csv'), [
  'When;Kind;Text;Seen by;Shown;Hearts;Replies;Reshares',
  ...messy.map((p, i) => [
    i === 3 ? '' : i === 7 ? 'sometime' : `${p.date.slice(8, 10)}/${p.date.slice(5, 7)}/${p.date.slice(0, 4)} ${p.time}`,
    i % 2 ? 'video' : 'photo', `"${p.caption}; synthetic"`, i === 5 ? 'n/a' : `${(p.reach / 1000).toFixed(1)}K`, p.impressions, i === 9 ? '-4' : p.likes, i === 11 ? 'lots' : p.comments, p.shares,
  ].join(';')),
  ';;;;;;;',
].join('\n') + '\n');
console.log('wrote fixtures/messy-custom-export.csv (21 rows)');
console.log(`Example data: ${ex.posts.length} posts, ${ex.daily.length} days, ${addDays('2026-05-01', 0)} to 2026-10-31.`);
