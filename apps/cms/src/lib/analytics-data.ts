import { FieldPath, Firestore } from '@google-cloud/firestore';

type AnalyticsDocument = Record<string, unknown>;

const firestore = new Firestore({
  projectId:
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.GCLOUD_PROJECT ||
    'gclarkus-blog',
});

function numeric(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function sumDocuments(documents: AnalyticsDocument[]) {
  const totals: Record<string, number> = {};
  for (const document of documents) {
    for (const [key, value] of Object.entries(document)) {
      if (typeof value === 'number') totals[key] = numeric(totals[key]) + value;
    }
  }
  return totals;
}

function groupDocuments(documents: AnalyticsDocument[], keyField: string) {
  const groups = new Map<string, AnalyticsDocument>();
  for (const document of documents) {
    const key = String(document[keyField] || '');
    if (!key) continue;
    const group = groups.get(key) || {};
    for (const [field, value] of Object.entries(document)) {
      if (typeof value === 'number') {
        group[field] = numeric(group[field]) + value;
      } else if (
        group[field] === undefined ||
        group[field] === null ||
        group[field] === ''
      ) {
        group[field] = value;
      }
    }
    groups.set(key, group);
  }
  return [...groups.values()];
}

function ratio(numerator: unknown, denominator: unknown) {
  const divisor = numeric(denominator);
  return divisor ? numeric(numerator) / divisor : 0;
}

function average(total: unknown, count: unknown) {
  return ratio(total, count);
}

function dateString(date: Date) {
  return date.toISOString().slice(0, 10);
}

function shiftDate(date: Date, days: number) {
  const shifted = new Date(date);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted;
}

function dateSequence(start: string, days: number) {
  const values: string[] = [];
  const cursor = new Date(`${start}T00:00:00.000Z`);
  for (let index = 0; index < days; index += 1) {
    values.push(dateString(shiftDate(cursor, index)));
  }
  return values;
}

async function readDateRange(collectionName: string, start: string, end: string) {
  const snapshot = await firestore
    .collection(collectionName)
    .where(FieldPath.documentId(), '>=', start)
    .where(FieldPath.documentId(), '<=', `${end}\uf8ff`)
    .get();
  return snapshot.docs.map((document) => document.data() as AnalyticsDocument);
}

function comparison(current: number, previous: number) {
  if (!previous) return current ? null : 0;
  return (current - previous) / previous;
}

function summarize(totals: Record<string, number>) {
  const pageViews = numeric(totals.pageViews);
  const summaries = numeric(totals.summarizedViews);
  const timeDenominator = summaries || pageViews;
  const activeTimeTotal = summaries
    ? numeric(totals.activeMsTotal)
    : numeric(totals.engagedMs);

  return {
    views: pageViews,
    uniquePageSessions: numeric(totals.uniquePageSessions),
    sessions: numeric(totals.sessions),
    newVisitors: numeric(totals.newVisitors),
    viewsPerSession: average(pageViews, totals.sessions || totals.uniquePageSessions),
    avgActiveMs: average(activeTimeTotal, timeDenominator),
    avgElapsedMs: average(totals.elapsedMsTotal, summaries),
    totalActiveMs: activeTimeTotal,
    summaryCoverage: ratio(summaries, pageViews),
    engagedViewRate: ratio(totals.engagedViews, summaries),
    quickExitRate: ratio(totals.quickExits, summaries),
    avgScrollDepth: average(totals.maxScrollDepthTotal, summaries),
    scroll25Rate: ratio(totals.scroll25Reads, pageViews),
    halfReadRate: ratio(totals.halfReads, pageViews),
    scroll75Rate: ratio(totals.scroll75Reads, pageViews),
    completedReadRate: ratio(totals.completedReads, pageViews),
    fullReadRate: ratio(totals.fullReads, pageViews),
    clickThroughRate: ratio(totals.linkClicks, pageViews),
    outboundClickRate: ratio(totals.outboundClicks, pageViews),
    internalClickRate: ratio(totals.internalClicks, pageViews),
    copyRate: ratio(totals.copies, pageViews),
    videoImpressionRate: ratio(totals.videoImpressions, pageViews),
    attributedSubscribeStarts: numeric(totals.attributedProfileCompletions),
    attributedSubscribeHandoffs: numeric(totals.attributedHandoffs),
    subscriberConversionRate: ratio(totals.attributedHandoffs, pageViews),
    avgLcpMs: average(totals.lcpTotal, totals.webVitalSamples),
    avgInpMs: average(totals.inpTotal, totals.webVitalSamples),
    avgCls: average(totals.clsTotal, totals.webVitalSamples),
    avgTtfbMs: average(totals.ttfbTotal, totals.webVitalSamples),
    webVitalSamples: numeric(totals.webVitalSamples),
    summarizedViews: summaries,
  };
}

function pageRow(document: AnalyticsDocument) {
  const totals = Object.fromEntries(
    Object.entries(document).filter(([, value]) => typeof value === 'number'),
  ) as Record<string, number>;
  return {
    pageKey: String(document.pageKey || ''),
    path: String(document.path || ''),
    title: String(document.pageTitle || document.path || 'Untitled'),
    pageType: String(document.pageType || 'page'),
    postSlug: document.postSlug ? String(document.postSlug) : null,
    ...summarize(totals),
  };
}

export async function getAnalyticsReport(options: {
  days?: number;
  postSlug?: string;
}) {
  const days = Math.min(365, Math.max(1, Math.round(options.days || 30)));
  const postSlug = options.postSlug?.trim().slice(0, 160) || '';
  const endDate = new Date();
  const startDate = shiftDate(endDate, -days + 1);
  const previousEndDate = shiftDate(startDate, -1);
  const previousStartDate = shiftDate(previousEndDate, -days + 1);
  const start = dateString(startDate);
  const end = dateString(endDate);
  const previousStart = dateString(previousStartDate);
  const previousEnd = dateString(previousEndDate);

  const referrerCollection = postSlug
    ? 'analytics_daily_page_referrers'
    : 'analytics_daily_referrers';
  const campaignCollection = postSlug
    ? 'analytics_daily_page_campaigns'
    : 'analytics_daily_campaigns';
  const deviceCollection = postSlug
    ? 'analytics_daily_page_devices'
    : 'analytics_daily_devices';

  const [
    daily,
    dailyPages,
    referrers,
    campaigns,
    devices,
    dailyFunnel,
    searchSnapshot,
  ] = await Promise.all([
    readDateRange('analytics_daily', previousStart, end),
    readDateRange('analytics_daily_pages', previousStart, end),
    readDateRange(referrerCollection, start, end),
    readDateRange(campaignCollection, start, end),
    readDateRange(deviceCollection, start, end),
    readDateRange('analytics_daily_funnel', start, end),
    postSlug
      ? Promise.resolve(null)
      : firestore
          .collection('analytics_search_terms')
          .orderBy('searches', 'desc')
          .limit(10)
          .get(),
  ]);

  const currentDaily = daily.filter((document) => String(document.date || '') >= start);
  const previousDaily = daily.filter((document) => {
    const date = String(document.date || '');
    return date >= previousStart && date <= previousEnd;
  });
  const matchingPages = dailyPages.filter(
    (document) => !postSlug || document.postSlug === postSlug,
  );
  const currentPages = matchingPages.filter(
    (document) => String(document.date || '') >= start,
  );
  const previousPages = matchingPages.filter((document) => {
    const date = String(document.date || '');
    return date >= previousStart && date <= previousEnd;
  });

  const currentTotals = sumDocuments(postSlug ? currentPages : currentDaily);
  const previousTotals = sumDocuments(postSlug ? previousPages : previousDaily);
  const metrics = summarize(currentTotals);
  const previousMetrics = summarize(previousTotals);

  const pages = groupDocuments(
    dailyPages.filter((document) => String(document.date || '') >= start),
    'pageKey',
  )
    .map(pageRow)
    .filter((page) => page.views > 0)
    .sort((left, right) => right.views - left.views);

  const trendDocuments = postSlug ? currentPages : currentDaily;
  const trend = dateSequence(start, days).map((date) => {
    const totals = sumDocuments(
      trendDocuments.filter((document) => document.date === date),
    );
    const summary = summarize(totals);
    return {
      date,
      views: summary.views,
      uniquePageSessions: summary.uniquePageSessions,
      avgActiveMs: summary.avgActiveMs,
      engagedViewRate: summary.engagedViewRate,
      completedReadRate: summary.completedReadRate,
    };
  });

  const matchingReferrers = referrers.filter(
    (document) => !postSlug || document.postSlug === postSlug,
  );
  const matchingCampaigns = campaigns.filter(
    (document) => !postSlug || document.postSlug === postSlug,
  );
  const matchingDevices = devices.filter(
    (document) => !postSlug || document.postSlug === postSlug,
  );

  const selectedPage =
    (postSlug
      ? pages.find((page) => page.postSlug === postSlug) ||
        pageRow(groupDocuments(currentPages, 'pageKey')[0] || { postSlug })
      : null);

  return {
    generatedAt: new Date().toISOString(),
    period: { days, start, end, previousStart, previousEnd },
    scope: postSlug
      ? { kind: 'post' as const, postSlug }
      : { kind: 'site' as const },
    metrics: {
      ...metrics,
      changes: {
        views: comparison(metrics.views, previousMetrics.views),
        uniquePageSessions: comparison(
          metrics.uniquePageSessions,
          previousMetrics.uniquePageSessions,
        ),
        avgActiveMs: comparison(metrics.avgActiveMs, previousMetrics.avgActiveMs),
        completedReadRate: comparison(
          metrics.completedReadRate,
          previousMetrics.completedReadRate,
        ),
      },
    },
    previousMetrics,
    trend,
    pages,
    selectedPage,
    referrers: groupDocuments(matchingReferrers, 'referrerKey')
      .map((document) => ({
        host: String(document.referrerHost || '(direct)'),
        path: document.referrerPath ? String(document.referrerPath) : '',
        views: numeric(document.views),
      }))
      .sort((left, right) => right.views - left.views)
      .slice(0, 12),
    campaigns: groupDocuments(matchingCampaigns, 'campaignKey')
      .map((document) => ({
        campaign: String(document.utmCampaign || '(unnamed)'),
        source: String(document.utmSource || '—'),
        medium: String(document.utmMedium || '—'),
        views: numeric(document.views),
      }))
      .sort((left, right) => right.views - left.views)
      .slice(0, 12),
    devices: groupDocuments(matchingDevices, 'deviceType')
      .map((document) => ({
        deviceType: String(document.deviceType || 'unknown'),
        ...summarize(
          Object.fromEntries(
            Object.entries(document).filter(([, value]) => typeof value === 'number'),
          ) as Record<string, number>,
        ),
      }))
      .sort((left, right) => right.views - left.views),
    funnel: sumDocuments(dailyFunnel),
    searchTerms:
      searchSnapshot?.docs.map((document) => {
        const data = document.data();
        return {
          term: String(data.term || ''),
          searches: numeric(data.searches),
          resultClicks: numeric(data.resultClicks),
        };
      }) || [],
    definitions: {
      views: 'Consented page_view events.',
      uniquePageSessions:
        'Sessions in which this path was viewed at least once. Repeat reloads in the same session do not increase it.',
      avgActiveMs:
        'Foreground-visible time divided by completed page summaries. Heartbeat time is used as a fallback while coverage ramps up.',
      avgElapsedMs:
        'Wall-clock time from analytics start to pagehide, including time the tab may have been backgrounded.',
      engagedViewRate:
        'Summarized views with at least 10 seconds foreground time, 50% scroll depth, or one content interaction.',
      quickExitRate:
        'Summarized views with under 10 seconds foreground time, under 25% scroll depth, and no interaction.',
      completedReadRate: 'Views reaching at least 90% scroll depth.',
      summaryCoverage:
        'Page summaries received divided by page views. Some browsers do not reliably deliver pagehide beacons.',
    },
  };
}
