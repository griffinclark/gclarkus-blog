import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { saveAnalyticsPayload, validateAnalyticsPayload } from './analytics.mjs';
import { precompress, resolveEncoding } from './compression.mjs';
import { validateSubscriber } from './server.mjs';
import {
  normalizeChecklistDefinition,
  renderChecklistBoardHtml,
} from './src/lib/checklist-markup.ts';
import { normalizePostTitle } from '../../shared/post-title.ts';
import { renderLivePostBody } from './src/lib/live-content.ts';
import { normalizeSavedPostHtml } from './src/lib/post-headings.ts';
import { parseSeriesTitle } from './src/lib/series.ts';
import { resolveVideo } from './src/lib/video.ts';
import { createWheelZoom } from './src/scripts/griffin/wheel.js';
import { isSlowNetwork } from './src/scripts/slow-network.ts';

test('cleans pasted Markdown title markers and preserves headline punctuation', () => {
  assert.equal(normalizePostTitle('  ## C# & #hashtags? ###  '), 'C# & #hashtags?');
  assert.equal(normalizePostTitle('  #hashtag: C#  '), '#hashtag: C#');
  assert.equal(normalizePostTitle('  ##  '), '');
});

test('shows the post title once and keeps body sections in new and saved renders', () => {
  const title = 'C# & #hashtags?';
  const body = `# ${title}\n\nNotes.\n\n# Next steps\n\n![Cover](/images/posts/example/cover.png)`;
  const legacyHtml = renderLivePostBody(body);
  const html = renderLivePostBody(body, title);

  assert.equal(normalizeSavedPostHtml(legacyHtml, title), html);
  assert.doesNotMatch(html, /<h1>|C# &amp;/);
  assert.match(html, /<h2>Next steps<\/h2>/);
  assert.match(html, /src="\/images\/posts\/example\/cover.png"/);
  assert.match(renderLivePostBody('# A distinct heading', title), /<h2>A distinct heading<\/h2>/);
});

test('resolves Loom share links for post-level and inline embeds', () => {
  const loomUrl = 'https://www.loom.com/share/744828b3de034b2baaab2b3cef4be8ac';
  const video = resolveVideo(loomUrl);

  assert.deepEqual(video, {
    embedUrl: 'https://www.loom.com/embed/744828b3de034b2baaab2b3cef4be8ac',
    sourceUrl: loomUrl,
    provider: 'loom',
  });

  const liveHtml = renderLivePostBody(
    `{% video url="${loomUrl}" title="Introducing vbear" /%}`,
  );
  assert.match(liveHtml, /https:\/\/www\.loom\.com\/embed\/744828b3de034b2baaab2b3cef4be8ac/);
  assert.match(liveHtml, /data-video-provider="loom"/);
});

test('renders a checklist block inside repository and instantly published posts', () => {
  const source =
    '{% checklist title="Launch <ready>" description="Confirm the release is ready for readers." items=["Review the final copy", "Test mobile & desktop"] /%}';
  const liveHtml = renderLivePostBody(source);
  const checklist = normalizeChecklistDefinition({
    title: 'Launch <ready>',
    description: 'Confirm the release is ready for readers.',
    items: ['Review the final copy', 'Test mobile & desktop'],
  });

  assert.ok(checklist);
  assert.match(liveHtml, /data-checklist-placeholder/);
  assert.match(liveHtml, /data-checklist-items="[^"]*Review the final copy/);
  assert.match(liveHtml, /Launch &lt;ready&gt;/);

  const repositoryHtml = renderChecklistBoardHtml(checklist);
  assert.match(repositoryHtml, /data-checklist-board/);
  assert.match(repositoryHtml, /Launch &lt;ready&gt;/);
  assert.match(repositoryHtml, /Test mobile &amp; desktop/);
  assert.doesNotMatch(repositoryHtml, /Launch <ready>/);
});

test('normalizes and accepts supported subscriber profiles', () => {
  const subscriber = validateSubscriber({
    email: '  Reader@Example.COM ',
    subscriberType: 'tech-executive',
    otherDescription: '',
    website: '',
  });

  assert.deepEqual(subscriber, {
    email: 'reader@example.com',
    subscriberType: 'tech-executive',
    otherDescription: '',
    website: '',
  });
});

test('requires a description for the Other profile', () => {
  assert.equal(
    validateSubscriber({
      email: 'reader@example.com',
      subscriberType: 'other',
      otherDescription: ' ',
    }),
    null,
  );

  assert.deepEqual(
    validateSubscriber({
      email: 'reader@example.com',
      subscriberType: 'other',
      otherDescription: ' Founder ',
    }),
    {
      email: 'reader@example.com',
      subscriberType: 'other',
      otherDescription: 'Founder',
      website: '',
    },
  );
});

test('rejects invalid email addresses and unsupported profiles', () => {
  assert.equal(
    validateSubscriber({
      email: 'not-an-email',
      subscriberType: 'friend',
    }),
    null,
  );

  assert.equal(
    validateSubscriber({
      email: 'reader@example.com',
      subscriberType: 'unknown',
    }),
    null,
  );
});

test('accepts and sanitizes a bounded analytics batch', () => {
  const analytics = validateAnalyticsPayload({
    visitorId: '018f5f66-8b2f-7f70-8c30-0ab9f5b30d91',
    sessionId: '018f5f66-8b2f-7f70-8c30-0ab9f5b30d92',
    context: {
      deviceType: 'mobile',
      viewportBucket: '<480',
      language: 'en-US',
      timeZone: 'America/Los_Angeles',
      colorScheme: 'dark',
      reducedMotion: false,
      connectionType: '4g',
      ignored: 'not stored',
    },
    events: [
      {
        id: '018f5f66-8b2f-7f70-8c30-0ab9f5b30d93',
        name: 'page_view',
        clientTimestamp: new Date().toISOString(),
        sequence: 1,
        path: '/posts/test/',
        pageTitle: 'Test post',
        pageType: 'post',
        postSlug: 'test',
        properties: {
          newPageSession: true,
          referrerHost: 'example.com',
          referrerPath: '/private?not-kept=true',
          utmSource: 'newsletter',
          unexpected: 'not stored',
        },
      },
    ],
  });

  assert.equal(analytics.events.length, 1);
  assert.deepEqual(analytics.events[0].properties, {
    newPageSession: true,
    referrerHost: 'example.com',
    referrerPath: '/private',
    utmSource: 'newsletter',
    utmMedium: '',
    utmCampaign: '',
    utmContent: '',
    utmTerm: '',
  });
  assert.equal(analytics.context.ignored, undefined);
});

test('rejects analytics with unknown events or invalid identifiers', () => {
  const base = {
    visitorId: '018f5f66-8b2f-7f70-8c30-0ab9f5b30d91',
    sessionId: '018f5f66-8b2f-7f70-8c30-0ab9f5b30d92',
    context: {},
    events: [
      {
        id: '018f5f66-8b2f-7f70-8c30-0ab9f5b30d93',
        name: 'page_view',
        clientTimestamp: new Date().toISOString(),
        path: '/',
      },
    ],
  };

  assert.equal(
    validateAnalyticsPayload({
      ...base,
      visitorId: 'predictable-id',
    }),
    null,
  );
  assert.equal(
    validateAnalyticsPayload({
      ...base,
      events: [{ ...base.events[0], name: 'record_everything' }],
    }),
    null,
  );
});

test('sanitizes detailed page summaries and subscription attribution', () => {
  const analytics = validateAnalyticsPayload({
    visitorId: '018f5f66-8b2f-7f70-8c30-0ab9f5b30d91',
    sessionId: '018f5f66-8b2f-7f70-8c30-0ab9f5b30d92',
    context: {},
    events: [
      {
        id: '018f5f66-8b2f-7f70-8c30-0ab9f5b30d93',
        name: 'page_summary',
        clientTimestamp: new Date().toISOString(),
        path: '/posts/test/',
        properties: {
          activeMs: 15_123.8,
          elapsedMs: 24_500.2,
          maxScrollDepth: 74.7,
          interactionCount: 2.2,
          ignored: 'not stored',
        },
      },
      {
        id: '018f5f66-8b2f-7f70-8c30-0ab9f5b30d94',
        name: 'subscribe_saved',
        clientTimestamp: new Date().toISOString(),
        path: '/subscribe/',
        properties: {
          subscriberType: 'tech-executive',
          sourcePath: '/posts/test/?private=removed',
        },
      },
    ],
  });

  assert.deepEqual(analytics.events[0].properties, {
    activeMs: 15_124,
    elapsedMs: 24_500,
    maxScrollDepth: 75,
    interactionCount: 2,
  });
  assert.deepEqual(analytics.events[1].properties, {
    subscriberType: 'tech-executive',
    sourcePath: '/posts/test/',
  });
});

test('writes raw events, session state, and reporting aggregates atomically', async () => {
  const analytics = validateAnalyticsPayload({
    visitorId: '018f5f66-8b2f-7f70-8c30-0ab9f5b30d91',
    sessionId: '018f5f66-8b2f-7f70-8c30-0ab9f5b30d92',
    context: {
      deviceType: 'desktop',
      viewportBucket: '1280+',
      language: 'en-US',
      timeZone: 'America/Los_Angeles',
      colorScheme: 'light',
      reducedMotion: false,
      connectionType: '4g',
    },
    events: [
      {
        id: '018f5f66-8b2f-7f70-8c30-0ab9f5b30d93',
        name: 'page_view',
        clientTimestamp: new Date().toISOString(),
        sequence: 1,
        path: '/posts/test/',
        pageTitle: 'Test post',
        pageType: 'post',
        postSlug: 'test',
        properties: {
          newPageSession: true,
          referrerHost: '(direct)',
        },
      },
      {
        id: '018f5f66-8b2f-7f70-8c30-0ab9f5b30d94',
        name: 'page_summary',
        clientTimestamp: new Date().toISOString(),
        sequence: 2,
        path: '/posts/test/',
        pageTitle: 'Test post',
        pageType: 'post',
        postSlug: 'test',
        properties: {
          activeMs: 20_000,
          elapsedMs: 30_000,
          maxScrollDepth: 90,
          interactionCount: 1,
        },
      },
      {
        id: '018f5f66-8b2f-7f70-8c30-0ab9f5b30d95',
        name: 'scroll_depth',
        clientTimestamp: new Date().toISOString(),
        sequence: 3,
        path: '/posts/test/',
        pageTitle: 'Test post',
        pageType: 'post',
        postSlug: 'test',
        properties: { depth: 90 },
      },
    ],
  });
  const created = [];
  const written = [];
  const reference = (path) => ({
    path,
    collection: (name) => collection(`${path}/${name}`),
  });
  const collection = (path) => ({
    doc: (id) => reference(`${path}/${id}`),
  });
  const transaction = {
    getAll: async (...references) =>
      references.map((documentReference) => ({
        exists: false,
        ref: documentReference,
        data: () => ({}),
      })),
    create: (documentReference, data) => {
      created.push({ path: documentReference.path, data });
    },
    set: (documentReference, data) => {
      written.push({ path: documentReference.path, data });
    },
  };
  const fakeFirestore = {
    collection,
    doc: reference,
    runTransaction: (callback) => callback(transaction),
  };

  assert.equal(await saveAnalyticsPayload(fakeFirestore, analytics), 3);
  assert.match(created[0].path, /analytics_sessions\/.+\/analytics_events\/.+/);
  assert.ok(written.some((write) => write.path === 'analytics_overview/total'));
  assert.ok(written.some((write) => write.path.startsWith('analytics_daily/')));
  assert.ok(written.some((write) => write.path.startsWith('analytics_pages/')));
  assert.ok(
    written.some((write) => write.path.startsWith('analytics_daily_page_referrers/')),
  );
  assert.ok(
    written.some((write) => write.path.startsWith('analytics_daily_page_devices/')),
  );
  assert.ok(
    written.some(
      (write) =>
        write.path.startsWith('analytics_pages/') &&
        Object.hasOwn(write.data, 'activeMsTotal') &&
        Object.hasOwn(write.data, 'completedReads'),
    ),
  );
  assert.ok(
    written.some(
      (write) =>
        write.path ===
        'analytics_sessions/018f5f66-8b2f-7f70-8c30-0ab9f5b30d92',
    ),
  );
});

test('splits series titles and leaves other titles alone', () => {
  assert.deepEqual(parseSeriesTitle('Coding Agent Harnesses - Part 3: The Underlying Model'), {
    name: 'Coding Agent Harnesses',
    part: 3,
    title: 'The Underlying Model',
  });
  assert.equal(parseSeriesTitle('The Starcraft-ification Of Boring Apps'), undefined);
  assert.equal(parseSeriesTitle('Part 2: No Series Name'), undefined);
});

test('serves the smallest copy of a script that the browser accepts', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'blog-assets-'));
  t.after(() => rm(directory, { recursive: true }));
  const script = join(directory, 'app.js');
  const plain = join(directory, 'late.js');
  const source = 'export const griffin = true;\n'.repeat(200);
  await writeFile(script, source);
  await writeFile(join(directory, 'photo.png'), 'not text');
  assert.equal(await precompress(directory), 1);
  await writeFile(plain, source); // has no compressed copies

  assert.equal(String(brotliDecompressSync(await readFile(`${script}.br`))), source);
  assert.equal(String(gunzipSync(await readFile(`${script}.gz`))), source);

  const br = { encoding: 'br', file: `${script}.br` };
  const gzip = { encoding: 'gzip', file: `${script}.gz` };
  const identity = { file: script };
  assert.deepEqual(await resolveEncoding(script, 'gzip, deflate, br, zstd'), br);
  assert.deepEqual(await resolveEncoding(script, 'GZIP;q=0.8'), gzip);
  assert.deepEqual(await resolveEncoding(script, 'br;q=0, gzip'), gzip);
  assert.deepEqual(await resolveEncoding(script, 'identity'), identity);
  assert.deepEqual(await resolveEncoding(script, undefined), identity);
  assert.deepEqual(await resolveEncoding(plain, 'br, gzip'), { file: plain });
});

test('recognizes slow networks with and without the browser reporting them', () => {
  const download = (transferSize, milliseconds) => ({
    transferSize,
    requestStart: 100,
    responseEnd: 100 + milliseconds,
  });

  assert.equal(isSlowNetwork({ effectiveType: '4g', saveData: true }, []), true);
  assert.equal(isSlowNetwork({ effectiveType: '2g' }, []), true);
  assert.equal(isSlowNetwork({ effectiveType: 'slow-2g' }, []), true);
  assert.equal(isSlowNetwork({ effectiveType: '3g' }, []), false); // Chrome often guesses this on a fast one
  assert.equal(isSlowNetwork({ effectiveType: '4g' }, [download(20_000, 2_000)]), false);

  // Safari and Firefox: judged by the best download on the page.
  assert.equal(isSlowNetwork(undefined, [download(20_000, 3_000)]), true);
  assert.equal(isSlowNetwork(undefined, [download(20_000, 400)]), false);
  assert.equal(isSlowNetwork(undefined, [download(20_000, 3_000), download(20_000, 80)]), false);
  assert.equal(isSlowNetwork(undefined, [download(900, 3_000), download(0, 5)]), false);
  assert.equal(isSlowNetwork(undefined, []), false);
});

test('the scroll wheel moves the griffin camera, and lets the page scroll at the limits', () => {
  const wheel = createWheelZoom();
  let now = 0;
  const turn = (event, pause = 1_000) => {
    now += pause;
    return wheel.turn({ deltaX: 0, deltaY: 0, deltaMode: 0, cancelable: true, timeStamp: now, ...event });
  };

  assert.equal(turn({ deltaY: -100 }), true);
  const closer = wheel.distance;
  assert.ok(closer < 1); // scrolling up goes in
  assert.equal(turn({ deltaY: 100 }), true);
  assert.ok(Math.abs(wheel.distance - 1) < 1e-9);
  turn({ deltaY: -3, deltaMode: 1 }); // Firefox can count in lines
  assert.ok(Math.abs(wheel.distance - closer) < 0.05);

  // One long scroll stops at the limit. The page only moves on the next one.
  for (let i = 0; i < 50; i++) assert.equal(turn({ deltaY: 100 }, 16), true);
  const farthest = wheel.distance;
  assert.ok(farthest > 1);
  assert.equal(turn({ deltaY: 100 }), false);
  assert.equal(wheel.distance, farthest);
  assert.equal(turn({ deltaY: -100 }), true);

  // Swiping sideways, zooming the whole page and a scroll the page already owns are left alone.
  const before = wheel.distance;
  assert.equal(turn({ deltaX: 80, deltaY: 10 }), false);
  assert.equal(turn({ deltaY: -100, ctrlKey: true }), false);
  assert.equal(turn({ deltaY: -100, cancelable: false }), false);
  assert.equal(wheel.distance, before);
});

test('the griffin hunts ground animals until knights drive it off', async () => {
  const [{ Scene, Vector3 }, { mesh }, { createEffects }, { createFlight }, { createPrey }, { createGriffin }, land] =
    await Promise.all([
      import('three'),
      import('./src/scripts/griffin/model.js'),
      import('./src/scripts/griffin/effects.js'),
      import('./src/scripts/griffin/flight.js'),
      import('./src/scripts/griffin/prey.js'),
      import('./src/scripts/griffin/rig.js'),
      import('./src/scripts/griffin/land.js'),
    ]);
  const scene = new Scene();
  const build = async parts => mesh(parts);
  const griffin = await createGriffin(scene, undefined, build);
  const effects = createEffects(scene);
  const prey = await createPrey(scene, undefined, build, effects);
  const view = { forward: new Vector3(0, 0, -1), spread: 1 };
  const { state, step } = createFlight({ griffin, prey, effects, view });

  const eaten = [];
  const defended = [];
  let mode = '';
  for (let i = 0; i < 6 * 60 * 60; i++) {
    const dt = step(1 / 60);
    griffin.pose(state, null, dt);
    effects.clearShade();
    prey.update(dt, state, griffin);
    const { x, y, z } = state.pos;
    assert.ok(y >= land.hill(x, z) + 1, `the griffin flew into the ground at ${state.time}`);
    if (state.mode === mode) continue;
    mode = state.mode;
    if (mode === 'eat') eaten.push(state.target);
    if (mode === 'shooed') defended.push(state.target);
  }

  const onTheGround = eaten.filter(animal => animal.kind.legs);
  assert.ok(onTheGround.length > 0);
  assert.ok(defended.length > 0);
  assert.ok(onTheGround.every(({ band }) => band.knights.length === 0));
  assert.ok(defended.every(({ band, held }) => band.knights.length > 0 && !held));
  assert.ok(onTheGround.length + defended.length > eaten.length - onTheGround.length);
});

test('the griffin keeps its legs and claws loose until it grips something', async () => {
  const [{ Scene, Vector3 }, { mesh }, { createFlight }, { createGriffin }] = await Promise.all([
    import('three'),
    import('./src/scripts/griffin/model.js'),
    import('./src/scripts/griffin/flight.js'),
    import('./src/scripts/griffin/rig.js'),
  ]);
  const griffin = await createGriffin(new Scene(), undefined, async parts => mesh(parts));
  const { state } = createFlight({ griffin });
  const { legs } = griffin;
  const joints = legs.flatMap(({ arm, shin, foot, thigh, shank, paw, toes }) => [
    arm, shin, foot, thigh, shank, paw, ...toes.map(({ claw }) => claw),
  ]);
  /** How far each joint turns, and how far apart the two front legs get, in four seconds. */
  const watch = () => {
    const angles = joints.map(() => []);
    let apart = 0;
    for (let i = 0; i < 6 * 60; i++) {
      state.time += 1 / 60;
      state.phase += (2 * Math.PI) / 60;
      griffin.pose(state, null, 1 / 60);
      if (i < 2 * 60) continue; // lets the last pose settle
      joints.forEach((joint, j) => angles[j].push(joint.rotation.x));
      apart = Math.max(apart, Math.abs(legs[0].arm.rotation.x - legs[1].arm.rotation.x));
    }
    return { apart, turns: angles.map(a => Math.max(...a) - Math.min(...a)) };
  };

  const level = watch();
  assert.ok(Math.min(...level.turns) > 0.15, `a joint is stiff: ${level.turns}`);
  assert.ok(level.apart > 0.1, 'the front legs move in lockstep');

  state.hold = state.reach = 1;
  watch();
  for (const { arm, toes } of legs) {
    assert.ok(toes.every(({ claw }) => claw.rotation.x > 0.9), 'the talons are not closed');
    assert.ok(Number.isFinite(arm.rotation.x));
  }
  const carried = [new Vector3(), new Vector3()];
  carried.forEach(out => {
    watch();
    legs[0].arm.parent.worldToLocal(legs[0].foot.getWorldPosition(out));
  });
  assert.ok(carried[0].distanceTo(carried[1]) < 0.05, 'the catch slips');
});
