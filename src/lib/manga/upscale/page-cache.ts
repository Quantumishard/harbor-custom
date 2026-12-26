import { BEST_PAGE_CACHE, PAGE_CACHE } from "./model";

const LIMIT_KEY = "harbor.manga.upscale.cache.limit.v1";
const ACCESS_KEY = "harbor.manga.upscale.cache.access.v1";
export const UPSCALE_CACHE_LIMITS = [512, 1024, 2048, 4096, 8192] as const;
const DEFAULT_LIMIT = 2048;
type Tier = typeof PAGE_CACHE | typeof BEST_PAGE_CACHE;
type Entry = { tier: Tier; url: string; bytes: number; at: number };
const tiers: Tier[] = [PAGE_CACHE, BEST_PAGE_CACHE];
const id = (tier: Tier, url: string) => tier + "|" + url;
const entries = new Map<string, Entry>();
let scanned = false;
let tail: Promise<unknown> = Promise.resolve();

function serial<T>(fn: () => Promise<T>): Promise<T> {
  const work = tail.then(fn, fn);
  tail = work.catch(() => {});
  return work;
}

export function getUpscaleCacheLimit(): number {
  try {
    const value = Number(localStorage.getItem(LIMIT_KEY));
    return UPSCALE_CACHE_LIMITS.some((n) => n === value) ? value : DEFAULT_LIMIT;
  } catch {
    return DEFAULT_LIMIT;
  }
}

function readAccess(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(ACCESS_KEY) || "{}") || {};
  } catch {
    return {};
  }
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;
function saveAccess() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = undefined;
    try {
      const access = Object.fromEntries([...entries].map(([key, e]) => [key, e.at]));
      localStorage.setItem(ACCESS_KEY, JSON.stringify(access));
    } catch {
      /* cache remains usable if metadata storage is full */
    }
  }, 500);
}

async function scan() {
  if (scanned) return;
  if (typeof caches === "undefined") return;
  const access = readAccess();
  entries.clear();
  for (const tier of tiers) {
    const cache = await caches.open(tier);
    for (const req of await cache.keys()) {
      const response = await cache.match(req);
      if (!response) continue;
      const declared = Number(response.headers.get("x-harbor-page-bytes"));
      const bytes = declared > 0 ? declared : (await response.blob()).size;
      const key = id(tier, req.url);
      entries.set(key, {
        tier,
        url: req.url,
        bytes,
        at: access[key] || Number(response.headers.get("x-harbor-page-at")) || 0,
      });
    }
  }
  scanned = true;
  await evictTo(getUpscaleCacheLimit() * 1048576);
}

function bytesUsed() {
  let bytes = 0;
  for (const entry of entries.values()) bytes += entry.bytes;
  return bytes;
}

async function evictTo(limit: number, protect?: string) {
  let bytes = bytesUsed();
  if (bytes <= limit) return;
  const oldest = [...entries].sort((a, b) => a[1].at - b[1].at);
  for (const [key, entry] of oldest) {
    if (bytes <= limit) break;
    if (key === protect) continue;
    await (await caches.open(entry.tier)).delete(entry.url);
    entries.delete(key);
    bytes -= entry.bytes;
  }
  saveAccess();
}

export async function setUpscaleCacheLimit(mb: number): Promise<void> {
  if (!UPSCALE_CACHE_LIMITS.some((n) => n === mb)) return;
  try {
    localStorage.setItem(LIMIT_KEY, String(mb));
  } catch {}
  await serial(async () => {
    await scan();
    await evictTo(mb * 1048576);
  }).catch(() => {});
}

export async function upscaleCacheUsage(): Promise<{ bytes: number; fast: number; best: number }> {
  return serial(async () => {
    await scan();
    let fast = 0,
      best = 0;
    for (const e of entries.values()) {
      if (e.tier === PAGE_CACHE) fast++;
      else best++;
    }
    return { bytes: bytesUsed(), fast, best };
  }).catch(() => ({ bytes: 0, fast: 0, best: 0 }));
}

export async function readUpscaledPage(tier: Tier, url: string): Promise<Blob | null> {
  if (typeof caches === "undefined") return null;
  return serial(async () => {
    await scan();
    const response = await (await caches.open(tier)).match(url);
    const key = id(tier, url);
    if (!response) {
      if (entries.delete(key)) saveAccess();
      return null;
    }
    const blob = await response.blob();
    entries.set(key, { tier, url, bytes: blob.size, at: Date.now() });
    saveAccess();
    return blob;
  }).catch(() => null);
}

/** Cache failures must not discard a valid inference result. Model caches are never evicted here. */
export async function storeUpscaledPage(tier: Tier, url: string, blob: Blob): Promise<void> {
  if (typeof caches === "undefined") return;
  await serial(async () => {
    await scan();
    const limit = getUpscaleCacheLimit() * 1048576;
    if (blob.size > limit) return;
    const key = id(tier, url);
    const existing = entries.get(key);
    await evictTo(limit - blob.size + (existing?.bytes ?? 0), key);
    const now = Date.now();
    await (
      await caches.open(tier)
    ).put(
      url,
      new Response(blob, {
        headers: {
          "content-type": "image/png",
          "x-harbor-page-bytes": String(blob.size),
          "x-harbor-page-at": String(now),
        },
      }),
    );
    entries.set(key, { tier, url, bytes: blob.size, at: now });
    // Replace the stale brightness-shifting result only after storing its corrected
    // successor; unrelated cached pages and offline downloads are left alone.
    if (
      tier === BEST_PAGE_CACHE &&
      url.startsWith("https://harbor.local/manga-upscale/best-mono-v4-tone?")
    ) {
      const previous = url.replace("/best-mono-v4-tone?", "/best-mono-v3?");
      await (await caches.open(tier)).delete(previous);
      entries.delete(id(tier, previous));
    }
    saveAccess();
  }).catch(() => {});
}

export async function clearUpscaledPages(tier?: Tier): Promise<void> {
  await serial(async () => {
    if (typeof caches === "undefined") return;
    for (const name of tier ? [tier] : tiers) await caches.delete(name);
    for (const [key, entry] of entries) if (!tier || entry.tier === tier) entries.delete(key);
    saveAccess();
  });
}

/** Remove retired IllustrationJaNai results only; retain other models and their cache metadata. */
export async function removeRetiredColorPages(): Promise<void> {
  if (typeof caches === "undefined") return;
  await serial(async () => {
    await scan();
    const cache = await caches.open(BEST_PAGE_CACHE);
    for (const req of await cache.keys()) {
      if (
        !/^https:\/\/harbor\.local\/manga-upscale\/illustration-v3-detail-fp32\/(span|fdat)\?/.test(
          req.url,
        )
      )
        continue;
      await cache.delete(req);
      entries.delete(id(BEST_PAGE_CACHE, req.url));
    }
    saveAccess();
  });
}
