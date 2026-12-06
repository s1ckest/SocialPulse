import { chromium } from 'playwright';
import { KPI_KEYS, KPI_LABELS, type Analytics, type KpiKey, type PostRow, type ReportSnapshot } from '../shared/analytics.ts';
import { toCsv, type Cell } from '../shared/csv.ts';
import { fmtCompact, fmtDate, fmtDec, fmtInt, fmtPct, fmtRange, fmtSignedInt, fmtSignedPct } from '../shared/format.ts';
import { FORMULAS, MIN_SAMPLE, type GroupStat } from '../shared/metrics.ts';
import { PLATFORM_LABELS, type Account, type Platform, type ReportConfig } from '../shared/types.ts';

export function buildSnapshot(config: ReportConfig, accounts: Account[], analytics: Analytics): ReportSnapshot {
  return { config, generatedAt: new Date().toISOString(), accounts: accounts.map(({ id, name, platform }) => ({ id, name, platform })), analytics };
}

// Captions and names are user content, so everything is escaped before it reaches HTML.
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const INK = '#18181b', INK2 = '#52525b', INK3 = '#8a8a93', GRID = '#ececef', SERIES = '#257de0', PREV = '#b4b4bc';

export const fmtKpi = (k: KpiKey, v: number | null) => (k === 'followerChange' ? fmtSignedInt(v) : KPI_LABELS[k].kind === 'rate' ? fmtPct(v) : KPI_LABELS[k].kind === 'dec' ? fmtDec(v) : fmtInt(v));

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= v)!;
}

/** Single-series line chart with an optional grey comparison line. Gaps (null) break the line. */
function lineSvg(points: { label: string; value: number | null }[], opts: { prev?: (number | null)[]; rate?: boolean; title: string }) {
  const W = 680, H = 170, L = 48, R = 12, T = 10, B = 24;
  const vals = [...points.map((p) => p.value), ...(opts.prev ?? [])].filter((v): v is number => v != null);
  if (!vals.length) return '<p class="muted small">No values in this period.</p>';
  const max = niceMax(Math.max(...vals));
  const x = (i: number) => L + (points.length === 1 ? (W - L - R) / 2 : (i / (points.length - 1)) * (W - L - R));
  const y = (v: number) => T + (1 - v / max) * (H - T - B);
  const path = (vs: (number | null)[]) => {
    let d = '', pen = false;
    vs.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; pen = true; });
    return d;
  };
  const tick = (v: number) => (opts.rate ? `${v.toFixed(v < 10 ? 1 : 0)}%` : fmtCompact(v));
  const grid = [0, 0.5, 1].map((f) => `<line x1="${L}" x2="${W - R}" y1="${y(max * f)}" y2="${y(max * f)}" stroke="${GRID}"/><text x="${L - 6}" y="${y(max * f) + 3}" text-anchor="end" fill="${INK3}" font-size="9">${tick(max * f)}</text>`).join('');
  const labelIdx = [...new Set([0, Math.floor((points.length - 1) / 2), points.length - 1])];
  const xl = labelIdx.map((i) => `<text x="${x(i)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'}" fill="${INK3}" font-size="9">${esc(points[i].label)}</text>`).join('');
  const single = points.length === 1 && points[0].value != null ? `<circle cx="${x(0)}" cy="${y(points[0].value)}" r="4" fill="${SERIES}"/>` : '';
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${esc(opts.title)}">${grid}${xl}
    ${opts.prev ? `<path d="${path(opts.prev)}" fill="none" stroke="${PREV}" stroke-width="1.5" stroke-linejoin="round"/>` : ''}
    <path d="${path(points.map((p) => p.value))}" fill="none" stroke="${SERIES}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>${single}</svg>`;
}

/** Horizontal bars with the value at the tip; groups below the sample threshold are drawn lighter. */
function barsSvg(rows: { label: string; value: number | null; note: string; weak: boolean }[], rate = true) {
  const W = 680, rowH = 22, L = 120, R = 150;
  const vals = rows.map((r) => r.value).filter((v): v is number => v != null);
  if (!vals.length) return '<p class="muted small">No values to chart.</p>';
  const max = Math.max(...vals) || 1;
  const body = rows.map((r, i) => {
    const yy = i * rowH;
    const w = r.value == null ? 0 : Math.max(2, (r.value / max) * (W - L - R));
    return `<text x="${L - 8}" y="${yy + 14}" text-anchor="end" font-size="10" fill="${INK}">${esc(r.label)}</text>
      <rect x="${L}" y="${yy + 5}" width="${w}" height="12" rx="3" fill="${SERIES}" fill-opacity="${r.weak ? 0.35 : 1}"/>
      <text x="${L + w + 6}" y="${yy + 14}" font-size="10" fill="${INK2}">${r.value == null ? '–' : rate ? fmtPct(r.value) : fmtCompact(r.value)} <tspan fill="${INK3}">${esc(r.note)}</tspan></text>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${rows.length * rowH + 4}" width="100%" role="img" aria-label="Bar chart">${body}</svg>`;
}

const groupTable = (title: string, groups: GroupStat[]) => `<table><tr><th>${esc(title)}</th><th class="r">Posts</th><th class="r">Avg. reach</th><th class="r">Avg. engagements</th><th class="r">Eng. rate (reach)</th><th class="r">Eng. rate (impr.)</th></tr>
  ${groups.map((g) => `<tr${g.sufficient ? '' : ' class="weak"'}><td>${esc(g.key)}${g.sufficient ? '' : ' <span class="muted small">· under ' + MIN_SAMPLE + ' posts</span>'}</td><td class="r">${g.posts}</td><td class="r">${fmtInt(g.avgReach)}</td><td class="r">${fmtDec(g.avgEngagements)}</td><td class="r">${fmtPct(g.erReach)}</td><td class="r">${fmtPct(g.erImpressions)}</td></tr>`).join('')}</table>`;

const groupBars = (groups: GroupStat[], rate: 'erReach' | 'erImpressions') =>
  barsSvg(groups.filter((g) => g.posts).map((g) => ({ label: g.key, value: g[rate], note: `· ${g.posts} post${g.posts === 1 ? '' : 's'}`, weak: !g.sufficient })));

export function renderReportHtml(s: ReportSnapshot): string {
  const { config: c, analytics: a } = s;
  const has = (k: string) => c.sections.includes(k as never);
  const rate = a.availability.reach ? 'erReach' : 'erImpressions';
  const visibleKpis = KPI_KEYS.filter((k) => a.deltas[k].current != null || a.deltas[k].previous != null);
  const accountsLine = s.accounts.length ? s.accounts.map((x) => `${x.name} (${PLATFORM_LABELS[x.platform as Platform] ?? x.platform})`).join(', ') : 'No accounts';
  const trendLabel = (d: string) => fmtDate(d, false);

  const section = (title: string, body: string) => `<section><h2>${esc(title)}</h2>${body}</section>`;
  const parts: string[] = [];

  if (has('summary')) {
    parts.push(section('Summary', a.current.posts === 0 && !a.availability.followers ? '<p>No data for this period.</p>' : `<table><tr><th>Metric</th><th class="r">This period</th>${a.previous ? '<th class="r">Comparison</th><th class="r">Change</th>' : ''}</tr>
      ${visibleKpis.map((k) => {
        const d = a.deltas[k];
        const change = KPI_LABELS[k].kind === 'rate' ? (d.diff == null ? '–' : `${d.diff > 0 ? '+' : d.diff < 0 ? '−' : '±'}${Math.abs(d.diff).toFixed(2)} pts`) : k === 'followerChange' ? fmtSignedInt(d.diff) : fmtSignedPct(d.pct);
        return `<tr><td>${esc(KPI_LABELS[k].label)}</td><td class="r num">${fmtKpi(k, d.current)}</td>${a.previous ? `<td class="r num muted">${fmtKpi(k, d.previous)}</td><td class="r num">${change}</td>` : ''}</tr>`;
      }).join('')}</table>
      <p class="small muted">Change for rates is shown in percentage points. A dash means the metric is not in the data or the comparison has no baseline.</p>`));
  }
  if (has('insights')) {
    parts.push(section('Insights', `<ul class="insights">${a.insights.map((i) => `<li class="${i.kind}"><strong>${esc(i.title)}</strong><br>${esc(i.detail)}${i.caveat ? `<br><span class="muted small">${esc(i.caveat)}</span>` : ''}</li>`).join('')}</ul>`));
  }
  if (has('audience')) {
    const f = a.audience.map((p) => ({ label: trendLabel(p.date), value: p.followers }));
    const net = a.audience.map((p) => ({ label: trendLabel(p.date), value: p.newFollowers }));
    parts.push(section('Follower growth', !a.growth.length ? '<p class="muted">No daily follower data was imported for these accounts.</p>' : `
      ${a.availability.followers ? `<h3>Total followers</h3>${lineSvg(f, { title: 'Total followers' })}` : a.availability.newFollowers ? `<h3>Net new followers per day</h3>${lineSvg(net, { title: 'Net new followers' })}` : ''}
      <table><tr><th>Account</th><th class="r">Start</th><th class="r">End</th><th class="r">Change</th><th class="r">Growth</th>${a.compare ? '<th class="r">Comparison change</th>' : ''}</tr>
      ${a.growth.map((g) => `<tr><td>${esc(g.name)}</td><td class="r">${fmtInt(g.current.start)}</td><td class="r">${fmtInt(g.current.end)}</td><td class="r">${fmtSignedInt(g.current.change)}</td><td class="r">${fmtSignedPct(g.current.pct)}</td>${a.compare ? `<td class="r muted">${fmtSignedInt(g.previous?.change)}</td>` : ''}</tr>`).join('')}</table>`));
  }
  if (has('trend')) {
    const unit = a.trend.granularity === 'week' ? 'week (weeks start Monday)' : 'day';
    parts.push(section('Reach and engagement trend', a.current.posts === 0 ? '<p class="muted">No posts in this period.</p>' : `
      <p class="small muted">Post metrics per ${unit}, attributed to each post’s publish date. ${a.previousTrend ? 'Grey line: comparison period, aligned by position.' : ''}</p>
      ${a.availability.reach ? `<h3>Reach</h3>${lineSvg(a.trend.points.map((p) => ({ label: trendLabel(p.date), value: p.reach })), { prev: a.previousTrend?.map((p) => p.reach), title: 'Reach' })}` : ''}
      ${a.availability.engagements ? `<h3>Engagements</h3>${lineSvg(a.trend.points.map((p) => ({ label: trendLabel(p.date), value: p.engagements })), { prev: a.previousTrend?.map((p) => p.engagements), title: 'Engagements' })}` : ''}`));
  }
  if (has('topPosts')) {
    const top = a.availability.reach ? a.topByRate : a.topByEngagements;
    parts.push(section(`Top posts by ${a.availability.reach ? 'engagement rate (reach)' : 'engagements'}`, !top.length ? '<p class="muted">No posts with the needed metrics.</p>' : `
      <table><tr><th>Published</th><th>Post</th><th class="r">Reach</th><th class="r">Engagements</th><th class="r">Eng. rate</th></tr>
      ${top.map((p) => `<tr><td class="nowrap">${fmtDate(p.publishedAt)}</td><td>${esc(postLabel(p))}<div class="small muted">${esc([p.accountName, p.format, p.campaign].filter(Boolean).join(' · '))}</div></td><td class="r">${fmtInt(p.reach)}</td><td class="r">${fmtInt(p.engagements)}</td><td class="r">${fmtPct(p.erReach)}</td></tr>`).join('')}</table>
      <p class="small muted">Rates from posts with very small reach can be extreme; check the reach column.</p>`));
  }
  if (has('formats')) {
    parts.push(section('Performance by content format', !a.formats.length ? '<p class="muted">Content format is not in the data.</p>' : `${groupBars(a.formats, rate)}${groupTable('Format', a.formats)}`));
  }
  if (has('timing')) {
    parts.push(section('Posting day and time', a.current.posts === 0 ? '<p class="muted">No posts in this period.</p>' : `
      <h3>By weekday</h3>${groupBars(a.weekdays, rate)}${groupTable('Weekday', a.weekdays)}
      <h3>By time of day</h3>${a.timeBlocks.length ? `${groupBars(a.timeBlocks, rate)}${groupTable('Time block', a.timeBlocks)}<p class="small muted">Times are as written in the export; no time zone conversion is applied.</p>` : '<p class="muted">The data has no time of day, so posting time cannot be analysed.</p>'}`));
  }
  if (has('campaigns')) {
    parts.push(section('Campaign results', !a.campaigns.length ? '<p class="muted">No posts in this period are tagged with a campaign.</p>' : `${groupBars(a.campaigns, rate)}${groupTable('Campaign', a.campaigns)}`));
  }
  if (c.notes) parts.push(section('Notes', `<p class="notes">${esc(c.notes)}</p>`));

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(c.title)}</title><style>
  @page { size: A4; margin: 16mm 14mm 18mm; }
  body { font: 10pt/1.5 -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: ${INK}; margin: 0; }
  header { border-bottom: 1px solid #e4e4e7; padding-bottom: 10pt; margin-bottom: 4pt; }
  .eyebrow { font-size: 9pt; color: ${INK3}; font-weight: 500; }
  h1 { font-size: 18pt; margin: 2pt 0 4pt; letter-spacing: -0.01em; } h2 { font-size: 12pt; margin: 18pt 0 6pt; }
  h3 { font-size: 9.5pt; margin: 10pt 0 2pt; color: ${INK2}; font-weight: 600; }
  .meta { display: grid; grid-template-columns: auto 1fr; gap: 1pt 12pt; font-size: 9pt; } .meta dt { color: ${INK3}; } .meta dd { margin: 0; }
  section { break-inside: auto; } h2, h3 { break-after: avoid; } svg { break-inside: avoid; display: block; margin: 4pt 0 8pt; }
  table { border-collapse: collapse; width: 100%; font-size: 9pt; margin: 4pt 0; } th, td { text-align: left; padding: 3.5pt 6pt; border-bottom: 1px solid ${GRID}; vertical-align: top; }
  tr { break-inside: avoid; } th { font-weight: 600; color: ${INK2}; font-size: 8.5pt; } .r { text-align: right; } .num, td.r { font-variant-numeric: tabular-nums; }
  .muted { color: ${INK3}; } .small { font-size: 8pt; } .nowrap { white-space: nowrap; } tr.weak td { color: ${INK2}; }
  .insights { list-style: none; padding: 0; margin: 0; } .insights li { padding: 6pt 0 6pt 10pt; border-left: 2px solid ${SERIES}; margin-bottom: 6pt; break-inside: avoid; }
  .insights li.limit { border-left-color: #d4d4d8; } .notes { white-space: pre-wrap; }
  footer { margin-top: 20pt; border-top: 1px solid #e4e4e7; padding-top: 8pt; font-size: 8pt; color: ${INK2}; } footer ul { margin: 4pt 0; padding-left: 12pt; }
  </style></head><body>
  <header><div class="eyebrow">Social media report</div><h1>${esc(c.title)}</h1>
  <dl class="meta">${c.preparedFor ? `<dt>Prepared for</dt><dd>${esc(c.preparedFor)}</dd>` : ''}
  <dt>Accounts</dt><dd>${esc(accountsLine)}</dd>
  <dt>Period</dt><dd>${fmtRange(a.range)}</dd>
  ${a.compare ? `<dt>Compared with</dt><dd>${fmtRange(a.compare)}</dd>` : ''}
  ${c.campaign ? `<dt>Campaign</dt><dd>${esc(c.campaign)}</dd>` : ''}
  <dt>Generated</dt><dd>${esc(new Date(s.generatedAt).toUTCString())}</dd></dl></header>
  ${parts.join('\n')}
  <footer><strong>Method.</strong> Every figure is calculated from CSV exports imported into SocialPulse. Nothing is estimated, and missing values are left out rather than counted as zero.
  <ul>${Object.values(FORMULAS).map((f) => `<li>${esc(f)}</li>`).join('')}
  <li>Groups with fewer than ${MIN_SAMPLE} posts are shown but not used to name a best format, day or time.</li>
  <li>Differences between groups or periods show association in this data, not cause.</li></ul></footer>
  </body></html>`;
}

const postLabel = (p: PostRow) => (p.caption ? (p.caption.length > 90 ? `${p.caption.slice(0, 90)}…` : p.caption) : p.externalId ? `Post ${p.externalId}` : 'Untitled post');

let browserPromise: ReturnType<typeof chromium.launch> | null = null;

/** Renders HTML to an A4 PDF in headless Chromium. The browser is launched once and reused. */
export async function renderPdf(html: string): Promise<Buffer> {
  browserPromise ??= chromium.launch({ headless: true }).catch((e) => {
    browserPromise = null;
    throw new Error(`Could not start Chromium for PDF export. Run "npm run setup:browser". (${(e as Error).message.split('\n')[0]})`);
  });
  const browser = await browserPromise;
  const page = await browser.newPage({ javaScriptEnabled: false });
  try {
    // JavaScript is off: the report is static markup, and captions must never run as code.
    await page.setContent(html, { waitUntil: 'load' });
    return await page.pdf({
      format: 'A4', printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: '<div style="font-family:-apple-system,Helvetica,Arial,sans-serif;font-size:7pt;color:#8a8a93;width:100%;padding:0 14mm;display:flex;justify-content:space-between"><span>SocialPulse</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>',
    });
  } finally {
    await page.close();
  }
}

export async function closeBrowser() {
  if (browserPromise) { const b = await browserPromise.catch(() => null); browserPromise = null; await b?.close(); }
}

const POST_HEADER = ['Published', 'Account', 'Format', 'Campaign', 'Caption', 'Link', 'Post ID', 'Impressions', 'Reach', 'Likes', 'Comments', 'Shares', 'Saves', 'Engagements', 'Engagement rate by reach (%)', 'Engagement rate by impressions (%)'];
const postCells = (p: PostRow): Cell[] => [p.publishedAt.replace('T', ' '), p.accountName, p.format, p.campaign, p.caption, p.url, p.externalId,
  p.impressions, p.reach, p.likes, p.comments, p.shares, p.saves, p.engagements, p.erReach, p.erImpressions];

export const postsCsv = (rows: PostRow[]) => toCsv([POST_HEADER, ...rows.map(postCells)]);

/** One CSV with a block per report section, separated by blank lines, so it opens cleanly in a spreadsheet. */
export function reportCsv(s: ReportSnapshot): string {
  const { config: c, analytics: a } = s;
  const out: Cell[][] = [
    ['Report', c.title], ['Prepared for', c.preparedFor || null], ['Accounts', s.accounts.map((x) => x.name).join('; ')],
    ['Period', `${a.range.from} to ${a.range.to}`], ['Compared with', a.compare ? `${a.compare.from} to ${a.compare.to}` : 'none'],
    ['Campaign filter', c.campaign ?? 'all posts'], ['Generated', s.generatedAt], [],
  ];
  const groupBlock = (title: string, groups: GroupStat[]) => {
    out.push([title], ['Group', 'Posts', 'Engagements', 'Avg. engagements', 'Avg. reach', 'Avg. impressions', 'Engagement rate by reach (%)', 'Engagement rate by impressions (%)', `At least ${MIN_SAMPLE} posts`]);
    for (const g of groups) out.push([g.key, g.posts, g.engagements, g.avgEngagements, g.avgReach, g.avgImpressions, g.erReach, g.erImpressions, g.sufficient ? 'yes' : 'no']);
    out.push([]);
  };
  const has = (k: string) => c.sections.includes(k as never);
  if (has('summary')) {
    out.push(['Summary'], ['Metric', 'This period', 'Comparison period', 'Difference', 'Change (%)']);
    for (const k of KPI_KEYS) { const d = a.deltas[k]; out.push([KPI_LABELS[k].label, d.current, d.previous, d.diff, d.pct]); }
    out.push([]);
  }
  if (has('insights')) {
    out.push(['Insights'], ['Type', 'Insight', 'Detail', 'Caveat']);
    for (const i of a.insights) out.push([i.kind === 'finding' ? 'Finding' : 'Data limit', i.title, i.detail, i.caveat]);
    out.push([]);
  }
  if (has('audience')) {
    out.push(['Follower growth by account'], ['Account', 'Start', 'End', 'Change', 'Growth (%)', 'Method']);
    for (const g of a.growth) out.push([g.name, g.current.start, g.current.end, g.current.change, g.current.pct, g.current.method]);
    out.push([], ['Daily account metrics'], ['Date', 'Followers', 'Net new followers', 'Impressions', 'Reach', 'Profile visits']);
    for (const p of a.audience) out.push([p.date, p.followers, p.newFollowers, p.impressions, p.reach, p.profileViews]);
    out.push([]);
  }
  if (has('trend')) {
    out.push([`Post trend by ${a.trend.granularity} of publish date`], ['Date', 'Posts', 'Impressions', 'Reach', 'Engagements', 'Engagement rate by reach (%)']);
    for (const p of a.trend.points) out.push([p.date, p.posts, p.impressions, p.reach, p.engagements, p.erReach]);
    out.push([]);
  }
  if (has('topPosts')) {
    out.push(['Top posts by engagement rate (reach)'], POST_HEADER, ...a.topByRate.map(postCells), []);
    out.push(['Top posts by engagements'], POST_HEADER, ...a.topByEngagements.map(postCells), []);
  }
  if (has('formats')) groupBlock('By content format', a.formats);
  if (has('timing')) { groupBlock('By weekday', a.weekdays); if (a.timeBlocks.length) groupBlock('By time of day', a.timeBlocks); }
  if (has('campaigns')) groupBlock('By campaign', a.campaigns);
  out.push(['Formulas'], ...Object.values(FORMULAS).map((f) => [f]));
  return toCsv(out);
}
