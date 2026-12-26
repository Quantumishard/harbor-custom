import { createContext, useMemo, type ReactElement } from "react";
import { scoreStackFace } from "../card-score-stack";
import type { Meta } from "@/lib/cinemeta";
import { useSettings } from "@/lib/settings";
import { isCardAnimeId } from "@/lib/card-anime";
import { useBpSceneMarks } from "@/views/big-picture/use-bp-scene-marks";
import type { SceneItem } from "@/views/home/scene-model";
import { statusBadgeFace } from "../card-status-badges";
import { posterTitle } from "../poster-title";

export const FeedFaces = createContext<ReturnType<typeof useCatalogFaces> | null>(null);
export type ShelfBadge = (meta: Meta) => { key: string; face: ReactElement } | undefined;

export function useCatalogFaces(anime: boolean) {
  const { settings } = useSettings();
  const marks = useBpSceneMarks(anime);
  const {
    hidePosterTitles,
    cardTitleScale,
    showPosterFriendRatings,
    showMalBadge,
    showImdbBadge,
    badgePlacement,
    cardAwardDisplay,
  } = settings;
  return useMemo(() => {
    const template = ({ meta, marks }: SceneItem, _loaded: boolean, badge?: ReactElement) => {
      const animeId = isCardAnimeId(meta.id);
      const score =
        (animeId ? showMalBadge : showImdbBadge && meta.id.startsWith("tt")) && meta.imdbRating;
      return (
        <button className="relative flex w-full min-w-0 flex-col items-stretch gap-2.5 text-start">
          <span
            style={{ aspectRatio: "2 / 3" }}
            className="relative w-full shrink-0 overflow-hidden rounded-[var(--poster-radius,12px)] bg-raised"
          >
            <img alt="" className="absolute inset-0 h-full w-full object-cover" />
            <span data-scene-media className="absolute inset-0" />
            {marks?.label &&
              statusBadgeFace({
                label: marks.label,
                ribbonShift: marks.ribbon?.side === "left",
                intrinsic: true,
              })}
            {score &&
              scoreStackFace({
                badges: [{ kind: "rating", source: animeId ? "mal" : "imdb", value: score }],
                placement: badgePlacement,
              })}
          </span>
          {!hidePosterTitles &&
            posterTitle(
              meta.name,
              cardTitleScale,
              false,
              undefined,
              undefined,
              showPosterFriendRatings,
            )}
          {badge}
        </button>
      );
    };
    const key = [
      hidePosterTitles,
      cardTitleScale,
      showPosterFriendRatings,
      showMalBadge,
      showImdbBadge,
      badgePlacement,
      cardAwardDisplay,
    ].join("/");
    return (lookup?: string, badge?: ReturnType<ShelfBadge>) => {
      const resolveMarks = lookup ? (m: Meta) => marks({ ...m, name: lookup }) : marks;
      const paintKey = lookup ? key + lookup : key;
      if (!badge) return { template, resolveMarks, paintKey };
      return {
        template: (item: SceneItem, loaded: boolean) => template(item, loaded, badge.face),
        resolveMarks,
        paintKey: paintKey + "/badge/" + badge.key,
      };
    };
  }, [
    marks,
    hidePosterTitles,
    cardTitleScale,
    showPosterFriendRatings,
    showMalBadge,
    showImdbBadge,
    badgePlacement,
    cardAwardDisplay,
  ]);
}
