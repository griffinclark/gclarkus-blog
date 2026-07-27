# gclark.us

Griffin Clark's personal publishing monorepo, built with Astro 7 and edited
through Keystatic.

## Workspace layout

```text
apps/
├── blog/   Public Astro site with live CMS content overlays
└── cms/    Authenticated Astro + Keystatic writing desk
```

The blog owns the Markdown posts and uploaded images. The CMS edits those files
through GitHub. Published saves are also rendered into a small Firestore overlay
so readers see them immediately; the repository copy remains the durable source
of truth and the fallback if live content is unavailable.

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
- Blog: <http://127.0.0.1:4322/>

The writing desk uses the same GitHub-backed workflow locally and in
production. This keeps CMS writes scoped to `apps/blog` and makes local tests
match production behavior.

## Checks

```bash
npm run check
npm run build
```

## Production

Google Cloud Build creates and deploys two Cloud Run services:

- `gclarkus-blog` serves the pre-rendered public site at `https://gclark.us`.
- `gclarkus-cms` serves the blog at `https://cms.gclark.us/`.

Saving a post in the production writing desk commits Markdown or images to this
repository. Once GitHub confirms the commit, the CMS sends the saved post to the
blog with a short-lived Google-signed identity token. The blog verifies the CMS
service identity, stores the rendered post and any new images in Firestore, and
serves that version on the next request (with an in-process cache of less than
one second).

A GitHub Actions workflow still submits a Cloud Build that rebuilds both services,
so the live overlay is a fast publishing path rather than a replacement for the
repository deployment. GitHub authenticates through repository- and branch-scoped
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

The three private values are stored in Google Secret Manager. The GitHub App
slug is public and passed to the CMS image as a Cloud Build substitution. Both
Cloud Run services scale to zero when idle. Each service has a dedicated runtime
identity: the CMS can read analytics and the three Keystatic secrets, while the
blog owns Firestore writes. The instant publishing request crosses that boundary
with an expiring identity token rather than granting the CMS broader database
access. Cloud Build also runs as a dedicated deployment identity instead of the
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

The authenticated CMS also includes a polished dashboard at
`https://cms.gclark.us/analytics`, plus a post-specific Analytics modal beside
Save in each Keystatic post editor.

Metric definitions, collection names, retention, and privacy boundaries are
documented in [`apps/blog/ANALYTICS.md`](apps/blog/ANALYTICS.md).
