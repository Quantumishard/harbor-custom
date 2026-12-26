import { Bookmark, Check } from "lucide-react";
import { memo, useRef } from "react";
import { LocalDot } from "@/components/local-badge";
import { Poster, usePosterChain } from "@/components/poster";
import type { Meta } from "@/lib/cinemeta";
import { useContextMenu } from "@/lib/context-menu";
import {
  hoverPreviewBlur,
  hoverPreviewEnter,
  hoverPreviewFocus,
  hoverPreviewLeave,
} from "@/lib/hover-preview/store";
import { useT } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";
import { useViewActions } from "@/lib/view";
import { captionRoom, captionTitleStyle, NUMBER_CARD } from "./card-caption";
import { PosterFacts } from "./poster-facts";
import { useHarborCardFacts } from "./use-card-facts";

/** Cell width of a chart row: the poster takes two thirds of it, the place the rest. */
export const HARBOR_CHART_MIN = 192;

// The place's room: poster and caption start after it.
const AFTER_PLACE = { paddingInlineStart: `${Math.round(100 - NUMBER_CARD.posterShare * 100)}%` };
const CAPTION = { ...AFTER_PLACE, marginTop: NUMBER_CARD.captionGap };

/**
 * Harbor's chart card: the place as a large number at the start side, the poster over its end,
 * title and facts under the poster. One button, like the Top 10 cards of other themes.
 */
export const HarborRankCard = memo(function HarborRankCard({
  meta,
  place,
}: {
  meta: Meta;
  place: number;
}) {
  const { openMeta } = useViewActions();
  const { open: openContextMenu } = useContextMenu();
  const { settings } = useSettings();
  const t = useT();
  const ref = useRef<HTMLButtonElement>(null);
  const poster = usePosterChain(
    settings.rpdbKey,
    meta.id,
    meta.poster,
    meta.type === "series" ? "series" : "movie",
  );
  const { facts, marks } = useHarborCardFacts(meta, ref);
  const digits = Math.min(3, String(place).length);
  return (
    <button
      ref={ref}
      type="button"
      data-harbor-chart-card
      onClick={() => openMeta(meta)}
      onContextMenu={(e) =>
        openContextMenu(e, { kind: "meta", meta, posterForPicker: poster.defaultSrc })
      }
      onFocus={(e) => hoverPreviewFocus(meta, e.currentTarget)}
      onBlur={(e) => hoverPreviewBlur(e.currentTarget)}
      className="group relative flex w-full min-w-0 flex-col text-start [container-type:inline-size]"
    >
      <div className="relative w-full" style={AFTER_PLACE}>
        <span
          aria-hidden
          data-place-digits={String(digits)}
          data-place-first={place === 1 ? "" : undefined}
          className="harbor-chart-number pointer-events-none absolute start-0 bottom-[-4px] w-1/2 select-none text-center"
        >
          {place}
        </span>
        <div
          data-preview-anchor
          onPointerEnter={(e) => hoverPreviewEnter(meta, e.currentTarget, e.buttons)}
          onPointerLeave={(e) => hoverPreviewLeave(e.currentTarget)}
          className="relative z-[1] transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0.24,1)] motion-safe:group-hover:[transform:translate3d(0,-0.4rem,0)]"
        >
          <Poster
            src={poster.src}
            onError={poster.onError}
            seed={meta.id}
            ratio="portrait"
            className="harbor-card-ring rounded-[var(--poster-radius,12px)] shadow-[-16px_0_24px_-6px_#000] rtl:shadow-[16px_0_24px_-6px_#000]"
          />
          {marks.inWatchlist && settings.watchlistBadge !== "off" && (
            <span
              className="pointer-events-none absolute end-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-canvas/95 text-ink ring-1 ring-edge-soft/70"
              title={t("In your library")}
              aria-label={t("In library")}
            >
              <Bookmark size={11} strokeWidth={2.6} fill="currentColor" />
            </span>
          )}
          {settings.showWatchedBadge && marks.watched && (
            <span
              className="pointer-events-none absolute bottom-1.5 end-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500 text-white ring-1 ring-emerald-300/40"
              title={t("Watched")}
              aria-label={t("Watched")}
            >
              <Check size={12} strokeWidth={3} />
            </span>
          )}
          {settings.showLocalLibraryBadge && marks.inLocalLibrary && (
            <LocalDot title={t("In your local library")} className="bottom-1.5 start-1.5" />
          )}
        </div>
      </div>
      {!settings.hidePosterTitles && (
        <div
          className="min-w-0"
          style={{ ...CAPTION, minHeight: captionRoom(settings.cardTitleScale) }}
        >
          <p
            style={captionTitleStyle(settings.cardTitleScale)}
            className="line-clamp-2 font-semibold text-ink"
          >
            {meta.name}
          </p>
          <PosterFacts {...facts} />
        </div>
      )}
    </button>
  );
});
