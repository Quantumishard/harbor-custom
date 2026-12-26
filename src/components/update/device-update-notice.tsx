import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { ArrowUpCircle, X } from "lucide-react";
import { useT } from "@/lib/i18n";
import { useView } from "@/lib/view";
import { useBigPicture } from "@/lib/big-picture";
import { isTvBuild } from "@/lib/platform";
import { isContextReview } from "@/lib/context-review";
import { deviceUpdates } from "@/lib/updater/device-updates";
import { useChromeHidden } from "./use-chrome-hidden";

export function DeviceUpdateNotice() {
  const t = useT();
  const { player, picker, openSettings } = useView();
  const { active: bigPicture } = useBigPicture();
  const { notice } = useSyncExternalStore(
    deviceUpdates.subscribe,
    deviceUpdates.snapshot,
    deviceUpdates.snapshot,
  );
  const [visible, setVisible] = useState(!document.hidden);
  useEffect(() => {
    if (import.meta.env.DEV || isContextReview()) return;
    const check = () => {
      if (!document.hidden && !document.getElementById("harbor-boot"))
        void deviceUpdates.check(false);
    };
    const resume = () => {
      setVisible(!document.hidden);
      check();
    };
    let startup: number;
    const afterBoot = () => {
      if (document.getElementById("harbor-boot")) startup = window.setTimeout(afterBoot, 1000);
      else check();
    };
    startup = window.setTimeout(afterBoot, 5000);
    const timer = window.setInterval(check, 60_000);
    document.addEventListener("visibilitychange", resume);
    return () => {
      window.clearTimeout(startup);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
    };
  }, []);
  const phone = !isTvBuild() && !bigPicture;
  const chromeHidden = useChromeHidden();
  const show = notice && visible && !player && !picker && !(phone && chromeHidden);
  useEffect(() => {
    if (!show) return;
    const timer = window.setTimeout(deviceUpdates.hideNotice, 12000);
    return () => window.clearTimeout(timer);
  }, [show, notice]);
  if (!show) return null;
  if (phone)
    return createPortal(
      <div
        role="status"
        data-device-update-notice
        className="fixed inset-x-4 z-[260] mx-auto flex max-w-[420px] animate-popover-in items-center rounded-2xl border border-accent/30 bg-elevated text-ink shadow-xl"
        style={{
          bottom:
            "calc(1rem + var(--harbor-phone-nav-height, 0px) + var(--harbor-music-dock, 0px) + var(--harbor-viewport-bottom, 0px))",
        }}
      >
        <button
          type="button"
          onClick={() => {
            deviceUpdates.hideNotice();
            openSettings("updates");
          }}
          className="flex min-w-0 flex-1 items-center gap-3 py-3 ps-4 text-start"
        >
          <ArrowUpCircle size={24} className="shrink-0 text-accent" />
          <span className="min-w-0">
            <span className="block text-[15px] font-semibold">
              {t("Harbor {version} available", { version: notice })}
            </span>
            <span className="block text-[13px] text-ink-muted">
              {t("Settings")} → {t("Updates")}
            </span>
          </span>
        </button>
        <button
          type="button"
          onClick={deviceUpdates.hideNotice}
          aria-label={t("Dismiss")}
          className="flex h-12 w-12 shrink-0 items-center justify-center text-ink-subtle"
        >
          <X size={18} />
        </button>
      </div>,
      document.body,
    );
  // Mount inside Big Picture to inherit its live edge margin and remote hint height.
  const root = bigPicture ? document.querySelector("[data-bp-root]") : null;
  return createPortal(
    <div
      role="status"
      data-device-update-notice
      className={`pointer-events-none fixed z-[2147483646] flex max-w-[65vw] items-center gap-4 rounded-2xl border border-accent/30 bg-elevated px-6 py-4 text-ink shadow-xl ${
        bigPicture
          ? "right-[max(20px,calc(var(--bp-safe-x,2vw)+12px))] bottom-[calc(var(--bp-hint-h,8vh)+12px)]"
          : "right-5 bottom-5"
      }`}
    >
      <ArrowUpCircle size={32} className="text-accent" />
      <div>
        <div className="text-[clamp(18px,2.2vh,26px)] font-bold">
          {t("Harbor {version} available", { version: notice })}
        </div>
        <div className="text-[clamp(15px,1.8vh,20px)] text-ink-muted">
          {t("Settings")} → {t("Updates")}
        </div>
      </div>
    </div>,
    root ?? document.body,
  );
}
