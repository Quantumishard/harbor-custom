import { recentFailures } from "@/lib/recent-failures";
import { safeFetch } from "@/lib/safe-fetch";
import { HARBOR_API_BASE } from "@/lib/config/endpoints";

const URL = `${HARBOR_API_BASE}/curated-logos.json`;

let map: Record<string, string> | null = null;
let loading: Promise<void> | null = null;
const failures = recentFailures(1);

async function load(): Promise<void> {
  try {
    const res = await safeFetch(URL);
    if (res.ok) map = ((await res.json()) as { logos?: Record<string, string> }).logos ?? {};
  } catch {
    // Counted as a failure below, like an answer that is not ok.
  }
  if (!map) failures.add(URL);
}

export function ensureCuratedLogos(): Promise<void> {
  if (map || failures.has(URL)) return Promise.resolve();
  loading ??= load().finally(() => {
    loading = null;
  });
  return loading;
}

export function peekCuratedLogo(id: string): string | undefined {
  return map?.[id];
}
