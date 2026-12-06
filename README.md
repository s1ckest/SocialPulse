# SocialPulse

SocialPulse is a local social media analytics and reporting app. Import the CSV exports you already get from Instagram, Facebook, TikTok or any other platform, match their columns once, and get a dashboard, period comparisons, campaign results and client-ready PDF and CSV reports. No platform API credentials are needed, and the data stays on your computer.

![Overview dashboard](docs/screenshots/overview-light.png)

## Why it exists

Small businesses, creators and marketers often have the numbers but not the analysis. Each platform's own insights screen uses different names, shows a different time window and cannot be combined with other accounts. Third-party tools usually need account access and a subscription. SocialPulse works from the plain export files instead, and it is careful about what the numbers can and cannot tell you:

- Every figure is computed from imported rows by deterministic, unit-tested functions. Nothing is estimated or filled in.
- A missing value stays missing. It is never counted as zero, so a platform that does not report saves does not drag down your engagement rate.
- Each rate shows its formula. Groups with fewer than 5 posts are flagged and never used to name a "best" format, day or time.
- Insights say when the data is too thin, and comparisons carry a note that they show association, not cause.

## Features

**Import and data management**
- CSV import with a column-mapping step. Headers from Meta Business Suite (Instagram and Facebook), TikTok Studio content and follower exports, and generic files are matched automatically; anything else can be mapped by hand.
- Two kinds of data: post performance (one row per post) and daily account metrics (one row per day: followers, net new followers, reach, impressions, profile visits).
- Validation before anything is saved: unreadable dates skip the row with the spreadsheet row number and the reason; invalid numbers, negative counts and reach larger than impressions produce warnings; duplicate rows are merged; blank rows are ignored.
- Date handling for ISO, US and day-first numeric dates, month names, 12- and 24-hour times and Unix timestamps. Day order is detected from the column, ambiguous files are flagged, and you can override the format.
- Number handling for `1,234`, `12.5K`, `1.2M` and placeholders such as `N/A` or `--`.
- Re-importing a newer export updates existing posts (matched by post ID, or by publish time and caption) instead of duplicating them.
- Multiple accounts, each with its platform; rename or delete accounts and imported files.
- Synthetic example dataset you can load with one click or download as CSV.

**Dashboard**
- **Overview**: KPI strip with change against the comparison period, a trend chart (reach, impressions, engagements, engagement rate, posts) with the comparison period overlaid, data-based insights and top posts.
- **Audience**: total followers, net new followers, account reach, impressions and profile visits per day, and growth per account.
- **Content performance**: performance by content format, posting weekday and four-hour time block, plus a sortable, searchable table of every post with CSV export.
- **Campaign analytics**: tag posts with campaigns (bulk select in the post table, a campaign column at import, or a default for the whole file); compare campaigns; rename or remove campaigns.
- **Report builder**: choose accounts, period, comparison, campaign and sections, add notes, save. Saved reports keep their numbers, can be previewed in the app, and download as PDF (A4, rendered by headless Chromium) or CSV.
- **Data import and management**: everything above, in one place.
- Global filters: account, date range (7, 30 or 90 days, 12 months, all data, custom), comparison (previous period, custom range, none) and campaign. Presets are anchored on the latest date in your data, since exports are often weeks old.
- Light and dark mode, keyboard navigation (press 1–6 to switch sections), accessible tooltips that explain every metric, and loading, empty and error states throughout.

## Metric definitions

| Metric | Formula |
| --- | --- |
| Engagements | likes + comments + shares + saves, adding only the interaction columns present in your data |
| Engagement rate by reach | total engagements ÷ total reach × 100, over posts that have both values |
| Engagement rate by impressions | total engagements ÷ total impressions × 100, over posts that have both values |
| Engagement rate by followers | average over posts of (engagements ÷ followers on the day the post was published × 100); needs daily follower data |
| Follower growth | followers at the end of the period − followers at the start; growth % = change ÷ start × 100. When totals are missing, daily net new followers are summed instead. |
| Change % | (this period − comparison period) ÷ comparison period × 100. Rates are compared in percentage points. |

Rates are weighted (sum ÷ sum), not averages of per-post rates, so a post with tiny reach cannot swing the total. Post metrics in trends are attributed to each post's publish date. The comparison period defaults to the equal-length period just before the selected range. Times are used as written in the export, with no time zone conversion.

## Install and run

Requirements: Node.js 22.18 or newer (the server runs TypeScript directly with Node's built-in type stripping and uses the built-in `node:sqlite` module), and npm.

```bash
git clone https://github.com/<your-account>/socialpulse.git
cd socialpulse
npm install
npm run setup:browser   # downloads Chromium for PDF export (once)
```

Development (Vite with hot reload, served by the API server):

```bash
npm run dev
```

Production build:

```bash
npm run build
npm start
```

Open http://127.0.0.1:5180. The server listens on loopback only, because the app has no login. Set `PORT` to change the port, `HOST` to change the interface, and `SOCIALPULSE_DB` to store the database somewhere other than `data/socialpulse.db`.

## Usage examples

**Try it with example data.** Open the app and choose *Try with synthetic example data*, or go to *Data import* and choose *Load into SocialPulse*. This imports about six months of made-up posts and daily follower counts for a fictional studio.

**Import an Instagram export.** In Meta Business Suite, export post insights as CSV. In SocialPulse, open *Data import*, choose the file, and check the suggested mapping (Publish time → Published date, Views → Impressions / views, Post type → Content format, and so on). Pick *New account*, name it, and import. The preview shows how many rows will be imported, skipped or flagged before you commit.

**Import a TikTok export.** TikTok content exports have no post type column, so the importer suggests *Video* as the format for rows without one. Follower history files (`Date, Followers, Difference in followers from previous day`) are recognised as daily account data; import them into the same account to see follower growth and engagement rate by followers.

**Import a custom spreadsheet.** Any CSV with a date column and at least one metric works. Map columns such as `When`, `Seen by` or `Hearts` by hand. Semicolon-delimited files and day-first dates are handled.

**Compare two periods.** Pick a date range at the top, then *Compare: Custom range* to set any second range. KPI cards show the change; the trend chart overlays the comparison period in grey.

**Report on a campaign.** Select posts in *Content* or *Campaigns* and tag them, then build a report filtered to that campaign and download the PDF.

## Example data

`src/web/public/samples/` contains two CSV files of **synthetic** data, also downloadable from the app:

- `socialpulse-example-posts-SYNTHETIC.csv`: 135 posts with format, caption, link, campaign and metrics. A few cells are deliberately blank or `N/A`.
- `socialpulse-example-daily-SYNTHETIC.csv`: 184 days of followers, net new followers, impressions, reach and profile visits.

Every row has a `Data note` column reading "SYNTHETIC EXAMPLE DATA - not from a real account". The files are produced by `npm run sample` (`scripts/generate-sample.ts`), which uses a seeded random generator and writes identical output on every run. The generator gives some formats, days and times higher average engagement, so the insights have patterns to find; those patterns are properties of the generator, not of real social media behaviour.

`fixtures/` holds synthetic test files that copy the column layout of Meta Business Suite (Instagram and Facebook) post exports, TikTok Studio content and follower history exports, plus a deliberately messy custom file.

## Architecture

```
src/
  shared/        Pure TypeScript, used by both server and browser
    fields.ts      Field definitions, header synonyms, mapping suggestions
    parse.ts       Number, date and format parsing
    normalize.ts   Mapping + validation of raw rows into typed records
    metrics.ts     Metric calculations (engagement, rates, growth, grouping, trends)
    analytics.ts   Builds the full dashboard dataset from records
    insights.ts    Deterministic plain-language insights
    dates.ts, format.ts, csv.ts, types.ts
  server/
    index.ts       Entry point: Express + Vite middleware (dev) or static files (prod)
    app.ts         JSON API with input validation
    db.ts          SQLite schema and queries (node:sqlite)
    report.ts      Report snapshot, HTML with inline SVG charts, PDF (Playwright), CSV
  web/
    App.tsx        Shell, routing, global filters
    sections/      Overview, Audience, Content, Campaigns, Reports, DataManager
    charts.tsx     Recharts wrappers (trend line, bar list)
    ui.tsx         Design-system components (icons, tooltips, KPI, dialogs, toasts)
    styles.css     CSS-variable design system with light and dark themes
tests/             Vitest: parsing, validation, metrics, analytics, insights, API
scripts/           Example-data generator, screenshot capture
fixtures/          Synthetic CSVs in platform export layouts
```

How a number gets to the screen:

1. The browser parses the CSV with Papa Parse, suggests a mapping and runs the shared `normalizeRows` for a live validation preview.
2. On import, the server validates the mapping and runs `normalizeRows` again, so the browser's preview is never trusted, then upserts the records into SQLite in one transaction.
3. `/api/analytics` loads the filtered posts and daily rows and calls `buildAnalytics`, which composes the pure functions in `metrics.ts` and `insights.ts`.
4. A saved report stores its configuration and the computed snapshot as JSON. The PDF is rendered from that snapshot, so it matches what was saved even if more data is imported later.

Design decisions:

- **Local first.** SQLite through the built-in `node:sqlite` module means no database server and no native add-on to compile. The server binds to 127.0.0.1.
- **One calculation path.** Metrics are pure functions shared by the dashboard, reports and CSV exports, so every surface shows the same number, and every number is unit-tested.
- **Null means unknown.** Missing metrics are stored as NULL and excluded from sums and rates; each rate reports how many posts contributed.
- **Exact header matching.** Automatic mapping only uses exact (normalized) header names, so a column like "Link clicks" is never mistaken for the post link.
- **Safe output.** User text is escaped in the report HTML, PDFs render with JavaScript disabled, the report preview iframe is sandboxed, and CSV exports neutralise cells that a spreadsheet would run as formulas.

## Testing

```bash
npm test          # 110 tests: parsing, validation, metrics, analytics, insights, API, PDF
npm run typecheck
npm run build
```

The API tests start the server against an in-memory database, import every fixture through the same mapping logic the browser uses, and generate a real PDF (Chromium must be installed with `npm run setup:browser`).

## Build, release and distribution

SocialPulse is distributed as source. It has been built and tested on macOS with Node 26; it uses no platform-specific code, so it should run wherever Node 22.18+ and Playwright's Chromium are available.

1. Run `npm test`, `npm run typecheck` and `npm run build`; all three must pass.
2. Update `version` in `package.json` and commit.
3. Tag the release: `git tag v0.1.0 && git push --tags`.
4. Optionally attach a source archive to a GitHub release: `git archive --format=zip -o socialpulse-v0.1.0.zip v0.1.0`.

Users install with `npm install`, `npm run setup:browser` and `npm run build`, then run `npm start`. To run it as a background service, point a process manager (launchd, systemd, pm2) at `node src/server/index.ts` in the project folder. Back up your data by copying `data/socialpulse.db` while the app is stopped.

## Limitations

- The column layouts for platform exports are based on the formats these tools commonly produce. Platforms rename columns over time; when a header is not recognised, it can be mapped by hand.
- Numbers with a comma as the decimal separator (`1.234,5`) are not supported; commas are read as thousands separators.
- Dates without a year (for example "Mar 5") are rejected rather than guessed.
- Times are used as written, without time zone conversion. Mixing exports from different time zones in one account will shift posting-time analysis.
- One campaign per post.
- Reach is summed across posts, so a person who saw several posts is counted once per post. Post-level exports do not include unique reach across posts, so this cannot be corrected.
- Insights describe patterns in the imported data. They do not control for topic, paid promotion, audience changes or seasonality, and they say so.
- There is no login or multi-user support; keep the server on loopback.
- The PDF export needs the Chromium build that `npm run setup:browser` downloads.

## License

MIT. See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
