import {
  trackPreferences,
  pickPreferredAudio,
  pickAutomaticSubtitle,
  pickRememberedEmbedded,
  subsOffFor,
  resolveLangPreference,
  isJapanese,
} from "@/lib/player/track-preferences";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { PlayerBridge, PlayerSnapshot } from "@/lib/player/bridge";
import { normalizeLang } from "@/lib/subtitles/language";
import { fetchSubtitlesIntoPlayer, streamHintsOf } from "@/lib/subtitles/fetch-into-player";
import { subtitleStreamDescriptor, subtitleStreamFilename } from "@/lib/subtitles/provider-label";
import { subtitleFileQuery } from "@/lib/subtitles/file-hints";
import { publishSubtitleSearch } from "@/components/player/subtitle-menu/subtitle-search-store";
import { publishSubtitleContext } from "@/components/player/subtitle-menu/subtitle-context-store";
import { readPlayerPrefs } from "@/lib/player-prefs";
import {
  capturePlaybackActor,
  isPlaybackActorCurrent,
  playbackSourceKey,
  readActualPlaybackFor,
} from "@/lib/playback-history";
import { playbackAudioChoice, selectPlaybackAudio } from "@/lib/player/audio-choice";
import { continuationAppliesToSource } from "@/lib/player/continue-playback";
import {
  restorablePlaybackSubtitleChoice,
  selectPlaybackSubtitle,
} from "@/lib/player/subtitle-choice";
import { emitListToast } from "@/components/lists/list-toast";
import { t } from "@/lib/i18n";
import { getMpvSubtitleFpsGeneration, writeMpvSubtitleFps } from "@/lib/player/mpv-properties";
import { initialDelayForSelectedTrack } from "@/lib/player/subtitle-delay-scope";
import { originalLanguageSubtitlePolicy } from "@/lib/player/original-language-subtitles";
import { audioLanguageOrder } from "@/lib/player/original-audio-language";
import { ORIGINAL_AUDIO_LANG } from "@/lib/player/audio-language";
import { resolveOriginalLanguage } from "@/lib/providers/original-language";
import { tmdbImdbId } from "@/lib/providers/tmdb";
import type { Addon } from "@/lib/addons";
import type { GeneratedSubtitleGroup } from "@/lib/subtitles/types";
import { gatherSubtitleAddons } from "@/lib/subtitles/addon-source";
import { buildStreamIds } from "@/lib/streams/stream-ids";
import type { PlayerSrc } from "@/lib/view";
import type { Settings } from "@/lib/settings";
import { canStartSubtitleAutoload, subtitleSearchImdbId } from "@/lib/subtitles/autoload";
import {
  localSubtitleTakesPrecedence,
  matchesLocalPath,
} from "@/lib/subtitles/local-subtitle-autoload";
import {
  SubtitleAutoloadRunCoordinator,
  subtitleAutoloadLateSelectionAllowed,
  subtitleAutoloadSelectionLeaseValid,
} from "@/lib/subtitles/autoload-run";
import { resolveAnimeSearchCoords } from "@/lib/subtitles/anime-numbering";
import {
  desiredSubtitleIsEmbedded,
  subtitleAutoSelectionSignature,
} from "@/lib/subtitles/track-selection";
import { markAddedSub } from "@/lib/subtitles/added-subs";
import { markImportedSub } from "@/lib/player/imported-subs";
import { bindSubtitleDownloadAuth } from "@/lib/subtitles/provider-auth";
import {
  readRememberedSub,
  rememberedSubAppliesToStream,
  rememberedSubtitleLoadMetadata,
  rememberedSubtitleIsLocal,
  subtitleMediaKey,
  subtitleStreamKey,
} from "@/lib/subtitles/subtitle-memory";

import { useLocalSubtitleAutoload } from "./use-local-subtitle-autoload";

export function useTrackAutoload(params: {
  bridgeRef: RefObject<PlayerBridge | null>;
  bridgeReady: boolean;
  bridgeKey: string | number;
  src: PlayerSrc;
  snap: PlayerSnapshot;
  engine: "html5" | "mpv";
  settings: Settings;
  authKey: string | null;
}) {
  const { bridgeRef, bridgeReady, bridgeKey, src, snap, engine, settings, authKey } = params;
  const playbackActor = capturePlaybackActor();
  const actorKey = JSON.stringify(playbackActor);
  const sourceKey = playbackSourceKey(src);
  const rememberedSession = useMemo(() => {
    const session =
      src.continuation && continuationAppliesToSource(src, src.continuation)
        ? isPlaybackActorCurrent(src.continuation.actor)
          ? src.continuation
          : null
        : readActualPlaybackFor(src);
    // A new picker choice replaces recalled subtitle intent, while audio and timing remain valid.
    return src.subtitlePreselect && session ? { ...session, subtitle: undefined } : session;
  }, [
    sourceKey,
    src.meta.id,
    src.episode?.season,
    src.episode?.episode,
    src.continuation,
    src.subtitlePreselect,
    actorKey,
  ]);
  const rememberedAudio = rememberedSession?.audioTrack;
  const snapRef = useRef(snap);
  snapRef.current = snap;
  const selectedSubtitleId = snap.subtitleTracks.find((track) => track.selected)?.id ?? null;
  const subtitleSelectionStateRef = useRef({
    mediaUrl: src.url,
    selectedId: selectedSubtitleId,
    revision: 0,
  });
  if (subtitleSelectionStateRef.current.mediaUrl !== src.url) {
    subtitleSelectionStateRef.current = {
      mediaUrl: src.url,
      selectedId: selectedSubtitleId,
      revision: 0,
    };
  } else if (subtitleSelectionStateRef.current.selectedId !== selectedSubtitleId) {
    subtitleSelectionStateRef.current.selectedId = selectedSubtitleId;
    subtitleSelectionStateRef.current.revision += 1;
  }

  const [resolvedImdbId, setResolvedImdbId] = useState<string | null>(null);
  const [resolvedImdbVerified, setResolvedImdbVerified] = useState(false);
  const [resolutionSettled, setResolutionSettled] = useState(false);
  useEffect(() => {
    setResolvedImdbId(null);
    setResolvedImdbVerified(false);
    setResolutionSettled(false);
    if (src.imdbId) {
      setResolvedImdbId(src.imdbId);
      setResolvedImdbVerified(src.imdbIdVerified === true);
      setResolutionSettled(true);
      return;
    }
    const raw = src.meta.id ?? "";
    if (raw.startsWith("tt")) {
      setResolvedImdbId(raw);
      setResolvedImdbVerified(true);
      setResolutionSettled(true);
      return;
    }
    if (!settings.tmdbKey) {
      setResolutionSettled(true);
      return;
    }
    let cancelled = false;
    tmdbImdbId(settings.tmdbKey, raw)
      .then((id) => {
        if (cancelled) return;
        setResolvedImdbId(id);
        setResolvedImdbVerified(!!id);
        setResolutionSettled(true);
      })
      .catch(() => {
        if (!cancelled) setResolutionSettled(true);
      });
    return () => {
      cancelled = true;
    };
  }, [src.imdbId, src.imdbIdVerified, src.meta.id, settings.tmdbKey]);

  // "Original" needs the title's language, which Cinemeta omits. Resolve it from
  // IMDb's keyless spoken-language list once, then let the track effect re-run.
  const wantsOriginalAudio =
    settings.preferOriginalAudioLanguage ||
    settings.englishSubsForForeignOriginal ||
    (settings.preferredAudioLangs ?? []).includes(ORIGINAL_AUDIO_LANG);
  const [resolvedOriginal, setResolvedOriginal] = useState<string | null>(null);
  useEffect(() => {
    setResolvedOriginal(null);
    if (src.meta.originalLanguage || !wantsOriginalAudio) return;
    let cancelled = false;
    void resolveOriginalLanguage({
      meta: src.meta,
      imdbId: resolvedImdbId,
      tmdbKey: settings.tmdbKey,
    }).then((lang) => {
      if (!cancelled && lang) setResolvedOriginal(lang);
    });
    return () => {
      cancelled = true;
    };
  }, [
    src.meta.id,
    src.meta.type,
    src.meta.originalLanguage,
    resolvedImdbId,
    wantsOriginalAudio,
    settings.tmdbKey,
  ]);
  const playbackSrc = useMemo(
    () =>
      resolvedOriginal && !src.meta.originalLanguage
        ? { ...src, meta: { ...src.meta, originalLanguage: resolvedOriginal } }
        : src,
    [src, resolvedOriginal],
  );

  const originalAudioLanguage = playbackSrc.meta.originalLanguage ?? null;
  const subtitlePolicy = originalLanguageSubtitlePolicy(
    settings.englishSubsForForeignOriginal,
    originalAudioLanguage,
  );

  const [userAddonsState, setUserAddonsState] = useState<{
    authKey: string | null;
    addons: Addon[] | null;
  }>({ authKey, addons: null });
  const userAddons = userAddonsState.authKey === authKey ? userAddonsState.addons : null;
  useEffect(() => {
    let cancelled = false;
    gatherSubtitleAddons(authKey)
      .then((a) => {
        if (!cancelled) setUserAddonsState({ authKey, addons: a });
      })
      .catch(() => {
        if (!cancelled) setUserAddonsState({ authKey, addons: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [authKey]);

  const refetchRef = useRef<(() => Promise<number>) | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [initialSearches, setInitialSearches] = useState(0);
  const [initialPreflight, setInitialPreflight] = useState({
    mediaUrl: src.url,
    settled: false,
  });
  const [refreshReady, setRefreshReady] = useState(false);
  const [lastAdded, setLastAdded] = useState<number | null>(null);
  const [generated, setGenerated] = useState<GeneratedSubtitleGroup[]>([]);
  const lastAddedTimer = useRef<number | null>(null);
  const clearLastAddedTimer = () => {
    if (lastAddedTimer.current != null) {
      window.clearTimeout(lastAddedTimer.current);
      lastAddedTimer.current = null;
    }
  };
  useEffect(() => {
    refetchRef.current = null;
    setRefreshReady(false);
    setLastAdded(null);
    setRefreshing(false);
    setInitialSearches(0);
    setGenerated([]);
    setInitialPreflight({ mediaUrl: src.url, settled: false });
    clearLastAddedTimer();
  }, [src.url]);

  useEffect(() => {
    if (!refreshReady) {
      publishSubtitleSearch(null);
      return;
    }
    publishSubtitleSearch({
      status: refreshing || initialSearches > 0 ? "searching" : "idle",
      lastAdded,
      hints: streamHintsOf(src),
      generated,
      refresh: () => {
        if (!refetchRef.current || refreshing) return;
        setRefreshing(true);
        setLastAdded(null);
        clearLastAddedTimer();
        void refetchRef
          .current()
          .then((n) => setLastAdded(n))
          .catch(() => setLastAdded(0))
          .finally(() => {
            setRefreshing(false);
            clearLastAddedTimer();
            lastAddedTimer.current = window.setTimeout(() => setLastAdded(null), 5000);
          });
      },
      dismiss: () => {
        clearLastAddedTimer();
        setLastAdded(null);
      },
    });
    return () => publishSubtitleSearch(null);
  }, [refreshReady, refreshing, initialSearches, lastAdded, generated, src]);

  // What the search stage learned about the playing URL, so a new src object for it keeps both.
  const movieHashRef = useRef<{
    url: string;
    result: Promise<{ videoHash?: string; videoSize?: number }>;
    value?: { videoHash?: string; videoSize?: number };
  } | null>(null);
  const searchCoordsRef = useRef<{
    url: string;
    searchSeason?: number;
    searchEpisode?: number;
  } | null>(null);

  useEffect(() => {
    if (!resolutionSettled) return;
    const searchImdbId = subtitleSearchImdbId(resolvedImdbId, resolvedImdbVerified);
    const hashed = movieHashRef.current?.url === src.url ? movieHashRef.current.value : null;
    const file = subtitleFileQuery(src.streamRef, hashed);
    const coords = searchCoordsRef.current?.url === src.url ? searchCoordsRef.current : null;
    publishSubtitleContext({
      candidateIds: buildStreamIds(
        src.meta.id,
        src.episode,
        searchImdbId ?? null,
        src.meta.behaviorHints?.defaultVideoId ?? null,
      ),
      stremioId: src.meta.id ?? null,
      filename: subtitleStreamFilename(src) ?? null,
      release: subtitleStreamDescriptor(src.streamRef) ?? null,
      videoHash: file.videoHash ?? null,
      videoSize: file.videoSize ?? null,
      ...(coords ? { searchSeason: coords.searchSeason, searchEpisode: coords.searchEpisode } : {}),
    });
    return () => publishSubtitleContext(null);
  }, [resolutionSettled, resolvedImdbId, resolvedImdbVerified, src]);

  const autoSubLoadKeyRef = useRef<string | null>(null);
  const autoSubStagesRef = useRef(new Set<string>());
  const autoSubRunRef = useRef(new SubtitleAutoloadRunCoordinator());
  const autoSubIdRef = useRef<string | null>(null);
  const autoSubSourceRef = useRef<string | null>(null);
  const autoAudioIdRef = useRef<string | null>(null);
  const localSubRef = useLocalSubtitleAutoload({
    actorKey,
    bridgeKey,
    bridgeReady,
    bridgeRef,
    hasRememberedSubtitle:
      rememberedSession?.subtitle != null &&
      (src.continuation != null ||
        rememberedSession.subtitle.external === true ||
        rememberedSession.subtitle.off === true),
    settings,
    snap,
    src,
  });
  useEffect(() => {
    autoSubRunRef.current.invalidate();
    autoSubLoadKeyRef.current = null;
    autoSubSourceRef.current = null;
    autoSubStagesRef.current.clear();
    // The player can unmount without another URL render. Invalidate its lease
    // before late provider results can queue more downloads on the old bridge.
    const coordinator = autoSubRunRef.current;
    return () => {
      coordinator.invalidate();
      autoSubLoadKeyRef.current = null;
    };
  }, [src.url]);
  useEffect(() => {
    if (!resolutionSettled) return;
    // The identity preflight needs a real duration. Audio tracks often appear first,
    // while duration is still zero; starting then permanently records an unmeasurable run.
    // Subtitle providers also compete with the media open for the same connection,
    // so wait until the first frame is on screen before searching.
    const mediaReady = snap.durationSec > 0 && snap.firstFrameReady;
    const enabled = settings.subProvidersEnabled ?? {};
    const readyAddons = enabled.addons === false ? [] : userAddons;
    if (readyAddons == null) return;
    const searchImdbId = subtitleSearchImdbId(resolvedImdbId, resolvedImdbVerified);
    const contentId = searchImdbId ?? src.meta.id;
    if (!canStartSubtitleAutoload({ imdbId: contentId, mediaReady })) {
      if (mediaReady) setInitialPreflight({ mediaUrl: src.url, settled: true });
      return;
    }
    const key = `${contentId}|${src.episode?.season ?? ""}|${src.episode?.episode ?? ""}|${src.url}`;
    const addonSignature = readyAddons
      .map((addon) => addon.transportUrl)
      .sort()
      .join("|");
    const stageKey = `${key}|all|${addonSignature}`;
    if (autoSubStagesRef.current.has(stageKey)) return;
    const subIsAnime =
      !!src.meta.id?.startsWith("kitsu:") ||
      !!src.meta.id?.startsWith("mal:") ||
      (src.meta.genres ?? []).some((g) => g.toLowerCase() === "anime");
    const rawLangs = resolveLangPreference(settings.preferredSubLangs, settings.preferredLanguages);
    const strippedLangs = rawLangs.filter((l) => !isJapanese(l));
    const langs = subIsAnime || strippedLangs.length === 0 ? rawLangs : strippedLangs;
    const candidateIds = buildStreamIds(
      src.meta.id,
      src.episode,
      searchImdbId ?? null,
      src.meta.behaviorHints?.defaultVideoId ?? null,
    );
    autoSubLoadKeyRef.current = key;
    autoSubStagesRef.current.add(stageKey);
    const runLease = autoSubRunRef.current.begin(key);
    const isActive = () =>
      isPlaybackActorCurrent(playbackActor) &&
      autoSubLoadKeyRef.current === key &&
      autoSubRunRef.current.isCurrent(runLease, key);
    setInitialPreflight({ mediaUrl: src.url, settled: false });
    void (async () => {
      const coords = await resolveAnimeSearchCoords({
        isAnime: subIsAnime,
        metaId: src.meta.id,
        imdbId: searchImdbId,
        imdbVerified: resolvedImdbVerified,
        episode: src.episode,
      });
      if (!isActive()) return;
      const animeIds = candidateIds.some((i) => i.startsWith("kitsu:") || i.startsWith("mal:"));
      const imdbEpAligned =
        !animeIds ||
        src.episode?.imdbEpisode == null ||
        src.episode.episode === src.episode.imdbEpisode;
      const searchSeason = coords
        ? coords.season
        : imdbEpAligned
          ? (src.episode?.imdbSeason ?? src.episode?.season)
          : src.episode?.season;
      const searchEpisode = coords
        ? coords.episode
        : imdbEpAligned
          ? (src.episode?.imdbEpisode ?? src.episode?.episode)
          : src.episode?.episode;
      const streamFile = subtitleFileQuery(src.streamRef);
      const publishContext = (file: { videoHash?: string; videoSize?: number }) =>
        publishSubtitleContext({
          candidateIds,
          stremioId: src.meta.id ?? null,
          filename: subtitleStreamFilename(src) ?? null,
          release: subtitleStreamDescriptor(src.streamRef) ?? null,
          videoHash: file.videoHash ?? null,
          videoSize: file.videoSize ?? null,
          searchSeason,
          searchEpisode,
        });
      searchCoordsRef.current = { url: src.url, searchSeason, searchEpisode };
      publishContext(streamFile);
      console.info("[subs/autoload] starting unified stage", {
        imdbId: searchImdbId,
        candidateIds,
        numbering: coords?.mode ?? "default",
        season: searchSeason,
        episode: searchEpisode,
        langs,
      });
      const movieHashStageKey = `${key}|moviehash`;
      // Every provider gets the source's own hash in the first search, so hashing that file again finds nothing new.
      const shouldResolveMovieHash =
        !declaresVideoHash(src) &&
        canResolveVideoHash(src) &&
        !autoSubStagesRef.current.has(movieHashStageKey);
      if (shouldResolveMovieHash) autoSubStagesRef.current.add(movieHashStageKey);
      const movieHashPromise = shouldResolveMovieHash
        ? resolveVideoHash(src, HASH_TIMEOUT_MS)
        : null;
      if (movieHashPromise) {
        movieHashRef.current = { url: src.url, result: movieHashPromise };
        // Published at once, so a panel opened while the first search still runs already sends it.
        void movieHashPromise.then((file) => {
          if (!file.videoHash || !isActive()) return;
          if (movieHashRef.current?.url === src.url) movieHashRef.current.value = file;
          publishContext(file);
        });
      }
      const b = bridgeRef.current;
      if (!b || !isActive()) {
        console.warn("[subs/autoload] no bridge ready, skipping");
        return;
      }
      const base = {
        src,
        allowForcedFallback: subtitlePolicy === "english",
        settings,
        addons: readyAddons,
        langs,
        searchImdbId,
        candidateIds,
        season: searchSeason,
        episode: searchEpisode,
        ...streamFile,
        durationSec: snapRef.current.durationSec,
        getAudioMap: () => {
          const index = snapRef.current.audioTracks.findIndex((track) => track.selected);
          return index >= 0 ? `0:a:${index}` : undefined;
        },
      };
      const selectionLease = {
        revision: subtitleSelectionStateRef.current.revision,
        selectedId: subtitleSelectionStateRef.current.selectedId,
      };
      const shouldAutoSelectForStage = (lateHash: boolean, language?: string) => {
        if (bridgeRef.current?.canAutoSelectSubtitle?.() === false) return false;
        const state = subtitleSelectionStateRef.current;
        const currentTrack = snapRef.current.subtitleTracks.find((track) => track.selected) ?? null;
        const currentSelected = currentTrack?.id ?? null;
        const autoSource = autoSubSourceRef.current;
        const local = localSubRef.current;
        const localSelected = local != null && matchesLocalPath(currentTrack, local.path);
        const currentSelectionIsAutomatic =
          currentSelected != null &&
          (localSelected ||
            currentSelected === autoSubIdRef.current ||
            (autoSource != null &&
              (currentTrack?.originalUrl === autoSource || currentTrack?.url === autoSource)));
        const selectionLeaseValid = subtitleAutoloadSelectionLeaseValid({
          leaseRevision: selectionLease.revision,
          leaseSelectedId: selectionLease.selectedId,
          currentRevision: state.revision,
          currentSelectedId: currentSelected,
          currentSelectionIsAutomatic,
        });
        const stageAllowsSelection =
          !lateHash ||
          subtitleAutoloadLateSelectionAllowed({
            currentSelectedId: currentSelected,
            currentSelectionIsAutomatic,
            autoUpgradeEnabled: settings.subtitleAutoUpgrade,
          });
        const prefs = readPlayerPrefs(src.meta.id);
        const selectionLangs = prefs?.subLang
          ? [prefs.subLang, ...langs.filter((lang) => lang !== prefs.subLang)]
          : langs;
        const keepLocal =
          local != null &&
          (local.pending || localSelected) &&
          localSubtitleTakesPrecedence(
            local.language,
            { lang: language, external: true },
            selectionLangs,
            settings.preferEmbeddedSubs,
            prefs?.subLang,
          );
        // The embedded-source preference must gate downloaded candidates too, or a
        // prepared external track would replace the embedded track Harbor selected
        // from the same preferences moments earlier.
        const keepEmbedded = desiredSubtitleIsEmbedded(
          snapRef.current.subtitleTracks,
          selectionLangs,
          settings.preferEmbeddedSubs,
        );
        return (
          isActive() &&
          !keepLocal &&
          !keepEmbedded &&
          !src.subtitlePreselect &&
          !rememberedSession?.subtitle &&
          !subsOffFor(prefs, settings) &&
          !rememberedSubAppliesToStream(
            readRememberedSub(
              subtitleMediaKey(src.meta.id, src.episode?.season, src.episode?.episode),
            ),
            src.streamRef,
          ) &&
          stageAllowsSelection &&
          selectionLeaseValid
        );
      };
      const shouldAutoSelect = (language?: string) => shouldAutoSelectForStage(false, language);
      const shouldAutoSelectLateHash = (language?: string) =>
        shouldAutoSelectForStage(true, language);
      refetchRef.current = async () => {
        const bridge = bridgeRef.current;
        if (!bridge || !isActive()) return 0;
        const staged = movieHashRef.current?.url === src.url ? movieHashRef.current.result : null;
        const known = staged ? await raceTimeout(staged, REFRESH_HASH_TIMEOUT_MS) : {};
        const movieHash =
          known == null || known.videoHash || declaresVideoHash(src)
            ? known
            : await resolveVideoHash(src, REFRESH_HASH_TIMEOUT_MS);
        if (!isActive()) return 0;
        const skipUrls = new Set(
          (snapRef.current.subtitleTracks ?? []).map((t) => t.url ?? "").filter(Boolean),
        );
        const r = await fetchSubtitlesIntoPlayer({
          ...base,
          ...subtitleFileQuery(src.streamRef, movieHash),
          bridge,
          deep: true,
          skipUrls,
          isActive,
        });
        console.info(`[subs/refresh] found ${r.found}, added ${r.added} new tracks`);
        if (!isActive()) return 0;
        setGenerated(r.generated);
        return r.added;
      };
      setRefreshReady(true);
      setInitialSearches((count) => count + 1);
      const loadedUrls = new Set<string>();
      const passedOverUrls = new Set<string>();
      try {
        const res = await fetchSubtitlesIntoPlayer({
          ...base,
          bridge: b,
          shouldAutoSelect,
          isActive,
        });
        for (const url of res.addedUrls) loadedUrls.add(url);
        for (const url of res.foundUrls) if (!loadedUrls.has(url)) passedOverUrls.add(url);
        if (isActive() && res.selected) autoSubSourceRef.current = res.selected.url;
        if (isActive()) setGenerated(res.generated);
        console.info(`[subs/autoload] unified stage found ${res.found}, added ${res.added} tracks`);
      } finally {
        if (isActive()) {
          setInitialSearches((count) => Math.max(0, count - 1));
          setInitialPreflight({ mediaUrl: src.url, settled: true });
        }
      }

      // Remote hashing is slow, so the first search never waits for it; once ready, the hash stage adds exact matches to the list.
      if (movieHashPromise) {
        void movieHashPromise
          .then(async ({ videoHash, videoSize }) => {
            if (!videoHash || !isActive()) return;
            console.info("[subs/autoload] moviehash ready", { videoSize });
            const bridge = bridgeRef.current;
            if (!bridge) return;
            const skipUrls = new Set([
              ...loadedUrls,
              ...(snapRef.current.subtitleTracks ?? [])
                .map((track) => track.originalUrl ?? track.url ?? "")
                .filter(Boolean),
            ]);
            setInitialSearches((count) => count + 1);
            try {
              const result = await fetchSubtitlesIntoPlayer({
                ...base,
                bridge,
                videoHash,
                videoSize,
                providers: {
                  opensubtitles: enabled.opensubtitles !== false,
                  wyzie: false,
                  addons: true,
                  extras: "hash-only",
                },
                // The first search already sent addons and OpenSubtitles the plain request.
                plainAddonFallback: false,
                shouldAutoSelect: shouldAutoSelectLateHash,
                skipUrls,
                passedOverUrls,
                isActive,
              });
              if (isActive() && result.selected) {
                autoSubSourceRef.current = result.selected.url;
              }
              console.info(
                `[subs/autoload] moviehash stage found ${result.found}, added ${result.added} tracks`,
              );
            } finally {
              if (isActive()) {
                setInitialSearches((count) => Math.max(0, count - 1));
              }
            }
          })
          .catch((error) =>
            console.warn("[subs/autoload] moviehash enrichment failed", {
              error: error instanceof Error ? error.name : "unknown",
            }),
          );
      }
    })().catch((error) => {
      console.warn("[subs/autoload] unified stage failed", {
        error: error instanceof Error ? error.name : "unknown",
      });
      if (isActive()) setInitialPreflight({ mediaUrl: src.url, settled: true });
    });
  }, [
    resolvedImdbId,
    resolvedImdbVerified,
    resolutionSettled,
    subtitlePolicy,
    src,
    snap.audioTracks.length,
    snap.durationSec,
    snap.firstFrameReady,
    userAddons,
    settings,
    bridgeRef,
  ]);

  const autoTrackKeyRef = useRef<string | null>(null);
  const prefsAppliedRef = useRef<string | null>(null);
  useEffect(() => {
    autoSubIdRef.current = null;
    autoAudioIdRef.current = null;
  }, [src.url]);

  const preselectAppliedRef = useRef<string | null>(null);
  useEffect(() => {
    const choice = src.subtitlePreselect;
    if (!choice || rememberedSession?.subtitle) return;
    if (snap.audioTracks.length === 0 && snap.subtitleTracks.length === 0 && snap.durationSec === 0)
      return;
    if (preselectAppliedRef.current === src.url) return;
    // Fetch and prepare preselected external subtitles after the first frame
    // so that work does not compete with opening the media.
    if (!snap.firstFrameReady) return;
    preselectAppliedRef.current = src.url;
    if (choice.off) {
      bridgeRef.current?.setSubtitleTrack(null);
      return;
    }
    if (choice.url) {
      const url = choice.url;
      void bridgeRef.current
        ?.addSubtitle(url, choice.lang, choice.title, true, choice.metadata)
        ?.then((ok) => {
          if (ok) markAddedSub(url);
        });
    }
  }, [
    src.url,
    src.subtitlePreselect,
    snap.audioTracks.length,
    snap.subtitleTracks,
    snap.durationSec,
    snap.firstFrameReady,
    bridgeRef,
    rememberedSession,
  ]);
  const subRestoreWaitRef = useRef<{ key: string; startedAt: number } | null>(null);
  const subRestoreLogRef = useRef<string | null>(null);
  const subRestoreSelectRef = useRef<{
    key: string;
    attempts: number;
    attemptedAt: number;
  } | null>(null);
  const subRestoreAddRef = useRef<{ key: string; pending: boolean } | null>(null);
  const subRestoreTimerRef = useRef<{ id: number; dueAt: number } | null>(null);
  const [subRestoreTick, setSubRestoreTick] = useState(0);
  const embeddedRestoreRef = useRef<string | null>(null);
  // A reload of the same address starts with the file's own tracks again. Measured against the
  // choice made before it, those would count as picked by the viewer.
  const tracksReloading =
    snap.status === "loading" && !snap.audioTracks.length && !snap.subtitleTracks.length;
  useEffect(() => {
    if (!tracksReloading) return;
    autoSubIdRef.current = null;
    autoAudioIdRef.current = null;
    autoTrackKeyRef.current = null;
    embeddedRestoreRef.current = null;
  }, [tracksReloading]);
  useEffect(() => {
    subRestoreWaitRef.current = null;
    subRestoreLogRef.current = null;
    subRestoreSelectRef.current = null;
    subRestoreAddRef.current = null;
    if (subRestoreTimerRef.current != null) {
      window.clearTimeout(subRestoreTimerRef.current.id);
      subRestoreTimerRef.current = null;
    }
    setSubRestoreTick(0);
    return () => {
      if (subRestoreTimerRef.current != null) {
        window.clearTimeout(subRestoreTimerRef.current.id);
        subRestoreTimerRef.current = null;
      }
    };
  }, [src.url, actorKey]);
  useEffect(() => {
    if (!isPlaybackActorCurrent(playbackActor)) return;
    if (src.continuation && !isPlaybackActorCurrent(src.continuation.actor)) return;
    if (src.subtitlePreselect && !rememberedSession?.subtitle) return;
    if (settings.englishSubsForForeignOriginal) return;
    const mediaKey = subtitleMediaKey(src.meta.id, src.episode?.season, src.episode?.episode);
    const memory = readRememberedSub(mediaKey);
    const remembered = rememberedSession?.subtitle
      ? restorablePlaybackSubtitleChoice(rememberedSession.subtitle, memory, {
          mediaKey,
          streamKey: subtitleStreamKey(src.streamRef),
        })
      : memory;
    if (!remembered) return;
    if (!rememberedSubAppliesToStream(remembered, src.streamRef)) return;
    const mediaReady =
      snap.firstFrameReady ||
      snap.audioTracks.length > 0 ||
      snap.subtitleTracks.length > 0 ||
      snap.durationSec > 0;
    if (!mediaReady) return;
    const bridge = bridgeRef.current;
    if (!bridge) return;
    if (bridge.canAutoSelectSubtitle?.() === false) return;
    if (remembered.off) {
      if (snap.subtitleTracks.some((t) => t.selected)) bridge.setSubtitleTrack(null, "restore");
      autoSubIdRef.current = null;
      return;
    }

    // Let native preload apply embedded selections; fall back to track restoration after the first frame.
    if (!snap.firstFrameReady) return;
    const scheduleRestoreCheck = (delayMs: number) => {
      const dueAt = Date.now() + Math.max(0, delayMs);
      const current = subRestoreTimerRef.current;
      if (current != null && current.dueAt <= dueAt) return;
      if (current != null) window.clearTimeout(current.id);
      const id = window.setTimeout(
        () => {
          subRestoreTimerRef.current = null;
          setSubRestoreTick((tick) => tick + 1);
        },
        Math.max(0, delayMs),
      );
      subRestoreTimerRef.current = { id, dueAt };
    };

    if (rememberedSession?.subtitle?.external && !remembered.source) {
      const track = selectPlaybackSubtitle(snap.subtitleTracks, rememberedSession.subtitle);
      if (track) {
        if (!track.selected) bridge.setSubtitleTrack(track.id, "restore");
        autoSubIdRef.current = track.id;
        subRestoreWaitRef.current = null;
        return;
      }
      // Its download starts with the first frame, so it is lost only once that had its time.
      const waitKey = `${src.url}|unavailable-subtitle`;
      if (subRestoreWaitRef.current?.key !== waitKey)
        subRestoreWaitRef.current = { key: waitKey, startedAt: Date.now() };
      const waited = Date.now() - subRestoreWaitRef.current.startedAt;
      if (waited <= 12_000) {
        scheduleRestoreCheck(12_000 - waited + 1);
      } else if (subRestoreLogRef.current !== "unavailable-subtitle") {
        subRestoreLogRef.current = "unavailable-subtitle";
        emitListToast(t("The saved subtitle could not be restored. Choose a subtitle."), "error");
      }
      return;
    }

    if (remembered.source) {
      const source = remembered.source;
      const restoreKey = [
        src.url,
        remembered.streamKey ?? "",
        remembered.subId ?? "",
        remembered.provider ?? "",
        remembered.release ?? "",
        source,
      ].join("|");
      const norm = (v?: string | null) => normalizeLang(v ?? "");
      const bySubId = () =>
        remembered.subId && !rememberedSubtitleIsLocal(remembered)
          ? snap.subtitleTracks.find(
              (t) =>
                t.subId === remembered.subId &&
                (!remembered.provider || t.provider === remembered.provider) &&
                (!remembered.lang || norm(t.lang) === norm(remembered.lang)),
            )
          : undefined;
      const sameSource = (t: (typeof snap.subtitleTracks)[number]) =>
        [t.url, t.originalUrl, t.externalFilename].some(
          (url) => url != null && url.replace(/\\/g, "/") === source.replace(/\\/g, "/"),
        );
      // Release names can identify several different subtitle files. A cached
      // selection must restore its own bytes, not an earlier search result.
      const existing = snap.subtitleTracks.find(sameSource) ?? bySubId();
      if (!existing && subRestoreLogRef.current !== restoreKey) {
        subRestoreLogRef.current = restoreKey;
        console.info("[subs/restore] no match yet", {
          remembered: {
            lang: remembered.lang,
            subId: remembered.subId,
            provider: remembered.provider,
            release: remembered.release,
            title: remembered.title,
            matchConfidence: remembered.matchConfidence,
          },
          externalCandidates: snap.subtitleTracks
            .filter((t) => t.external)
            .map((t) => ({
              id: t.id,
              subId: t.subId,
              lang: t.lang,
              provider: t.provider,
              release: t.release,
              title: t.title,
              matchScore: t.matchScore,
              matchConfidence: t.matchConfidence,
            })),
        });
      }
      if (existing) {
        subRestoreWaitRef.current = null;
        subRestoreAddRef.current = null;
        if (existing.selected) {
          subRestoreSelectRef.current = null;
          autoSubIdRef.current = existing.id;
          if (remembered.imported && remembered.title) markImportedSub(remembered.title);
          else markAddedSub(source);
          return;
        }
        const selectionKey = `${restoreKey}|${existing.id}`;
        const previous = subRestoreSelectRef.current;
        const attempts = previous?.key === selectionKey ? previous.attempts : 0;
        const elapsed =
          previous?.key === selectionKey ? Date.now() - previous.attemptedAt : Infinity;
        if (attempts < 4 && elapsed >= 750) {
          console.info("[subs/restore] selecting remembered track", {
            id: existing.id,
            subId: existing.subId,
            via: sameSource(existing) ? "source" : "subId",
            release: existing.release,
            title: existing.title,
            matchConfidence: existing.matchConfidence,
            attempt: attempts + 1,
          });
          subRestoreSelectRef.current = {
            key: selectionKey,
            attempts: attempts + 1,
            attemptedAt: Date.now(),
          };
          bridge.setSubtitleTrack(existing.id, "restore");
        }
        if (attempts < 4) scheduleRestoreCheck(750);
        return;
      }
      subRestoreSelectRef.current = null;
      if (subRestoreWaitRef.current?.key !== restoreKey) {
        subRestoreWaitRef.current = { key: restoreKey, startedAt: Date.now() };
        subRestoreAddRef.current = null;
      }
      const waited = Date.now() - (subRestoreWaitRef.current?.startedAt ?? Date.now());
      const addNow = remembered.imported === true || waited > 12_000;
      if (!addNow) {
        scheduleRestoreCheck(12_000 - waited + 1);
        return;
      }
      if (subRestoreAddRef.current?.key === restoreKey) return;
      subRestoreAddRef.current = { key: restoreKey, pending: true };
      console.info("[subs/restore] re-adding remembered sub from source", {
        lang: remembered.lang,
        provider: remembered.provider,
        release: remembered.release,
        imported: remembered.imported === true,
      });
      void (async () => {
        const rememberedApiKey =
          remembered.downloadAuthKind === "subsource-api-key"
            ? settings.subsourceApiKey
            : remembered.downloadAuthKind === "subdl-api-key"
              ? settings.subdlApiKey
              : null;
        const downloadAuth = await bindSubtitleDownloadAuth(
          remembered.downloadAuthKind,
          rememberedApiKey,
        );
        if (
          !isPlaybackActorCurrent(playbackActor) ||
          bridgeRef.current !== bridge ||
          subRestoreAddRef.current?.key !== restoreKey
        )
          return false;
        return bridge.addSubtitle(
          source,
          remembered.lang,
          remembered.title,
          true,
          rememberedSubtitleLoadMetadata(remembered, downloadAuth),
          "restore",
        );
      })()
        .then((ok) => {
          if (
            !isPlaybackActorCurrent(playbackActor) ||
            bridgeRef.current !== bridge ||
            subRestoreAddRef.current?.key !== restoreKey
          )
            return;
          subRestoreAddRef.current = { key: restoreKey, pending: false };
          if (!ok) {
            if (rememberedSession?.subtitle)
              emitListToast(
                t("The saved subtitle could not be restored. Choose a subtitle."),
                "error",
              );
            return;
          }
          if (remembered.imported && remembered.title) markImportedSub(remembered.title);
          else markAddedSub(source);
          setSubRestoreTick((tick) => tick + 1);
        })
        .catch(() => {
          if (
            !isPlaybackActorCurrent(playbackActor) ||
            bridgeRef.current !== bridge ||
            subRestoreAddRef.current?.key !== restoreKey
          )
            return;
          subRestoreAddRef.current = { key: restoreKey, pending: false };
          if (rememberedSession?.subtitle)
            emitListToast(
              t("The saved subtitle could not be restored. Choose a subtitle."),
              "error",
            );
        });
      return;
    }

    if (snap.discoveringCaptions) return;
    if (snap.subtitleTracks.length === 0 && !snap.firstFrameReady) return;
    if (embeddedRestoreRef.current === src.url) return;
    const want = rememberedSession?.subtitle
      ? selectPlaybackSubtitle(snap.subtitleTracks, rememberedSession.subtitle)
      : memory
        ? pickRememberedEmbedded(snap.subtitleTracks, memory)
        : undefined;
    if (want) {
      embeddedRestoreRef.current = src.url;
      if (!want.selected) bridge.setSubtitleTrack(want.id, "restore");
      autoSubIdRef.current = want.id;
    } else if (
      rememberedSession?.subtitle &&
      snap.firstFrameReady &&
      subRestoreLogRef.current !== "unavailable-embedded-subtitle"
    ) {
      subRestoreLogRef.current = "unavailable-embedded-subtitle";
      if (snap.subtitleTracks.some((track) => track.selected))
        bridge.setSubtitleTrack(null, "restore");
      emitListToast(t("The saved subtitle could not be restored. Choose a subtitle."), "error");
    }
  }, [
    src.url,
    src.meta.id,
    src.episode,
    src.subtitlePreselect,
    snap.audioTracks.length,
    snap.subtitleTracks,
    snap.durationSec,
    snap.firstFrameReady,
    bridgeRef,
    subRestoreTick,
    snap.discoveringCaptions,
    settings.subsourceApiKey,
    settings.subdlApiKey,
    rememberedSession,
    actorKey,
  ]);
  useEffect(() => {
    if (engine !== "mpv") return;
    bridgeRef.current?.setAudioDevice?.(settings.audioDevice);
  }, [engine, settings.audioDevice, bridgeRef]);
  useEffect(() => {
    const subIdSig =
      subtitleAutoSelectionSignature(snap.subtitleTracks) +
      (snap.discoveringCaptions ? "|pending" : "");
    const audioIdSig = JSON.stringify(
      snap.audioTracks.map((track) => [playbackAudioChoice(track), track.label, track.default]),
    );
    const preferenceSig = JSON.stringify([
      settings.preferredAudioLangs,
      settings.preferredSubLangs,
      settings.preferredLanguages,
      settings.preferEmbeddedSubs,
      settings.subtitleAutoUpgrade,
      settings.forcedSubsWhenNativeAudio,
      settings.subtitlesOffByDefault,
      settings.trackBlockWords,
      settings.preferOriginalAudioLanguage,
      settings.englishSubsForForeignOriginal,
      subtitlePolicy,
    ]);
    const key = `${src.url}|${audioIdSig}|${subIdSig}|${preferenceSig}|${playbackSrc.meta.originalLanguage ?? ""}|${snap.firstFrameReady ? 1 : 0}`;
    if (autoTrackKeyRef.current === key) return;
    if (snap.audioTracks.length === 0 && snap.subtitleTracks.length === 0) return;
    autoTrackKeyRef.current = key;
    bridgeRef.current?.setAudioNormalize(settings.audioNormalize);
    bridgeRef.current?.setAudioProfile?.(settings.audioProfile);

    const prefs = readPlayerPrefs(src.meta.id);
    const base = trackPreferences(playbackSrc, settings, prefs);
    const audioLangs = audioLanguageOrder(
      base.audioLangs,
      settings.preferOriginalAudioLanguage ? originalAudioLanguage : null,
      prefs?.audioLang,
    );
    const subLangs = subtitlePolicy === "english" ? ["en"] : base.subLangs;
    const allow = base.allow;

    let effAudio: (typeof snap.audioTracks)[number] | null = null;
    if (snap.audioTracks.length > 0) {
      const cur = snap.audioTracks.find((t) => t.selected) ?? null;
      const userPicked =
        cur != null && autoAudioIdRef.current != null && cur.id !== autoAudioIdRef.current;
      if (userPicked) {
        effAudio = cur;
      } else {
        const want =
          // A known choice is explicit user intent, even if its title matches
          // an automatic-selection exclusion such as "commentary".
          selectPlaybackAudio(snap.audioTracks, rememberedAudio) ??
          pickPreferredAudio(allow(snap.audioTracks), audioLangs);
        effAudio = want ?? cur;
        if (want) {
          if (!cur || cur.id !== want.id) bridgeRef.current?.setAudioTrack(want.id);
          autoAudioIdRef.current = want.id;
        }
      }
    }
    const subsOff = rememberedSession?.subtitle
      ? rememberedSession.subtitle.off === true
      : subtitlePolicy === "normal"
        ? subsOffFor(prefs, settings)
        : subtitlePolicy === "off";
    if (subsOff && bridgeRef.current?.canAutoSelectSubtitle?.() !== false) {
      if (snap.subtitleTracks.some((t) => t.selected))
        bridgeRef.current?.setSubtitleTrack(null, "automatic");
    } else if (
      // Native preload already selected embedded tracks. Keep late external
      // choices and fallback selection off the first-frame critical path.
      snap.firstFrameReady &&
      !(settings.preferEmbeddedSubs && snap.discoveringCaptions) &&
      bridgeRef.current?.canAutoSelectSubtitle?.() !== false &&
      (settings.englishSubsForForeignOriginal ||
        !rememberedSubAppliesToStream(
          readRememberedSub(
            subtitleMediaKey(src.meta.id, src.episode?.season, src.episode?.episode),
          ),
          src.streamRef,
        )) &&
      !src.subtitlePreselect &&
      !rememberedSession?.subtitle &&
      snap.subtitleTracks.length > 0 &&
      subLangs.length > 0
    ) {
      const current = snap.subtitleTracks.find((t) => t.selected) ?? null;

      const local = localSubRef.current;
      const localSelected = local != null && matchesLocalPath(current, local.path);
      const userPicked =
        current != null &&
        !localSelected &&
        autoSubIdRef.current != null &&
        current.id !== autoSubIdRef.current;
      const lockedToAuto =
        current != null &&
        !localSelected &&
        autoSubIdRef.current != null &&
        !settings.subtitleAutoUpgrade;
      if (!userPicked && !lockedToAuto) {
        const want = pickAutomaticSubtitle(
          snap.subtitleTracks,
          effAudio,
          subLangs,
          subtitlePolicy === "english"
            ? { ...settings, forcedSubsWhenNativeAudio: false, preferEmbeddedSubs: true }
            : settings,
          allow,
          subtitlePolicy === "english",
        );
        const keepLocal =
          local != null &&
          (local.pending || localSelected) &&
          localSubtitleTakesPrecedence(
            local.language,
            want,
            subLangs,
            settings.preferEmbeddedSubs,
            prefs?.subLang,
          );
        if (want && !keepLocal) {
          if (want.id !== current?.id) bridgeRef.current?.setSubtitleTrack(want.id, "automatic");
          autoSubIdRef.current = want.id;
        } else if (subtitlePolicy === "english" && current) {
          bridgeRef.current?.setSubtitleTrack(null, "automatic");
          autoSubIdRef.current = null;
        }
      }
    }

    if (prefsAppliedRef.current !== src.meta.id) {
      prefsAppliedRef.current = src.meta.id;
      const savedRate = typeof prefs?.rate === "number" ? prefs.rate : null;
      const wanted = savedRate ?? settings.defaultPlaybackSpeed ?? 1;
      if (Number.isFinite(wanted) && wanted > 0 && Math.abs(wanted - snap.rate) > 0.001) {
        bridgeRef.current?.setRate(wanted);
      }
    }
  }, [
    engine,
    src.url,
    src.meta.id,
    snap.audioTracks,
    snap.subtitleTracks,
    snap.rate,
    snap.firstFrameReady,
    snap.discoveringCaptions,
    settings,
    rememberedAudio,
    rememberedSession,
    playbackSrc.meta.originalLanguage,
    subtitlePolicy,
  ]);

  const audioRestoreWarningRef = useRef<string | null>(null);
  useEffect(() => {
    if (!rememberedAudio || !snap.firstFrameReady) return;
    // mpv can clear its track list at natural EOF; that is not a failed restore.
    if (snap.status === "ended" || snap.audioTracks.length === 0) return;
    const current = snap.audioTracks.find((track) => track.selected);
    if (current && autoAudioIdRef.current && current.id !== autoAudioIdRef.current) return;
    if (selectPlaybackAudio(snap.audioTracks, rememberedAudio)) return;
    if (audioRestoreWarningRef.current === src.url) return;
    audioRestoreWarningRef.current = src.url;
    emitListToast(
      t("The saved audio track could not be restored. Choose an audio track."),
      "error",
    );
  }, [src.url, snap.status, snap.firstFrameReady, snap.audioTracks, rememberedAudio]);

  const delaysAppliedRef = useRef<{ url: string; bridge: PlayerBridge } | null>(null);
  useEffect(() => {
    if (snap.status === "idle" || snap.status === "loading") {
      delaysAppliedRef.current = null;
      return;
    }
    if (src.continuation && !isPlaybackActorCurrent(src.continuation.actor)) return;
    if (snap.durationSec === 0 && snap.audioTracks.length === 0 && snap.subtitleTracks.length === 0)
      return;
    const bridge = bridgeRef.current;
    if (
      !bridge ||
      (delaysAppliedRef.current?.url === src.url && delaysAppliedRef.current.bridge === bridge)
    )
      return;
    delaysAppliedRef.current = { url: src.url, bridge };
    if (rememberedSession?.audioDelaySec != null)
      bridge.setAudioDelay(rememberedSession.audioDelaySec);
  }, [
    src.url,
    src.meta.id,
    src.continuation,
    snap.status,
    snap.durationSec,
    snap.audioTracks.length,
    snap.subtitleTracks.length,
    rememberedSession,
    bridgeRef,
  ]);

  const subtitleFpsAppliedRef = useRef<string | null>(null);
  useEffect(() => {
    if (snap.status === "loading" || snap.status === "idle") {
      subtitleFpsAppliedRef.current = null;
      return;
    }
    const saved = rememberedSession?.subtitle;
    const mediaKey = subtitleMediaKey(src.meta.id, src.episode?.season, src.episode?.episode);
    const choice =
      saved &&
      restorablePlaybackSubtitleChoice(saved, readRememberedSub(mediaKey), {
        mediaKey,
        streamKey: subtitleStreamKey(src.streamRef),
      });
    if (engine !== "mpv" || choice?.fpsOverride == null || choice.off) return;
    if (
      !Number.isFinite(choice.fpsOverride) ||
      (choice.fpsOverride !== 0 && (choice.fpsOverride < 1 || choice.fpsOverride > 240))
    )
      return;
    const selected = snap.subtitleTracks.find((track) => track.selected);
    if (!selected || selectPlaybackSubtitle(snap.subtitleTracks, choice)?.id !== selected.id)
      return;
    const bridge = bridgeRef.current;
    if (!bridge || bridge.canAutoSelectSubtitle?.() === false) return;
    const key = `${src.url}|${selected.id}|${choice.fpsOverride}`;
    if (subtitleFpsAppliedRef.current === key) return;
    subtitleFpsAppliedRef.current = key;
    const isCurrent = () => {
      const currentSelected = snapRef.current.subtitleTracks.find((track) => track.selected);
      return (
        !!currentSelected &&
        isPlaybackActorCurrent(playbackActor) &&
        bridgeRef.current === bridge &&
        bridge.canAutoSelectSubtitle?.() !== false &&
        selectPlaybackSubtitle(snapRef.current.subtitleTracks, choice)?.id === currentSelected.id
      );
    };
    if (!isCurrent()) return;
    void writeMpvSubtitleFps(
      choice.fpsOverride === 0 ? "default" : choice.fpsOverride,
      getMpvSubtitleFpsGeneration(),
      isCurrent,
    ).catch(() => {
      if (isCurrent())
        emitListToast(t("The saved subtitle timing could not be restored."), "error");
    });
  }, [engine, src.url, snap.status, snap.subtitleTracks, rememberedSession, actorKey, bridgeRef]);

  const currentSubtitle = snap.subtitleTracks.find((track) => track.selected) ?? null;
  useEffect(() => {
    // A manual offset may belong to an external subtitle; never leak it to
    // another track after an automatic subtitle switch.
    if (!snap.firstFrameReady) return;
    const prefs = readPlayerPrefs(src.meta.id);
    const manualDelay = rememberedSession?.subDelaySec ?? prefs?.subDelaySec;
    const savedKind = rememberedSession?.subtitle
      ? rememberedSession.subtitle.external
        ? "external"
        : "embedded"
      : prefs?.subDelayTrackKind;
    bridgeRef.current?.setSubDelay(
      initialDelayForSelectedTrack(currentSubtitle, manualDelay, savedKind),
    );
  }, [
    src.url,
    src.meta.id,
    src.episode?.season,
    src.episode?.episode,
    src.playbackTraceId,
    src.attempt,
    snap.firstFrameReady,
    currentSubtitle?.id,
    currentSubtitle?.external,
    rememberedSession,
    bridgeRef,
  ]);

  useEffect(() => {
    if (settings.englishSubsForForeignOriginal) return;
    if (
      !(rememberedSession?.subtitle
        ? rememberedSession.subtitle.off === true
        : subsOffFor(readPlayerPrefs(src.meta.id), settings))
    )
      return;
    const selected = snap.subtitleTracks.find((t) => t.selected);
    if (selected) bridgeRef.current?.setSubtitleTrack(null, "automatic");
  }, [src.meta.id, snap.subtitleTracks, settings, rememberedSession]);

  return {
    resolvedImdbId,
    resolvedImdbVerified,
    resolutionSettled,
    subtitleSearchActive: refreshing || initialSearches > 0,
    subtitlePreflightSettled: initialPreflight.mediaUrl === src.url && initialPreflight.settled,
  };
}

function isLoopback(url: string): boolean {
  return /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])[:/]/i.test(url);
}

function canResolveVideoHash(src: PlayerSrc): boolean {
  return !!src.url && !src.url.startsWith("blob:") && !isLoopback(src.url);
}

function declaresVideoHash(src: PlayerSrc): boolean {
  return !!src.streamRef?.videoHash && !!src.streamRef.videoSize;
}

/** The hash stage waits for the first search anyway, so a slow server gets this long. */
const HASH_TIMEOUT_MS = 8_000;
/** Someone pressed refresh and is waiting. */
const REFRESH_HASH_TIMEOUT_MS = 1_800;

function raceTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);
}

async function resolveVideoHash(
  src: PlayerSrc,
  timeoutMs: number,
): Promise<{ videoHash?: string; videoSize?: number }> {
  if (!canResolveVideoHash(src)) return {};
  try {
    const mh = await raceTimeout(
      invoke<{ hash: string; size: number }>("compute_moviehash", {
        url: src.url,
        headers: src.headers,
        // Only the played file's exact size may seed the hash; a torrent's whole-pack size would not.
        size: src.streamRef?.videoSize ?? undefined,
      }),
      timeoutMs,
    );
    if (mh?.hash) return { videoHash: mh.hash, videoSize: mh.size };
  } catch {
    return {};
  }
  return {};
}
