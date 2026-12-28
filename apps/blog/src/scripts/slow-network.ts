type NetworkInformation = {
  saveData?: boolean;
  effectiveType?: string;
  downlink?: number;
};

type Download = Pick<PerformanceResourceTiming, 'transferSize' | 'requestStart' | 'responseEnd'>;

const SLOW_KBPS = 70; // where Chrome draws the line between 2G and 3G
const MIN_BYTES = 10_000; // smaller files measure delay, not speed

/** Speed of the page's best download, or null when everything came from the cache. */
export function measuredKbps(downloads: Download[]) {
  const speeds = downloads
    .filter((file) => file.transferSize >= MIN_BYTES && file.responseEnd > file.requestStart)
    .map((file) => (file.transferSize * 8) / (file.responseEnd - file.requestStart));
  return speeds.length ? Math.max(...speeds) : null;
}

/**
 * True when a visitor probably would not want an extra download: on 2G, or saving data.
 * Chrome reports its connection, but often guesses 3G on a fast one, so 3G counts as fine.
 * Safari and Firefox do not report it, so time what the page has already fetched.
 */
export function isSlowNetwork(
  connection = (navigator as Navigator & { connection?: NetworkInformation }).connection,
  downloads = performance.getEntriesByType('resource') as PerformanceResourceTiming[],
) {
  if (connection?.saveData) return true;
  if (connection?.effectiveType) return connection.effectiveType.endsWith('2g');
  const kbps = measuredKbps(downloads);
  return kbps !== null && kbps < SLOW_KBPS;
}
