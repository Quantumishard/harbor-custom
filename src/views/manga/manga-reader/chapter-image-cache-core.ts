export type ImagePriority = "visible" | "near";

type CacheEntry = { blob: Blob; expiresAt: number };
export class ReaderImageError extends Error {
  readonly kind: "http" | "network" | "invalid" | "decode" | "timeout";
  readonly status?: number;
  readonly retryAfterMs?: number;
  constructor(
    kind: "http" | "network" | "invalid" | "decode" | "timeout",
    status?: number,
    retryAfterMs?: number,
  ) {
    super(kind === "http" ? `Image request failed: HTTP ${status}` : `Image ${kind} failure`);
    this.name = "ReaderImageError";
    this.kind = kind;
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

type Job = {
  key: string;
  priority: ImagePriority;
  group?: string;
  valid?: () => boolean;
  start: () => void;
  fail: (error: unknown) => void;
};

type Limits = {
  maxBytes?: number;
  maxEntries?: number;
  maxConcurrent?: number;
  ttlMs?: number;
  /** Registered server URLs only. Share a limit across all chapters on that server. */
  sourceGroup?: (url: string) => string | undefined;
  groupConcurrency?: number;
  adaptiveGroups?: boolean;
  retryBaseMs?: number;
  rateLimitCooldownMs?: number;
};

function transient(error: unknown): boolean {
  return (
    error instanceof ReaderImageError &&
    (error.kind === "network" ||
      error.kind === "timeout" ||
      (error.kind === "http" &&
        (error.status === 404 ||
          error.status === 408 ||
          error.status === 425 ||
          (error.status != null && error.status >= 500 && error.status <= 599))))
  );
}

/** Process-local, bounded cache of *compressed* chapter images, not decoded bitmaps. */
export function createChapterImageCache(
  load: (url: string, headers: Record<string, string>, timeoutMs: number) => Promise<Blob>,
  limits: Limits = {},
) {
  const maxBytes = limits.maxBytes ?? 64 * 1024 * 1024;
  const maxEntries = limits.maxEntries ?? 24;
  const maxConcurrent = limits.maxConcurrent ?? 4;
  const ttlMs = limits.ttlMs ?? 15 * 60_000;
  const entries = new Map<string, CacheEntry>();
  const pending = new Map<string, { promise: Promise<Blob>; job: Job }>();
  const groupRunning = new Map<string, number>();
  const groupHealth = new Map<string, { healthy: number; cap: number }>();
  const baseCap = Math.max(1, limits.groupConcurrency ?? 2);
  const recordHealth = (group: string | undefined, elapsed: number, ok: boolean) => {
    if (!group || !limits.adaptiveGroups) return;
    const h = groupHealth.get(group) ?? { healthy: 0, cap: baseCap };
    if (!ok || elapsed > 2500) {
      h.healthy = 0;
      h.cap = baseCap;
    } else if (elapsed < 800 && ++h.healthy >= 4) {
      h.cap = Math.min(baseCap + 1, maxConcurrent);
    }
    groupHealth.set(group, h);
  };
  const cooldowns = new Map<string, number>();
  const queue: Job[] = [];
  let occupiedBytes = 0;
  let running = 0;
  let averageImageBytes: number | undefined;
  let secondsPerFetch: number | null = null;

  // Include headers to avoid treating different source sessions as the same image.
  const keyFor = (url: string, headers: Record<string, string>): string =>
    JSON.stringify([
      url,
      Object.entries(headers)
        .map(([name, value]) => [name.toLowerCase(), value])
        .sort(([a], [b]) => a.localeCompare(b)),
    ]);

  function getCached(key: string): Blob | undefined {
    const entry = entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      entries.delete(key);
      occupiedBytes -= entry.blob.size;
      return undefined;
    }
    entries.delete(key);
    entries.set(key, entry);
    return entry.blob;
  }

  function remember(key: string, blob: Blob): void {
    if (blob.size > maxBytes) return;
    const old = entries.get(key);
    if (old) occupiedBytes -= old.blob.size;
    entries.delete(key);
    entries.set(key, { blob, expiresAt: Date.now() + ttlMs });
    occupiedBytes += blob.size;
    while (entries.size > maxEntries || occupiedBytes > maxBytes) {
      const oldest = entries.keys().next().value;
      if (oldest === undefined) break;
      occupiedBytes -= entries.get(oldest)!.blob.size;
      entries.delete(oldest);
    }
  }

  function pump(): void {
    // Cancel stale speculative requests and reject rate-limited queued work
    // without contacting the server. A visible request can promote a pending job.
    for (let i = queue.length - 1; i >= 0; i--) {
      const job = queue[i]!;
      const until = job.group ? (cooldowns.get(job.group) ?? 0) : 0;
      if (until > Date.now() || (job.priority === "near" && job.valid && !job.valid())) {
        queue.splice(i, 1);
        job.fail(
          until > Date.now()
            ? new ReaderImageError("http", 429, until - Date.now())
            : new Error("Manga preload cancelled"),
        );
      }
    }
    const eligible = (job: Job) => {
      if (job.priority === "near" && running >= Math.max(1, maxConcurrent - 1)) return false;
      if (!job.group) return true;
      const cap = groupHealth.get(job.group)?.cap ?? baseCap;
      return (
        (groupRunning.get(job.group) ?? 0) <
        (job.priority === "visible" ? cap : Math.max(1, cap - 1))
      );
    };
    while (running < maxConcurrent && queue.length) {
      const visible = queue.findIndex((job) => job.priority === "visible" && eligible(job));
      const index = visible < 0 ? queue.findIndex(eligible) : visible;
      if (index < 0) return;
      const [job] = queue.splice(index, 1);
      job!.start();
    }
  }

  function fetch(
    url: string,
    headers: Record<string, string>,
    options: {
      priority?: ImagePriority;
      timeoutMs?: number;
      refresh?: boolean;
      valid?: () => boolean;
    } = {},
  ): Promise<Blob> {
    const key = keyFor(url, headers);
    const group = limits.sourceGroup?.(url);
    if (options.refresh) {
      const previous = entries.get(key);
      if (previous) {
        occupiedBytes -= previous.blob.size;
        entries.delete(key);
      }
    } else {
      const cached = getCached(key);
      if (cached) return Promise.resolve(cached);
    }
    const existing = pending.get(key);
    if (existing) {
      if (options.priority !== "near") {
        existing.job.priority = "visible";
        pump();
      } else if (options.valid) {
        const previous = existing.job.valid;
        const next = options.valid;
        existing.job.valid = previous ? () => previous() || next() : undefined;
      }
      return existing.promise;
    }
    const until = group ? (cooldowns.get(group) ?? 0) : 0;
    if (until > Date.now())
      return Promise.reject(new ReaderImageError("http", 429, until - Date.now()));
    if (group) cooldowns.delete(group);
    if (options.priority === "near" && options.valid && !options.valid())
      return Promise.reject(new Error("Manga preload cancelled"));

    let resolve!: (blob: Blob) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<Blob>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    let attempts = 0;
    let firstStarted = 0;
    const finish = () => {
      if (pending.get(key)?.promise === promise) pending.delete(key);
    };
    const fail = (error: unknown) => {
      finish();
      reject(error);
    };
    const job: Job = {
      key,
      group,
      priority: options.priority ?? "visible",
      valid: options.valid,
      fail,
      start: () => {
        running++;
        if (group) groupRunning.set(group, (groupRunning.get(group) ?? 0) + 1);
        attempts++;
        const started = Date.now();
        firstStarted ||= started;
        let retry = false;
        void Promise.resolve()
          .then(() =>
            load(
              url,
              headers,
              limits.adaptiveGroups && group
                ? job.priority === "near"
                  ? Math.min(options.timeoutMs ?? 30_000, 8_000)
                  : options.priority === "near"
                    ? 30_000
                    : (options.timeoutMs ?? 30_000)
                : (options.timeoutMs ?? 30_000),
            ),
          )
          .then(
            (blob) => {
              recordHealth(group, Date.now() - started, true);
              const seconds = Math.max(0.001, (Date.now() - started) / 1000);
              secondsPerFetch =
                secondsPerFetch === null ? seconds : secondsPerFetch * 0.8 + seconds * 0.2;
              averageImageBytes =
                averageImageBytes === undefined
                  ? blob.size
                  : averageImageBytes * 0.8 + blob.size * 0.2;
              remember(key, blob);
              finish();
              resolve(blob);
            },
            (error: unknown) => {
              recordHealth(group, Date.now() - started, false);
              if (group && error instanceof ReaderImageError && error.status === 429) {
                const delay = Math.max(
                  limits.rateLimitCooldownMs ?? 30_000,
                  error.retryAfterMs ?? 0,
                );
                cooldowns.set(group, Math.max(cooldowns.get(group) ?? 0, Date.now() + delay));
              }
              const maxAttempts = job.priority === "visible" ? 3 : 2;
              retry =
                !!group &&
                transient(error) &&
                attempts < maxAttempts &&
                (!limits.adaptiveGroups ||
                  Date.now() - firstStarted < (job.priority === "visible" ? 12_000 : 5_000)) &&
                (job.priority === "visible" || !job.valid || job.valid());
              if (!retry) fail(error);
            },
          )
          .finally(() => {
            running--;
            if (group) {
              const count = (groupRunning.get(group) ?? 1) - 1;
              if (count) groupRunning.set(group, count);
              else groupRunning.delete(group);
            }
            // Backoff does not occupy a request slot. Re-check priority,
            // cancellation and server cooldown when the request is requeued.
            if (retry) {
              setTimeout(
                () => {
                  queue.push(job);
                  pump();
                },
                (limits.retryBaseMs ?? 750) * 2 ** (attempts - 1),
              );
            }
            pump();
          });
      },
    };
    pending.set(key, { promise, job });
    queue.push(job);
    pump();
    return promise;
  }

  return {
    fetch,
    peek: (url: string, headers: Record<string, string>): Blob | undefined =>
      getCached(keyFor(url, headers)),
    statistics: () => ({ secondsPerFetch, averageImageBytes, occupiedBytes, running }),
    clear: () => {
      entries.clear();
      occupiedBytes = 0;
    },
  };
}
