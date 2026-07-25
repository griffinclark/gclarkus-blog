import { FieldPath, Firestore } from '@google-cloud/firestore';

const args = new Map(
  process.argv.slice(2).map((argument) => {
    const [key, value = 'true'] = argument.replace(/^--/, '').split('=');
    return [key, value];
  }),
);
const days = Math.min(400, Math.max(1, Number(args.get('days') || 30)));
const outputJson = args.has('json');
const firestore = new Firestore({
  projectId:
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.GCLOUD_PROJECT ||
    'gclarkus-blog',
});
const endDate = new Date();
const startDate = new Date(endDate);
startDate.setUTCDate(startDate.getUTCDate() - days + 1);
const start = startDate.toISOString().slice(0, 10);
const end = endDate.toISOString().slice(0, 10);

function number(value) {
  return typeof value === 'number' ? value : 0;
}

function sumDocuments(documents) {
  const totals = {};
  for (const document of documents) {
    for (const [key, value] of Object.entries(document)) {
      if (typeof value === 'number') totals[key] = number(totals[key]) + value;
    }
  }
  return totals;
}

function groupDocuments(documents, keyField) {
  const groups = new Map();
  for (const document of documents) {
    const key = document[keyField];
    if (!key) continue;
    const group = groups.get(key) || {};
    for (const [field, value] of Object.entries(document)) {
      if (typeof value === 'number') {
        group[field] = number(group[field]) + value;
      } else if (group[field] === undefined) {
        group[field] = value;
      }
    }
    groups.set(key, group);
  }
  return [...groups.values()];
}

async function readDateRange(collectionName) {
  const snapshot = await firestore
    .collection(collectionName)
    .where(FieldPath.documentId(), '>=', `${start}`)
    .where(FieldPath.documentId(), '<=', `${end}\uf8ff`)
    .get();
  return snapshot.docs.map((document) => document.data());
}

function percent(numerator, denominator) {
  return number(denominator)
    ? `${((number(numerator) / number(denominator)) * 100).toFixed(1)}%`
    : '—';
}

function duration(milliseconds) {
  if (!milliseconds) return '0m';
  const totalMinutes = Math.round(milliseconds / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours ? `${hours}h ${minutes}m` : `${minutes}m`;
}

function average(total, count) {
  return number(count) ? number(total) / number(count) : 0;
}

function averageActiveTime(row) {
  return number(row.summarizedViews)
    ? average(row.activeMsTotal, row.summarizedViews)
    : average(row.engagedMs, row.pageViews);
}

function formatNumber(value) {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(value || 0);
}

function printTable(columns, rows) {
  if (rows.length === 0) {
    console.log('  No data yet.');
    return;
  }

  const widths = columns.map((column, index) =>
    Math.min(
      column.width || 34,
      Math.max(
        column.label.length,
        ...rows.map((row) => String(column.value(row, index)).length),
      ),
    ),
  );
  const line = (values) =>
    values
      .map((value, index) => String(value).slice(0, widths[index]).padEnd(widths[index]))
      .join('  ');

  console.log(line(columns.map((column) => column.label)));
  console.log(line(widths.map((width) => '─'.repeat(width))));
  rows.forEach((row) => console.log(line(columns.map((column, index) => column.value(row, index)))));
}

const [daily, dailyPages, dailyReferrers, dailyCampaigns, dailyFunnel, searchSnapshot] =
  await Promise.all([
    readDateRange('analytics_daily'),
    readDateRange('analytics_daily_pages'),
    readDateRange('analytics_daily_referrers'),
    readDateRange('analytics_daily_campaigns'),
    readDateRange('analytics_daily_funnel'),
    firestore.collection('analytics_search_terms').orderBy('searches', 'desc').limit(12).get(),
  ]);

const totals = sumDocuments(daily);
const funnel = sumDocuments(dailyFunnel);
const pages = groupDocuments(dailyPages, 'pageKey')
  .sort((a, b) => number(b.pageViews) - number(a.pageViews))
  .slice(0, 15);
const referrers = groupDocuments(dailyReferrers, 'referrerKey')
  .sort((a, b) => number(b.views) - number(a.views))
  .slice(0, 12);
const campaigns = groupDocuments(dailyCampaigns, 'campaignKey')
  .sort((a, b) => number(b.views) - number(a.views))
  .slice(0, 12);
const searchTerms = searchSnapshot.docs.map((document) => document.data());
const report = {
  period: { days, start, end },
  totals,
  funnel,
  pages,
  referrers,
  campaigns,
  searchTerms,
};

if (outputJson) {
  console.log(JSON.stringify(report, null, 2));
  process.exit(0);
}

console.log(`\nGCLARK.US ANALYTICS  ·  ${start} → ${end}  ·  ${days} days\n`);
console.log(
  [
    `Sessions ${formatNumber(totals.sessions)}`,
    `Page views ${formatNumber(totals.pageViews)}`,
    `Engaged sessions ${formatNumber(totals.engagedSessions)} (${percent(totals.engagedSessions, totals.sessions)})`,
    `Completed reads ${formatNumber(totals.completedReads)} (${percent(totals.completedReads, totals.pageViews)})`,
    `Subscribe handoffs ${formatNumber(totals.subscribeHandoffs)} (${percent(totals.subscribeHandoffs, totals.sessions)})`,
    `Average active time ${duration(averageActiveTime(totals))}`,
    `Active reading ${duration(totals.engagedMs)}`,
  ].join('\n'),
);

console.log('\nTOP CONTENT');
printTable(
  [
    { label: 'Page', width: 42, value: (row) => row.path },
    { label: 'Views', value: (row) => formatNumber(row.pageViews) },
    { label: 'Sessions', value: (row) => formatNumber(row.uniquePageSessions) },
    { label: 'Avg active', value: (row) => duration(averageActiveTime(row)) },
    { label: '90% read', value: (row) => percent(row.completedReads, row.pageViews) },
    { label: 'Quick exit', value: (row) => percent(row.quickExits, row.summarizedViews) },
  ],
  pages,
);

console.log('\nACQUISITION');
printTable(
  [
    {
      label: 'Referrer',
      width: 42,
      value: (row) =>
        row.referrerHost === '(direct)'
          ? '(direct)'
          : `${row.referrerHost}${row.referrerPath || ''}`,
    },
    { label: 'Views', value: (row) => formatNumber(row.views) },
  ],
  referrers,
);

if (campaigns.length > 0) {
  console.log('\nCAMPAIGNS');
  printTable(
    [
      {
        label: 'Campaign',
        width: 34,
        value: (row) => row.utmCampaign || '(unnamed)',
      },
      { label: 'Source', value: (row) => row.utmSource || '—' },
      { label: 'Medium', value: (row) => row.utmMedium || '—' },
      { label: 'Views', value: (row) => formatNumber(row.views) },
    ],
    campaigns,
  );
}

console.log('\nSEARCH');
console.log(
  `Search-to-result click rate: ${percent(totals.searchResultClicks, totals.searches)} (${formatNumber(totals.searches)} searches)`,
);
printTable(
  [
    { label: 'Term', width: 42, value: (row) => row.term },
    { label: 'Searches', value: (row) => formatNumber(row.searches) },
    { label: 'Clicks', value: (row) => formatNumber(row.resultClicks) },
  ],
  searchTerms,
);

console.log('\nSUBSCRIBE FUNNEL');
console.log(
  [
    `Profile selections  ${formatNumber(funnel.profileSelections)}`,
    `Profile completed   ${formatNumber(funnel.profileCompletions)}`,
    `Email submitted     ${formatNumber(funnel.submits)}`,
    `Buttondown handoff  ${formatNumber(funnel.handoffs)}`,
    `Errors              ${formatNumber(funnel.errors)}`,
  ].join('\n'),
);

console.log(
  '\nFirestore: https://console.cloud.google.com/firestore/databases/-default-/data/panel/analytics_overview?project=gclarkus-blog\n',
);
