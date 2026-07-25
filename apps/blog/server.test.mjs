import assert from 'node:assert/strict';
import test from 'node:test';
import { saveAnalyticsPayload, validateAnalyticsPayload } from './analytics.mjs';
import { validateSubscriber } from './server.mjs';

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

  assert.equal(await saveAnalyticsPayload(fakeFirestore, analytics), 1);
  assert.match(created[0].path, /analytics_sessions\/.+\/analytics_events\/.+/);
  assert.ok(written.some((write) => write.path === 'analytics_overview/total'));
  assert.ok(written.some((write) => write.path.startsWith('analytics_daily/')));
  assert.ok(written.some((write) => write.path.startsWith('analytics_pages/')));
  assert.ok(
    written.some(
      (write) =>
        write.path ===
        'analytics_sessions/018f5f66-8b2f-7f70-8c30-0ab9f5b30d92',
    ),
  );
});
