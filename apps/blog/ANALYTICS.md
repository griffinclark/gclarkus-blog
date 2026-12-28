# First-party blog analytics

The blog records consented, first-party interaction analytics in the
`gclarkus-blog` Firestore project. No analytics SDK or third-party analytics
service runs in the browser.

## Exact metric definitions

- **Consented view**: one accepted `page_view` event. Analytics blockers,
  declined consent, GPC, and Do Not Track visits are intentionally absent.
- **Unique page session**: the first view of a path during a 30-minute session.
  Reloading the same path does not increase this number.
- **Average active time**: foreground-visible milliseconds divided by completed
  page summaries. Heartbeat time divided by views is used while summary
  coverage ramps up.
- **Average elapsed time**: wall-clock milliseconds between a page's start and
  leaving it, divided by page summaries. This can include background-tab time
  and is displayed separately from active time.
- **Engaged view**: a summarized view with at least 10 seconds of foreground
  time, at least 50% scroll depth, or one content interaction.
- **Quick exit**: a summarized view with under 10 seconds of foreground time,
  under 25% scroll depth, and no interaction.
- **Read-through rates**: views that reached 25%, 50%, 75%, 90%, or 100% of the
  scrollable page divided by all consented views. The primary completion rate
  uses the 90% threshold.
- **Click-through rate**: link clicks divided by views, with separate internal
  and outbound rates.
- **Post subscriber conversion**: saved reader profiles handed off to the native
  Buttondown confirmation form, attributed to the most recently viewed post,
  divided by that post's views. This measures handoffs; confirmed subscriptions
  and email delivery are tracked by Buttondown.
- **Summary coverage**: received page summaries divided by page views. This is
  shown beside time-based metrics because some browsers may not deliver an exit
  beacon.

The system also records referring host and same-site path, UTM campaign fields,
device class, search-to-result activity, copy actions without copied text,
video impressions, subscription funnel steps, and average LCP, INP, CLS, and
TTFB. These loading measures cover only the first page of a visit, because later
pages open without a full load.

## Collections

- `analytics_overview/total`: lifetime roll-up.
- `analytics_daily/{YYYY-MM-DD}`: daily site-wide metrics.
- `analytics_pages/{pageKey}`: lifetime page totals.
- `analytics_daily_pages/{date}__{pageKey}`: daily page totals.
- `analytics_referrers` and `analytics_daily_referrers`: acquisition.
- `analytics_campaigns` and `analytics_daily_campaigns`: UTM traffic.
- `analytics_daily_page_referrers` and `analytics_daily_page_campaigns`:
  post-level acquisition.
- `analytics_devices`, `analytics_daily_devices`, and
  `analytics_daily_page_devices`: device-level views, time, and performance.
- `analytics_funnel` and `analytics_daily_funnel`: subscription progression.
- `analytics_search_terms`: rolling search-term counts.
- `analytics_sessions/{sessionId}`: pseudonymous session summary.
- `analytics_sessions/{sessionId}/analytics_events/{eventId}`: raw event stream.

The raw event, session, and search-term collections use an `expiresAt` field for
a 400-day Firestore TTL policy. Aggregate counts contain no visitor identifier
and are retained for long-term trend analysis.

## Reading the data

The private editorial dashboard is available at
[cms.gclark.us/analytics](https://cms.gclark.us/analytics). It requires the
same authenticated GitHub identity as Keystatic. Every existing post editor
also has an **Analytics** button beside **Save** that opens a post-specific
modal.

Generate a terminal report from the repository:

```bash
npm run analytics -- --days=30
```

Use `--json` for a machine-readable snapshot:

```bash
npm run analytics -- --days=90 --json
```

The report uses Application Default Credentials. If needed:

```bash
gcloud auth application-default login
```

Raw and aggregate documents can also be inspected in the
[Firestore data viewer](https://console.cloud.google.com/firestore/databases/-default-/data/panel/analytics_overview?project=gclarkus-blog).

## Operations and cost

An accepted batch writes its deduplicated raw events, one session summary, and
the affected reporting roll-ups in a single transaction. The browser batches
events and the ingestion endpoint rate-limits abusive clients, but detailed
interaction tracking can still consume Firestore writes quickly. Firestore's
free tier currently includes 20,000 document writes per day; monitor the
[Firestore usage dashboard](https://console.cloud.google.com/firestore/databases/-default-/usage?project=gclarkus-blog)
as traffic grows.

## Privacy boundary

Analytics starts only after a reader allows it. Global Privacy Control and Do
Not Track disable collection. The pipeline does not persist raw IP addresses,
user agents, browser fingerprints, precise location, email addresses,
keystrokes, or copied text. IP-derived rate-limit keys exist only in process
memory and expire after one minute.
