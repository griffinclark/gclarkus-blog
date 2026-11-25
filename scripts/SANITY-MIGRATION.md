# Sanity production migration

The conversion uses the live Firestore overlay as the published snapshot and
keeps divergent newer Git edits as drafts. Draft-only entries use Sanity's
`drafts.` document IDs. The old product-team slug keeps its Astro 301.
Existing image URLs keep their current storage and bytes. New uploads can use
Sanity assets. Analytics and subscriptions continue to use the current Firestore
database and Buttondown configuration.

## Rehearsal record

The source was main at `a3f81d1`, the Firestore content overlay, and the saved
entries in Chrome. Chrome showed five published posts and four saved draft posts.
The importer prepared five published posts, the published About page, four
draft-only posts and three unpublished revisions of published posts.

The local rehearsal compared real production responses with the new Astro
renderer using a loopback Sanity API fixture. It verified post bodies, links,
canonical URLs, the old redirect, draft privacy and preview, image bytes and RSS.
In Chrome, search found a published post and returned zero matches for a draft.
The production analytics dashboard loaded. Consented analytics and subscription
events persisted in a local Firestore emulator, and the test subscription
reached confirmation with a loopback delivery stub. Real Buttondown delivery
still needs a test address that can receive the confirmation.

## Before cutover

1. Claim the Sanity project and authenticate the CLI with the owning account.
   Create a dedicated dataset for the blog and a dedicated Viewer token for the
   Astro runtime. A public dataset is sufficient for already-public posts as
   long as unauthenticated raw queries cannot retrieve drafts.
2. Take a fresh snapshot from the exact Git tip and the live overlay. Check that
   there are no browser recovery edits waiting in the editor. Store the private
   snapshot outside the repository.
   ```sh
   migration_state=$(mktemp -d /tmp/gclarkus-sanity-cutover.XXXXXX)
   chmod 700 "$migration_state"
   node scripts/sanity-migration.mjs capture "$migration_state"
   node scripts/sanity-migration.mjs prepare "$migration_state"
   ```
3. Supply the target using `SANITY_MIGRATION_PROJECT_ID`,
   `SANITY_MIGRATION_DATASET` and `SANITY_MIGRATION_WRITE_TOKEN` through a
   private environment. Run `node scripts/sanity-migration.mjs import "$migration_state"`.
   Verify again with `SANITY_MIGRATION_READ_TOKEN` and the `verify` command.
   The import is atomic and checks the complete document set before accepting
   a repeat. Store the Viewer token in the GCP secret `sanity-blog-reader` and
   give the existing blog runtime identity read access to that secret only.
4. Allow the two existing public origins and the two exact Cloud Run candidate
   origins in the Sanity project's CORS settings. Build both existing services
   with `cloudbuild.yaml` and `_DEPLOY_TAG=sanity-candidate`. Pass the project
   and dataset substitutions, the candidate blog origin as
   `_SANITY_PREVIEW_ORIGIN`, and the candidate CMS origin plus `/studio` as
   `_SANITY_STUDIO_URL`. The tag keeps the candidate revisions at zero traffic.
   To run this through the main deployment workflow, set repository variable
   `DEPLOY_TAG=sanity-candidate` along with `SANITY_PROJECT_ID` and
   `SANITY_DATASET` before merging. The workflow then builds the merged revision
   and deploys both services without moving production traffic.
5. Run `python3 scripts/verify-sanity-parity.py "$migration_state" "$candidate_blog"`
   with Beautiful Soup installed. In Chrome, verify real Studio login and a
   signed preview, test an explicit publish on a disposable post, then verify
   it is absent again after cleanup. Verify the production subscriber and
   analytics connections, including an inbox confirmation from Buttondown.
6. Recheck Git and the overlay against the captured snapshot. Record the two
   existing Cloud Run traffic revisions as the rollback targets. Move traffic
   to the two tested candidate revisions by name and recheck the production
   URLs. Remove `DEPLOY_TAG` after acceptance, retaining `SANITY_PROJECT_ID` and
   `SANITY_DATASET`. After confirming that the latest revisions are exactly the
   tested revisions, use `update-traffic --to-latest` to restore the normal
   deployment behavior for future releases. Preserve the Git and Firestore
   source snapshots and the old revisions for rollback.

To rerun the local rehearsal, build the blog, start a Firestore emulator on
loopback for `demo-gclarkus-migration`, and run
`FIRESTORE_EMULATOR_HOST=127.0.0.1:8687 NODE_ENV=production node scripts/sanity-rehearsal.mjs "$migration_state"`.
The rehearsal listens on loopback only and substitutes a local Buttondown
response for the browser test.
