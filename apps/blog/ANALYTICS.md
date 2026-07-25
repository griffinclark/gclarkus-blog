# First-party blog analytics

The blog records consented, first-party interaction analytics in the
`gclarkus-blog` Firestore project. No analytics SDK or third-party analytics
service runs in the browser.

## Decision metrics

The system is organized around three primary outcomes:

1. **Engaged session rate** — sessions with at least one measured period of
   visible reading divided by all sessions.
2. **Completed read rate** — 90% scroll-depth events divided by page views.
3. **Subscriber handoff rate** — successful Firestore profile saves followed
   by a Buttondown handoff divided by sessions.

Diagnostic metrics include page views, unique page sessions, active reading
time, 50% reads, acquisition source, UTM campaign, internal and outbound
clicks, searches, search-result clicks, copies, video impressions, subscription
funnel steps, and Core Web Vitals.

## Collections

- `analytics_overview/total`: lifetime roll-up.
- `analytics_daily/{YYYY-MM-DD}`: daily site-wide metrics.
- `analytics_pages/{pageKey}`: lifetime page totals.
- `analytics_daily_pages/{date}__{pageKey}`: daily page totals.
- `analytics_referrers` and `analytics_daily_referrers`: acquisition.
- `analytics_campaigns` and `analytics_daily_campaigns`: UTM traffic.
- `analytics_funnel` and `analytics_daily_funnel`: subscription progression.
- `analytics_search_terms`: rolling search-term counts.
- `analytics_sessions/{sessionId}`: pseudonymous session summary.
- `analytics_sessions/{sessionId}/analytics_events/{eventId}`: raw event stream.

The raw event, session, and search-term collections use an `expiresAt` field for
a 400-day Firestore TTL policy. Aggregate counts contain no visitor identifier
and are retained for long-term trend analysis.

## Reading the data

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
