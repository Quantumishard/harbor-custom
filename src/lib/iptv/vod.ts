import type { IptvChannel, IptvPlaylist } from "./types";
import { classifyChannel } from "./vod-classify";
import { cleanTitle, extractYear, parseSeriesEpisode, showTitleFromEpisode } from "./vod-title";

export type VodMovie = {
  id: string;
  title: string;
  year: number | null;
  logo: string | null;
  group: string | null;
  url: string;
  playlistId: string;
  playlistName: string;
};

export type VodEpisode = {
  season: number;
  episode: number;
  title: string;
  url: string;
  logo: string | null;
  durationSec?: number | null;
  plot?: string | null;
};

export type VodSeries = {
  id: string;
  title: string;
  logo: string | null;
  group: string | null;
  playlistId: string;
  playlistName: string;
  episodes: VodEpisode[];
  seasons: number[];
  xtreamSeriesId?: string;
};

export type VodLibrary = { movies: VodMovie[]; series: VodSeries[] };

export function isExternalPlaylistId(id: string): boolean {
  return id.startsWith("iptv:") || id.startsWith("vod:");
}

// Marks count as letters: in Hindi or Thai they alone can tell two titles apart.
function norm(s: string): string {
  const key = s
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "");
  return key || s.trim();
}

/** The id saved progress was stored under before titles in other scripts were kept apart ("am-lie"). */
function legacySlug(show: string): string {
  return show
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Counts how many series of a playlist share a legacy id, so ids don't depend on channel order. */
function legacySlugCounts(shows: Iterable<string>): Map<string, number> {
  const titles = new Map([...shows].map((show) => [norm(show), legacySlug(show)]));
  const counts = new Map<string, number>();
  for (const slug of titles.values()) counts.set(slug, (counts.get(slug) ?? 0) + 1);
  return counts;
}

/** A series keeps its legacy id while no other title could own it. */
function seriesSlug(show: string, counts: Map<string, number>): string {
  const legacy = legacySlug(show);
  return legacy && counts.get(legacy) === 1 ? legacy : norm(show);
}

function numberFallbackEpisodes(episodes: VodEpisode[]): void {
  const fallback = episodes.filter((e) => e.episode === 0);
  if (fallback.length === 0) return;
  fallback.sort((a, b) => a.url.localeCompare(b.url));
  fallback.forEach((e, i) => {
    e.episode = i + 1;
  });
}

export function buildVodLibrary(
  playlists: Iterable<IptvPlaylist>,
  names: Map<string, string>,
): VodLibrary {
  const movies: VodMovie[] = [];
  const movieSeen = new Set<string>();
  const seriesMap = new Map<string, VodSeries>();

  for (const pl of playlists) {
    const plName = names.get(pl.id) ?? pl.name;
    const episodes: { ch: IptvChannel; show: string; xtreamSeriesId?: string }[] = [];
    for (const ch of pl.channels) {
      const kind = classifyChannel(ch);
      if (kind === "live") continue;

      if (kind === "movie") {
        const title = cleanTitle(ch.name);
        const year = extractYear(ch.name);
        const dedupe = `${pl.id}|${norm(title)}|${year ?? ""}`;
        if (movieSeen.has(dedupe)) continue;
        movieSeen.add(dedupe);
        movies.push({
          id: `vod:${ch.id}`,
          title,
          year,
          logo: ch.logo,
          group: ch.group,
          url: ch.url,
          playlistId: pl.id,
          playlistName: plName,
        });
        continue;
      }

      episodes.push({
        ch,
        show: showTitleFromEpisode(ch.name) || cleanTitle(ch.name),
        xtreamSeriesId: ch.attrs["xtream-series-id"]?.trim() || undefined,
      });
    }

    const xtreamIds = new Set(episodes.map((e) => e.xtreamSeriesId));
    const slugCounts = legacySlugCounts(
      episodes.filter((e) => !e.xtreamSeriesId).map((e) => e.show),
    );
    for (const { ch, show, xtreamSeriesId } of episodes) {
      const key = xtreamSeriesId ? `${pl.id}|xtream:${xtreamSeriesId}` : `${pl.id}|${norm(show)}`;
      let series = seriesMap.get(key);
      if (!series) {
        const titleSlug = seriesSlug(show, slugCounts);
        const slug =
          xtreamSeriesId || (xtreamIds.has(titleSlug) ? `title:${titleSlug}` : titleSlug);
        series = {
          id: `vod:series:${pl.id}:${slug}`,
          title: show,
          logo: ch.logo,
          group: ch.group,
          playlistId: pl.id,
          playlistName: plName,
          episodes: [],
          seasons: [],
          xtreamSeriesId: xtreamSeriesId || undefined,
        };
        seriesMap.set(key, series);
      }
      if (!series.logo && ch.logo) series.logo = ch.logo;
      if (xtreamSeriesId) {
        series.xtreamSeriesId = xtreamSeriesId;
        continue;
      }
      const se = parseSeriesEpisode(ch.name);
      series.episodes.push({
        season: se?.season ?? 1,
        episode: se?.episode ?? 0,
        title: cleanTitle(ch.name),
        url: ch.url,
        logo: ch.logo,
      });
    }
  }

  const series = [...seriesMap.values()];
  for (const s of series) {
    numberFallbackEpisodes(s.episodes);
    s.episodes.sort((a, b) => a.season - b.season || a.episode - b.episode);
    s.seasons = [...new Set(s.episodes.map((e) => e.season))].sort((a, b) => a - b);
  }
  movies.sort((a, b) => a.title.localeCompare(b.title));
  series.sort((a, b) => a.title.localeCompare(b.title));
  return { movies, series };
}
