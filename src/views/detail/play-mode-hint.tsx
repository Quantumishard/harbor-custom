import { X } from "lucide-react";
import { useEffect } from "react";
import { useOnboarding } from "@/lib/onboarding";
import { useSettings } from "@/lib/settings";
import { useView } from "@/lib/view";
import { useT } from "@/lib/i18n";
import { isMobilePhoneLayout, isTvBuild } from "@/lib/platform";

const HINT_MS = 9000;

function usePlayModeHint() {
  const { settings } = useSettings();
  const { isDismissed, dismiss } = useOnboarding();
  return {
    visible: settings.instantPlay && !isDismissed("play-mode-hint"),
    close: () => dismiss("play-mode-hint"),
  };
}

/** Goes around the play button: the first press takes the tip away. */
export function PlayModeHint({ children }: { children: React.ReactNode }) {
  const { visible, close } = usePlayModeHint();
  return (
    <span className="relative inline-flex" onClickCapture={visible ? close : undefined}>
      {children}
    </span>
  );
}

/**
 * The tip, a line of its own under the buttons. Laid over the page it would hide the facts of the
 * title above them or, where the buttons wrap, the buttons below. It takes a part of the empty strip
 * at the end of the hero, so that a long title still has room.
 */
export function PlayModeTip() {
  const t = useT();
  const { openSettings } = useView();
  const { visible, close } = usePlayModeHint();
  const { dismiss } = useOnboarding();

  // A remote can't reach the close button, and a phone has little room.
  useEffect(() => {
    if (!visible || !(isTvBuild() || isMobilePhoneLayout())) return;
    const timer = window.setTimeout(() => dismiss("play-mode-hint"), HINT_MS);
    return () => window.clearTimeout(timer);
  }, [visible, dismiss]);

  if (!visible) return null;
  return (
    <div className="animate-nudge-in relative -mb-8 mt-4 flex w-fit max-w-full items-center gap-2 rounded-xl border border-edge-soft bg-elevated/95 py-1.5 ps-3.5 pe-2 backdrop-blur-md shadow-[0_18px_50px_-20px_rgba(0,0,0,0.65)]">
      <div className="absolute bottom-full start-10 -mb-1.5 h-3 w-3 rotate-45 border-l border-t border-edge-soft bg-elevated/95" />
      <div
        title={t("Switch to Manual in settings if you'd rather pick the source yourself.")}
        className="flex min-w-0 flex-1 items-center gap-3"
      >
        <p className="min-w-0 truncate text-[13px] font-semibold text-ink">
          {t("Auto-loading the best stream")}
        </p>
        <button
          type="button"
          onClick={() => openSettings("player", "play", "Play button behavior")}
          className="shrink-0 text-[12px] font-semibold text-accent transition-colors hover:underline"
        >
          {t("Open settings")}
        </button>
      </div>
      <button
        type="button"
        onClick={close}
        aria-label={t("Dismiss")}
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink-subtle transition-colors hover:bg-raised hover:text-ink"
      >
        <X size={13} />
      </button>
    </div>
  );
}
