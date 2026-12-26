// Tenrai implements the Jikan v4 response schema for public MAL metadata.
// https://tenrai.org/docs — 120 requests/minute, 4/second without a server key.
export const ANIME_CATALOG_BASE = "https://api.tenrai.org/v1";
export const ANIME_CATALOG_FALLBACK = "https://jikanfortheweebs.midnightignite.me/v4";

export function catalogRetryDelay(value: string | null, now: number): number {
  const seconds = value === null ? NaN : Number(value);
  const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value ?? "") - now;
  return Number.isFinite(delay) ? Math.max(550, delay) : 2000;
}

export function createAnimeCatalogClient(
  options: {
    fetch?: typeof fetch;
    now?: () => number;
    sleep?: (ms: number) => Promise<void>;
    fallbackFetch?: typeof fetch;
    intervalMs?: number;
    fallbackIntervalMs?: number;
    timeoutMs?: number;
    cooldownMs?: number;
  } = {},
) {
  const request = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const now = options.now ?? Date.now;
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const timeout = options.timeoutMs ?? 12000,
    cooldown = options.cooldownMs ?? 60000;
  const providers = [
    {
      base: ANIME_CATALOG_BASE,
      fetch: request,
      interval: options.intervalMs ?? 550,
      nextStart: 0,
      unavailableUntil: 0,
      limited: false,
    },
    // Midnight's public cache-miss budget is 60/minute, lower than Tenrai's.
    {
      base: ANIME_CATALOG_FALLBACK,
      fetch: options.fallbackFetch ?? request,
      interval: options.fallbackIntervalMs ?? 1100,
      nextStart: 0,
      unavailableUntil: 0,
      limited: false,
    },
  ];
  let queue = Promise.resolve();
  let lastError: unknown = new Error("Anime catalogs temporarily unavailable");
  const inflight = new Map<string, Promise<unknown>>();

  function catalogRequest<T>(path: string, signal?: AbortSignal): Promise<{ data: T }> {
    if (!/^\/(?:anime|top\/anime|seasons)(?:[/?]|$)/.test(path) || path.includes("..")) {
      return Promise.reject(new Error("Invalid anime catalog path"));
    }
    // A cancelled search must not abort a lookup another view is sharing.
    const existing = signal ? undefined : inflight.get(path);
    if (existing) return existing as Promise<{ data: T }>;
    const pending = queue.then(async () => {
      signal?.throwIfAborted();
      for (const provider of providers) {
        // One dead provider must not add another timeout to every queued row.
        if (provider.unavailableUntil > now()) continue;
        if (provider.nextStart > now()) await sleep(provider.nextStart - now());
        signal?.throwIfAborted();
        const controller = new AbortController();
        // Queue time never consumes the request's network timeout.
        const timer = setTimeout(() => controller.abort(), timeout);
        let retry = cooldown;
        let limited = false;
        try {
          const response = await provider.fetch(`${provider.base}${path}`, {
            signal: signal ? AbortSignal.any([controller.signal, signal]) : controller.signal,
            credentials: "omit",
            headers: { Accept: "application/json" },
          });
          if (response.status === 429) {
            limited = true;
            retry = catalogRetryDelay(response.headers.get("retry-after"), now());
          }
          // A missing title or invalid query says nothing about provider health.
          if ([400, 404, 422].includes(response.status)) retry = 0;
          if (!response.ok) {
            throw new Error(`Anime catalog HTTP ${response.status}`);
          }
          const payload: unknown = await response.json();
          if (
            !payload ||
            typeof payload !== "object" ||
            !("data" in payload) ||
            payload.data == null
          ) {
            throw new Error("Invalid anime catalog response");
          }
          const detail = /^\/anime\/\d+(?:\/full)?(?:\?|$)/.test(path);
          if (
            detail
              ? Array.isArray(payload.data) ||
                typeof payload.data !== "object" ||
                !("mal_id" in payload.data)
              : !Array.isArray(payload.data)
          ) {
            throw new Error("Invalid anime catalog data");
          }
          signal?.throwIfAborted();
          provider.unavailableUntil = 0;
          return payload as { data: T };
        } catch (error) {
          signal?.throwIfAborted();
          lastError = error;
          provider.unavailableUntil = now() + retry;
          provider.limited = limited;
        } finally {
          clearTimeout(timer);
          provider.nextStart = now() + provider.interval;
        }
      }
      throw lastError;
    });
    queue = pending.then(
      () => {},
      () => {},
    );
    if (signal) return pending;
    const result = pending.finally(() => inflight.delete(path));
    inflight.set(path, result);
    return result;
  }

  return Object.assign(catalogRequest, {
    /** The user asks again, or the connection is back. A service that asked for a pause keeps it. */
    wake() {
      for (const provider of providers) if (!provider.limited) provider.unavailableUntil = 0;
    },
  });
}

export const animeCatalogRequest = createAnimeCatalogClient({
  // Midnight doesn't send CORS headers. Native Harbor uses its HTTP bridge;
  // Harbor Web uses the explicitly allowed same-origin proxy.
  fallbackFetch: async (...args) => (await import("../safe-fetch")).safeFetch(...args),
});
if (typeof window !== "undefined") window.addEventListener("online", animeCatalogRequest.wake);
