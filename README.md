# gclark.us

Griffin Clark's personal publishing monorepo, built with Astro 7 and edited
through Sanity Studio.

## Workspace layout

```text
apps/
├── blog/   Public Astro site backed by Sanity Content Lake
└── cms/    Sanity Studio and authenticated readership analytics
```

Sanity owns posts, drafts, and the About page. Studio autosaves drafts; only an
explicit Publish changes the public site. Astro reads the published perspective
on each request. Signed previews read drafts, require a short-lived private
cookie, and disable indexing, caching, and readership analytics.

The original Markdown, image files, and Firestore overlay remain available for
rollback. Existing image URLs retain their storage and bytes; new uploads use
Sanity assets. See [the migration runbook](scripts/SANITY-MIGRATION.md).

## Local development

Install dependencies once from the repository root:

```bash
npm install
```

Run both apps:

```bash
npm run dev
```

- Blog: <http://127.0.0.1:4321>
- Studio: <http://127.0.0.1:4322/studio/>

Set `PUBLIC_SANITY_PROJECT_ID` and `PUBLIC_SANITY_DATASET` when building the CMS.
Set `PUBLIC_SANITY_PREVIEW_ORIGIN` to the local blog origin for local previews.
The blog runtime needs `SANITY_PROJECT_ID`, `SANITY_DATASET`, and a private
`SANITY_READ_TOKEN` with the Viewer role. Never expose the reader token in a
public environment variable or browser bundle. Without a project ID, the apps
retain the original GitHub-backed workflow for rollback.

## Checks

```bash
npm run check
npm run build
```

## Production

Google Cloud Build creates and deploys two Cloud Run services:

- `gclarkus-blog` serves the public Astro site at `https://gclark.us`.
- `gclarkus-cms` serves Sanity Studio at `https://cms.gclark.us/studio/`.

The GitHub repository variables `SANITY_PROJECT_ID` and `SANITY_DATASET` select
the production content source. The dedicated runtime reader token is stored in
Google Secret Manager as `sanity-blog-reader`. Sanity CORS must allow the exact
Studio and blog origins with credentials for authentication and previews.

A GitHub Actions workflow submits a Cloud Build that rebuilds both services
when application code changes. Publishing content does not require a deployment.
GitHub authenticates through repository- and branch-scoped
Workload Identity Federation, so it holds no long-lived Google Cloud key.

The CMS expects these production values:

```text
PUBLIC_KEYSTATIC_GITHUB_APP_SLUG=...
PUBLIC_BLOG_URL=https://gclark.us
LIVE_CONTENT_SERVICE_URL=https://gclarkus-blog-isqd3s5d7q-uw.a.run.app
LIVE_CONTENT_AUDIENCE=https://gclarkus-blog-isqd3s5d7q-uw.a.run.app
KEYSTATIC_GITHUB_CLIENT_ID=...
KEYSTATIC_GITHUB_CLIENT_SECRET=...
KEYSTATIC_SECRET=...
```

These legacy GitHub settings remain for analytics dashboard authentication and
rollback. The private values are stored in Google Secret Manager. The GitHub App
slug is public and passed to the CMS image as a Cloud Build substitution. Both
Cloud Run services scale to zero when idle. Each service has a dedicated runtime
identity: the CMS can read analytics and the three Keystatic secrets, while the
blog owns Firestore writes and reads its Sanity secret. The old instant
publishing endpoint returns 410 while Sanity is active. Cloud Build runs as a
dedicated deployment identity instead of the
project's default Editor service account.

## Subscriber profiles

The public subscribe form stores reader profiles in the `subscribers`
collection of the `(default)` Firestore database in the `gclarkus-blog` Google
Cloud project. Each document is keyed by a SHA-256 hash of the normalized email
address so repeat subscriptions update the same record.

Records include the email, selected reader type, optional “Other” description,
source, delivery provider, and created/updated timestamps. The blog handles
writes through `/api/subscribers` using its Cloud Run service identity; no
Firestore credentials or write permissions are exposed to the browser.

Firestore mobile and web clients are denied by default through the versioned
[`firestore.rules`](firestore.rules) policy. Server-side access bypasses those
rules and is controlled with IAM: the blog runtime has the Firestore User role,
while the CMS runtime has the read-only Firestore Viewer role. Both runtimes use
Google-managed workload identities rather than downloadable service-account
keys.

Review subscriber records in the
[Firestore data viewer](https://console.cloud.google.com/firestore/databases/-default-/data/panel/subscribers?project=gclarkus-blog).

## Readership analytics

Consented, first-party analytics are collected through `/api/analytics` and
stored in the same Firestore database. Raw events support journey analysis;
daily, page, referrer, campaign, search, and subscription-funnel collections
provide ready-to-read rollups.

Run a private report with:

```bash
npm run analytics -- --days=30
```

The authenticated CMS includes a dashboard at `https://cms.gclark.us/analytics`,
linked from Studio's Analytics tool. It retains the owner's GitHub login.

Metric definitions, collection names, retention, and privacy boundaries are
documented in [`apps/blog/ANALYTICS.md`](apps/blog/ANALYTICS.md).
