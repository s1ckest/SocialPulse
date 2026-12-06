# Demo script (about 3 minutes)

Setup before recording: `npm install`, `npm run setup:browser`, `npm run build`, then start with an empty database:

```bash
SOCIALPULSE_DB=/tmp/socialpulse-demo.db npm start
```

Open http://127.0.0.1:5180 in a 1440 px wide window.

1. **The problem (15 s).** "Every platform exports CSVs with different columns and formats. SocialPulse turns them into one dashboard and a client report, locally, with no API keys."
2. **Example data (20 s).** On the welcome screen, click *Try with synthetic example data*. Point out that the data is labelled synthetic.
3. **Overview (35 s).** Choose *90 days*. Walk the KPI strip: each card shows the change against the previous period and a tooltip with its formula. Switch the trend chart between Reach and Eng. rate; the grey line is the comparison period. Read one insight and its caveat ("a pattern in your data, not proof of cause").
4. **Import a real-format export (40 s).** Go to *Data import* and choose `fixtures/instagram-meta-business-suite-posts.csv`. Every column is matched automatically. Choose *New account*, name it "Studio IG", and import. Then choose `fixtures/messy-custom-export.csv`: map When, Kind, Seen by, Shown, Hearts, Replies and Reshares by hand. Show the preview: 2 rows skipped with row numbers and reasons, 2 warnings, missing values listed, day-first dates detected.
5. **Data honesty (15 s).** Back on *Overview* with *All accounts*, show the insight "The periods do not cover the same accounts". Switch the account filter to one account for a like-for-like comparison.
6. **Content and campaigns (30 s).** In *Content*, show the format, weekday and time-block breakdowns; faded bars have fewer than 5 posts. In the post table, sort by ER reach, select two posts and tag them "Holiday Promo". Open *Campaigns* to compare it with the other campaigns.
7. **Report (25 s).** In *Report builder*, set "Prepared for", leave all sections on and save. Preview it, then download the PDF and the CSV.
8. **Close (10 s).** "Every number is a tested, deterministic calculation from your own files, and nothing leaves your machine."
