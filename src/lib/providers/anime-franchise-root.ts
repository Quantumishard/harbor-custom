import { getAnimeCwId } from "@/lib/anime-cw-ids";
import { lruSet } from "@/lib/cache";
import { registerCache } from "@/lib/memory-profiler";
import { recentFailures } from "@/lib/recent-failures";
import { externalToKitsu, imdbToKitsu } from "./anime-mapping";
import { kitsuRelatedOrNull, parseKitsuId } from "./kitsu";
import { isScopedSplitFranchiseRoot } from "@/lib/streams/anime-identity-core";

const MAX_WALK = 8;
const rootCache = new Map<string, string>();
const inflight = new Map<string, Promise<string>>();
// The best root so far of a title whose walk was cut off. Never saved, asked again later.
const guesses = new Map<string, string>();
const unfinished = recentFailures();

// Memory only meant every launch re-walked the whole continue-watching row, up to
// eight sequential kitsu calls per title, for relations that change about never.
// v1 could hold the root of a walk that an outage had cut off.
const ROOT_KEY = "harbor.animefranchiseroot.v2";
const OLD_ROOT_KEY = "harbor.animefranchiseroot.v1";
const ROOT_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const ROOT_MAX = 600;
const ROOT_FLUSH_MS = 800;

let rootFlushTimer = 0;

(() => {
  if (typeof window === "undefined" || typeof localStorage === "undefined") return;
  try {
    localStorage.removeItem(OLD_ROOT_KEY);
    const raw = JSON.parse(localStorage.getItem(ROOT_KEY) ?? "null") as {
      t?: number;
      m?: Record<string, string>;
    } | null;
    if (!raw?.m || typeof raw.t !== "number") return;
    if (Date.now() - raw.t > ROOT_TTL_MS) return;
    for (const [k, v] of Object.entries(raw.m)) if (typeof v === "string") rootCache.set(k, v);
  } catch {
    localStorage.removeItem(ROOT_KEY);
  }
})();

function persistRoots() {
  if (typeof window === "undefined") return;
  window.clearTimeout(rootFlushTimer);
  rootFlushTimer = window.setTimeout(() => {
    try {
      const entries = [...rootCache.entries()].slice(-ROOT_MAX);
      localStorage.setItem(
        ROOT_KEY,
        JSON.stringify({ t: Date.now(), m: Object.fromEntries(entries) }),
      );
    } catch {
      localStorage.removeItem(ROOT_KEY);
    }
  }, ROOT_FLUSH_MS);
}

function rememberGuess(id: string, root: string): string {
  lruSet(guesses, id, root, ROOT_MAX);
  unfinished.add(id);
  return root;
}

registerCache("anime:franchise-root", () => rootCache.size);

function extService(id: string): string | null {
  if (id.startsWith("mal:")) return "myanimelist";
  if (id.startsWith("anilist:")) return "anilist";
  if (id.startsWith("anidb:")) return "anidb";
  return null;
}

async function normalizeToKitsu(id: string): Promise<number | null> {
  const direct = parseKitsuId(id);
  if (direct != null) return direct;
  if (id.startsWith("tt")) {
    const mapped = parseKitsuId(getAnimeCwId(id) ?? "");
    if (mapped != null) return mapped;
    return imdbToKitsu(id).catch(() => null);
  }
  const service = extService(id);
  if (!service) return null;
  const n = Number(id.slice(id.indexOf(":") + 1));
  if (!Number.isFinite(n)) return null;
  return externalToKitsu(service, n).catch(() => null);
}

type Ancestor = { id: number; year: number; series: boolean };

async function walkUp(startKitsu: number): Promise<{ chain: number[]; whole: boolean }> {
  const chain: number[] = [startKitsu];
  const visited = new Set<number>([startKitsu]);
  let current = startKitsu;
  for (let i = 0; i < MAX_WALK; i++) {
    const related = await kitsuRelatedOrNull(current).catch(() => null);
    if (!related) return { chain, whole: false };
    const ancestors: Ancestor[] = [];
    for (const r of related) {
      const role = r.role.toLowerCase();
      if (role !== "prequel") continue;
      const kid = parseKitsuId(r.meta.id);
      if (kid == null || visited.has(kid)) continue;
      ancestors.push({
        id: kid,
        year: parseInt(r.meta.releaseInfo ?? "", 10) || 9999,
        series: r.meta.type !== "movie",
      });
    }
    if (ancestors.length === 0) break;
    ancestors.sort((a, b) =>
      a.series !== b.series
        ? a.series
          ? -1
          : 1
        : a.year !== b.year
          ? a.year - b.year
          : a.id - b.id,
    );
    current = ancestors[0].id;
    visited.add(current);
    chain.push(current);
  }
  return { chain, whole: true };
}

export async function franchiseRoot(id: string): Promise<string> {
  const cached = rootCache.get(id);
  if (cached) return cached;
  if (unfinished.has(id)) return guesses.get(id) ?? id;
  const existing = inflight.get(id);
  if (existing) return existing;
  const p = (async () => {
    const kitsuId = await normalizeToKitsu(id);
    if (kitsuId == null) return rememberGuess(id, id);
    const { chain, whole } = await walkUp(kitsuId);
    const rootStr = `kitsu:${chain[chain.length - 1]}`;
    if (!whole) return rememberGuess(id, rootStr);
    for (const node of chain) rootCache.set(`kitsu:${node}`, rootStr);
    rootCache.set(id, rootStr);
    persistRoots();
    return rootStr;
  })().finally(() => {
    inflight.delete(id);
  });
  inflight.set(id, p);
  return p;
}

export function franchiseRootSync(id: string): string | null {
  return rootCache.get(id) ?? guesses.get(id) ?? null;
}

export function isSplitFranchiseKitsu(kitsuId: number | null | undefined): boolean {
  if (kitsuId == null || !Number.isFinite(kitsuId)) return false;
  const root = franchiseRootSync(`kitsu:${kitsuId}`);
  const n = root ? Number(root.split(":")[1]) : NaN;
  return isScopedSplitFranchiseRoot(Number.isFinite(n) ? n : null);
}

export function prefetchFranchiseRoot(id: string): void {
  if (rootCache.has(id) || inflight.has(id) || unfinished.has(id)) return;
  void franchiseRoot(id).catch(() => {});
}
