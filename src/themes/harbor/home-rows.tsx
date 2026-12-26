import { memo, useMemo, type CSSProperties, type ReactElement } from "react";
import type { Meta } from "@/lib/cinemeta";
import { useT } from "@/lib/i18n";
import { useTmdbImdbId } from "@/lib/providers/tmdb";
import { useViewActions } from "@/lib/view";
import { toggleWatchlist, useInWatchlist } from "@/lib/watchlist";
import { HarborSpotlightCard, type HarborSpotlightActions } from "./harbor-spotlight-card";
import { harborHomeRowShape } from "./row-shape";
import { useHarborSpotlight, withSpotlight } from "./spotlight-row";
import { useHarborRows } from "./use-harbor-rows";

/**
 * How Harbor draws one Home row: whether it opens with a spotlight (a main row, by key, not
 * numbered by the user) and whether its numbered form uses Harbor's number card.
 */
export function useHarborHomeRow(
  key: string,
  numerals: boolean,
): { spotlight: boolean; numberCard: boolean } {
  const numberCard = useHarborRows();
  const spotlight = useHarborSpotlight({ shape: harborHomeRowShape(key, { numerals }) });
  return { spotlight, numberCard };
}

/**
 * The Home hero's primary and save actions for one title: Play opens it, the save button adds it
 * to the library (the hero's `toggleWatchlist` entry), with the hero's labels.
 */
function useHomeTitleActions(meta: Meta): HarborSpotlightActions {
  const { openMeta } = useViewActions();
  const t = useT();
  const resolvedImdb = useTmdbImdbId(meta.id);
  const altIds = useMemo(() => [resolvedImdb], [resolvedImdb]);
  const saved = useInWatchlist(meta.id, altIds);
  return useMemo(
    () => ({
      primaryLabel: t("Play"),
      // The hero's call, without the card body's `{ exact: true }` for anime ids. `openMeta`
      // does not read `exact` today, so both open the same page; if it ever does, Play and a
      // click on the card would differ for AniList titles.
      onPrimary: () => openMeta(meta),
      saved,
      saveLabel: saved ? t("In library") : t("Save to library"),
      onToggleSave: () => {
        toggleWatchlist({
          id: meta.id,
          type: meta.type,
          name: meta.name,
          poster: meta.poster,
          imdbId: resolvedImdb,
          addonOrigin: meta.addonOrigin,
          videos: meta.videos,
        });
      },
    }),
    [t, openMeta, meta, saved, resolvedImdb],
  );
}

const HarborHomeSpotlight = memo(function HarborHomeSpotlight({
  meta,
  style,
}: {
  meta: Meta;
  style?: CSSProperties;
}) {
  const actions = useHomeTitleActions(meta);
  return <HarborSpotlightCard meta={meta} style={style} actions={actions} />;
});

/** A Home row's children, its first title as Home's spotlight when `on`. */
export function withHomeSpotlight(
  on: boolean,
  metas: readonly Meta[],
  card: (meta: Meta, index: number) => ReactElement,
): ReactElement[] {
  return withSpotlight(on, metas, card, HarborHomeSpotlight);
}
