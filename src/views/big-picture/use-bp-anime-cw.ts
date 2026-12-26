import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useAuth } from "@/lib/auth";
import { anyProfileSharesStremioWith, useProfiles } from "@/lib/profiles";
import { isNuvioProviderActive } from "@/lib/active-profile-id";
import type { AddonRow } from "@/lib/addons";
import { detectAnimeForCw, useDetectedAnimeVersion } from "@/lib/anime-detect";
import { setExternalCwSources, useExternalCw } from "@/lib/feed/external-cw";
import { withoutDismissed, useCwDismissVersion } from "@/lib/cw-dismiss";
import { animeCwIdsVersion, subscribeAnimeCwIds } from "@/lib/anime-cw-ids";
import { dedupeAnimeCw, warmCwAnimeIdentities } from "@/lib/cw-anime-identity";
import { sortCwFinal } from "@/lib/cw-order";
import { reconcileCompletedMovies } from "@/lib/cw-movie-completion";
import { publishResumeStates } from "@/lib/hover-preview/store";
import {
  listLocalCwMerged,
  localCwSourceEnabled,
  localCwVersion,
  subscribeLocalCw,
} from "@/lib/local-cw";
import {
  manualWatchedLibraryItems,
  manualWatchedVersion,
  subscribeManualWatched,
} from "@/lib/manual-watched";
import { useSettings } from "@/lib/settings";
import {
  ANIME_CLOUD_ID,
  createCwScan,
  sortCwCandidates,
  isAnimeCwItem,
  isCwAdvanceSource,
  isCwMember,
  type LibraryItem,
} from "@/lib/stremio";
import { useAnimeLibrary } from "@/lib/use-anime-library";
import { useAnimeAddonRows } from "@/views/anime/use-anime-addon-rows";

const CW_CAP = 20;
const SETTLE_MS = 150;
const SETTLE_CAP_MS = 650;
// Keep just the last settled identity. A tab return can display the same
// ordered episodes immediately, using the live progress from this render.
let settledEpisodes: string | undefined;

export type BpAnimeCwBase = {
  raw: LibraryItem[];
  libItems: LibraryItem[];
  resurfaceLibrary: LibraryItem[];
  addonRows: AddonRow[];
  manualWatchedVer: number;
  animeDetectVer: number;
  ready: boolean;
};

function localItems(
  privateOnly: boolean,
  sources: { library: boolean; local: boolean },
): LibraryItem[] {
  return listLocalCwMerged(privateOnly)
    .filter((e) => localCwSourceEnabled(e, sources))
    .filter((e) => ANIME_CLOUD_ID.test(e.id) || e.isAnime)
    .map((e) => ({
      _id: e.id,
      type: e.type,
      name: e.name,
      poster: e.poster,
      background: e.background,
      isAnime: true,
      state: {
        timeOffset: e.positionMs,
        duration: e.durationMs,
        season: e.season,
        episode: e.episode,
        video_id: e.videoId,
        flaggedWatched: e.durationMs > 0 && e.positionMs / e.durationMs >= 0.9 ? 1 : 0,
        lastWatched: new Date(e.t).toISOString(),
      },
      removed: false,
      temp: false,
      _ctime: new Date(e.t).toISOString(),
      _mtime: new Date(e.t).toISOString(),
      local: true,
    }));
}

export function useBpAnimeCwBase(): BpAnimeCwBase {
  const { authKey } = useAuth();
  const { settings } = useSettings();
  const { activeProfile, profiles } = useProfiles();
  const isNuvio = settings.accountProvider === "nuvio" || isNuvioProviderActive();
  const hideSharedCw =
    !isNuvio && settings.cwPerProfile && anyProfileSharesStremioWith(activeProfile, profiles);
  const cwVersion = useCwDismissVersion();
  const animeIdsVersion = useSyncExternalStore(subscribeAnimeCwIds, animeCwIdsVersion);
  const animeDetectVer = useDetectedAnimeVersion();
  const { cwSources } = settings;
  useEffect(() => {
    setExternalCwSources({
      trakt: cwSources.trakt,
      simkl: cwSources.simkl,
      publicmetadb: cwSources.publicmetadb,
      ...(isNuvio ? { nuvio: true } : {}),
    });
  }, [cwSources.trakt, cwSources.simkl, cwSources.publicmetadb, isNuvio]);
  const trackerCw = useExternalCw(
    isNuvio || (!hideSharedCw && (cwSources.trakt || cwSources.simkl || cwSources.publicmetadb)),
  );
  const localCwVer = useSyncExternalStore(subscribeLocalCw, localCwVersion);
  const manualWatchedVer = useSyncExternalStore(subscribeManualWatched, manualWatchedVersion);
  const libItems = useAnimeLibrary(authKey, hideSharedCw);
  const addonRows = useAnimeAddonRows(authKey);

  const localAnimeCw = useMemo<LibraryItem[]>(() => {
    void localCwVer;
    return localItems(hideSharedCw, cwSources);
  }, [localCwVer, hideSharedCw, activeProfile?.id, cwSources]);

  const pool = useMemo(
    () => [
      ...localAnimeCw,
      ...(hideSharedCw || !cwSources.library
        ? []
        : libItems.filter((i) => !ANIME_CLOUD_ID.test(i._id))),
      ...(hideSharedCw
        ? []
        : trackerCw.filter((i) =>
            i.external === "trakt"
              ? cwSources.trakt
              : i.external === "simkl"
                ? cwSources.simkl
                : i.external === "publicmetadb"
                  ? cwSources.publicmetadb
                  : i.external === "nuvio"
                    ? isNuvio
                    : true,
          )),
    ],
    [localAnimeCw, libItems, trackerCw, hideSharedCw, cwSources, isNuvio],
  );

  const raw = useMemo(() => {
    void cwVersion;
    void animeDetectVer;
    void animeIdsVersion;
    const scan = createCwScan();
    const sorted = sortCwCandidates(
      withoutDismissed(
        reconcileCompletedMovies(pool).rows.filter(
          (i) => (scan.isMember(i) || isCwAdvanceSource(i)) && (i.local || isAnimeCwItem(i)),
        ),
      ),
      scan.resume,
    );
    return sortCwFinal(dedupeAnimeCw(sorted)).slice(0, CW_CAP);
  }, [pool, cwVersion, animeDetectVer, animeIdsVersion, hideSharedCw]);

  useEffect(() => {
    void warmCwAnimeIdentities(raw);
  }, [raw]);

  useEffect(() => {
    publishResumeStates(raw);
  }, [raw]);

  useEffect(() => {
    void detectAnimeForCw(libItems);
  }, [libItems]);

  const resurfaceLibrary = useMemo(() => {
    void manualWatchedVer;
    const library = hideSharedCw || !cwSources.library ? [] : libItems;
    const manual = manualWatchedLibraryItems().filter(isAnimeCwItem);
    if (manual.length === 0) return library;
    const memberIds = new Set(library.filter(isCwMember).map((i) => i._id));
    const usable = manual.filter((i) => !memberIds.has(i._id));
    if (usable.length === 0) return library;
    const overrideIds = new Set(usable.map((i) => i._id));
    return [...library.filter((i) => !overrideIds.has(i._id)), ...usable];
  }, [libItems, manualWatchedVer, hideSharedCw, cwSources.library]);

  const sig = raw
    .map((i) => `${i._id}:${i.state?.season ?? ""}:${i.state?.episode ?? ""}`)
    .join("|");
  const identity = activeProfile?.id ? JSON.stringify([activeProfile.id, sig]) : undefined;
  const [ready, setReady] = useState(() => !!identity && identity === settledEpisodes);
  useEffect(() => {
    if (ready) settledEpisodes = identity;
  }, [identity, ready]);
  useEffect(() => {
    if (ready) return;
    const settle = window.setTimeout(() => setReady(true), SETTLE_MS);
    return () => window.clearTimeout(settle);
  }, [sig, ready]);
  useEffect(() => {
    if (ready) return;
    const cap = window.setTimeout(() => setReady(true), SETTLE_CAP_MS);
    return () => window.clearTimeout(cap);
  }, [ready]);

  return {
    raw,
    libItems,
    resurfaceLibrary,
    addonRows,
    manualWatchedVer,
    animeDetectVer,
    ready,
  };
}
