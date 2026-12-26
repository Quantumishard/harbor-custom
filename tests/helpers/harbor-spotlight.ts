import * as React from "react";
import { evaluateModule } from "./module-dom.ts";

export type SpotlightCalls = {
  opened: unknown[];
  saved: string[];
  menus: unknown[];
  /** The priority each wide picture lookup asked for. */
  priorities?: unknown[];
};

/** The wide picture's address, now or later, or an answer per title. */
export type SpotlightWide =
  | string
  | Promise<string | undefined>
  | ((meta: { background?: string }) => Promise<string | undefined>);

const noop = () => {};

/**
 * Harbor's real spotlight card with its imports replaced: opening, saving and the context menu
 * are recorded in `calls`; the wide picture lookup answers `wide`; text is `[key]`.
 */
export function spotlightModule(calls: SpotlightCalls, wide?: SpotlightWide) {
  const saved = new Set<string>();
  const artwork = typeof wide === "function" ? wide : () => Promise.resolve(wide);
  return evaluateModule("src/themes/harbor/harbor-spotlight-card.tsx", {
    "lucide-react": { Check: () => null, Plus: () => null },
    "@/components/icons/play-filled": { Play: () => null },
    "@/components/poster": { usePosterChain: () => ({ src: "poster.jpg", onError: noop }) },
    "@/lib/card-anime": { isCardAnimeId: (id: string) => id.startsWith("mal:") },
    "@/lib/context-menu": {
      useContextMenu: () => ({ open: (_e: unknown, target: unknown) => calls.menus.push(target) }),
    },
    "@/lib/expanding-card-artwork": {
      expandingCardArtworkKey: (meta: { id: string; background?: string }) =>
        `${meta.id}|${meta.background ?? ""}`,
      prepareExpandingCardArtwork: (
        meta: { background?: string },
        _key: unknown,
        priority?: unknown,
      ) => {
        calls.priorities?.push(priority ?? "auto");
        return artwork(meta);
      },
    },
    "@/lib/feed": {
      isSaved: (id: string) => saved.has(id),
      toggleSaved: (id: string) => {
        calls.saved.push(id);
        if (!saved.delete(id)) saved.add(id);
      },
    },
    "@/lib/i18n": { useT: () => (key: string) => `[${key}]` },
    "@/lib/settings": { useSettings: () => ({ settings: { rpdbKey: "", tmdbKey: "" } }) },
    "@/lib/view": {
      useViewActions: () => ({
        openMeta: (meta: unknown, opts: unknown) => calls.opened.push([meta, opts]),
        openManga: noop,
      }),
    },
    "./poster-facts": {
      PosterFacts: ({ score, details }: { score?: string; details?: string[] }) =>
        React.createElement(
          "div",
          { "data-poster-facts": "" },
          [score, ...(details ?? [])].filter(Boolean).join(" "),
        ),
    },
    "./use-card-facts": {
      useHarborCardFacts: (meta: { imdbRating?: string }) => ({
        facts: { score: meta.imdbRating },
        marks: { watched: false, inWatchlist: false, inLocalLibrary: false },
      }),
    },
  });
}
