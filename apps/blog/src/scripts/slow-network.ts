type NetworkInformation = {
  saveData?: boolean;
  effectiveType?: string;
  downlink?: number;
};

type Download = Pick<PerformanceResourceTiming, 'transferSize' | 'requestStart' | 'responseEnd'>;

const SLOW_KBPS = 700; // where Chrome draws the line between 3G and 4G
const MIN_BYTES = 10_000; // smaller files measure delay, not speed

/** Speed of the page's best download, or null when everything came from the cache. */
export function measuredKbps(downloads: Download[]) {
  const speeds = downloads
    .filter((file) => file.transferSize >= MIN_BYTES && file.responseEnd > file.requestStart)
    .map((file) => (file.transferSize * 8) / (file.responseEnd - file.requestStart));
  return speeds.length ? Math.max(...speeds) : null;
}

/**
 * True when a visitor probably would not want an extra download. Chrome reports its
 * connection; Safari and Firefox do not, so time what the page has already fetched.
 */
export function isSlowNetwork(
  connection = (navigator as Navigator & { connection?: NetworkInformation }).connection,
  downloads = performance.getEntriesByType('resource') as PerformanceResourceTiming[],
) {
  if (connection?.saveData) return true;
  if (connection?.effectiveType) return connection.effectiveType !== '4g';
  const kbps = measuredKbps(downloads);
  return kbps !== null && kbps < SLOW_KBPS;
}
