import type { MouseEvent } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useT } from "@/lib/i18n";
import { answerNewLook, goBackToOldLook, tryNewLook } from "@/lib/pick-a-look";
import { useSettings } from "@/lib/settings";
import { getThemeById, THEME_PRESETS } from "@/lib/theme";
import { PreviewImage } from "@/views/settings/preview-image";

/** Offers the new look to people who have Harbor already, and then to keep it or to go back. */
export function NewLookCard({ trying }: { trying: boolean }) {
  const t = useT();
  const { settings, update } = useSettings();
  const old = getThemeById(settings.lookBeforeTrying ?? settings.theme.preset)?.name;
  const title = trying ? t("This is the new look") : t("Harbor has a new look");

  const onYes = (e: MouseEvent) => {
    // The buttons stand where the ones before them stood: a double click would answer both.
    if (e.detail > 1) return;
    update(trying ? answerNewLook() : tryNewLook(settings));
  };

  return createPortal(
    // An aside is what the arrow keys reach from any line beside it.
    <aside
      aria-label={title}
      data-new-look-card={trying ? "trying" : "offer"}
      style={{
        bottom:
          "calc(1.25rem + var(--harbor-music-dock, 0px) + var(--harbor-viewport-bottom, 0px))",
      }}
      className="fixed end-5 z-40 w-[372px] max-w-[calc(100vw-2.5rem)] overflow-hidden rounded-2xl border border-edge bg-canvas bg-[linear-gradient(var(--color-elevated),var(--color-elevated))] shadow-[0_24px_70px_rgba(0,0,0,0.5)]"
    >
      {!trying && (
        <PreviewImage
          src={THEME_PRESETS.harbor.previewImage}
          className="block aspect-[16/10] w-full select-none border-b border-edge-soft object-cover object-top"
        />
      )}
      <div className="flex flex-col gap-1 pe-14 ps-5 pt-4">
        <p className="text-[17px] font-semibold text-ink">{title}</p>
        <p aria-live="polite" className="text-[14px] leading-relaxed text-ink-muted">
          {!trying
            ? t("Near black, clear type, and a menu that stays out of the way.")
            : old
              ? t("Look around as long as you like. You can go back to {look}.", { look: old })
              : t("Look around as long as you like. You can go back to your own colors.")}
        </p>
      </div>
      <div className="flex items-center justify-end gap-2 px-5 pb-4 pt-3">
        <button
          type="button"
          onClick={() => update(trying ? goBackToOldLook(settings) : answerNewLook())}
          className="flex h-11 items-center rounded-xl px-4 text-[14px] font-medium text-ink-muted transition-colors hover:bg-raised hover:text-ink"
        >
          {trying ? t("Go back") : t("Not now")}
        </button>
        <button
          type="button"
          onClick={onYes}
          className="flex h-11 items-center rounded-xl bg-accent px-4 text-[14px] font-semibold text-canvas transition-[filter] hover:brightness-105"
        >
          {trying ? t("theme.newLook.keep") : t("Try it on")}
        </button>
      </div>
      <button
        type="button"
        data-tv-skip
        onClick={() => update(answerNewLook())}
        aria-label={t("common.close")}
        className={`absolute end-3 flex h-9 w-9 items-center justify-center rounded-full text-ink-subtle transition-colors hover:bg-raised hover:text-ink ${
          trying ? "top-3" : "top-[calc(372px*10/16+12px)]"
        }`}
      >
        <X size={16} strokeWidth={2.2} />
      </button>
    </aside>,
    document.body,
  );
}
