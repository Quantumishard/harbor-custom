import { safeFetch as fetch } from "@/lib/safe-fetch";
import { createResumeReader, readResumeEntry, readResumeSource } from "@/lib/resume";
import { isDetectedAnime } from "./anime-detect";
import { isNuvioProviderActive } from "@/lib/active-profile-id";
import { noteRecordRead, noteRecordWrite } from "@/lib/stremio-unsent-marks";
import { manualWatchedState } from "@/lib/manual-watched";

const API = "https://api.strem.io/api";
/** As long as `safeFetch` waits in the app. In a browser it has no limit of its own. */
const TIMEOUT_MS = 30_000;

export const CW_FINISHED_RATIO = 0.9;

export type User = {
  _id: string;
  email: string;
  fullname?: string;
  avatar?: string;
};

export type ExternalCwSource = "simkl" | "trakt" | "nuvio" | "publicmetadb";

export type LibraryItem = {
  _id: string;
  type: string;
  name: string;
  poster?: string;
  background?: string;
  state?: {
    timeOffset: number;
    duration: number;
    season?: number;
    episode?: number;
    timeWatched?: number;
    flaggedWatched?: number;
    timesWatched?: number;
    watched?: string;
    video_id?: string;
    lastWatched?: string;
  };
  removed: boolean;
  temp: boolean;
  _ctime: string;
  _mtime: string;
  external?: ExternalCwSource;
  /** Other canonical ids for the same title, used to merge and dismiss CW entries. */
  altIds?: string[];
  /** Saved playback/resume ids by external provider, used when clearing provider progress. */
  providerPlaybackIds?: Partial<Record<"trakt" | "simkl" | "publicmetadb", string>>;
  /** Original source checkpoints represented by a verified anime CW group. */
  cwMembers?: LibraryItem[];
  /** Display-only native correction: resume/sync still use the original source id. */
  cwRepairSourceId?: string;
  /** Verified exact native stream for offline picker/tracker resolution. */
  cwRepairNativeStreamId?: string;
  isAnime?: boolean;
  upNext?: boolean;
  /** A verified caught-up card: show it neutrally without a countdown. */
  caughtUp?: boolean;
  /** Provisional, verified provider episode coordinates for CW card presentation only.
   * Never use this for playback progress, ownership, or provider dismissal. */
  cwVerifiedProviderMapping?: { imdbSeason: number; imdbEpisode: number };
  waitingForAir?: boolean;
  nextAirDate?: string;
  local?: boolean;
  manualWatched?: boolean;
};

export function libraryMetaType(t: string): import("@/lib/cinemeta").MetaType {
  return t === "series" || t === "channel" || t === "tv" || t === "anime" || t === "other"
    ? t
    : "movie";
}

export function isAnimeCwItem(i: LibraryItem): boolean {
  return /^(kitsu|mal|anilist|anidb):/.test(i._id) || i.isAnime === true || isDetectedAnime(i._id);
}

export function episodeFromVideoId(
  videoId: string | undefined | null,
): { season: number; episode: number } | null {
  if (!videoId) return null;
  const parts = videoId.split(":");
  if (parts.length < 3) return null;
  const season = Number(parts[parts.length - 2]);
  const episode = Number(parts[parts.length - 1]);
  if (!Number.isInteger(season) || !Number.isInteger(episode) || season < 0 || episode < 0) {
    return null;
  }
  return { season, episode };
}

/**
 * The episode a Continue Watching card actually represents. Complete state
 * coordinates win, including season zero for Specials. An exact local source
 * checkpoint can prove a merged library's 0:0 is only a watched-sync placeholder.
 * Native anime stream ids are entry-relative, never a season; nothing is
 * invented when coordinates are incomplete or malformed.
 */
export function resolvedEpisodeCoords(
  item: Pick<LibraryItem, "_id" | "state"> &
    Partial<Pick<LibraryItem, "removed" | "temp" | "cwMembers">>,
): { season: number; episode: number } | null {
  const season = item.state?.season;
  const episode = item.state?.episode;
  const videoId = item.state?.video_id ?? "";
  if (
    typeof season === "number" &&
    typeof episode === "number" &&
    Number.isInteger(season) &&
    Number.isInteger(episode) &&
    season >= 0 &&
    episode >= 0
  ) {
    // Watched sync can leave a removed temp record at 0:0 while its own saved
    // playback video still identifies an episode. This is not a Season 0
    // special: only replace the double-zero placeholder when the video id
    // belongs to this exact record and names a real episode.
    if (season === 0 && episode === 0) {
      const encoded = episodeFromVideoId(videoId);
      if (
        encoded &&
        encoded.episode > 0 &&
        videoId === `${item._id}:${encoded.season}:${encoded.episode}`
      ) {
        if (item.removed === true && item.temp === true) return encoded;
        // An ordinary library row can keep 0:0 after Stremio marks an episode
        // watched, even though the same merged CW card retains its actual local
        // S3E1 checkpoint. Trust this only with independent local evidence;
        // the video id alone must never turn a genuine S0 special into S3.
        if (
          encoded.season >= 1 &&
          item.cwMembers?.some(
            (member) =>
              member.local === true &&
              member._id === item._id &&
              member.state?.video_id === videoId &&
              member.state.season === encoded.season &&
              member.state.episode === encoded.episode &&
              (member.state.timeOffset ?? 0) > 0,
          )
        )
          return encoded;
      }
    }
    return { season, episode };
  }
  const native = /^(?:kitsu|mal|anilist|anidb):\d+:(\d+)$/.exec(videoId);
  if (native) {
    const number = Number(native[1]);
    return number > 0 ? { season: 1, episode: number } : null;
  }
  return episodeFromVideoId(videoId);
}

/** A series checkpoint at or past the finish ratio, or marked watched: an advancement input, never a resume card. Movies are excluded. */
export function isFinishedSeriesCheckpoint(i: LibraryItem): boolean {
  if (i.type !== "series" || !i.state) return false;
  const coords = resolvedEpisodeCoords(i);
  if (!coords || coords.season < 1 || coords.episode < 1) return false;
  const duration = i.state.duration ?? 0;
  // Only a positive duration proves how much was watched, so a stale watched flag on a short local pause is not a completion.
  if (duration > 0) return (i.state.timeOffset ?? 0) / duration >= CW_FINISHED_RATIO;
  return (i.state.flaggedWatched ?? 0) > 0;
}

// How long a finished checkpoint stays an advancement source; older history belongs to the resurface path at most.
export const CW_ADVANCE_RECENT_MS = 45 * 864e5;

/** A finished series checkpoint still awaiting advancement or finale proof: sources keep it in the pool while display hides it. */
export function isCwAdvanceSource(i: LibraryItem, now = Date.now()): boolean {
  if (!isFinishedSeriesCheckpoint(i)) return false;
  if (i.removed && !i.temp) return false;
  const lastWatched = Date.parse(i.state?.lastWatched ?? "");
  const mtime = typeof i._mtime === "number" ? i._mtime : Date.parse(String(i._mtime ?? ""));
  const activity = Math.max(
    Number.isFinite(lastWatched) ? lastWatched : 0,
    Number.isFinite(mtime) ? mtime : 0,
  );
  return activity > 0 && now - activity <= CW_ADVANCE_RECENT_MS;
}

function resumeForItem(i: LibraryItem, read = readResumeEntry): { ms: number; t: number } | null {
  const coords = resolvedEpisodeCoords(i);
  return read(i._id, coords?.season, coords?.episode);
}

export function resumeSourceForItem(i: LibraryItem): ExternalCwSource | undefined {
  const coords = resolvedEpisodeCoords(i);
  return readResumeSource(i._id, coords?.season, coords?.episode);
}

// True only when CW eligibility comes from the harbor.resume fallback (no cloud
// progress of its own), so a disabled source's backfill cannot resurrect library cards.
export function cwMemberViaResume(i: LibraryItem): boolean {
  if (i.removed && !i.temp) return false;
  if (!i.state) return (resumeForItem(i)?.ms ?? 0) > 0;
  const duration = i.state.duration ?? 0;
  const finishedByRatio = duration > 0 && i.state.timeOffset / duration >= CW_FINISHED_RATIO;
  if (i.type === "movie" && ((i.state.flaggedWatched ?? 0) > 0 || finishedByRatio)) return false;
  if (i.state.timeOffset > 0) return false;
  if ((i.state.flaggedWatched ?? 0) > 0) return false;
  const local = resumeForItem(i)?.ms ?? 0;
  if (local <= 0) return false;
  if (duration > 0 && local / duration >= CW_FINISHED_RATIO) return false;
  return true;
}

// Use only within one synchronous pass. Reading the scope inside the loop
// reopens the shared settings and resume stores for every library entry.
export function createCwScan() {
  let read: ReturnType<typeof createResumeReader> | undefined;
  const resume = (item: LibraryItem) => resumeForItem(item, (read ??= createResumeReader()));
  return { resume, isMember: (item: LibraryItem) => cwMember(item, resume) };
}

export function cwSortKey(i: LibraryItem, resume = resumeForItem): number {
  const lastWatched = Date.parse(i.state?.lastWatched ?? "");
  const m = i._mtime as unknown;
  const mtime = typeof m === "number" ? m : Date.parse(String(m ?? ""));
  // Recency must agree with the dismiss check's itemActivity: Harbor and external
  // playback imports record freshness in `harbor.resume` without touching the cloud
  // _mtime/lastWatched. Otherwise an item un-dismissed by fresh resume keeps sorting
  // by its stale cloud timestamp and sinks to the end of Continue Watching.
  let best = resume(i)?.t ?? 0;
  if (Number.isFinite(lastWatched)) best = Math.max(best, lastWatched);
  if (Number.isFinite(mtime)) best = Math.max(best, mtime);
  return best;
}

// The recency key reads profile-scoped resume storage. Resolve it only
// once per candidate, before deduplication chooses a representative.
export function sortCwCandidates<T extends LibraryItem>(
  items: readonly T[],
  resume = resumeForItem,
): T[] {
  return items
    .map((item) => ({ item, at: cwSortKey(item, resume) }))
    .sort((a, b) => b.at - a.at)
    .map(({ item }) => item);
}

/**
 * A completed removed/temp series is still a source for episode advancement
 * and resurfacing, but its already-watched checkpoint must not flash as an
 * active CW card while the next episode is unresolved.
 */
export function isCwDisplayReady(i: LibraryItem): boolean {
  if (i.type !== "series" || !i.removed || !i.temp || i.upNext || i.waitingForAir || i.caughtUp) {
    return true;
  }
  return !isFinishedSeriesCheckpoint(i);
}

export function isCwMember(i: LibraryItem): boolean {
  return cwMember(i, resumeForItem);
}

function cwMember(i: LibraryItem, resume: typeof resumeForItem): boolean {
  if (i.removed && !i.temp) return false;
  if (i.upNext) return true;
  if (i.waitingForAir) return true;
  if (i.caughtUp) return true;
  // A removed item survives only as a temp progress record. Without playback
  // progress or a resume entry there is nothing to continue, and the placeholder
  // `season: 0 / episode: 0` state written by watched sync must not become a card.
  if (i.removed && (i.state?.timeOffset ?? 0) <= 0 && (resume(i)?.ms ?? 0) <= 0) {
    return false;
  }
  // External trackers (Simkl, Trakt, PublicMetaDB) without upNext must be active in-progress
  // playback sessions (1% <= progress <= 98%, timeOffset > 0, unflagged).
  if (i.external === "simkl" || i.external === "trakt" || i.external === "publicmetadb") {
    if (!i.state) return false;
    const offset = i.state.timeOffset ?? 0;
    const duration = i.state.duration ?? 0;
    if (offset <= 0) return false;
    // A stale watched flag on a short pause must not hide real progress; with a duration, the ratio is the completion proof.
    if (duration > 0) return offset / duration < CW_FINISHED_RATIO;
    return (i.state.flaggedWatched ?? 0) <= 0;
  }
  if (!i.state) {
    const local = resume(i)?.ms ?? 0;
    return local > 0;
  }
  const duration = i.state.duration ?? 0;
  const finishedByRatio = duration > 0 && i.state.timeOffset / duration >= CW_FINISHED_RATIO;
  if (i.type === "movie" && ((i.state.flaggedWatched ?? 0) > 0 || finishedByRatio)) return false;
  if (i.state.timeOffset > 0) return true;
  if (i.state && i.state.season == null && i.state.video_id) {
    const se = episodeFromVideoId(i.state.video_id);
    if (se) {
      i.state.season = se.season;
      i.state.episode = se.episode;
    }
  }
  const season = i.state.season;
  const episode = i.state.episode;
  if (
    i.type === "series" &&
    season != null &&
    season > 0 &&
    episode != null &&
    episode > 0 &&
    (i.state.flaggedWatched ?? 0) === 0
  ) {
    return true;
  }
  if ((i.state.flaggedWatched ?? 0) > 0) {
    // A watched episode normally retires the card, but a series the viewer just
    // marked has to stay in the tray so the advancer can roll over to the next
    // episode or draw the "airing soon" timer card. The advancer removes the row
    // itself once the series is caught up and the end mode hides it, so keeping
    // the row here never leaks a finished show back into Continue Watching.
    if (
      i.type === "series" &&
      season != null &&
      season > 0 &&
      episode != null &&
      episode > 0 &&
      (i.manualWatched === true ||
        i.external === "nuvio" ||
        (typeof manualWatchedState === "function" &&
          manualWatchedState(i._id, season, episode) === true))
    ) {
      return true;
    }
    return false;
  }
  const local = resume(i)?.ms ?? 0;
  if (local <= 0) return false;
  if (duration > 0 && local / duration >= CW_FINISHED_RATIO) return false;
  return true;
}

/** Stremio has answered, and says no. Whatever else goes wrong can work at the next try. */
export class StremioRefusal extends Error {}

async function call<T>(path: string, body: object): Promise<T> {
  const res = await fetch(`${API}/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (path === "login" && [401, 403, 429].includes(res.status)) {
    throw Object.assign(new Error("Stremio sign-in failed"), { status: res.status });
  }
  const text = await res.text();
  let json: { error?: { message?: string }; result?: unknown };
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`stremio ${path} ${res.status}: invalid response`);
  }
  if (!json && path === "login") throw new Error("Invalid response");
  if (path === "getUser" && (res.status === 429 || res.status >= 500)) {
    throw new Error("Stremio unavailable");
  }
  if (json.error) {
    const message = json.error.message ?? "Request failed";
    const key = (body as { authKey?: string }).authKey;
    throw new StremioRefusal(key && message.includes(key) ? "Request failed" : message);
  }
  if (!res.ok) throw new Error(`stremio ${path} failed (${res.status})`);
  // Stremio answers with a result or an error. Nothing at all does not mean that nothing is there.
  if (json.result == null) throw new Error(`stremio ${path} ${res.status}: empty response`);
  return json.result as T;
}

export function stremioLoginError(error: unknown, t: (key: string) => string) {
  const status = (error as { status?: number } | null)?.status;
  const message = error instanceof Error ? error.message : "";
  if (status === 429 || /too many|rate limit/i.test(message)) {
    return t("Too many attempts in a row. Wait a minute, then try again.");
  }
  if (
    status === 401 ||
    status === 403 ||
    /password|credentials|user not found|wrong email/i.test(message)
  ) {
    return t("Check your email and password and try again.");
  }
  if (
    error instanceof TypeError ||
    /network|fetch|load failed|timed? ?out|offline|connect/i.test(message)
  ) {
    return t("Could not reach Stremio right now. Try again in a moment.");
  }
  return t("That Stremio sign-in did not go through. Try again.");
}

export async function login(email: string, password: string) {
  const result = await call<{ authKey: string; user: User }>("login", {
    email,
    password,
    facebook: false,
  });
  if (typeof result?.authKey !== "string" || !result.authKey.trim() || !result.user?._id) {
    throw new Error("Invalid response");
  }
  return result;
}

export function getUser(authKey: string) {
  return call<User>("getUser", { authKey });
}

export function logout(authKey: string) {
  return call<unknown>("logout", { authKey });
}

export async function library(authKey: string): Promise<LibraryItem[]> {
  const ids = await call<Array<[string, string]>>("datastoreMeta", {
    authKey,
    collection: "libraryItem",
  });
  if (!ids?.length) return [];
  return call<LibraryItem[]>("datastoreGet", {
    authKey,
    collection: "libraryItem",
    ids: ids.map(([id]) => id),
    all: true,
  });
}

const LIBRARY_FORCE_REFETCH_MS = 300_000;
let libraryCache: { authKey: string; sig: string; at: number; items: LibraryItem[] } | null = null;

// Only seed a render from the same signed-in library. The caller still
// checks the provider revision when mounting or regaining focus.
export function cachedLibrary(authKey: string | null | undefined): LibraryItem[] | undefined {
  if (
    !authKey ||
    libraryCache?.authKey !== authKey ||
    Date.now() - libraryCache.at >= LIBRARY_FORCE_REFETCH_MS
  )
    return;
  return libraryCache.items;
}

export async function libraryIfChanged(authKey: string): Promise<LibraryItem[]> {
  const ids = await call<Array<[string, string]>>("datastoreMeta", {
    authKey,
    collection: "libraryItem",
  });
  if (!ids?.length) {
    libraryCache = null;
    return [];
  }
  const sig = ids
    .map(([id, mtime]) => `${id}:${mtime}`)
    .sort()
    .join("|");
  const hit = cachedLibrary(authKey);
  if (hit && libraryCache?.sig === sig) return hit;
  const items = await call<LibraryItem[]>("datastoreGet", {
    authKey,
    collection: "libraryItem",
    ids: ids.map(([id]) => id),
    all: true,
  });
  libraryCache = { authKey, sig, at: Date.now(), items };
  return items;
}

export function invalidateLibraryCache(): void {
  libraryCache = null;
}

export async function libraryGetOne(authKey: string, id: string): Promise<LibraryItem | null> {
  return libraryGetOneStrict(authKey, id).catch(() => null);
}

export async function libraryGetOneStrict(
  authKey: string,
  id: string,
): Promise<LibraryItem | null> {
  const items = await call<LibraryItem[]>("datastoreGet", {
    authKey,
    collection: "libraryItem",
    ids: [id],
    all: false,
  });
  const item = items?.find((it) => it._id === id) ?? null;
  if (item) noteRecordRead(authKey, item, resolvedEpisodeCoords(item));
  return item;
}

export async function libraryPut(authKey: string, item: LibraryItem): Promise<void> {
  if (isNuvioProviderActive()) return;
  if (ANIME_CLOUD_ID.test(item._id) && item.removed !== true) return;
  noteRecordWrite(authKey, item);
  await call<unknown>("datastorePut", {
    authKey,
    collection: "libraryItem",
    changes: [item],
  });
}

try {
  // Older versions kept a list here of titles that were to be deleted from the account.
  localStorage.removeItem("harbor.stremio.expunge-targets.v1");
} catch {}

export const CLOUD_OK = /^(tt\d|kitsu:|mal:|anilist:|anidb:|tmdb:)/;

export const ANIME_CLOUD_ID = /^(kitsu|mal|anilist|anidb):/;
export function cloudWriteId(
  metaId: string,
  resolved: string | null,
  verified: boolean,
): string | null {
  if (metaId.startsWith("tt")) return metaId;
  if (ANIME_CLOUD_ID.test(metaId)) return null;
  if (verified && resolved && resolved.startsWith("tt")) return resolved;
  return CLOUD_OK.test(metaId) ? metaId : null;
}
