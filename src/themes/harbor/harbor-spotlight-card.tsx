import { Check, Plus } from "lucide-react";
import { memo, useEffect, useRef, useState, type CSSProperties } from "react";
import { Play } from "@/components/icons/play-filled";
import { usePosterChain } from "@/components/poster";
import { isCardAnimeId } from "@/lib/card-anime";
import type { Meta } from "@/lib/cinemeta";
import { useContextMenu } from "@/lib/context-menu";
import { expandingCardArtworkKey, prepareExpandingCardArtwork } from "@/lib/expanding-card-artwork";
import { isSaved, toggleSaved } from "@/lib/feed";
import { useT } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";
import { useViewActions } from "@/lib/view";
import { PosterFacts } from "./poster-facts";
import { useHarborCardFacts } from "./use-card-facts";

// The wide picture's fade, and a moment more, before the poster behind it is taken away.
const POSTER_LEAVES_MS = 600;
// As tall as its row (Harbor's stylesheet stretches the cell to poster plus caption); never
// lower than a poster. As a size container it never makes the row taller with its own text.
const CARD_SIZE = { height: "100%", minHeight: "var(--row-poster-height)" } as const;

/** A wide picture for one title, or nothing until one is ready (the poster stands in). */
function useWidePicture(meta: Meta, tmdbKey: string): string | undefined {
  const key = expandingCardArtworkKey(meta, tmdbKey);
  const [found, setFound] = useState<{ id: string; url: string } | null>(null);
  // The key names every field the lookup reads; an equal meta in a new object asks nothing new.
  const metaRef = useRef(meta);
  metaRef.current = meta;
  useEffect(() => {
    let cancelled = false;
    const current = metaRef.current;
    // Normal priority, as TvCard asks: the card mounts before its row is on screen, and its
    // picture must not go ahead of the posters the user is looking at.
    void prepareExpandingCardArtwork(current, tmdbKey)
      .then((url) => {
        if (!cancelled && url && url !== current.poster) setFound({ id: current.id, url });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [key, tmdbKey]);
  // By title, not by key: when its data grows, the picture it has stays until the next is ready.
  return found?.id === meta.id ? found.url : undefined;
}

/**
 * A page's own primary and save actions (Home: the hero's Play and library save). Without them
 * the card starts the title and saves to the feed's saved list, as the Anime page does.
 */
export type HarborSpotlightActions = {
  primaryLabel: string;
  onPrimary: () => void;
  saved: boolean;
  saveLabel: string;
  onToggleSave: () => void;
};

/**
 * Harbor's spotlight: the first pick shown large across three columns. One focus stop that opens
 * the title like a poster card; its two buttons are for the mouse only.
 */
export const HarborSpotlightCard = memo(function HarborSpotlightCard({
  meta,
  actions,
}: {
  meta: Meta;
  /** Read by Row for the cell's span; the cell carries it. */
  style?: CSSProperties;
  actions?: HarborSpotlightActions;
}) {
  const { openMeta, openManga } = useViewActions();
  const { open: openContextMenu } = useContextMenu();
  const { settings } = useSettings();
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const poster = usePosterChain(
    settings.rpdbKey,
    meta.id,
    meta.poster,
    meta.type === "series" ? "series" : "movie",
  );
  const wide = useWidePicture(meta, settings.tmdbKey);
  // Both hold the title they are true for.
  const [wideLoaded, setWideLoaded] = useState<string | null>(null);
  const [posterGone, setPosterGone] = useState<string | null>(null);
  const wideShown = !!wide && wideLoaded === meta.id;
  useEffect(() => {
    if (!wideShown) return;
    const timer = setTimeout(() => setPosterGone(meta.id), POSTER_LEAVES_MS);
    return () => clearTimeout(timer);
  }, [wideShown, meta.id]);
  const { facts } = useHarborCardFacts(meta, ref);
  const [, setSavedTick] = useState(0);
  const saved = actions ? actions.saved : isSaved(meta.id);
  const saveLabel = actions
    ? actions.saveLabel
    : saved
      ? t("Remove from saved")
      : t("Save for later");
  const details = [meta.releaseInfo ?? "", ...(meta.genres ?? []).slice(0, 2)];
  const open = () => {
    if (meta.type === "manga") openManga(meta.id);
    else openMeta(meta, isCardAnimeId(meta.id) ? { exact: true } : undefined);
  };
  const onPrimary = actions ? actions.onPrimary : open;
  const onToggleSave = actions
    ? actions.onToggleSave
    : () => {
        toggleSaved(meta.id);
        setSavedTick((n) => n + 1);
      };
  return (
    <div
      ref={ref}
      role="link"
      tabIndex={0}
      data-focusable="true"
      data-harbor-spotlight
      aria-label={meta.name}
      onClick={open}
      onKeyDown={(e) => {
        // Only the card's own key: Enter on a focused inner button is that button's. The
        // shell's focus engine clicks a focused stop on Enter and stops the key first; this
        // covers a page where that engine is not running.
        if (e.target !== e.currentTarget || e.key !== "Enter") return;
        e.preventDefault();
        open();
      }}
      onContextMenu={(e) =>
        openContextMenu(e, { kind: "meta", meta, posterForPicker: poster.defaultSrc })
      }
      className="group relative isolate flex w-full cursor-pointer items-end overflow-hidden rounded-[14px] bg-elevated text-start [container-type:size]"
      style={CARD_SIZE}
    >
      {/* 0.999 makes the picture and its shades one piece that is cut round once. Cut one by one, a
          light picture shines through the shade as a thin line along the corner. */}
      <div aria-hidden className="absolute inset-0 -z-10 overflow-hidden opacity-[0.999]">
        {/* Until there is a wide picture: the poster at the end side, melting into its own blur,
            behind the text, so that the text keeps one place in every state. */}
        {poster.src && posterGone !== meta.id && (
          <>
            <img
              data-spotlight-blur
              src={poster.src}
              alt=""
              decoding="async"
              className="absolute inset-0 h-full w-full scale-[1.3] object-cover [filter:blur(18px)_saturate(1.2)]"
            />
            <img
              data-spotlight-poster
              src={poster.src}
              alt=""
              decoding="async"
              onError={poster.onError}
              className="absolute inset-y-0 end-0 aspect-[2/3] h-full object-cover [mask-image:linear-gradient(to_right,transparent,#000_55%)] rtl:[mask-image:linear-gradient(to_left,transparent,#000_55%)]"
            />
          </>
        )}
        {wide && (
          <img
            data-spotlight-wide
            src={wide}
            alt=""
            decoding="async"
            onLoad={() => setWideLoaded(meta.id)}
            className="absolute inset-0 h-full w-full object-cover transition-opacity duration-500 ease-out motion-reduce:transition-none"
            style={{ opacity: wideShown ? 1 : 0 }}
          />
        )}
        {/* Shade strong enough for light pictures: from the bottom, and from the start side. */}
        <div className="absolute inset-0 bg-[linear-gradient(to_top,#060607f5_0%,#060607cc_38%,#06060766_62%,#06060700_88%)]" />
        <div className="absolute inset-0 bg-[linear-gradient(to_right,#060607b3_0%,#06060700_62%)] rtl:bg-[linear-gradient(to_left,#060607b3_0%,#06060700_62%)]" />
      </div>
      <div className="relative z-[1] min-w-0 flex-1 px-6 py-[22px]">
        <div className="flex max-w-[46ch] flex-col">
          <p className="line-clamp-2 font-display text-[30px] font-bold leading-[1.08] tracking-[-0.025em] text-ink">
            {meta.name}
          </p>
          <PosterFacts
            {...facts}
            details={details}
            className="mt-2.5 gap-x-3.5 text-[12.5px] text-ink-muted"
          />
          {meta.description && (
            <p
              data-spotlight-description
              className="mt-2.5 line-clamp-2 text-[13px] leading-normal text-ink-muted"
            >
              {meta.description}
            </p>
          )}
          <div className="mt-4 flex items-center gap-2.5">
            <button
              type="button"
              tabIndex={-1}
              data-tv-skip
              onClick={(e) => {
                e.stopPropagation();
                onPrimary();
              }}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-ink px-[18px] text-[13.5px] font-semibold text-canvas transition-transform duration-200 hover:scale-[1.03]"
            >
              <Play size={12} fill="currentColor" />
              {actions ? actions.primaryLabel : t("Start Watching")}
            </button>
            <button
              type="button"
              tabIndex={-1}
              data-tv-skip
              onClick={(e) => {
                e.stopPropagation();
                onToggleSave();
              }}
              aria-label={saveLabel}
              title={saveLabel}
              aria-pressed={saved}
              className="flex h-10 w-10 items-center justify-center rounded-full border border-edge bg-[#0606078c] text-ink transition-transform duration-200 hover:scale-[1.05]"
            >
              {saved ? <Check size={17} strokeWidth={2.4} /> : <Plus size={17} strokeWidth={2} />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});
