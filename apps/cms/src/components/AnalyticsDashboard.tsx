import { useEffect, useMemo, useState } from 'react';
import './AnalyticsDashboard.css';

type MetricSummary = {
  views: number;
  uniquePageSessions: number;
  sessions: number;
  newVisitors: number;
  viewsPerSession: number;
  avgActiveMs: number;
  avgElapsedMs: number;
  totalActiveMs: number;
  summaryCoverage: number;
  engagedViewRate: number;
  quickExitRate: number;
  avgScrollDepth: number;
  scroll25Rate: number;
  halfReadRate: number;
  scroll75Rate: number;
  completedReadRate: number;
  fullReadRate: number;
  clickThroughRate: number;
  outboundClickRate: number;
  copyRate: number;
  attributedSubscribeHandoffs: number;
  subscriberConversionRate: number;
  avgLcpMs: number;
  avgInpMs: number;
  avgCls: number;
  avgTtfbMs: number;
  webVitalSamples: number;
  summarizedViews: number;
  changes?: Record<string, number | null>;
};

type PageRow = MetricSummary & {
  path: string;
  title: string;
  pageType: string;
  postSlug: string | null;
};

type AnalyticsReport = {
  generatedAt: string;
  period: { days: number; start: string; end: string };
  scope: { kind: 'site' | 'post'; postSlug?: string };
  metrics: MetricSummary;
  trend: Array<{
    date: string;
    views: number;
    uniquePageSessions: number;
    avgActiveMs: number;
    engagedViewRate: number;
    completedReadRate: number;
  }>;
  pages: PageRow[];
  selectedPage: PageRow | null;
  referrers: Array<{ host: string; path: string; views: number }>;
  campaigns: Array<{ campaign: string; source: string; medium: string; views: number }>;
  devices: Array<MetricSummary & { deviceType: string }>;
  funnel: Record<string, number>;
  searchTerms: Array<{ term: string; searches: number; resultClicks: number }>;
  definitions: Record<string, string>;
};

const ranges = [7, 30, 90, 365];

function formatNumber(value: number) {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(value || 0);
}

function formatPercent(value: number) {
  return `${((value || 0) * 100).toFixed(1)}%`;
}

function formatDuration(milliseconds: number) {
  if (!milliseconds) return '0s';
  const seconds = Math.round(milliseconds / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  if (minutes < 60) return remainder ? `${minutes}m ${remainder}s` : `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

function changeLabel(value: number | null | undefined) {
  if (value === null) return 'new';
  if (value === undefined) return '—';
  const sign = value > 0 ? '+' : '';
  return `${sign}${(value * 100).toFixed(1)}%`;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${value}T00:00:00Z`));
}

function SignalIcon({ name }: { name: 'eye' | 'session' | 'time' | 'read' }) {
  if (name === 'eye') {
    return <svg viewBox="0 0 24 24"><path d="M2.8 12s3.3-6 9.2-6 9.2 6 9.2 6-3.3 6-9.2 6-9.2-6-9.2-6Z" /><circle cx="12" cy="12" r="2.7" /></svg>;
  }
  if (name === 'session') {
    return <svg viewBox="0 0 24 24"><path d="M4 18.5c.8-3 3.5-4.8 8-4.8s7.2 1.8 8 4.8" /><circle cx="12" cy="8.5" r="3.5" /></svg>;
  }
  if (name === 'time') {
    return <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3.2 2" /></svg>;
  }
  return <svg viewBox="0 0 24 24"><path d="M5 3.5h10l4 4v13H5v-17Z" /><path d="M14.8 3.8v4h4M8.5 12h7M8.5 15.5h5" /></svg>;
}

function MetricCard({
  icon,
  label,
  value,
  change,
  detail,
  accent = false,
}: {
  icon: 'eye' | 'session' | 'time' | 'read';
  label: string;
  value: string;
  change?: number | null;
  detail: string;
  accent?: boolean;
}) {
  return (
    <article className={`metric-card${accent ? ' metric-card--accent' : ''}`}>
      <div className="metric-card__top">
        <span className="metric-card__icon"><SignalIcon name={icon} /></span>
        <span className="metric-card__label">{label}</span>
        {change !== undefined && (
          <span className={`metric-card__change ${(change || 0) < 0 ? 'is-down' : ''}`}>
            {changeLabel(change)}
          </span>
        )}
      </div>
      <strong>{value}</strong>
      <p>{detail}</p>
    </article>
  );
}

function TrendChart({ data }: { data: AnalyticsReport['trend'] }) {
  const width = 760;
  const height = 230;
  const inset = { top: 24, right: 18, bottom: 36, left: 42 };
  const maximum = Math.max(1, ...data.map((point) => point.views));
  const points = data.map((point, index) => {
    const x = inset.left + (index / Math.max(1, data.length - 1)) * (width - inset.left - inset.right);
    const y = inset.top + (1 - point.views / maximum) * (height - inset.top - inset.bottom);
    return { ...point, x, y };
  });
  const path = points.map((point, index) => `${index ? 'L' : 'M'}${point.x},${point.y}`).join(' ');
  const area = points.length
    ? `${path} L${points.at(-1)?.x},${height - inset.bottom} L${points[0].x},${height - inset.bottom} Z`
    : '';
  const gridFractions = maximum < 2 ? [0, 1] : [0, 0.5, 1];
  const labelIndexes = [0, Math.floor((data.length - 1) / 2), data.length - 1]
    .filter((value, index, array) => value >= 0 && array.indexOf(value) === index);

  return (
    <div className="trend-chart">
      <svg role="img" aria-label="Consented page views over time" viewBox={`0 0 ${width} ${height}`}>
        {gridFractions.map((fraction) => {
          const y = inset.top + fraction * (height - inset.top - inset.bottom);
          return (
            <g key={fraction}>
              <line className="trend-chart__grid" x1={inset.left} x2={width - inset.right} y1={y} y2={y} />
              <text className="trend-chart__axis" x={inset.left - 10} y={y + 4} textAnchor="end">
                {Math.round(maximum * (1 - fraction))}
              </text>
            </g>
          );
        })}
        <path className="trend-chart__area" d={area} />
        <path className="trend-chart__line" d={path} />
        {points.map((point) => (
          <circle className="trend-chart__point" cx={point.x} cy={point.y} key={point.date} r="3.5">
            <title>{`${formatDate(point.date)}: ${point.views} views`}</title>
          </circle>
        ))}
        {labelIndexes.map((index) => (
          <text
            className="trend-chart__axis trend-chart__date"
            key={data[index]?.date}
            x={points[index]?.x}
            y={height - 8}
            textAnchor={index === 0 ? 'start' : index === data.length - 1 ? 'end' : 'middle'}
          >
            {data[index] ? formatDate(data[index].date) : ''}
          </text>
        ))}
      </svg>
    </div>
  );
}

function RateBar({ value, tone = 'ink' }: { value: number; tone?: 'ink' | 'signal' }) {
  return (
    <span className="rate-bar" aria-label={formatPercent(value)}>
      <span className={`rate-bar__fill rate-bar__fill--${tone}`} style={{ width: `${Math.min(100, value * 100)}%` }} />
    </span>
  );
}

function PostDetail({
  slug,
  days,
  onClose,
}: {
  slug: string;
  days: number;
  onClose: () => void;
}) {
  const [report, setReport] = useState<AnalyticsReport | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setReport(null);
    setError('');
    fetch(`/api/analytics?days=${days}&slug=${encodeURIComponent(slug)}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error('Unable to load post analytics.');
        return response.json() as Promise<AnalyticsReport>;
      })
      .then(setReport)
      .catch((requestError) => {
        if (requestError.name !== 'AbortError') setError(requestError.message);
      });
    return () => controller.abort();
  }, [days, slug]);

  return (
    <div className="post-detail" role="dialog" aria-modal="true" aria-labelledby="post-detail-title">
      <button className="post-detail__scrim" onClick={onClose} aria-label="Close post analytics" />
      <section className="post-detail__panel">
        <header>
          <div>
            <p className="eyebrow">Post signal / {days} days</p>
            <h2 id="post-detail-title">{report?.selectedPage?.title || slug.replaceAll('-', ' ')}</h2>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close">×</button>
        </header>
        {!report && !error && <div className="loading-state">Reading Firestore signals…</div>}
        {error && <div className="error-state">{error}</div>}
        {report && (
          <>
            <div className="post-detail__metrics">
              <div><span>Views</span><strong>{formatNumber(report.metrics.views)}</strong></div>
              <div><span>Avg active</span><strong>{formatDuration(report.metrics.avgActiveMs)}</strong></div>
              <div><span>90% read</span><strong>{formatPercent(report.metrics.completedReadRate)}</strong></div>
              <div><span>Quick exits</span><strong>{formatPercent(report.metrics.quickExitRate)}</strong></div>
            </div>
            <TrendChart data={report.trend} />
            <div className="post-detail__grid">
              <section>
                <p className="eyebrow">Reading depth</p>
                {[
                  ['25%', report.metrics.scroll25Rate],
                  ['50%', report.metrics.halfReadRate],
                  ['75%', report.metrics.scroll75Rate],
                  ['90%', report.metrics.completedReadRate],
                  ['100%', report.metrics.fullReadRate],
                ].map(([label, value]) => (
                  <div className="depth-row" key={String(label)}>
                    <span>{label}</span><RateBar value={Number(value)} tone="signal" /><strong>{formatPercent(Number(value))}</strong>
                  </div>
                ))}
              </section>
              <section>
                <p className="eyebrow">Acquisition</p>
                {report.referrers.length ? report.referrers.slice(0, 6).map((referrer) => (
                  <div className="source-row" key={`${referrer.host}${referrer.path}`}>
                    <span>{referrer.host === '(direct)' ? 'Direct' : referrer.host}</span>
                    <strong>{formatNumber(referrer.views)}</strong>
                  </div>
                )) : <p className="quiet">No attributed referrers yet.</p>}
              </section>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

export default function AnalyticsDashboard({
  initialReport,
}: {
  initialReport: AnalyticsReport;
}) {
  const [report, setReport] = useState(initialReport);
  const [days, setDays] = useState(initialReport.period.days);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selectedPost, setSelectedPost] = useState('');

  const contentPages = useMemo(
    () => report.pages.filter((page) => page.pageType === 'post' || page.path.startsWith('/posts/')),
    [report.pages],
  );
  const visiblePages = contentPages.length ? contentPages : report.pages;

  async function selectRange(nextDays: number) {
    if (nextDays === days) return;
    setDays(nextDays);
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`/api/analytics?days=${nextDays}`);
      if (!response.ok) throw new Error('Unable to refresh analytics.');
      setReport(await response.json() as AnalyticsReport);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Unable to refresh analytics.');
    } finally {
      setLoading(false);
    }
  }

  const metrics = report.metrics;
  const maxPageViews = Math.max(1, ...visiblePages.map((page) => page.views));
  const totalDeviceViews = report.devices.reduce((total, device) => total + device.views, 0);

  return (
    <main className={loading ? 'dashboard is-loading' : 'dashboard'}>
      <header className="masthead">
        <a className="brand" href="/keystatic/">
          <span className="brand__mark">GC</span>
          <span><strong>Readership observatory</strong><small>gclark.us / private</small></span>
        </a>
        <div className="masthead__actions">
          <span className="live-status"><i /> Firestore live</span>
          <a href="/keystatic/">Writing workspace ↗</a>
        </div>
      </header>

      <section className="hero">
        <div>
          <p className="eyebrow">Control room / audience intelligence</p>
          <h1>What readers <em>actually do.</em></h1>
          <p>
            Consented views, reading depth, foreground time, acquisition, and conversion—
            measured at the page level and defined precisely.
          </p>
        </div>
        <div className="range-control" aria-label="Analytics date range">
          {ranges.map((range) => (
            <button
              className={days === range ? 'is-active' : ''}
              key={range}
              onClick={() => void selectRange(range)}
              type="button"
            >
              {range === 365 ? '1Y' : `${range}D`}
            </button>
          ))}
        </div>
      </section>

      {error && <div className="error-banner">{error}</div>}

      <section className="metric-grid" aria-label="Primary analytics">
        <MetricCard
          icon="eye"
          label="Consented views"
          value={formatNumber(metrics.views)}
          change={metrics.changes?.views}
          detail={`${formatNumber(metrics.viewsPerSession)} views per session`}
          accent
        />
        <MetricCard
          icon="session"
          label="Unique page sessions"
          value={formatNumber(metrics.uniquePageSessions)}
          change={metrics.changes?.uniquePageSessions}
          detail="One count per path, per 30-minute session"
        />
        <MetricCard
          icon="time"
          label="Average active time"
          value={formatDuration(metrics.avgActiveMs)}
          change={metrics.changes?.avgActiveMs}
          detail={`${formatPercent(metrics.summaryCoverage)} page-summary coverage`}
        />
        <MetricCard
          icon="read"
          label="90% read-through"
          value={formatPercent(metrics.completedReadRate)}
          change={metrics.changes?.completedReadRate}
          detail={`${formatPercent(metrics.fullReadRate)} reached the absolute end`}
        />
      </section>

      <section className="dashboard-grid dashboard-grid--trend">
        <article className="panel panel--trend">
          <header className="panel__header">
            <div><p className="eyebrow">Traffic rhythm</p><h2>Views over time</h2></div>
            <span>{formatDate(report.period.start)}—{formatDate(report.period.end)}</span>
          </header>
          <TrendChart data={report.trend} />
        </article>
        <article className="panel signal-panel">
          <header className="panel__header">
            <div><p className="eyebrow">Quality of attention</p><h2>Reading signals</h2></div>
          </header>
          <div className="signal-list">
            <div><span>Engaged views</span><strong>{formatPercent(metrics.engagedViewRate)}</strong><RateBar value={metrics.engagedViewRate} tone="signal" /></div>
            <div><span>Average max scroll</span><strong>{metrics.avgScrollDepth.toFixed(0)}%</strong><RateBar value={metrics.avgScrollDepth / 100} /></div>
            <div><span>Quick exits</span><strong>{formatPercent(metrics.quickExitRate)}</strong><RateBar value={metrics.quickExitRate} /></div>
            <div><span>Outbound click rate</span><strong>{formatPercent(metrics.outboundClickRate)}</strong><RateBar value={metrics.outboundClickRate} /></div>
          </div>
          <p className="definition">
            “Quick exit” means under 10 seconds foreground time, under 25% depth, and no interaction.
          </p>
        </article>
      </section>

      <section className="panel content-panel">
        <header className="panel__header">
          <div>
            <p className="eyebrow">Content ledger</p>
            <h2>{contentPages.length ? 'Published post performance' : 'Page performance'}</h2>
          </div>
          <span>{visiblePages.length} measured {visiblePages.length === 1 ? 'page' : 'pages'}</span>
        </header>
        {visiblePages.length ? (
          <div className="content-table-wrap">
            <table className="content-table">
              <thead><tr><th>Page</th><th>Views</th><th>Avg active</th><th>90% read</th><th>Quick exit</th><th /></tr></thead>
              <tbody>
                {visiblePages.slice(0, 20).map((page, index) => (
                  <tr key={page.path}>
                    <td>
                      <span className="rank">{String(index + 1).padStart(2, '0')}</span>
                      <div className="page-cell">
                        <strong>{page.title}</strong><small>{page.path}</small>
                        <i style={{ width: `${(page.views / maxPageViews) * 100}%` }} />
                      </div>
                    </td>
                    <td>{formatNumber(page.views)}</td>
                    <td>{formatDuration(page.avgActiveMs)}</td>
                    <td>{formatPercent(page.completedReadRate)}</td>
                    <td>{formatPercent(page.quickExitRate)}</td>
                    <td>
                      {page.postSlug && (
                        <button className="inspect-button" onClick={() => setSelectedPost(page.postSlug || '')}>
                          Inspect
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state"><strong>No consented views yet.</strong><span>Signals will appear after the next measured visit.</span></div>
        )}
      </section>

      <section className="dashboard-grid dashboard-grid--three">
        <article className="panel compact-panel">
          <header className="panel__header"><div><p className="eyebrow">Acquisition</p><h2>Where readers arrive</h2></div></header>
          <div className="rank-list">
            {report.referrers.length ? report.referrers.slice(0, 7).map((referrer) => (
              <div key={`${referrer.host}${referrer.path}`}>
                <span>{referrer.host === '(direct)' ? 'Direct / none' : referrer.host}</span>
                <RateBar value={referrer.views / Math.max(1, metrics.views)} />
                <strong>{formatNumber(referrer.views)}</strong>
              </div>
            )) : <p className="quiet">No acquisition data yet.</p>}
          </div>
        </article>

        <article className="panel compact-panel">
          <header className="panel__header"><div><p className="eyebrow">Reading environment</p><h2>Device mix</h2></div></header>
          <div className="device-stack" aria-label="Device distribution">
            {report.devices.map((device) => (
              <span
                key={device.deviceType}
                style={{ width: `${(device.views / Math.max(1, totalDeviceViews)) * 100}%` }}
                title={`${device.deviceType}: ${device.views} views`}
              />
            ))}
          </div>
          <div className="device-list">
            {report.devices.length ? report.devices.map((device) => (
              <div key={device.deviceType}>
                <span><i />{device.deviceType}</span>
                <strong>{formatPercent(device.views / Math.max(1, totalDeviceViews))}</strong>
                <small>{formatDuration(device.avgActiveMs)} avg</small>
              </div>
            )) : <p className="quiet">No device data yet.</p>}
          </div>
        </article>

        <article className="panel compact-panel">
          <header className="panel__header"><div><p className="eyebrow">Conversion</p><h2>Subscription funnel</h2></div></header>
          <div className="funnel-list">
            {[
              ['Profile selected', report.funnel.profileSelections || 0],
              ['Profile complete', report.funnel.profileCompletions || 0],
              ['Email submitted', report.funnel.submits || 0],
              ['Buttondown handoff', report.funnel.handoffs || 0],
            ].map(([label, value], index, array) => (
              <div key={String(label)}>
                <span>{label}</span><strong>{formatNumber(Number(value))}</strong>
                {index > 0 && <small>{formatPercent(Number(value) / Math.max(1, Number(array[index - 1][1])))}</small>}
              </div>
            ))}
          </div>
        </article>
      </section>

      <section className="dashboard-grid dashboard-grid--health">
        <article className="panel health-panel">
          <header className="panel__header"><div><p className="eyebrow">Experience quality</p><h2>Core Web Vitals</h2></div><span>{formatNumber(metrics.webVitalSamples)} samples</span></header>
          <div className="health-metrics">
            <div><span>LCP</span><strong>{metrics.avgLcpMs ? `${(metrics.avgLcpMs / 1000).toFixed(2)}s` : '—'}</strong><small>Largest paint</small></div>
            <div><span>INP</span><strong>{metrics.avgInpMs ? `${metrics.avgInpMs.toFixed(0)}ms` : '—'}</strong><small>Interaction latency</small></div>
            <div><span>CLS</span><strong>{metrics.avgCls ? metrics.avgCls.toFixed(3) : '—'}</strong><small>Layout shift</small></div>
            <div><span>TTFB</span><strong>{metrics.avgTtfbMs ? `${metrics.avgTtfbMs.toFixed(0)}ms` : '—'}</strong><small>Server response</small></div>
          </div>
        </article>
        <article className="panel method-panel">
          <p className="eyebrow">Measurement note</p>
          <h2>Specific, consented, first-party.</h2>
          <p>{report.definitions.avgActiveMs}</p>
          <p>{report.definitions.uniquePageSessions}</p>
          <div className="coverage">
            <span>Summary delivery</span><strong>{formatPercent(metrics.summaryCoverage)}</strong>
          </div>
        </article>
      </section>

      <footer className="dashboard-footer">
        <span>Generated {new Date(report.generatedAt).toLocaleString()}</span>
        <span>Private · Firestore / gclarkus-blog</span>
      </footer>

      {selectedPost && <PostDetail slug={selectedPost} days={days} onClose={() => setSelectedPost('')} />}
    </main>
  );
}
