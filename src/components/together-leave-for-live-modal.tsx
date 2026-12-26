import { createPortal } from "react-dom";
import { useEffect, useRef } from "react";
import { Tv } from "lucide-react";
import { TvMenuKeys } from "@/components/tv-modal-close";
import { useT } from "@/lib/i18n";
import { useView } from "@/lib/view";

export function TogetherLeaveForLiveModal() {
  const { pendingLiveSrc, confirmLeavePartyForLive, cancelLeavePartyForLive } = useView();
  const t = useT();
  if (!pendingLiveSrc) return null;
  return (
    <LeaveForLive
      name={pendingLiveSrc.title || t("this channel")}
      onLeave={confirmLeavePartyForLive}
      onStay={cancelLeavePartyForLive}
    />
  );
}

export function LeaveForLive({
  name,
  onLeave,
  onStay,
}: {
  name: string;
  onLeave: () => void;
  onStay: () => void;
}) {
  const t = useT();
  const stay = useRef<HTMLButtonElement>(null);
  const leave = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Tab") {
        const here = document.activeElement;
        const inside = here === stay.current || here === leave.current;
        if (inside && here !== (e.shiftKey ? stay : leave).current) return;
        e.preventDefault();
        (e.shiftKey ? leave : stay).current?.focus();
        return;
      }
      if (e.key === "Escape") onStay();
      // With the keys on a button of the window, that button answers.
      const on = (e.target as Element | null)?.closest?.('[role="dialog"]');
      if (e.key === "Enter" && !e.repeat && !on) onLeave();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onLeave, onStay]);

  return createPortal(
    <div
      data-back-layer
      className="fixed inset-0 z-[175] flex items-center justify-center bg-black/60 px-6 animate-fade-in"
      onClick={onStay}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("Watch Live TV?")}
        data-tv-focus-scope
        className="w-full max-w-md rounded-2xl border border-edge bg-surface p-6 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.8)] animate-modal-in"
        onClick={(e) => e.stopPropagation()}
      >
        <TvMenuKeys onClose={onStay} />
        <div className="flex items-start gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-elevated text-ink">
            <Tv size={20} strokeWidth={2} />
          </span>
          <div className="flex flex-col gap-1.5">
            <h2 className="text-[17px] font-semibold text-ink">{t("Watch Live TV?")}</h2>
            <p className="text-[14px] leading-relaxed text-ink-muted">
              {t(
                "Live TV can't be synced in a watch party, so playing {name} will leave your party. Everyone else can keep watching together.",
                { name },
              )}
            </p>
          </div>
        </div>
        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            ref={stay}
            type="button"
            onClick={onStay}
            className="inline-flex h-11 items-center rounded-xl border border-edge px-5 text-[14px] font-semibold text-ink-muted transition-colors hover:text-ink"
          >
            {t("Stay in party")}
          </button>
          <button
            ref={leave}
            type="button"
            onClick={onLeave}
            className="inline-flex h-11 items-center rounded-xl bg-ink px-5 text-[14px] font-semibold text-canvas transition-transform hover:scale-[1.02] active:scale-[0.98]"
          >
            {t("Leave & watch live")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
