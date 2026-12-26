/** Milliseconds until the next local day begins, a little past midnight and at least a second. */
export function msUntilNextLocalDay(date = new Date()): number {
  const midnight = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
  return Math.max(1000, midnight.getTime() - date.getTime() + 100);
}
