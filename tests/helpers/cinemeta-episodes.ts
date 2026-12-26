import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as jsx from "react/jsx-runtime";
import * as episodeAbsolute from "../../src/lib/episode-absolute.ts";
import * as spoilers from "../../src/lib/spoilers.ts";
import * as seasonViewPref from "../../src/lib/season-view-pref.ts";
import * as groups from "../../src/views/detail/episode-groups.ts";

type Layout = "list" | "grid" | "strip";

// Renders `CinemetaEpisodes` from source with its imports mocked. `click(index)` presses the
// episode's row, grid card or strip card and returns what it handed to the series picker.
export function cinemetaEpisodesHarness({
  layout,
  meta,
  props = {},
  settings = {},
  mocks: overrides = {},
}: {
  layout: Layout;
  meta: any;
  props?: Record<string, any>;
  settings?: Record<string, any>;
  mocks?: Record<string, any>;
}) {
  const picked: any[] = [];
  const mocks: Record<string, any> = {
    "react/jsx-runtime": jsx,
    react: {
      useMemo: (fn: any) => fn(),
      useCallback: (fn: any) => fn,
      useEffect() {},
      useRef: (current: any) => ({ current }),
      useState: (initial: any) => [typeof initial === "function" ? initial() : initial, () => {}],
      useSyncExternalStore: () => 0,
    },
    "react-dom": { createPortal() {} },
    "lucide-react": { Check: "Check", ChevronDown: "ChevronDown" },
    "@/components/icons/play-filled": { Play: "Play" },
    "@/components/episode-release-countdown": {
      EpisodeReleaseCountdown: "EpisodeReleaseCountdown",
    },
    "@/components/episode-watched-menu": { EpisodeWatchedMenu: "EpisodeWatchedMenu" },
    "@/lib/manual-watched": {
      manualEpisodeKeys: () => ({ watched: [], unwatched: [] }),
      manualWatchedState: () => undefined,
    },
    "@/components/poster": { Poster: "Poster" },
    "@/lib/spoilers": spoilers,
    "@/lib/season-poster-registry": { setShownSeason() {} },
    "@/lib/settings": {
      useSettings: () => ({
        settings: { episodeLayout: layout, instantPlay: false, ...settings },
        update() {},
      }),
    },
    "@/lib/local-library/use-series-play": {
      useLocalAwareSeriesPlay: () => (input: any) => picked.push(input),
    },
    "@/lib/i18n": { useT: () => (key: string) => key },
    "@/lib/view": { useView: () => ({}) },
    "./episode-details-button": { EpisodeDetailsButton: "EpisodeDetailsButton" },
    "./episode-download-button": { EpisodeDownloadButton: "EpisodeDownloadButton" },
    "./episode-reviews-dialog": { EpisodeReviewsButton: "EpisodeReviewsButton" },
    "./episode-heatmap-utils": { runtimeMinutes: () => null },
    "@/lib/episode-progress": {
      createEpisodeProgressSnapshot: () => ({}),
      getEpisodeProgress: () => ({ ratio: 0, watched: false, startedAt: 0 }),
      resumeDefaultSeason: (_id: any, stats: any) => stats[0]?.seasonNumber ?? 0,
    },
    "@/lib/resume": { readResumeEntry: () => null },
    "@/components/drag-strip": { DragStrip: "DragStrip" },
    "./episode-grid": { EpisodeGrid: "EpisodeGrid" },
    "./episode-grid-card": { EpisodeGridCard: "EpisodeGridCard" },
    "./episode-heatmap-jump": { HEATMAP_JUMP_EXPIRY_MS: 2500, scrollToHeatmapEpisode: () => false },
    "./episode-layout-toggle": { EpisodeLayoutToggle: "EpisodeLayoutToggle" },
    "./season-explorer": { SeasonExplorer: "SeasonExplorer" },
    "./use-season-explorer": {
      useSeasonExplorerView: (options: any) => ({ items: options.items }),
    },
    "./season-stepper": { SeasonStepper: "SeasonStepper" },
    "./use-episode-auto-scroll": { useEpisodeAutoScroll: () => () => {} },
    "@/lib/providers/tvdb": { tvdbLangFromIso1: () => "eng" },
    "@/lib/providers/tmdb/tmdb-client": {
      tmdbLanguageIso: () => "en",
      effectiveTmdbLanguage: () => "en",
    },
    "@/lib/season-name": { seasonPill: () => null },
    "./helpers": { isUpcomingDate: () => false },
    "./episode-groups": groups,
    "@/lib/season-view-pref": seasonViewPref,
    "@/lib/episode-absolute": episodeAbsolute,
    "./episode-rating-badge": { EpisodeRatingBadge: "EpisodeRatingBadge" },
    "./use-episode-imdb-ratings": { useEpisodeImdbRatings: () => new Map() },
    "@/lib/active-profile-id": { isNuvioProviderActive: () => false },
    ...overrides,
  };
  const path = new URL("../../src/views/detail/cinemeta-episodes.tsx", import.meta.url);
  const compiled = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  const exports: Record<string, any> = {};
  new Function("require", "exports", compiled)((id: string) => {
    assert.ok(Object.hasOwn(mocks, id), `Unexpected import: ${id}`);
    return mocks[id];
  }, exports);
  const tree = exports.CinemetaEpisodes({ meta, videos: meta.videos, ...props });
  function nodes(node: any): any[] {
    if (Array.isArray(node)) return node.flatMap(nodes);
    if (!node || typeof node !== "object") return [];
    return [node, ...nodes(node.props?.children)];
  }
  const all = nodes(tree);
  // Rows render once, with the list, as on screen: a click must read what changed since.
  const rowElements = all.filter((n) => n.type === exports.CinemetaEpisodeRow);
  const rows = rowElements.map((row) => nodes(exports.CinemetaEpisodeRow(row.props)));
  return {
    // Whether the episode shows as watched in the current layout.
    shownWatched(index: number): boolean {
      if (layout === "list") return rowElements[index].props.watched;
      const grid = all.find((n) => n.type === "EpisodeGrid");
      if (grid) return grid.props.progressFor(grid.props.episodes[index]).watched;
      return all.filter((n) => n.type === "EpisodeGridCard")[index].props.progress.watched;
    },
    // Renders one row alone, as another list does, and clicks it.
    clickRow(props: Record<string, any>) {
      nodes(exports.CinemetaEpisodeRow({ meta, ...props }))
        .find((n) => n.type === "button")
        .props.onClick();
      return picked.at(-1);
    },
    // `cardResume` is what a grid or strip card passes itself; the list row passes nothing.
    click(index: number, cardResume = false) {
      if (layout === "grid")
        all
          .find((n) => n.type === "EpisodeGrid")
          .props.episodes[index].play({ resume: cardResume });
      else if (layout === "strip")
        all.filter((n) => n.type === "EpisodeGridCard")[index].props.g.play({ resume: cardResume });
      else rows[index].find((n) => n.type === "button").props.onClick();
      return picked.at(-1);
    },
  };
}
