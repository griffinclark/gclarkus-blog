# Sanity editorial pilot

This is a local evaluation of stock Sanity Studio with the blog's Astro post layout,
video player and interactive checklist. It is not part of the root npm workspace
or the production build. Use a public dataset in a Sanity project dedicated to
the pilot, with synthetic content only. Published fixtures are public in Sanity;
reading drafts requires authentication.

1. From the repository root, run `npm ci` to install the dependencies of the shared blog components.
2. In this directory, run `npm ci` and copy `.env.example` to `.env.local`. Set the pilot project ID, dataset, and server-side read token. Use a separate Viewer token for the read token on a claimed project.
3. To load the two fixtures, set the pilot write token and run `npm run seed`. The seed won't overwrite a fixture you edited or recreate a draft of a fixture you published.
4. Run `npm run dev` and open [Studio](http://localhost:3333/studio/) and the [reader view](http://localhost:3333/). This port is an allowed Studio origin for accountless pilot projects. Keep it bound to localhost. Use `npm run stop` to stop it.

The Studio uses Sanity's normal login for a claimed project. An accountless project
uses Sanity's documented local Studio token sign-in and expires after 72 hours
unless the owner claims it. Never put an access token in a public environment
variable or commit it. An unclaimed project cannot upload files; the checklist
fixture uses a public image URL to exercise the rendering path.

## Acceptance

- Edit **Pilot: video dispatch** in Studio. Reopen the editor and confirm the draft
  persisted. The [reader URL](http://localhost:3333/posts/pilot-video/) must keep
  showing the published version.
- Open **Used on one page** and choose the post to see the draft with the same
  Astro layout. Confirm the desktop and mobile preview. The preview route must
  reject unsigned access and the public route must never switch to a draft.
- Publish the edit deliberately. Reopen the public URL and confirm it now shows
  the edit. In History, restore an earlier revision as a draft and confirm that
  public readers still see the last explicit publication.
- Open **Pilot: release checklist**. Before publishing, it is absent from the
  reader index and the reader URL returns 404. In preview the image and checklist
  render, and a checkbox can be toggled. Publish deliberately, then verify it
  appears at the public reader URL.

The pilot does not import production posts or drafts, change production URLs,
or connect to the Firestore content overlay. Production cutover, subscriptions,
search and RSS migration are outside this branch.

## Pilot results (November 10, 2026)

Verified in Chrome with the Sanity sandbox and the local Astro reader:

- The video edit persisted across a Studio reload and showed in Presentation.
  The reader kept the original title until Publish and reopened with the update.
- Reverting to an earlier revision restored a draft. The reader still showed
  the last published title.
- The checklist draft was absent from the reader view. Its image loaded and
  checking an item updated the count in the 375 px Presentation preview.
  Publishing the draft made the reader URL return 200 with the image and checklist.
- The preview returned 401 without a valid session, including with a forged cookie.
  The Astro type check and build passed.
