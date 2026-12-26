import { Star } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { Meta } from "@/lib/cinemeta";
import { pickRandom } from "@/lib/feed/tags";
import { tmdbMovieImages } from "@/lib/providers/tmdb";
import { useSettings } from "@/lib/settings";
import { useLocalizedOverview } from "@/lib/use-localized-overview";
import { useLiveImdbRating } from "@/lib/live-imdb";
import { useT } from "@/lib/i18n";
import { ImdbIcon } from "../icons/imdb-icon";
import type { LightboxState } from "./types";
import { artAtWidth } from "@/lib/image-rung";
import { useTitleContext } from "@/components/context-menu/use-title-context";

export function SidePanel({
  meta,
  activeIndex,
  total,
  onOpenLightbox,
}: {
  meta: Meta;
  activeIndex: number;
  total: number;
  onOpenLightbox: (state: LightboxState) => void;
}) {
  const t = useT();
  const { settings } = useSettings();
  const [loadedStills, setStills] = useState<{ id: string; urls: string[] }>({
    id: meta.id,
    urls: [],
  });
  const stills = loadedStills.id === meta.id ? loadedStills.urls : [];
  const description = useLocalizedOverview(meta);
  const live = useLiveImdbRating(meta);

  useEffect(() => {
    if (!settings.tmdbKey) {
      setStills({ id: meta.id, urls: [] });
      return;
    }
    let cancelled = false;
    tmdbMovieImages(settings.tmdbKey, meta.id)
      .then((urls) => {
        if (cancelled) return;
        setStills({ id: meta.id, urls });
      })
      .catch(() => {
        if (cancelled) return;
        setStills({ id: meta.id, urls: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [meta.id, settings.tmdbKey]);

  const fallbackBackdrop = meta.background ?? meta.poster;

  const tiles = useMemo(() => {
    if (stills.length > 4) return pickRandom(stills, 4, Date.now() ^ stills.length);
    // Compared at one size, because the title's own picture is often one of the stills.
    const seen = new Set<string | undefined>();
    const different = [...stills, fallbackBackdrop].filter((src, i) => {
      if (!src && i > 0) return false;
      const picture = artAtWidth(src, 200);
      return !seen.has(picture) && seen.add(picture);
    });
    return different.length < 4 ? different.slice(0, 1) : different.slice(0, 4);
  }, [stills, fallbackBackdrop]);
  const large = tiles.length === 1;

  const lightboxImages =
    fallbackBackdrop && tiles.includes(fallbackBackdrop) && !stills.includes(fallbackBackdrop)
      ? [...stills, fallbackBackdrop]
      : stills;

  const openAt = (tileSrc: string | undefined) => {
    if (!tileSrc) return;
    const startIndex = lightboxImages.indexOf(tileSrc);
    if (startIndex < 0) return;
    onOpenLightbox({ images: lightboxImages, startIndex, title: meta.name });
  };

  return (
    <aside className="flex flex-col gap-3 self-start rounded-2xl border border-edge-soft bg-elevated/35 p-4">
      <div className="flex flex-col gap-1">
        <h4 className="line-clamp-1 font-display text-[19px] font-medium tracking-tight text-ink">
          {meta.name}
        </h4>
        <span className="text-[12px] uppercase tracking-[0.16em] text-ink-subtle">
          {String(activeIndex + 1).padStart(2, "0")} / {String(total).padStart(2, "0")}
        </span>
      </div>
      {/* One large picture is as tall as two rows of small ones and the gap between them. */}
      <div
        data-css-artwork="stills"
        className={
          large ? "relative pb-[calc((100%-0.5rem)*9/16+0.5rem)]" : "grid grid-cols-2 gap-2"
        }
      >
        {tiles.map((src, i) => (
          <Still
            meta={meta}
            key={`${meta.id}-${i}`}
            src={src}
            large={large}
            expandLabel={t("Expand {title} image", { title: meta.name })}
            onClick={lightboxImages.length > 0 ? () => openAt(src) : undefined}
          />
        ))}
      </div>
      {description && (
        <p dir="auto" className="text-[12.5px] leading-snug text-ink-muted line-clamp-3">
          {description}
        </p>
      )}
      {live.value && (
        <div className="mt-auto flex items-center gap-1.5 rounded-full border border-edge-soft bg-canvas/40 px-2.5 py-1 text-[12px] font-semibold text-ink self-start">
          {live.isImdb ? (
            <ImdbIcon className="h-[12px] w-auto rounded-[2px]" />
          ) : (
            <Star
              className="h-[12px] w-[12px] text-amber-400"
              fill="currentColor"
              strokeWidth={0}
            />
          )}
          <span>{live.value}</span>
          <span className="text-ink-subtle">· {t("Top Rated")}</span>
        </div>
      )}
    </aside>
  );
}

function Still({
  meta,
  src,
  large,
  onClick,
  expandLabel,
}: {
  meta: Meta;
  src: string | undefined;
  large: boolean;
  onClick?: () => void;
  expandLabel: string;
}) {
  const onContextMenu = useTitleContext(meta, src);
  const place = large ? "absolute inset-0 h-full w-full" : "relative aspect-[16/9]";
  if (!src) {
    return <div data-preview-still className={`${place} rounded-md bg-elevated/45`} />;
  }
  if (!onClick) {
    return (
      <div
        onContextMenu={onContextMenu}
        data-preview-still
        className={`${place} overflow-hidden rounded-md border border-edge-soft`}
      >
        <img
          src={src}
          alt=""
          loading="lazy"
          className="absolute inset-0 h-full w-full object-cover"
        />
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      onContextMenu={onContextMenu}
      aria-label={expandLabel}
      data-preview-still
      className={`group/still ${place} overflow-hidden rounded-md border border-edge-soft transition-colors duration-200 hover:border-ink`}
    >
      <img
        src={artAtWidth(src, large ? 300 : 200)}
        alt=""
        loading="lazy"
        className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover/still:scale-[1.04]"
      />
      <div
        aria-hidden
        className="absolute inset-0 bg-canvas/0 transition-colors duration-200 group-hover/still:bg-canvas/20"
      />
    </button>
  );
}
