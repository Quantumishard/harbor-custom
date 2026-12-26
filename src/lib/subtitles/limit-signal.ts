const limited = new Set<string>();

export function markLimitReached(url: string): void {
  limited.add(url);
}

const HOST_REST_MS = 60_000;
const restingHosts = new Map<string, number>();

function hostOf(url: string): string | null {
  try {
    return new URL(url).host || null;
  } catch {
    return null;
  }
}

/** Records that a server answered "too many requests". */
export function noteHostLimited(url: string, now = Date.now()): void {
  const host = hostOf(url);
  if (host) restingHosts.set(host, now + HOST_REST_MS);
}

/** True while automatic downloads should leave this server alone. A viewer's own pick still tries. */
export function isHostResting(url: string, now = Date.now()): boolean {
  const host = hostOf(url);
  return host !== null && (restingHosts.get(host) ?? 0) > now;
}

export function wasLimitReached(url: string): boolean {
  return limited.has(url);
}
