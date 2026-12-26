import { streamMatchesSource, type PlaybackEntry } from "./playback-history";
import {
  persistablePlaybackIdentity,
  persistablePlaybackKey,
  persistablePlaybackPreference,
} from "./player/playback-history-source";

export type SeasonLockEntry = PlaybackEntry & {
  seriesWide?: boolean;
  /** The episode on which this source lost an automatic start to another stream. */
  lostOn?: string;
  /**
   * The episode that a resume of another file started. Its retries never try this source, and
   * each one runs in a new picker, so the episode is kept here for them.
   */
  resumedOn?: string;
};

type SourceStream = Parameters<typeof streamMatchesSource>[0];

const STORAGE_KEY = "harbor.season-lock.v1";
const ANIME_ID_RE = /^(kitsu|mal|anilist|anidb):/;
const TTL_MS = 120 * 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 300;

function persistableLock(key: string, value: SeasonLockEntry): SeasonLockEntry {
  return {
    ...persistablePlaybackPreference(value),
    ...(key.startsWith("playback-private:")
      ? { title: "Direct stream", parsedTitle: undefined }
      : {}),
    ...(typeof value.seriesWide === "boolean" ? { seriesWide: value.seriesWide } : {}),
    ...(typeof value.lostOn === "string" ? { lostOn: value.lostOn } : {}),
    ...(typeof value.resumedOn === "string" ? { resumedOn: value.resumedOn } : {}),
  };
}

function seasonKey(metaId: string, season?: number | null): string {
  metaId = persistablePlaybackIdentity(metaId);
  return season != null ? `${metaId}|s${season}` : `${metaId}|all`;
}

function readAll(): Record<string, SeasonLockEntry> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, SeasonLockEntry>;
    const now = Date.now();
    const fresh: Record<string, SeasonLockEntry> = {};
    let scrubbed = false;
    for (const [k, v] of Object.entries(parsed)) {
      if (!v) continue;
      const key = persistablePlaybackKey(k);
      const safe = persistableLock(key, v);
      scrubbed ||= key !== k || JSON.stringify(safe) !== JSON.stringify(v);
      if (!v.savedAt || now - v.savedAt > TTL_MS) continue;
      if (!fresh[key] || safe.savedAt >= fresh[key].savedAt) fresh[key] = safe;
    }
    if (scrubbed) writeAll(fresh);
    return fresh;
  } catch {
    return {};
  }
}

function writeAll(map: Record<string, SeasonLockEntry>): void {
  try {
    if (Object.keys(map).length > MAX_ENTRIES) {
      const sorted = Object.entries(map).sort((a, b) => b[1].savedAt - a[1].savedAt);
      map = Object.fromEntries(sorted.slice(0, MAX_ENTRIES));
    }
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(
        Object.fromEntries(
          Object.entries(map).map(([key, value]) => [
            persistablePlaybackKey(key),
            persistableLock(persistablePlaybackKey(key), value),
          ]),
        ),
      ),
    );
  } catch {}
}

export function saveSeasonLock(
  metaId: string,
  entry: Omit<PlaybackEntry, "savedAt">,
  season?: number | null,
  seriesWide?: boolean,
): void {
  const all = readAll();
  all[seasonKey(metaId, seriesWide ? null : season)] = {
    ...entry,
    seriesWide,
    savedAt: Date.now(),
  };
  writeAll(all);
}

export function readSeasonLock(metaId: string, season?: number | null): SeasonLockEntry | null {
  metaId = persistablePlaybackIdentity(metaId);
  const all = readAll();
  const perSeason = season != null ? all[`${metaId}|s${season}`] : null;
  return perSeason ?? all[`${metaId}|all`] ?? null;
}

export function clearSeasonLock(metaId: string, season?: number | null): void {
  metaId = persistablePlaybackIdentity(metaId);
  const all = readAll();
  if (season != null) delete all[`${metaId}|s${season}`];
  delete all[`${metaId}|all`];
  writeAll(all);
}

/**
 * A source the user picked for an episode becomes the one kept for its season.
 * An anime entry keeps one source for all of its episodes, as the picker does.
 */
export function saveChosenSeasonSource(
  meta: { id: string; type?: string },
  episode: { season?: number | null } | null | undefined,
  entry: Omit<PlaybackEntry, "savedAt">,
): void {
  if (!episode) return;
  const animeId = ANIME_ID_RE.test(meta.id);
  if (meta.type !== "series" && !animeId) return;
  saveSeasonLock(meta.id, entry, animeId ? null : (episode.season ?? null), animeId);
}

/**
 * Called when a stream started by itself. True when the season's kept source
 * stays as it is. The kept source may lose the automatic start of one episode
 * to another stream, for whatever reason: it failed, or it was not listed. When
 * it loses a second, different episode it is let go, so a source that no longer
 * plays cannot hold the season. Successful starts between losses do not reset
 * the count. A pick by the user starts it over.
 *
 * Some starts never give the kept source its turn, so they count no loss: a
 * room guest's start, which goes to the host's release, and a resume of the
 * episode's own file (`resumed`) when that file is not the kept source. The
 * fallbacks after such a resume and the retries of its episode after the player
 * failed (`retry`) count no loss either, until the kept source itself starts.
 */
export function keepSeasonLockOnAutomaticPlay(
  meta: { id: string },
  episode: { season?: number | null; episode?: number | null },
  played: SourceStream,
  start: { resumed?: SourceStream | null; retry?: boolean; roomGuest?: boolean } = {},
): boolean {
  const all = readAll();
  const id = persistablePlaybackIdentity(meta.id);
  const animeId = ANIME_ID_RE.test(meta.id);
  const seasonal = animeId || episode.season == null ? null : `${id}|s${episode.season}`;
  const key = seasonal && all[seasonal] ? seasonal : `${id}|all`;
  const kept = all[key];
  if (!kept) return false;
  // An anime episode can arrive with Kitsu's season or IMDb's, so only its number is compared.
  const thisEpisode = animeId
    ? `${episode.episode ?? ""}`
    : `${episode.season ?? ""}:${episode.episode ?? ""}`;
  const { resumedOn, ...rest } = kept;
  if (streamMatchesSource(played, kept)) {
    all[key] = { ...rest, savedAt: Date.now() };
  } else if (start.roomGuest) {
    return true;
  } else if (start.resumed && !streamMatchesSource(start.resumed, kept)) {
    all[key] = { ...kept, resumedOn: thisEpisode };
  } else if (start.retry && resumedOn === thisEpisode) {
    return true;
  } else {
    if (kept.lostOn && kept.lostOn !== thisEpisode) return false;
    all[key] = { ...rest, lostOn: thisEpisode };
  }
  writeAll(all);
  return true;
}
