const SERIES_TITLE = /^(.+?)\s*[-–—:]\s*Part\s+(\d+)\s*[:–—-]\s*(.+)$/i;

/** Splits "Coding Agent Harnesses - Part 3: The Underlying Model" into its series, part and own title. */
export function parseSeriesTitle(title: string) {
  const match = title.match(SERIES_TITLE);
  return match ? { name: match[1], part: Number(match[2]), title: match[3] } : undefined;
}
