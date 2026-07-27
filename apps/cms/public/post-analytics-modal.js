const STYLE_ID = 'gc-post-analytics-styles';

function formatNumber(value) {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(value || 0);
}

function formatPercent(value) {
  return `${((value || 0) * 100).toFixed(1)}%`;
}

function formatDuration(milliseconds) {
  if (!milliseconds) return '0s';
  const seconds = Math.round(milliseconds / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return remainder ? `${minutes}m ${remainder}s` : `${minutes}m`;
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function installStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .gc-analytics-dialog {
      width: min(760px, calc(100vw - 32px));
      max-height: min(820px, calc(100vh - 32px));
      padding: 0;
      overflow: hidden;
      border: 1px solid #242520;
      border-radius: 14px;
      background: #f7f3ea;
      box-shadow: 0 32px 100px rgb(0 0 0 / 35%);
      color: #171815;
      font-family: "Avenir Next", Avenir, sans-serif;
    }
    .gc-analytics-dialog::backdrop { background: rgb(24 25 21 / 62%); backdrop-filter: blur(4px); }
    .gc-analytics-shell { max-height: min(820px, calc(100vh - 32px)); overflow-y: auto; }
    .gc-analytics-head {
      position: sticky; z-index: 2; top: 0; display: flex; align-items: flex-start;
      justify-content: space-between; gap: 20px; padding: 22px 24px;
      border-bottom: 1px solid #242520; background: #f7f3ea;
    }
    .gc-analytics-kicker {
      margin: 0 0 7px; color: #e84f2d; font: 600 10px/1.2 ui-monospace, monospace;
      letter-spacing: .12em; text-transform: uppercase;
    }
    .gc-analytics-title { margin: 0; font-size: 23px; font-weight: 600; letter-spacing: -.04em; }
    .gc-analytics-close {
      display: grid; width: 36px; height: 36px; padding: 0; place-items: center;
      border: 1px solid #242520; border-radius: 50%; background: transparent; color: inherit;
      cursor: pointer; font-size: 22px; line-height: 1;
    }
    .gc-analytics-toolbar {
      display: flex; align-items: center; justify-content: space-between; gap: 16px;
      padding: 12px 24px; border-bottom: 1px solid #c9c3b7; background: #eee9df;
    }
    .gc-analytics-ranges { display: flex; gap: 4px; }
    .gc-analytics-range {
      padding: 7px 10px; border: 0; border-radius: 999px; background: transparent;
      color: #6d6b63; cursor: pointer; font: 600 10px/1 ui-monospace, monospace;
    }
    .gc-analytics-range[aria-pressed="true"] { background: #171815; color: #fff; }
    .gc-analytics-link { color: #171815; font: 600 11px/1 ui-monospace, monospace; text-decoration: none; }
    .gc-analytics-body { min-height: 320px; }
    .gc-analytics-loading { display: grid; min-height: 330px; place-items: center; color: #6d6b63; font-size: 13px; }
    .gc-analytics-error { margin: 24px; padding: 14px; border: 1px solid #a62f1d; background: #f7d7ce; color: #6b1c10; font-size: 13px; }
    .gc-analytics-metrics {
      display: grid; grid-template-columns: repeat(4, 1fr); border-bottom: 1px solid #242520;
    }
    .gc-analytics-metric { min-height: 126px; padding: 18px; border-right: 1px solid #c9c3b7; }
    .gc-analytics-metric:last-child { border-right: 0; }
    .gc-analytics-metric span { display: block; color: #6d6b63; font: 600 9px/1.3 ui-monospace, monospace; text-transform: uppercase; }
    .gc-analytics-metric strong { display: block; margin-top: 26px; font-size: 27px; font-weight: 600; letter-spacing: -.06em; }
    .gc-analytics-section { padding: 22px 24px; border-bottom: 1px solid #c9c3b7; }
    .gc-analytics-section h3 { margin: 0 0 17px; font: 600 10px/1.2 ui-monospace, monospace; letter-spacing: .1em; text-transform: uppercase; }
    .gc-analytics-depth { display: grid; grid-template-columns: 42px 1fr 52px; align-items: center; gap: 10px; padding: 7px 0; font: 11px/1 ui-monospace, monospace; }
    .gc-analytics-bar { height: 4px; overflow: hidden; background: #d7d1c6; }
    .gc-analytics-bar i { display: block; height: 100%; background: #e84f2d; }
    .gc-analytics-detail-grid { display: grid; grid-template-columns: 1fr 1fr; }
    .gc-analytics-detail-grid .gc-analytics-section + .gc-analytics-section { border-left: 1px solid #c9c3b7; }
    .gc-analytics-row { display: flex; justify-content: space-between; gap: 12px; padding: 8px 0; border-bottom: 1px solid #ddd7cb; font-size: 12px; }
    .gc-analytics-row:last-child { border-bottom: 0; }
    .gc-analytics-row span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .gc-analytics-note { margin: 0; color: #6d6b63; font-size: 11px; line-height: 1.6; }
    @media (max-width: 620px) {
      .gc-analytics-metrics, .gc-analytics-detail-grid { grid-template-columns: 1fr 1fr; }
      .gc-analytics-metric:nth-child(2) { border-right: 0; }
      .gc-analytics-metric:nth-child(-n+2) { border-bottom: 1px solid #c9c3b7; }
      .gc-analytics-detail-grid .gc-analytics-section + .gc-analytics-section { border-left: 0; }
    }
  `;
  document.head.append(style);
}

function metric(label, value) {
  const item = element('div', 'gc-analytics-metric');
  item.append(element('span', '', label), element('strong', '', value));
  return item;
}

function renderReport(container, report) {
  container.replaceChildren();
  const metrics = element('div', 'gc-analytics-metrics');
  metrics.append(
    metric('Consented views', formatNumber(report.metrics.views)),
    metric('Avg active time', formatDuration(report.metrics.avgActiveMs)),
    metric('90% read-through', formatPercent(report.metrics.completedReadRate)),
    metric('Quick exits', formatPercent(report.metrics.quickExitRate)),
  );
  container.append(metrics);

  const depthSection = element('section', 'gc-analytics-section');
  depthSection.append(element('h3', '', 'Reading depth'));
  [
    ['25%', report.metrics.scroll25Rate],
    ['50%', report.metrics.halfReadRate],
    ['75%', report.metrics.scroll75Rate],
    ['90%', report.metrics.completedReadRate],
    ['100%', report.metrics.fullReadRate],
  ].forEach(([label, value]) => {
    const row = element('div', 'gc-analytics-depth');
    const bar = element('span', 'gc-analytics-bar');
    const fill = element('i');
    fill.style.width = `${Math.min(100, Number(value) * 100)}%`;
    bar.append(fill);
    row.append(element('span', '', String(label)), bar, element('strong', '', formatPercent(Number(value))));
    depthSection.append(row);
  });
  container.append(depthSection);

  const details = element('div', 'gc-analytics-detail-grid');
  const behavior = element('section', 'gc-analytics-section');
  behavior.append(element('h3', '', 'Behavior'));
  [
    ['Unique page sessions', formatNumber(report.metrics.uniquePageSessions)],
    ['Engaged views', formatPercent(report.metrics.engagedViewRate)],
    ['Average max scroll', `${report.metrics.avgScrollDepth.toFixed(0)}%`],
    ['Outbound click rate', formatPercent(report.metrics.outboundClickRate)],
    ['Subscriber handoffs', formatNumber(report.metrics.attributedSubscribeHandoffs)],
  ].forEach(([label, value]) => {
    const row = element('div', 'gc-analytics-row');
    row.append(element('span', '', String(label)), element('strong', '', String(value)));
    behavior.append(row);
  });

  const acquisition = element('section', 'gc-analytics-section');
  acquisition.append(element('h3', '', 'Acquisition'));
  if (report.referrers.length) {
    report.referrers.slice(0, 6).forEach((referrer) => {
      const row = element('div', 'gc-analytics-row');
      row.append(
        element('span', '', referrer.host === '(direct)' ? 'Direct / none' : referrer.host),
        element('strong', '', formatNumber(referrer.views)),
      );
      acquisition.append(row);
    });
  } else {
    acquisition.append(element('p', 'gc-analytics-note', 'No post-level referrers have been measured yet.'));
  }
  details.append(behavior, acquisition);
  container.append(details);

  const note = element('section', 'gc-analytics-section');
  note.append(
    element('h3', '', 'Measurement definition'),
    element(
      'p',
      'gc-analytics-note',
      `${report.definitions.avgActiveMs} Quick exits require under 10 seconds foreground time, under 25% scroll depth, and no interaction. Summary coverage is ${formatPercent(report.metrics.summaryCoverage)}.`,
    ),
  );
  container.append(note);
}

export function openPostAnalytics(slug) {
  installStyles();
  const existing = document.querySelector('.gc-analytics-dialog');
  if (existing) existing.remove();

  const dialog = element('dialog', 'gc-analytics-dialog');
  const shell = element('div', 'gc-analytics-shell');
  const head = element('header', 'gc-analytics-head');
  const heading = element('div');
  heading.append(
    element('p', 'gc-analytics-kicker', 'Post analytics / private'),
    element('h2', 'gc-analytics-title', slug.replaceAll('-', ' ')),
  );
  const close = element('button', 'gc-analytics-close', '×');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close analytics');
  close.addEventListener('click', () => dialog.close());
  head.append(heading, close);

  const toolbar = element('div', 'gc-analytics-toolbar');
  const rangeGroup = element('div', 'gc-analytics-ranges');
  const dashboardLink = element('a', 'gc-analytics-link', 'Open full dashboard ↗');
  dashboardLink.href = '/analytics';
  const body = element('div', 'gc-analytics-body');
  toolbar.append(rangeGroup, dashboardLink);
  shell.append(head, toolbar, body);
  dialog.append(shell);
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });

  async function load(days) {
    body.replaceChildren(element('div', 'gc-analytics-loading', 'Reading Firestore signals…'));
    [...rangeGroup.children].forEach((button) => {
      button.setAttribute('aria-pressed', String(Number(button.dataset.days) === days));
    });
    try {
      const response = await fetch(`/api/analytics?days=${days}&slug=${encodeURIComponent(slug)}`);
      if (response.status === 401) {
        window.location.href = `/api/keystatic/github/login?from=${encodeURIComponent(window.location.pathname)}`;
        return;
      }
      if (!response.ok) throw new Error('Unable to load analytics.');
      const report = await response.json();
      if (report.selectedPage?.title) heading.querySelector('h2').textContent = report.selectedPage.title;
      renderReport(body, report);
    } catch (error) {
      body.replaceChildren(
        element('div', 'gc-analytics-error', error instanceof Error ? error.message : 'Unable to load analytics.'),
      );
    }
  }

  [7, 30, 90, 365].forEach((days) => {
    const button = element('button', 'gc-analytics-range', days === 365 ? '1Y' : `${days}D`);
    button.type = 'button';
    button.dataset.days = String(days);
    button.setAttribute('aria-pressed', String(days === 30));
    button.addEventListener('click', () => void load(days));
    rangeGroup.append(button);
  });

  dialog.showModal();
  void load(30);
}

globalThis.openPostAnalytics = openPostAnalytics;
