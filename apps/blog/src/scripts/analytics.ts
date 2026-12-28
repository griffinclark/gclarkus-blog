type AnalyticsProperties = Record<string, unknown>;

type ConsentRecord = {
  state: 'accepted' | 'declined';
  expiresAt: number;
};

type VisitorRecord = {
  id: string;
  expiresAt: number;
};

type SessionRecord = {
  id: string;
  lastActivityAt: number;
  pages: string[];
  engaged: boolean;
  lastContentPath?: string;
};

type AnalyticsEvent = {
  id: string;
  name: string;
  clientTimestamp: string;
  sequence: number;
  path: string;
  pageTitle: string;
  pageType: string;
  postSlug: string;
  properties: AnalyticsProperties;
};

const CONSENT_KEY = 'gc-analytics-consent';
const VISITOR_KEY = 'gc-analytics-visitor';
const SESSION_KEY = 'gc-analytics-session';
const CONSENT_TTL_MS = 180 * 24 * 60 * 60 * 1000;
const VISITOR_TTL_MS = 395 * 24 * 60 * 60 * 1000;
const SESSION_TIMEOUT_MS = 30 * 60 * 1000;
const FLUSH_INTERVAL_MS = 5_000;
const ENGAGEMENT_INTERVAL_MS = 30_000;
const MAX_QUEUE_SIZE = 100;

const banner = document.querySelector<HTMLElement>('[data-analytics-consent]');
const acceptButton = banner?.querySelector<HTMLButtonElement>('[data-analytics-accept]');
const declineButton = banner?.querySelector<HTMLButtonElement>('[data-analytics-decline]');

let started = false;
let instrumented = false;
let queue: AnalyticsEvent[] = [];
let flushTimer: number | undefined;
let sequence = 0;
let visitorId = '';
let session: SessionRecord | null = null;
let lastEngagementAt = Date.now();
let vitalsSent = false;
let lcp = 0;
let cls = 0;
let inp = 0;

// Pages change without a reload, so these start over in startPage().
let page = getPageContext();
let referrer = document.referrer;
let pageStartedAt = Date.now();
let pageActiveMs = 0;
let pageMaxScrollDepth = 0;
let pageInteractionCount = 0;
let pageSummarySent = false;
let activeSearchTerm = '';
let lastTrackedSearch = '';
let searchTimer: number | undefined;
let videoObserver: IntersectionObserver | undefined;
const scrollMilestones = new Set<number>();

function readStored<T>(key: string): T | null {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) as T : null;
  } catch {
    return null;
  }
}

function writeStored(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Analytics should never interfere with reading the site.
  }
}

function removeStored(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore unavailable storage.
  }
}

function hasPrivacySignal() {
  const privacyNavigator = navigator as Navigator & { globalPrivacyControl?: boolean };
  const privacyWindow = window as Window & { doNotTrack?: string };
  return (
    privacyNavigator.globalPrivacyControl === true ||
    navigator.doNotTrack === '1' ||
    privacyWindow.doNotTrack === '1'
  );
}

function readConsent() {
  const consent = readStored<ConsentRecord>(CONSENT_KEY);
  if (!consent || consent.expiresAt <= Date.now()) {
    removeStored(CONSENT_KEY);
    return null;
  }
  return consent.state;
}

function setConsent(state: ConsentRecord['state']) {
  writeStored(CONSENT_KEY, {
    state,
    expiresAt: Date.now() + CONSENT_TTL_MS,
  } satisfies ConsentRecord);
}

function showBanner() {
  if (!banner) return;
  banner.hidden = false;
  banner.setAttribute('aria-live', 'polite');
}

function hideBanner() {
  if (!banner) return;
  banner.hidden = true;
  banner.removeAttribute('aria-live');
}

function inferPageType(path: string) {
  if (path === '/') return 'home';
  if (path === '/posts/' || path === '/posts') return 'archive';
  if (path.startsWith('/posts/')) return 'post';
  if (path.startsWith('/tags/')) return 'tag';
  if (path.startsWith('/search')) return 'search';
  if (path.startsWith('/subscribe')) return 'subscribe';
  if (path.startsWith('/about')) return 'about';
  if (path.startsWith('/privacy')) return 'privacy';
  return document.title.startsWith('404') ? 'not-found' : 'page';
}

function getPageContext() {
  const path = window.location.pathname;
  return {
    path,
    pageTitle: document.title.replace(/\s+—\s+.*$/, '').slice(0, 160),
    pageType: document.body.dataset.pageType || inferPageType(path),
    postSlug: document.body.dataset.postSlug || '',
  };
}

function createIdentity() {
  const now = Date.now();
  const existingVisitor = readStored<VisitorRecord>(VISITOR_KEY);
  const isNewVisitor = !existingVisitor || existingVisitor.expiresAt <= now;
  const visitor: VisitorRecord = isNewVisitor
    ? { id: crypto.randomUUID(), expiresAt: now + VISITOR_TTL_MS }
    : { ...existingVisitor, expiresAt: now + VISITOR_TTL_MS };
  writeStored(VISITOR_KEY, visitor);
  visitorId = visitor.id;

  const existingSession = readStored<SessionRecord>(SESSION_KEY);
  const isNewSession =
    !existingSession ||
    !existingSession.id ||
    now - existingSession.lastActivityAt > SESSION_TIMEOUT_MS;
  session = isNewSession
    ? {
        id: crypto.randomUUID(),
        lastActivityAt: now,
        pages: [],
        engaged: false,
      }
    : existingSession;
  session.lastActivityAt = now;
  writeStored(SESSION_KEY, session);

  return { isNewVisitor, isNewSession };
}

function getDeviceContext() {
  const connection = (navigator as Navigator & {
    connection?: { effectiveType?: string };
  }).connection;
  const width = window.innerWidth;

  return {
    deviceType: width < 640 ? 'mobile' : width < 1024 ? 'tablet' : 'desktop',
    viewportBucket:
      width < 480 ? '<480' : width < 768 ? '480-767' : width < 1280 ? '768-1279' : '1280+',
    language: navigator.language.slice(0, 16),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone.slice(0, 64),
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    connectionType: connection?.effectiveType?.slice(0, 16) || 'unknown',
  };
}

function scheduleFlush() {
  window.clearTimeout(flushTimer);
  flushTimer = window.setTimeout(() => void flush(), FLUSH_INTERVAL_MS);
}

function track(name: string, properties: AnalyticsProperties = {}, immediate = false) {
  if (!started || !session) return;
  const attributedProperties =
    name.startsWith('subscribe_') && session.lastContentPath
      ? { ...properties, sourcePath: session.lastContentPath }
      : properties;
  session.lastActivityAt = Date.now();
  writeStored(SESSION_KEY, session);

  queue.push({
    id: crypto.randomUUID(),
    name,
    clientTimestamp: new Date().toISOString(),
    sequence: ++sequence,
    ...page,
    properties: attributedProperties,
  });
  if (queue.length > MAX_QUEUE_SIZE) queue = queue.slice(-MAX_QUEUE_SIZE);

  if (immediate || queue.length >= 10) {
    void flush();
  } else {
    scheduleFlush();
  }
}

async function flush(useBeacon = false) {
  if (!started || !session || queue.length === 0) return;
  window.clearTimeout(flushTimer);
  const events = queue.splice(0, 20);
  const payload = JSON.stringify({
    visitorId,
    sessionId: session.id,
    context: getDeviceContext(),
    events,
  });

  if (useBeacon && navigator.sendBeacon) {
    const sent = navigator.sendBeacon(
      '/api/analytics',
      new Blob([payload], { type: 'application/json' }),
    );
    if (!sent) queue.unshift(...events);
    return;
  }

  try {
    const response = await fetch('/api/analytics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
      keepalive: true,
    });
    if (!response.ok) throw new Error('Analytics request failed.');
  } catch {
    queue.unshift(...events);
    if (queue.length > MAX_QUEUE_SIZE) queue = queue.slice(0, MAX_QUEUE_SIZE);
  }

  if (queue.length > 0) scheduleFlush();
}

function pageViewProperties(newPageSession: boolean) {
  const source = referrer ? new URL(referrer) : null;
  const isSameOrigin = source?.origin === window.location.origin;
  const params = new URLSearchParams(window.location.search);
  return {
    newPageSession,
    referrerHost: source?.hostname || '(direct)',
    referrerPath: isSameOrigin ? source?.pathname || '' : '',
    utmSource: params.get('utm_source') || '',
    utmMedium: params.get('utm_medium') || '',
    utmCampaign: params.get('utm_campaign') || '',
    utmContent: params.get('utm_content') || '',
    utmTerm: params.get('utm_term') || '',
  };
}

/** Records the time since the last check, unless it is too short to matter. */
function trackEngagement() {
  const engagedMs = Math.min(Date.now() - lastEngagementAt, ENGAGEMENT_INTERVAL_MS);
  if (engagedMs < 1_000 || !session) return;
  lastEngagementAt = Date.now();
  pageActiveMs += engagedMs;
  const firstEngagementInSession = !session.engaged;
  session.engaged = true;
  writeStored(SESSION_KEY, session);
  track('engagement', { engagedMs, firstEngagementInSession });
}

function startEngagementTracking() {
  window.setInterval(() => {
    if (document.visibilityState === 'visible') trackEngagement();
  }, ENGAGEMENT_INTERVAL_MS);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      trackEngagement();
      lastEngagementAt = Date.now();
      sendVitals();
      void flush(true);
    } else {
      lastEngagementAt = Date.now();
    }
  });
}

function trackScroll() {
  const root = document.documentElement;
  const available = root.scrollHeight - window.innerHeight;
  const depth = available <= 0 ? 100 : Math.round((window.scrollY / available) * 100);
  pageMaxScrollDepth = Math.max(pageMaxScrollDepth, Math.min(depth, 100));
  for (const milestone of [25, 50, 75, 90, 100]) {
    if (depth >= milestone && !scrollMilestones.has(milestone)) {
      scrollMilestones.add(milestone);
      track('scroll_depth', { depth: milestone });
    }
  }
}

function linkRegion(link: HTMLAnchorElement) {
  if (link.closest('.site-header')) return 'header';
  if (link.closest('.site-footer')) return 'footer';
  if (link.closest('.post')) return 'post';
  if (link.closest('nav')) return 'navigation';
  return 'content';
}

/** Post rows are one large link, so report their title without the date and description. */
function linkText(link: HTMLAnchorElement) {
  const label = link.querySelector('.post-row__title') ?? link;
  return label.textContent?.trim().replace(/\s+/g, ' ').slice(0, 120) || '';
}

function startClickTracking() {
  document.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const link = target.closest<HTMLAnchorElement>('a[href]');
    if (!link) return;

    let destination: URL;
    try {
      destination = new URL(link.href, window.location.href);
    } catch {
      return;
    }
    pageInteractionCount += 1;

    const isSearchResult = Boolean(link.closest('[data-search-results]'));
    if (isSearchResult) {
      track('search_result_click', {
        searchTerm: activeSearchTerm,
        resultPath: destination.pathname,
        resultTitle: linkText(link),
      }, true);
      return;
    }

    const sameOrigin = destination.origin === window.location.origin;
    const linkKind = destination.protocol === 'mailto:'
      ? 'email'
      : link.hasAttribute('download')
        ? 'download'
        : sameOrigin
          ? 'internal'
          : 'outbound';
    track('link_click', {
      linkKind,
      destinationHost: sameOrigin ? '' : destination.hostname,
      destinationPath: sameOrigin ? destination.pathname : '',
      linkText: linkText(link),
      region: linkRegion(link),
    }, !sameOrigin);
  });
}

function startCopyTracking() {
  document.addEventListener('copy', () => {
    const selectionLength = window.getSelection()?.toString().length || 0;
    if (selectionLength > 0) pageInteractionCount += 1;
    const active = document.activeElement;
    const contentKind = active?.closest('pre, code') ? 'code' : 'text';
    track('copy', {
      selectionLength: Math.min(selectionLength, 10_000),
      contentKind,
    });
  });
}

function startVideoTracking() {
  videoObserver?.disconnect();
  const videos = document.querySelectorAll<HTMLElement>('[data-analytics-video]');
  if (videos.length === 0 || !('IntersectionObserver' in window)) return;

  const observer = (videoObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting || entry.intersectionRatio < 0.5) continue;
      const element = entry.target as HTMLElement;
      pageInteractionCount += 1;
      track('video_impression', {
        provider: element.dataset.videoProvider || 'unknown',
        videoTitle: element.dataset.videoTitle || '',
      });
      observer.unobserve(element);
    }
  }, { threshold: 0.5 }));

  videos.forEach((video) => observer.observe(video));
}

function startSearchTracking() {
  document.addEventListener('input', (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !input.matches('[data-search-input]')) return;
    activeSearchTerm = input.value.trim().slice(0, 100);
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      if (
        activeSearchTerm.length >= 2 &&
        activeSearchTerm !== lastTrackedSearch
      ) {
        lastTrackedSearch = activeSearchTerm;
        track('search', { searchTerm: activeSearchTerm });
      }
    }, 700);
  });
}

function startWebVitalsTracking() {
  const navigation = performance.getEntriesByType('navigation')[0] as
    | PerformanceNavigationTiming
    | undefined;

  try {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        lcp = Math.max(lcp, entry.startTime);
      }
    });
    observer.observe({ type: 'largest-contentful-paint', buffered: true });
  } catch {
    // Browser does not expose LCP.
  }

  try {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const shift = entry as PerformanceEntry & {
          hadRecentInput?: boolean;
          value?: number;
        };
        if (!shift.hadRecentInput) cls += shift.value || 0;
      }
    });
    observer.observe({ type: 'layout-shift', buffered: true });
  } catch {
    // Browser does not expose layout shifts.
  }

  try {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        inp = Math.max(inp, entry.duration);
      }
    });
    observer.observe({ type: 'event', buffered: true, durationThreshold: 40 } as PerformanceObserverInit);
  } catch {
    // Browser does not expose event timing.
  }

  window.setTimeout(() => sendVitals(navigation), 10_000);
}

function sendVitals(
  navigation = performance.getEntriesByType('navigation')[0] as
    | PerformanceNavigationTiming
    | undefined,
) {
  if (vitalsSent) return;
  vitalsSent = true;
  track('web_vitals', {
    lcp: Math.round(lcp),
    cls: Number(cls.toFixed(4)),
    inp: Math.round(inp),
    ttfb: navigation ? Math.round(navigation.responseStart) : 0,
    domContentLoaded: navigation ? Math.round(navigation.domContentLoadedEventEnd) : 0,
    load: navigation ? Math.round(navigation.loadEventEnd) : 0,
  });
}

function sendPageSummary() {
  if (pageSummarySent || !started || !session) return;
  pageSummarySent = true;
  track('page_summary', {
    activeMs: Math.min(pageActiveMs, 24 * 60 * 60 * 1000),
    elapsedMs: Math.min(Date.now() - pageStartedAt, 24 * 60 * 60 * 1000),
    maxScrollDepth: pageMaxScrollDepth,
    interactionCount: pageInteractionCount,
  });
}

/** Closes the books on a page as the visitor leaves it. */
function finishPage() {
  window.clearTimeout(searchTimer);
  trackEngagement();
  sendPageSummary();
  sendVitals();
}

function startPage() {
  page = getPageContext();
  pageStartedAt = lastEngagementAt = Date.now();
  pageActiveMs = 0;
  pageMaxScrollDepth = 0;
  pageInteractionCount = 0;
  pageSummarySent = false;
  activeSearchTerm = '';
  lastTrackedSearch = '';
  scrollMilestones.clear();

  const { isNewSession, isNewVisitor } = createIdentity();
  if (session && page.pageType === 'post') {
    session.lastContentPath = page.path;
  }
  const pageSeen = session?.pages.includes(page.path) ?? false;
  if (session && !pageSeen) {
    session.pages = [...session.pages, page.path].slice(-50);
    writeStored(SESSION_KEY, session);
  }

  if (isNewSession) {
    track('session_start', { newVisitor: isNewVisitor });
  }
  track('page_view', pageViewProperties(!pageSeen), true);
  trackScroll();
  startVideoTracking();
}

function startAnalytics() {
  if (started || hasPrivacySignal()) return;
  started = true;
  startPage();

  if (!instrumented) {
    instrumented = true;
    startEngagementTracking();
    document.addEventListener('scroll', trackScroll, { passive: true });
    startClickTracking();
    startCopyTracking();
    startSearchTracking();
    startWebVitalsTracking();

    document.addEventListener('gc:analytics', (event) => {
      const customEvent = event as CustomEvent<{
        name?: string;
        properties?: AnalyticsProperties;
        immediate?: boolean;
      }>;
      if (!customEvent.detail?.name) return;
      if (customEvent.detail.name.startsWith('subscribe_')) {
        pageInteractionCount += 1;
      }
      track(
        customEvent.detail.name,
        customEvent.detail.properties || {},
        customEvent.detail.immediate || false,
      );
    });

    window.addEventListener('pagehide', () => {
      finishPage();
      void flush(true);
    });
  }
}

document.addEventListener('astro:before-swap', (event) => {
  finishPage(); // also stops loading times from being credited to a later page
  void flush();
  referrer = event.from.href;
});

document.addEventListener('astro:after-swap', () => {
  if (started) startPage();
});

acceptButton?.addEventListener('click', () => {
  if (hasPrivacySignal()) {
    setConsent('declined');
    hideBanner();
    return;
  }
  const previousState = readConsent() || 'unset';
  setConsent('accepted');
  hideBanner();
  startAnalytics();
  track('consent_granted', { previousState }, true);
});

declineButton?.addEventListener('click', () => {
  setConsent('declined');
  removeStored(VISITOR_KEY);
  removeStored(SESSION_KEY);
  queue = [];
  visitorId = '';
  session = null;
  started = false;
  hideBanner();
});

document.addEventListener('click', (event) => {
  if (event.target instanceof Element && event.target.closest('[data-analytics-settings]')) {
    showBanner();
  }
});

if (hasPrivacySignal()) {
  setConsent('declined');
  removeStored(VISITOR_KEY);
  removeStored(SESSION_KEY);
} else if (readConsent() === 'accepted') {
  startAnalytics();
} else if (readConsent() === null) {
  showBanner();
}

export {};
