# SocialPulse: portfolio case study

## Problem

Small businesses, creators and marketers can export their social media data, but the exports are hard to use. Every platform names its columns differently (Views, Impressions, Total views; Reactions vs Likes), uses its own date format, leaves some metrics out entirely and covers one account at a time. Turning that into a monthly client report usually means a spreadsheet and a lot of manual formulas. Analytics tools that automate this generally need account access, API approval or a subscription. Many of them also present weak evidence with confidence, such as a "best time to post" based on three posts.

## Solution

SocialPulse is a local web app that works from the export files people already have:

- Import CSV exports from Instagram, Facebook, TikTok or any spreadsheet, match the columns once (known export layouts are matched automatically), and see a validation preview before anything is saved.
- Explore a six-section dashboard: overview, audience, content performance, campaigns, report builder and data management. Filter by account, date range, comparison period and campaign.
- Save reports that freeze their numbers, and download them as PDF or CSV.
- Everything runs on the user's machine with SQLite; no credentials or external services are involved.

The defining choice is honesty about the data. Every metric is a tested, deterministic function of imported rows. Missing values are excluded rather than treated as zero. Groups with fewer than five posts are flagged and never named "best". Insights state when there is not enough data, and comparisons carry a note that a pattern is not proof of cause. When two periods do not cover the same accounts, the app says so instead of reporting inflated growth.

## Design decisions

- **Pure calculation core.** All parsing, validation, metrics and insights live in `src/shared` as pure functions with no I/O. The browser uses them for the live import preview; the server uses the same code to re-validate imports and to build dashboards, reports and CSV exports. One calculation path means the dashboard, PDF and CSV always agree.
- **Null is not zero.** A platform that does not export saves should not lower your engagement rate. Metrics are nullable end to end (CSV parser → SQLite → sums and rates), and each aggregate reports how many posts contributed.
- **Weighted rates.** Engagement rate is Σ engagements ÷ Σ reach, so one post with tiny reach cannot swing the result. The alternative (rate by followers) is offered separately and labelled as a per-post average.
- **Exact header matching only.** Automatic column mapping compares normalized header names exactly against curated synonyms. A fuzzy "contains" match would map Facebook's "Link clicks" to the post link.
- **Comparisons that stay fair.** The comparison trend is aligned by position (day 1 over day 1). Rates are compared in percentage points. Coverage is checked per account.
- **Local and boring.** Node's built-in `node:sqlite` (no native add-on), Express, React, Recharts, Papa Parse and Playwright. There is no UI framework: a small CSS-variable design system covers light and dark themes.
- **Saved reports are snapshots.** A report stores its configuration and computed results, so a PDF downloaded next month matches the one sent to the client.
- **Restrained interface.** One KPI strip with hairline dividers instead of a grid of cards, blue as both the accent and the chart series colour, a grey comparison line, tabular figures, a formula behind every metric, and keyboard shortcuts for sections.

## Technical implementation

- **Stack:** React 19 + TypeScript (Vite 8), Recharts 3, Node 26 running TypeScript directly (native type stripping), Express 5, SQLite via `node:sqlite`, Papa Parse, Playwright for PDF, Vitest.
- **Import pipeline:** the browser parses the CSV (BOM and `sep=` hint stripped, any delimiter), suggests the dataset kind and mapping, and runs `normalizeRows` for a preview with per-row issues. The server re-validates the mapping and rows, then upserts in one transaction keyed by post ID, or by publish time plus caption. Datasets whose rows were all superseded are removed. Manual campaign tags survive re-imports.
- **Parsing:** dates in ISO, US, day-first, month-name and Unix formats, with 12- and 24-hour times. Day order is detected per column, with an explicit "ambiguous" state. Counts accept thousands separators and K/M/B suffixes; signed values are allowed for net follower change.
- **Analytics:** `buildAnalytics` produces the KPI summary for both periods, deltas, availability flags (so the UI hides metrics that are not in the data), daily or weekly trends, audience series (follower totals summed only on days every account reports), per-account growth, format, weekday, time-block and campaign groups, top posts, account coverage and insights.
- **Reports:** server-rendered HTML with hand-built inline SVG charts, printed to A4 by headless Chromium with JavaScript disabled. A multi-block CSV opens cleanly in a spreadsheet and guards against formula injection.
- **Security and robustness:** loopback-only server, input validation on every endpoint, 404 for unknown accounts, escaped user content, a sandboxed preview iframe, http(s)-only post links, row and size limits, and friendly errors for oversized or malformed requests.

## Verified results

These were checked during development:

- `npm test`: 110 tests pass across 5 files (parsing, column mapping, validation, metrics, analytics and insights, API). The API suite imports every fixture through the browser's mapping logic and renders a real PDF.
- `npm run typecheck` and `npm run build` complete with no errors or warnings. Vendor code is split into separate chunks.
- In the browser, on the running app: loaded the synthetic example data; imported the Meta-format Instagram fixture with fully automatic mapping; imported a semicolon-delimited, day-first custom file with manual mapping (18 rows imported, 2 skipped with reasons, 2 warnings); tagged posts with a campaign from the post table; viewed all six sections with three accounts; saved a report and checked its preview.
- Light and dark themes and a 375 px mobile viewport were checked visually.
- The PDF (A4, 5 pages for the example report) and CSV exports were downloaded through the API and inspected. The in-app PDF button was not clicked during testing because it downloads a file; it calls the same endpoint.

## Resume bullets

- Built SocialPulse, a local social media analytics app (React, TypeScript, Node, Express, SQLite, Recharts) that turns Instagram, Facebook and TikTok CSV exports into dashboards, period comparisons and PDF and CSV reports without platform API access.
- Designed a CSV import pipeline with automatic column mapping for known export layouts, manual mapping for any file, multi-format date and number parsing, row-level validation with a live preview, and idempotent re-imports that update posts instead of duplicating them.
- Implemented deterministic, unit-tested metric functions (engagement rates by reach, impressions and followers, follower growth, format, weekday and time-of-day breakdowns) that keep missing values out of every calculation, backed by 110 Vitest tests including end-to-end API and PDF tests.
- Generated plain-language insights only from computed data, with sample-size thresholds, account-coverage checks and explicit correlation-versus-causation caveats.
- Rendered client-ready A4 PDF reports server-side with Playwright from frozen report snapshots, with escaped content, JavaScript-disabled rendering and formula-safe CSV export.
- Created a CSS-variable design system with light and dark themes, accessible tooltips and keyboard navigation, with no UI framework.
