import { createHash } from 'node:crypto';
import { FieldValue, Timestamp } from '@google-cloud/firestore';

const EVENT_NAMES = new Set([
  'consent_granted',
  'session_start',
  'page_view',
  'page_summary',
  'scroll_depth',
  'engagement',
  'link_click',
  'search',
  'search_result_click',
  'subscribe_profile_selected',
  'subscribe_step',
  'subscribe_submit',
  'subscribe_saved',
  'subscribe_error',
  'theme_change',
  'copy',
  'video_impression',
  'web_vitals',
]);
const PAGE_TYPES = new Set([
  'home',
  'post',
  'archive',
  'tag',
  'search',
  'subscribe',
  'about',
  'privacy',
  'not-found',
  'page',
]);
const SUBSCRIBER_TYPES = new Set([
  'software-developer',
  'tech-executive',
  'tech-investor',
  'public-market-investor',
  'friend',
  'other',
]);
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const RAW_RETENTION_MS = 400 * 24 * 60 * 60 * 1000;

function cleanString(value, maxLength) {
  return typeof value === 'string'
    ? value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, maxLength)
    : '';
}

function cleanPath(value) {
  const path = cleanString(value, 240).split(/[?#]/, 1)[0];
  return path.startsWith('/') && !path.startsWith('//') ? path : '';
}

function cleanBoolean(value) {
  return value === true;
}

function cleanNumber(value, minimum, maximum) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(maximum, Math.max(minimum, value))
    : 0;
}

function cleanEnum(value, allowed, fallback = '') {
  const normalized = cleanString(value, 80);
  return allowed.has(normalized) ? normalized : fallback;
}

function cleanCampaignProperties(input) {
  return {
    utmSource: cleanString(input.utmSource, 100),
    utmMedium: cleanString(input.utmMedium, 100),
    utmCampaign: cleanString(input.utmCampaign, 140),
    utmContent: cleanString(input.utmContent, 140),
    utmTerm: cleanString(input.utmTerm, 140),
  };
}

function sanitizeProperties(eventName, rawProperties) {
  const input =
    rawProperties && typeof rawProperties === 'object' && !Array.isArray(rawProperties)
      ? rawProperties
      : {};

  switch (eventName) {
    case 'consent_granted':
      return { previousState: cleanString(input.previousState, 16) };
    case 'session_start':
      return { newVisitor: cleanBoolean(input.newVisitor) };
    case 'page_view':
      return {
        newPageSession: cleanBoolean(input.newPageSession),
        referrerHost: cleanString(input.referrerHost, 160) || '(direct)',
        referrerPath: cleanPath(input.referrerPath),
        ...cleanCampaignProperties(input),
      };
    case 'page_summary':
      return {
        activeMs: Math.round(cleanNumber(input.activeMs, 0, 24 * 60 * 60 * 1000)),
        elapsedMs: Math.round(cleanNumber(input.elapsedMs, 0, 24 * 60 * 60 * 1000)),
        maxScrollDepth: Math.round(cleanNumber(input.maxScrollDepth, 0, 100)),
        interactionCount: Math.round(cleanNumber(input.interactionCount, 0, 10_000)),
      };
    case 'scroll_depth':
      return { depth: cleanNumber(input.depth, 0, 100) };
    case 'engagement':
      return {
        engagedMs: Math.round(cleanNumber(input.engagedMs, 0, 60_000)),
        firstEngagementInSession: cleanBoolean(input.firstEngagementInSession),
      };
    case 'link_click':
      return {
        linkKind: cleanEnum(
          input.linkKind,
          new Set(['internal', 'outbound', 'download', 'email']),
          'internal',
        ),
        destinationHost: cleanString(input.destinationHost, 160),
        destinationPath: cleanPath(input.destinationPath),
        linkText: cleanString(input.linkText, 120),
        region: cleanEnum(
          input.region,
          new Set(['header', 'footer', 'post', 'navigation', 'content']),
          'content',
        ),
      };
    case 'search':
      return { searchTerm: cleanString(input.searchTerm, 100).toLowerCase() };
    case 'search_result_click':
      return {
        searchTerm: cleanString(input.searchTerm, 100).toLowerCase(),
        resultPath: cleanPath(input.resultPath),
        resultTitle: cleanString(input.resultTitle, 120),
      };
    case 'subscribe_profile_selected':
    case 'subscribe_submit':
    case 'subscribe_saved':
      return {
        subscriberType: cleanEnum(input.subscriberType, SUBSCRIBER_TYPES),
        sourcePath: cleanPath(input.sourcePath),
      };
    case 'subscribe_step':
      return {
        step: cleanEnum(
          input.step,
          new Set(['profile_complete', 'back_to_profile']),
        ),
        subscriberType: cleanEnum(input.subscriberType, SUBSCRIBER_TYPES),
        sourcePath: cleanPath(input.sourcePath),
      };
    case 'subscribe_error':
      return {
        stage: cleanString(input.stage, 40),
        sourcePath: cleanPath(input.sourcePath),
      };
    case 'theme_change':
      return {
        theme: cleanEnum(input.theme, new Set(['light', 'dark']), 'light'),
      };
    case 'copy':
      return {
        selectionLength: Math.round(cleanNumber(input.selectionLength, 0, 10_000)),
        contentKind: cleanEnum(input.contentKind, new Set(['text', 'code']), 'text'),
      };
    case 'video_impression':
      return {
        provider: cleanEnum(
          input.provider,
          new Set(['youtube', 'vimeo', 'other', 'unknown']),
          'unknown',
        ),
        videoTitle: cleanString(input.videoTitle, 160),
      };
    case 'web_vitals':
      return {
        lcp: Math.round(cleanNumber(input.lcp, 0, 120_000)),
        cls: cleanNumber(input.cls, 0, 10),
        inp: Math.round(cleanNumber(input.inp, 0, 120_000)),
        ttfb: Math.round(cleanNumber(input.ttfb, 0, 120_000)),
        domContentLoaded: Math.round(
          cleanNumber(input.domContentLoaded, 0, 120_000),
        ),
        load: Math.round(cleanNumber(input.load, 0, 120_000)),
      };
    default:
      return {};
  }
}

function sanitizeContext(rawContext) {
  const input =
    rawContext && typeof rawContext === 'object' && !Array.isArray(rawContext)
      ? rawContext
      : {};
  return {
    deviceType: cleanEnum(
      input.deviceType,
      new Set(['mobile', 'tablet', 'desktop']),
      'desktop',
    ),
    viewportBucket: cleanEnum(
      input.viewportBucket,
      new Set(['<480', '480-767', '768-1279', '1280+']),
      '1280+',
    ),
    language: cleanString(input.language, 16),
    timeZone: cleanString(input.timeZone, 64),
    colorScheme: cleanEnum(
      input.colorScheme,
      new Set(['light', 'dark', 'unknown']),
      'unknown',
    ),
    reducedMotion: cleanBoolean(input.reducedMotion),
    connectionType: cleanString(input.connectionType, 16),
  };
}

export function validateAnalyticsPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;

  const visitorId = cleanString(payload.visitorId, 36);
  const sessionId = cleanString(payload.sessionId, 36);
  if (!UUID_PATTERN.test(visitorId) || !UUID_PATTERN.test(sessionId)) return null;
  if (!Array.isArray(payload.events) || payload.events.length < 1 || payload.events.length > 20) {
    return null;
  }

  const events = [];
  for (const rawEvent of payload.events) {
    if (!rawEvent || typeof rawEvent !== 'object' || Array.isArray(rawEvent)) return null;
    const id = cleanString(rawEvent.id, 36);
    const name = cleanString(rawEvent.name, 50);
    const path = cleanPath(rawEvent.path);
    const parsedTimestamp = Date.parse(rawEvent.clientTimestamp);
    const timestampAge = Date.now() - parsedTimestamp;

    if (
      !UUID_PATTERN.test(id) ||
      !EVENT_NAMES.has(name) ||
      !path ||
      !Number.isFinite(parsedTimestamp) ||
      timestampAge > 7 * 24 * 60 * 60 * 1000 ||
      timestampAge < -10 * 60 * 1000
    ) {
      return null;
    }

    events.push({
      id,
      name,
      clientTimestamp: new Date(parsedTimestamp),
      sequence: Math.round(cleanNumber(rawEvent.sequence, 0, 1_000_000)),
      path,
      pageTitle: cleanString(rawEvent.pageTitle, 160),
      pageType: cleanEnum(rawEvent.pageType, PAGE_TYPES, 'page'),
      postSlug: cleanString(rawEvent.postSlug, 160),
      properties: sanitizeProperties(name, rawEvent.properties),
    });
  }

  return {
    visitorId,
    sessionId,
    context: sanitizeContext(payload.context),
    events,
  };
}

function hashKey(value) {
  return createHash('sha256').update(value).digest('hex').slice(0, 24);
}

function metricDeltas(event) {
  const deltas = { eventCount: 1 };
  const properties = event.properties;

  switch (event.name) {
    case 'session_start':
      deltas.sessions = 1;
      if (properties.newVisitor) deltas.newVisitors = 1;
      break;
    case 'page_view':
      deltas.pageViews = 1;
      if (properties.newPageSession) deltas.uniquePageSessions = 1;
      break;
    case 'page_summary':
      deltas.summarizedViews = 1;
      deltas.activeMsTotal = properties.activeMs;
      deltas.elapsedMsTotal = properties.elapsedMs;
      deltas.maxScrollDepthTotal = properties.maxScrollDepth;
      if (
        properties.activeMs >= 10_000 ||
        properties.maxScrollDepth >= 50 ||
        properties.interactionCount > 0
      ) {
        deltas.engagedViews = 1;
      }
      if (
        properties.activeMs < 10_000 &&
        properties.maxScrollDepth < 25 &&
        properties.interactionCount === 0
      ) {
        deltas.quickExits = 1;
      }
      break;
    case 'scroll_depth':
      if (properties.depth === 25) deltas.scroll25Reads = 1;
      if (properties.depth === 50) deltas.halfReads = 1;
      if (properties.depth === 75) deltas.scroll75Reads = 1;
      if (properties.depth === 90) deltas.completedReads = 1;
      if (properties.depth === 100) deltas.fullReads = 1;
      break;
    case 'engagement':
      deltas.engagedMs = properties.engagedMs;
      if (properties.firstEngagementInSession) deltas.engagedSessions = 1;
      break;
    case 'link_click':
      deltas.linkClicks = 1;
      if (properties.linkKind === 'outbound') deltas.outboundClicks = 1;
      if (properties.linkKind === 'internal') deltas.internalClicks = 1;
      break;
    case 'search':
      deltas.searches = 1;
      break;
    case 'search_result_click':
      deltas.searchResultClicks = 1;
      break;
    case 'subscribe_step':
      if (properties.step === 'profile_complete') deltas.subscribeStarts = 1;
      break;
    case 'subscribe_submit':
      deltas.subscribeSubmits = 1;
      break;
    case 'subscribe_saved':
      deltas.subscribeHandoffs = 1;
      break;
    case 'subscribe_error':
      deltas.subscribeErrors = 1;
      break;
    case 'copy':
      deltas.copies = 1;
      break;
    case 'video_impression':
      deltas.videoImpressions = 1;
      break;
    case 'web_vitals':
      deltas.webVitalSamples = 1;
      deltas.lcpTotal = properties.lcp;
      deltas.clsTotal = properties.cls;
      deltas.inpTotal = properties.inp;
      deltas.ttfbTotal = properties.ttfb;
      break;
    default:
      break;
  }

  return deltas;
}

function funnelField(event) {
  if (event.name === 'subscribe_profile_selected') return 'profileSelections';
  if (event.name === 'subscribe_step' && event.properties.step === 'profile_complete') {
    return 'profileCompletions';
  }
  if (event.name === 'subscribe_submit') return 'submits';
  if (event.name === 'subscribe_saved') return 'handoffs';
  if (event.name === 'subscribe_error') return 'errors';
  return '';
}

function addOperation(operations, documentPath, identity, deltas) {
  const existing = operations.get(documentPath) || {
    identity: {},
    deltas: {},
  };
  Object.assign(existing.identity, identity);
  for (const [field, value] of Object.entries(deltas)) {
    if (typeof value !== 'number' || value === 0) continue;
    existing.deltas[field] = (existing.deltas[field] || 0) + value;
  }
  operations.set(documentPath, existing);
}

function addEventAggregates(operations, event, date, expiresAt, context) {
  const metrics = metricDeltas(event);
  const pageKey = hashKey(event.path);
  const pageIdentity = {
    pageKey,
    path: event.path,
    pageTitle: event.pageTitle,
    pageType: event.pageType,
    postSlug: event.postSlug || null,
  };

  addOperation(operations, 'analytics_overview/total', { scope: 'lifetime' }, metrics);
  addOperation(operations, `analytics_daily/${date}`, { date }, metrics);
  addOperation(operations, `analytics_pages/${pageKey}`, pageIdentity, metrics);
  addOperation(
    operations,
    `analytics_daily_pages/${date}__${pageKey}`,
    { date, ...pageIdentity },
    metrics,
  );

  const funnel = funnelField(event);
  if (funnel) {
    addOperation(
      operations,
      'analytics_funnel/total',
      { scope: 'lifetime' },
      { [funnel]: 1 },
    );
    addOperation(
      operations,
      `analytics_daily_funnel/${date}`,
      { date },
      { [funnel]: 1 },
    );
  }

  const sourcePath = event.properties.sourcePath;
  if (funnel && sourcePath) {
    const sourcePageKey = hashKey(sourcePath);
    const sourcePostSlug = sourcePath.match(/^\/posts\/([^/]+)\/?$/)?.[1] || null;
    const attributionMetrics = {
      [`attributed${funnel[0].toUpperCase()}${funnel.slice(1)}`]: 1,
    };
    const sourceIdentity = {
      pageKey: sourcePageKey,
      path: sourcePath,
      pageType: sourcePostSlug ? 'post' : 'page',
      postSlug: sourcePostSlug,
    };
    addOperation(
      operations,
      `analytics_pages/${sourcePageKey}`,
      sourceIdentity,
      attributionMetrics,
    );
    addOperation(
      operations,
      `analytics_daily_pages/${date}__${sourcePageKey}`,
      { date, ...sourceIdentity },
      attributionMetrics,
    );
  }

  if (['page_view', 'page_summary', 'web_vitals'].includes(event.name)) {
    const deviceType = context.deviceType || 'desktop';
    const deviceIdentity = { deviceType };
    addOperation(
      operations,
      `analytics_devices/${deviceType}`,
      deviceIdentity,
      metrics,
    );
    addOperation(
      operations,
      `analytics_daily_devices/${date}__${deviceType}`,
      { date, ...deviceIdentity },
      metrics,
    );
    addOperation(
      operations,
      `analytics_daily_page_devices/${date}__${pageKey}__${deviceType}`,
      { date, ...pageIdentity, ...deviceIdentity },
      metrics,
    );
  }

  if (event.name === 'page_view') {
    const referrerHost = event.properties.referrerHost || '(direct)';
    const referrerPath = event.properties.referrerPath || '';
    const referrerKey = hashKey(`${referrerHost}|${referrerPath}`);
    const referrerIdentity = {
      referrerKey,
      referrerHost,
      referrerPath: referrerPath || null,
    };
    addOperation(
      operations,
      `analytics_referrers/${referrerKey}`,
      referrerIdentity,
      { views: 1 },
    );
    addOperation(
      operations,
      `analytics_daily_referrers/${date}__${referrerKey}`,
      { date, ...referrerIdentity },
      { views: 1 },
    );
    addOperation(
      operations,
      `analytics_daily_page_referrers/${date}__${pageKey}__${referrerKey}`,
      { date, ...pageIdentity, ...referrerIdentity },
      { views: 1 },
    );

    const campaign = [
      event.properties.utmSource,
      event.properties.utmMedium,
      event.properties.utmCampaign,
      event.properties.utmContent,
      event.properties.utmTerm,
    ];
    if (campaign.some(Boolean)) {
      const campaignKey = hashKey(campaign.join('|'));
      const campaignIdentity = {
        campaignKey,
        utmSource: event.properties.utmSource || null,
        utmMedium: event.properties.utmMedium || null,
        utmCampaign: event.properties.utmCampaign || null,
        utmContent: event.properties.utmContent || null,
        utmTerm: event.properties.utmTerm || null,
      };
      addOperation(
        operations,
        `analytics_campaigns/${campaignKey}`,
        campaignIdentity,
        { views: 1 },
      );
      addOperation(
        operations,
        `analytics_daily_campaigns/${date}__${campaignKey}`,
        { date, ...campaignIdentity },
        { views: 1 },
      );
      addOperation(
        operations,
        `analytics_daily_page_campaigns/${date}__${pageKey}__${campaignKey}`,
        { date, ...pageIdentity, ...campaignIdentity },
        { views: 1 },
      );
    }
  }

  if (
    (event.name === 'search' || event.name === 'search_result_click') &&
    event.properties.searchTerm
  ) {
    const term = event.properties.searchTerm;
    const termKey = hashKey(term);
    addOperation(
      operations,
      `analytics_search_terms/${termKey}`,
      { termKey, term, expiresAt },
      event.name === 'search' ? { searches: 1 } : { resultClicks: 1 },
    );
  }
}

export async function saveAnalyticsPayload(firestore, payload) {
  const sessionReference = firestore.collection('analytics_sessions').doc(payload.sessionId);
  const eventReferences = payload.events.map((event) =>
    sessionReference.collection('analytics_events').doc(event.id),
  );
  const now = Date.now();
  const receivedAt = Timestamp.fromMillis(now);
  const expiresAt = Timestamp.fromMillis(now + RAW_RETENTION_MS);
  const date = new Date(now).toISOString().slice(0, 10);

  return firestore.runTransaction(async (transaction) => {
    const snapshots = await transaction.getAll(sessionReference, ...eventReferences);
    const sessionSnapshot = snapshots[0];
    const newEvents = payload.events.filter((_, index) => !snapshots[index + 1].exists);
    if (newEvents.length === 0) return 0;

    for (const event of newEvents) {
      const eventReference = sessionReference.collection('analytics_events').doc(event.id);
      transaction.create(eventReference, {
        eventName: event.name,
        visitorId: payload.visitorId,
        sessionId: payload.sessionId,
        sequence: event.sequence,
        path: event.path,
        pageTitle: event.pageTitle,
        pageType: event.pageType,
        postSlug: event.postSlug || null,
        properties: event.properties,
        context: payload.context,
        clientTimestamp: Timestamp.fromDate(event.clientTimestamp),
        receivedAt,
        expiresAt,
      });
    }

    const sessionData = sessionSnapshot.exists ? sessionSnapshot.data() : {};
    const engagementMs = newEvents
      .filter((event) => event.name === 'engagement')
      .reduce((total, event) => total + event.properties.engagedMs, 0);
    const pageViews = newEvents.filter((event) => event.name === 'page_view').length;
    const maxScrollDepth = Math.max(
      Number(sessionData.maxScrollDepth || 0),
      ...newEvents
        .filter((event) => event.name === 'scroll_depth')
        .map((event) => event.properties.depth),
      0,
    );
    const firstEvent = newEvents[0];
    const lastEvent = newEvents.at(-1);
    const sessionUpdate = {
      visitorId: payload.visitorId,
      sessionId: payload.sessionId,
      firstPath: sessionSnapshot.exists ? sessionData.firstPath : firstEvent.path,
      lastPath: lastEvent.path,
      lastPageTitle: lastEvent.pageTitle,
      context: payload.context,
      eventCount: FieldValue.increment(newEvents.length),
      pageViews: FieldValue.increment(pageViews),
      engagedMs: FieldValue.increment(engagementMs),
      maxScrollDepth,
      lastSeenAt: receivedAt,
      expiresAt,
    };
    if (!sessionSnapshot.exists) sessionUpdate.startedAt = receivedAt;
    transaction.set(sessionReference, sessionUpdate, { merge: true });

    const operations = new Map();
    for (const event of newEvents) {
      addEventAggregates(operations, event, date, expiresAt, payload.context);
    }

    for (const [documentPath, operation] of operations) {
      const data = {
        ...operation.identity,
        updatedAt: receivedAt,
      };
      for (const [field, value] of Object.entries(operation.deltas)) {
        data[field] = FieldValue.increment(value);
      }
      transaction.set(firestore.doc(documentPath), data, { merge: true });
    }

    return newEvents.length;
  });
}
