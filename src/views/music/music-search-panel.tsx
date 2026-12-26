import { musicVideosAvailable } from "@/lib/music/phone-limits";
import { musicSearchTop } from "@/lib/music/search-ranking";
import { searchPlaybackQueue } from "@/lib/music/search-playback-queue";
import {
  artistIdentityKey,
  primeArtistCandidates,
  resolveArtist,
} from "@/lib/music/artist-authority";
import {
  collapseArtistRows,
  uniqueSearchArtists,
  resolveSearchCollaborations,
} from "@/lib/music/search-artists";
import {
  ChevronLeft,
  Disc3,
  Film,
  Play,
  ListMusic,
  Music2,
  Search,
  UserRound,
  X,
} from "@/components/icons/music-icons";
import { useEffect, useRef, useState } from "react";
import { Poster } from "@/components/poster";
import { appendMusicVideos, searchMusicVideoPage } from "@/lib/music/video-pages";
import { guardMusicSource, useMusicSourceConsent } from "@/lib/music/source-consent";
import { useBlockedArtistFilter } from "@/lib/music/artist-blocks";
import { MusicCatalogRow } from "@/components/music/music-catalog-row";
import {
  MusicSectionEmpty,
  MusicSectionError,
  MusicTrackGridSkeleton,
} from "@/components/music/music-track-grid";
import { useT, useUiLanguage } from "@/lib/i18n";
import { MusicLabelHeader } from "@/components/music/music-label-header";
import type {
  MusicArtistRef,
  MusicCatalogItem,
  MusicSearchResults,
  MusicTrack,
} from "@/lib/music/types";
import { localRow } from "./music-band-types";

const IDENTITY_DEADLINE_MS = 1200;

export function MusicSearchPanel({
  query,
  results,
  error,
  searching,
  onRetry,
  onClear,
  onOpenItem,
  onPlayTrack,
  variant = "search",
  labelId,
}: {
  query: string;
  results: MusicSearchResults | null;
  error: string;
  searching: boolean;
  onRetry: () => void;
  onClear: () => void;
  onOpenItem: (item: MusicCatalogItem, siblings: MusicCatalogItem[]) => void;
  onPlayTrack: (track: MusicTrack, queue: MusicTrack[]) => void;
  variant?: "search" | "genre" | "label";
  labelId?: string;
}) {
  const t = useT();
  const language = useUiLanguage();
  const [category, setCategory] = useState("all");
  const consent = useMusicSourceConsent();
  const videoAllowed = !!consent.acceptedAt && consent.sources.youtube;
  const videoSearch = musicVideosAvailable && variant === "search" && !!query.trim();
  const [videoRetry, setVideoRetry] = useState(0);
  const [videoResult, setVideoResult] = useState<{
    query: string;
    retry: number;
    tracks: MusicTrack[];
    next: string | null;
    error: boolean;
  } | null>(null);
  const [videoMoreBusy, setVideoMoreBusy] = useState(false);
  const [videoMoreError, setVideoMoreError] = useState(false);
  const videoGeneration = useRef(0);
  const videoPaging = useRef(false);
  const currentVideos =
    videoSearch && videoAllowed && videoResult?.query === query && videoResult.retry === videoRetry
      ? videoResult
      : null;
  const videos = useBlockedArtistFilter(
    useBlockedArtistFilter(currentVideos?.tracks ?? [], "show"),
    "play",
  );
  useEffect(() => {
    const generation = ++videoGeneration.current;
    videoPaging.current = false;
    setVideoMoreBusy(false);
    setVideoMoreError(false);
    if (!videoSearch || !videoAllowed) return;
    let live = true;
    void searchMusicVideoPage(query, false, null, videoRetry > 0)
      .then((page) => {
        if (live && generation === videoGeneration.current)
          setVideoResult({ query, retry: videoRetry, ...page, error: false });
      })
      .catch(() => {
        if (live && generation === videoGeneration.current)
          setVideoResult({ query, retry: videoRetry, tracks: [], next: null, error: true });
      });
    return () => {
      live = false;
      videoGeneration.current++;
    };
  }, [query, videoSearch, videoAllowed, videoRetry]);
  const loadMoreVideos = async () => {
    const cursor = currentVideos?.next;
    if (!cursor || videoPaging.current) return;
    const generation = videoGeneration.current;
    videoPaging.current = true;
    setVideoMoreBusy(true);
    setVideoMoreError(false);
    try {
      const page = await searchMusicVideoPage(query, false, cursor, videoMoreError);
      if (generation !== videoGeneration.current) return;
      setVideoResult((previous) =>
        previous && previous.query === query && previous.retry === videoRetry
          ? {
              ...previous,
              tracks: appendMusicVideos(previous.tracks, page.tracks),
              next: page.next,
            }
          : previous,
      );
    } catch {
      if (generation === videoGeneration.current) setVideoMoreError(true);
    } finally {
      if (generation === videoGeneration.current) {
        videoPaging.current = false;
        setVideoMoreBusy(false);
      }
    }
  };
  const [resolvedArtists, setResolvedArtists] = useState<{
    source: MusicSearchResults;
    artists: MusicSearchResults["artists"];
  } | null>(null);
  useEffect(() => {
    if (!results) return;
    let active = true;
    void resolveSearchCollaborations(results.artists, async (name) => {
      const ranking = await resolveArtist(name);
      return ranking.canonical && !ranking.ambiguous ? [ranking.canonical] : [];
    }).then((artists) => {
      if (active) setResolvedArtists({ source: results, artists });
    });
    return () => {
      active = false;
    };
  }, [results]);
  const [settled, setSettled] = useState<{ results: MusicSearchResults } | null>(null);
  const queryRef = useRef(query);
  queryRef.current = query;
  useEffect(() => {
    if (!results) {
      setSettled(null);
      return;
    }
    let active = true;
    const settle = () => {
      if (active) setSettled({ results });
    };
    const groups = new Map<string, MusicArtistRef[]>();
    for (const artist of results.artists) {
      const key = artistIdentityKey(artist.name);
      const group = groups.get(key);
      if (group) group.push(artist);
      else groups.set(key, [artist]);
    }
    const own = artistIdentityKey(queryRef.current);
    for (const [key, refs] of groups) if (key !== own) primeArtistCandidates(key, refs);
    const deadline = window.setTimeout(settle, IDENTITY_DEADLINE_MS);
    void resolveArtist(queryRef.current, { hint: groups.get(own) ?? [] })
      .catch(() => null)
      .then(settle);
    return () => {
      active = false;
      window.clearTimeout(deadline);
    };
  }, [results]);
  const identitySettled = Boolean(results) && settled?.results === results;
  const artistResults = collapseArtistRows(
    uniqueSearchArtists(
      resolvedArtists && resolvedArtists.source === results
        ? resolvedArtists.artists
        : (results?.artists ?? []),
    ),
    language,
    t("music.metadata.deezerFans"),
    artistIdentityKey(query),
  );
  const tracks: MusicCatalogItem[] = (results?.tracks ?? []).map((track) => ({
    kind: "track",
    ...track,
  }));
  const albums: MusicCatalogItem[] = (results?.albums ?? []).map((album) => ({
    kind: "album",
    ...album,
  }));
  const artists: MusicCatalogItem[] = artistResults.map((artist) => ({
    kind: "artist",
    ...artist,
  }));
  const playlists: MusicCatalogItem[] = (results?.playlists ?? []).map((playlist) => ({
    kind: "playlist",
    ...playlist,
  }));
  const total = tracks.length + albums.length + artists.length + playlists.length + videos.length;
  const showVideos = videoSearch && (category === "videos" || (category === "all" && videoAllowed));
  const top = musicSearchTop(results ? { ...results, artists: artistResults } : null, query);
  const categoryCount = (
    {
      tracks: tracks.length,
      albums: albums.length,
      artists: artists.length,
      playlists: playlists.length,
    } as Record<string, number>
  )[category];

  return (
    <section
      data-scroll-anchor="search"
      aria-label={variant === "search" ? t("music.searchResults") : query}
      className="music-search-page flex flex-col gap-6"
    >
      <div className="flex items-end justify-between gap-4 border-b border-edge-soft pb-4">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[0.42em] text-ink-subtle">
            {variant === "genre"
              ? t("music.genre.eyebrow")
              : variant === "label"
                ? t("music.label.eyebrow")
                : t("music.searchResults")}
          </p>
          <h2
            className="mt-2 truncate font-semibold text-[32px] font-medium leading-tight tracking-tight text-ink"
            title={query}
          >
            {query}
          </h2>
          {variant !== "search" && (
            <p className="mt-1 text-[13px] text-ink-subtle">
              {t(variant === "label" ? "music.label.roster" : "music.genre.tagged", { query })}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {results && variant === "search" && (
            <span className="hidden text-[13px] text-ink-subtle sm:inline">
              {t("music.search.resultCount", { count: total })}
            </span>
          )}
          <button
            type="button"
            data-music-inner-back
            onClick={onClear}
            className="inline-flex h-11 items-center gap-2 rounded-full border border-edge px-4 text-[12px] font-medium text-ink transition-colors duration-200 ease-out hover:bg-elevated"
          >
            {variant !== "search" ? (
              <ChevronLeft size={14} aria-hidden="true" />
            ) : (
              <X size={14} aria-hidden="true" />
            )}
            {variant !== "search" ? t("music.genre.back") : t("music.search.resume")}
          </button>
        </div>
      </div>
      {variant === "label" && labelId && <MusicLabelHeader labelId={labelId} name={query} />}
      <div className="flex flex-wrap gap-2" aria-label={t("music.searchResults")}>
        {[
          ["all", "music.filter.all", total, Search],
          ["artists", "music.search.artists", artists.length, UserRound],
          ["tracks", "music.search.tracks", tracks.length, Music2],
          ["albums", "music.search.albums", albums.length, Disc3],
          ["playlists", "music.search.playlists", playlists.length, ListMusic],
          ...(videoSearch
            ? [
                [
                  "videos",
                  "music.videos.title",
                  currentVideos ? videos.length : videoAllowed ? "…" : 0,
                  Film,
                ],
              ]
            : []),
        ].map(([id, label, count, Icon]) => {
          const Glyph = Icon as typeof Search;
          return (
            <button
              type="button"
              key={String(id)}
              aria-pressed={category === id}
              onClick={() => setCategory(String(id))}
              className={`inline-flex items-center gap-2 rounded-md px-4 py-2.5 text-sm ${category === id ? "bg-ink text-canvas" : "bg-elevated text-ink-muted hover:text-ink"}`}
            >
              <Glyph size={16} />
              {t(String(label))}
              <small className="opacity-65">{String(count)}</small>
            </button>
          );
        })}
      </div>

      {category !== "videos" &&
        (error ? (
          <MusicSectionError message={error} onRetry={onRetry} />
        ) : !results ? (
          <MusicTrackGridSkeleton count={9} />
        ) : total === 0 && !top && !showVideos ? (
          <MusicSectionEmpty label={t("music.searchEmpty")} />
        ) : (
          <>
            {category !== "all" && categoryCount === 0 && (
              <MusicSectionEmpty label={t("music.row.emptyRow")} />
            )}
            {top && category === "all" && (
              <MusicCatalogRow
                row={localRow("search:top", t("music.search.top"), "", "wide", [top])}
                onOpen={(item) => onOpenItem(item, item.kind === "track" ? tracks : [item])}
                onPlay={
                  top.kind === "track"
                    ? (item) => {
                        if (item.kind === "track")
                          onPlayTrack(item, searchPlaybackQueue(item, results?.tracks ?? []));
                      }
                    : undefined
                }
              />
            )}
            {artists.length > 0 &&
              (category === "all" || category === "artists") &&
              (identitySettled ? (
                <MusicCatalogRow
                  row={localRow(
                    "search:artists",
                    t("music.search.artists"),
                    "",
                    "circles",
                    artists,
                  )}
                  onOpen={(item) => onOpenItem(item, artists)}
                />
              ) : (
                <MusicTrackGridSkeleton count={6} />
              ))}
            {tracks.length > 0 && (category === "all" || category === "tracks") && (
              <MusicCatalogRow
                row={localRow("search:tracks", t("music.search.tracks"), "", "trackGrid", tracks)}
                count={tracks.length}
                numbered
                onPlay={(item) =>
                  item.kind === "track"
                    ? onPlayTrack(item, searchPlaybackQueue(item, results?.tracks ?? []))
                    : onOpenItem(item, tracks)
                }
                onOpen={(item) => onOpenItem(item, tracks)}
              />
            )}
            {albums.length > 0 && (category === "all" || category === "albums") && (
              <MusicCatalogRow
                row={localRow("search:albums", t("music.search.albums"), "", "covers", albums)}
                onOpen={(item) => onOpenItem(item, albums)}
                playable
              />
            )}
            {playlists.length > 0 && (category === "all" || category === "playlists") && (
              <MusicCatalogRow
                row={localRow(
                  "search:playlists",
                  t("music.search.playlists"),
                  "",
                  "covers",
                  playlists,
                )}
                onOpen={(item) => onOpenItem(item, playlists)}
                playable
              />
            )}
          </>
        ))}
      {showVideos && (
        <section
          className="flex flex-col gap-3"
          data-music-search-videos
          aria-busy={videoAllowed && !currentVideos}
        >
          <h3 className="text-[20px] font-semibold text-ink">{t("music.videos.title")}</h3>
          {!videoAllowed ? (
            category === "videos" && (
              <button
                type="button"
                className="w-fit rounded-full border border-edge px-4 py-2 text-sm text-ink"
                onClick={() => guardMusicSource("youtube")}
              >
                YouTube · {t("music.row.tryAgain")}
              </button>
            )
          ) : !currentVideos ? (
            <MusicTrackGridSkeleton count={6} />
          ) : currentVideos.error ? (
            <MusicSectionError
              message={t("music.videos.error")}
              onRetry={() => setVideoRetry((n) => n + 1)}
            />
          ) : (
            <>
              {videos.length === 0 && <MusicSectionEmpty label={t("music.videos.empty")} />}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                {(category === "all" ? videos.slice(0, 8) : videos).map((track) => {
                  const item: MusicCatalogItem = { ...track, kind: "track" };
                  return (
                    <button
                      key={track.sourceId ?? track.id}
                      type="button"
                      className="group min-w-0 text-start rounded-lg focus-visible:outline-2 focus-visible:outline-accent"
                      aria-label={t("music.videos.watch", { title: track.title })}
                      onClick={() => onOpenItem(item, [item])}
                    >
                      <span className="relative block aspect-video overflow-hidden rounded-lg bg-elevated">
                        <Poster
                          src={track.artwork}
                          seed={track.id}
                          ratio="landscape"
                          className="h-full w-full"
                          lazy
                        />
                        <span className="absolute inset-0 grid place-items-center bg-black/10 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100">
                          <Play size={24} fill="currentColor" className="text-white" />
                        </span>
                        {track.durationLabel && (
                          <small className="absolute bottom-2 end-2 rounded bg-black/70 px-1.5 py-0.5 text-white">
                            {track.durationLabel}
                          </small>
                        )}
                      </span>
                      <strong className="mt-2 block truncate text-sm text-ink" title={track.title}>
                        {track.title}
                      </strong>
                      <span className="block truncate text-xs text-ink-muted">{track.artist}</span>
                    </button>
                  );
                })}
              </div>
              {category === "all" && (videos.length > 8 || currentVideos.next) && (
                <button
                  type="button"
                  className="w-fit rounded-full border border-edge px-4 py-2 text-sm text-ink"
                  onClick={() => setCategory("videos")}
                >
                  {t("music.videos.title")}
                </button>
              )}
              {category === "videos" && currentVideos.next && (
                <button
                  type="button"
                  disabled={videoMoreBusy}
                  className="w-fit rounded-full border border-edge px-4 py-2 text-sm text-ink disabled:opacity-50"
                  onClick={() => void loadMoreVideos()}
                >
                  {t(
                    videoMoreError
                      ? "common.retry"
                      : videoMoreBusy
                        ? "common.loading"
                        : "music.library.loadMore",
                  )}
                </button>
              )}
            </>
          )}
        </section>
      )}
      {searching && results && (
        <p aria-live="polite" className="text-[13px] text-ink-subtle">
          {t("music.loading")}
        </p>
      )}
    </section>
  );
}
