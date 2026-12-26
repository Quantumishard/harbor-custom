import { useContextTarget } from "@/lib/context-menu";
import type { ContextAction } from "@/lib/context-actions";
import { PacedImage } from "@/components/paced-image";
import { Check, Download, ImagePlus, MonitorCheck, MonitorX, RotateCcw } from "lucide-react";
import { Play } from "@/components/icons/play-filled";
import { HoverTooltip } from "@/components/hover-tooltip";
import { t } from "@/lib/i18n";

export type GalleryVideo = { ytId: string; name: string; type: string; year?: number };

const VIDEO_THUMB = (ytId: string) => `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`;

function TileButton({
  icon,
  label,
  onClick,
  tone = "default",
  className = "",
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  tone?: "default" | "danger";
  className?: string;
}) {
  return (
    <HoverTooltip label={label} align="center" className="shrink-0">
      <button
        type="button"
        aria-label={label}
        onClick={(e) => {
          e.stopPropagation();
          onClick();
        }}
        className={`flex h-8 w-8 items-center justify-center rounded-full shadow-[0_4px_14px_rgba(0,0,0,0.45)] backdrop-blur-md transition-transform hover:scale-110 active:scale-90 ${
          tone === "danger" ? "bg-red-500/90 text-white hover:bg-red-500" : "bg-canvas/80 text-ink"
        } ${className}`}
      >
        {icon}
      </button>
    </HoverTooltip>
  );
}

export function VideoTile({
  v,
  onPlay,
  onDownload,
}: {
  v: GalleryVideo;
  onPlay: () => void;
  onDownload: () => void;
}) {
  return (
    <div className="group flex w-full flex-col gap-2.5">
      <div className="relative">
        <button
          type="button"
          onClick={onPlay}
          aria-label={v.name}
          className="relative block aspect-video w-full overflow-hidden rounded-xl bg-elevated/40 text-start"
        >
          <PacedImage
            src={VIDEO_THUMB(v.ytId)}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
          <span className="absolute inset-0 flex items-center justify-center bg-canvas/30 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-ink text-canvas">
              <Play size={18} fill="currentColor" />
            </span>
          </span>
        </button>
        <span className="absolute end-2 top-2 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
          <TileButton
            icon={<Download size={15} strokeWidth={2.2} />}
            label={t("Download")}
            onClick={onDownload}
          />
        </span>
      </div>
      <div className="flex flex-col gap-0.5 px-0.5">
        <span className="truncate text-[13.5px] font-semibold text-ink">{v.name}</span>
        <span className="text-[11.5px] text-ink-subtle">{v.year ?? v.type}</span>
      </div>
    </div>
  );
}

export function ImageTile({
  src,
  ratio,
  onOpen,
  onDownload,
  onSetBackdrop,
  onSetShowBackdrop,
  onSetPoster,
  posterPinned = false,
  backdropPinned = false,
  pinnable = false,
  screensaverSaved = false,
  onToggleScreensaver,
}: {
  src: string;
  ratio: "landscape" | "portrait";
  onOpen: () => void;
  onDownload: () => void;
  onSetBackdrop?: () => void;
  onSetShowBackdrop?: () => void;
  onSetPoster?: () => void;
  posterPinned?: boolean;
  backdropPinned?: boolean;
  pinnable?: boolean;
  screensaverSaved?: boolean;
  onToggleScreensaver?: () => void;
}) {
  const contextRef = useContextTarget(() => {
    const actions: ContextAction[] = [];
    if (onSetPoster)
      actions.push({
        id: "artwork:poster",
        label: posterPinned ? t("Reset to default poster") : t("Set as show poster"),
        run: onSetPoster,
      });
    if (onSetShowBackdrop)
      actions.push({
        id: "artwork:backdrop",
        label: backdropPinned ? t("Reset to default backdrop") : t("Set as show backdrop"),
        run: onSetShowBackdrop,
      });
    if (onSetBackdrop)
      actions.push({ id: "artwork:theme", label: t("Set as theme backdrop"), run: onSetBackdrop });
    return {
      kind: "actions",
      id: `artwork:${src}`,
      label: t("Image"),
      navigation: false,
      image: { src, publicUrl: src },
      actions: () => actions,
    };
  });
  const aspect = ratio === "landscape" ? "aspect-video" : "aspect-[2/3]";
  const pinnedLabel = posterPinned ? t("Show poster") : backdropPinned ? t("Show backdrop") : null;
  return (
    <div className="group relative w-full" data-title-backdrop={pinnable ? src : undefined}>
      <button
        ref={contextRef}
        type="button"
        onClick={onOpen}
        className={`block w-full cursor-zoom-in overflow-hidden rounded-xl bg-elevated/40 ${
          posterPinned || backdropPinned ? "ring-2 ring-accent/60" : ""
        }`}
      >
        <PacedImage
          src={src}
          alt=""
          loading="lazy"
          className={`${aspect} w-full object-cover transition-transform duration-300 group-hover:scale-105`}
        />
      </button>
      {pinnedLabel && (
        <span className="pointer-events-none absolute start-2 top-2 flex h-5 items-center gap-1 rounded-full bg-accent/15 px-1.5 text-[9.5px] font-bold uppercase tracking-[0.14em] text-accent ring-1 ring-accent/30 backdrop-blur-sm">
          <Check size={9} strokeWidth={2.6} />
          {pinnedLabel}
        </span>
      )}
      {screensaverSaved && (
        <span className="pointer-events-none absolute bottom-2 start-2 flex h-5 items-center gap-1 rounded-full bg-accent/15 px-1.5 text-[9.5px] font-bold uppercase tracking-[0.14em] text-accent ring-1 ring-accent/30 backdrop-blur-sm">
          <MonitorCheck size={10} strokeWidth={2.4} />
          {t("Screensaver")}
        </span>
      )}
      <span className="absolute end-2 top-2 flex items-center gap-1.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
        {onSetPoster && (
          <TileButton
            icon={
              posterPinned ? (
                <RotateCcw size={15} strokeWidth={2.2} />
              ) : (
                <Check size={15} strokeWidth={2.4} />
              )
            }
            label={posterPinned ? t("Reset to default poster") : t("Set as show poster")}
            onClick={onSetPoster}
          />
        )}
        {onSetShowBackdrop && (
          <TileButton
            icon={
              backdropPinned ? (
                <RotateCcw size={15} strokeWidth={2.2} />
              ) : (
                <Check size={15} strokeWidth={2.4} />
              )
            }
            label={backdropPinned ? t("Reset to default backdrop") : t("Set as show backdrop")}
            onClick={onSetShowBackdrop}
          />
        )}
        {onSetBackdrop && (
          <TileButton
            icon={<ImagePlus size={15} strokeWidth={2.2} />}
            label={t("Set as theme backdrop")}
            onClick={onSetBackdrop}
          />
        )}
        {onToggleScreensaver && (
          <TileButton
            icon={
              screensaverSaved ? (
                <MonitorX size={15} strokeWidth={2.2} />
              ) : (
                <MonitorCheck size={15} strokeWidth={2.2} />
              )
            }
            label={
              screensaverSaved ? t("Remove from screensaver") : t("Add to screensaver (Custom)")
            }
            onClick={onToggleScreensaver}
          />
        )}
        <TileButton
          icon={<Download size={15} strokeWidth={2.2} />}
          label={t("Download")}
          onClick={onDownload}
        />
      </span>
    </div>
  );
}

export function LogoTile({
  src,
  pinned = false,
  onOpen,
  onDownload,
  onSetLogo,
}: {
  src: string;
  pinned?: boolean;
  onOpen: () => void;
  onDownload: () => void;
  onSetLogo?: () => void;
}) {
  const contextRef = useContextTarget(() => ({
    kind: "actions",
    id: `artwork:logo:${src}`,
    label: t("Image"),
    navigation: false,
    image: { src, publicUrl: src },
    actions: () =>
      onSetLogo
        ? [
            {
              id: "artwork:logo",
              label: pinned ? t("Reset to default logo") : t("Set as show logo"),
              run: onSetLogo,
            },
          ]
        : [],
  }));
  return (
    <div className="group relative flex h-[120px] w-full">
      <button
        ref={contextRef}
        type="button"
        onClick={onOpen}
        className={`flex w-full cursor-zoom-in items-center justify-center rounded-xl border p-5 ${
          pinned ? "border-accent/50 bg-canvas/40" : "border-edge-soft bg-canvas/30"
        }`}
      >
        <PacedImage
          src={src}
          alt=""
          loading="lazy"
          className="max-h-full max-w-full object-contain transition-transform duration-300 group-hover:scale-105"
        />
      </button>
      {pinned && (
        <span className="pointer-events-none absolute start-2 top-2 flex h-5 items-center gap-1 rounded-full bg-accent/15 px-1.5 text-[9.5px] font-bold uppercase tracking-[0.14em] text-accent ring-1 ring-accent/30">
          <Check size={9} strokeWidth={2.6} />
          {t("Show logo")}
        </span>
      )}
      <span className="absolute end-2 top-2 flex items-center gap-1.5 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
        {onSetLogo && (
          <TileButton
            icon={
              pinned ? (
                <RotateCcw size={15} strokeWidth={2.2} />
              ) : (
                <Check size={15} strokeWidth={2.4} />
              )
            }
            label={pinned ? t("Reset to default logo") : t("Set as show logo")}
            onClick={onSetLogo}
          />
        )}
        <TileButton
          icon={<Download size={15} strokeWidth={2.2} />}
          label={t("Download")}
          onClick={onDownload}
        />
      </span>
    </div>
  );
}
