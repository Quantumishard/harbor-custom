import { ArrowDownUp, Pause, Play, X } from "lucide-react";
import { useState } from "react";
import { useT } from "@/lib/i18n";
import type { AutoScroll } from "@/lib/manga/use-auto-scroll";

export function AutoScrollControl({
  state,
  update,
  paged,
  disabled = false,
  expanded,
  onExpandedChange,
  hideTrigger = false,
}: {
  state: AutoScroll;
  update: (patch: Partial<AutoScroll>) => void;
  paged: boolean;
  disabled?: boolean;
  hideTrigger?: boolean;
  expanded?: boolean;
  onExpandedChange?: (open: boolean) => void;
}) {
  const t = useT();
  const [localOpen, setLocalOpen] = useState(false);
  const open = expanded ?? localOpen;
  const setOpen = onExpandedChange ?? setLocalOpen;
  const label = paged ? t("Time per page") : t("Scrolling speed");
  return (
    <div data-auto-scroll-control className="contents">
      {!hideTrigger && (
        <button
          type="button"
          aria-label={t("Auto-scroll")}
          title={t("Auto-scroll")}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={`grid h-11 w-11 shrink-0 place-items-center rounded-full bg-elevated/90 ring-1 ring-edge-soft/50 ${state.running ? "text-accent" : "text-ink-muted"}`}
        >
          <ArrowDownUp size={20} />
        </button>
      )}
      {open && (
        <section
          aria-label={t("Auto-scroll controls")}
          className="absolute bottom-full start-0 z-50 mb-2 w-[min(18rem,calc(100vw-2rem))] rounded-2xl bg-elevated/95 p-3 shadow-xl ring-1 ring-edge-soft/60"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-semibold text-ink">{t("Auto-scroll")}</span>
            <button
              type="button"
              aria-label={t("Collapse auto-scroll")}
              onClick={() => setOpen(false)}
              className="grid h-8 w-8 place-items-center rounded-full text-ink-muted"
            >
              <X size={17} />
            </button>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={disabled}
              aria-label={state.running ? t("Pause auto-scroll") : t("Start auto-scroll")}
              aria-pressed={state.running}
              onClick={() => update({ running: !state.running })}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-accent text-canvas disabled:opacity-50"
            >
              {state.running ? <Pause size={18} /> : <Play size={18} />}
            </button>
            <label className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="flex justify-between gap-3 text-xs font-medium text-ink-muted">
                <span>{label}</span>
                <span className="tabular-nums">
                  {paged ? state.interval + " s" : state.speed + " px/s"}
                </span>
              </span>
              <input
                type="range"
                aria-label={label}
                disabled={disabled}
                min={paged ? 2 : 5}
                max={paged ? 30 : 150}
                step={paged ? 1 : 5}
                value={paged ? state.interval : state.speed}
                onChange={(e) =>
                  update(paged ? { interval: +e.target.value } : { speed: +e.target.value })
                }
                className="w-full min-w-0 accent-accent"
              />
            </label>
          </div>
        </section>
      )}
    </div>
  );
}
