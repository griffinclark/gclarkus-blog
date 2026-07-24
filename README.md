# gclark.us

Griffin Clark's personal blog, built with Astro 7 and edited through Keystatic.

## The publishing model

- Public pages are pre-rendered by Astro.
- Posts live in `src/content/posts` as readable Markdown with YAML frontmatter.
- `/keystatic` provides create, read, update, and delete controls.
- Local editing writes directly to the working tree.
- Production editing commits changes through a GitHub App.
- A Google Cloud Build trigger rebuilds and redeploys the site after each commit.

## Local development

```bash
npm install
npm run dev
```

Open:

- Site: <http://localhost:4321>
- Writing desk: <http://localhost:4321/keystatic>

Local Keystatic is intentionally configured for filesystem storage, so saving a
post changes files in this repository.

After the GitHub App has been configured, use `npm run dev:github` when you want
to test the same authenticated GitHub workflow used in production.

## Checks

```bash
npm run check
npm run build
```

## Production environment

The container expects:

```text
KEYSTATIC_STORAGE_KIND=github
PUBLIC_KEYSTATIC_GITHUB_APP_SLUG=...
KEYSTATIC_GITHUB_CLIENT_ID=...
KEYSTATIC_GITHUB_CLIENT_SECRET=...
KEYSTATIC_SECRET=...
```

The three private values are stored in Google Secret Manager. The app slug is a
public Cloud Build substitution. Production builds always use GitHub storage;
regular local development continues to use the filesystem.

## Deploying

`cloudbuild.yaml` builds the container, pushes it to Artifact Registry, and
deploys it to Cloud Run in `us-west1`. The production service scales to zero
when idle and is capped at three instances.

The canonical domain is `https://gclark.us`.
