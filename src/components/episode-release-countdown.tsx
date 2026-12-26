import { useSyncExternalStore } from "react";
import { episodeReleaseCountdown } from "@/lib/episode-release-countdown";
import { useT } from "@/lib/i18n";

const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
let now = Date.now();

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!timer) {
    now = Date.now();
    timer = setInterval(() => {
      now = Date.now();
      listeners.forEach((notify) => notify());
    }, 60000);
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}

const snapshot = () => now;
const subscribeInactive = () => () => {};

// A retained shelf can subscribe once for all its cells. Use the same clock
// and localized wording as the individual DOM badges.
export function useReleaseLabel(active: boolean) {
  const t = useT();
  const clock = useSyncExternalStore(active ? subscribe : subscribeInactive, snapshot, snapshot);
  return (date: string | null | undefined) => {
    if (!active) return;
    const countdown = episodeReleaseCountdown(date, clock);
    if (!countdown) return;
    if (countdown.kind === "days") {
      return countdown.days === 1 ? t("Tomorrow") : t("In {n} days", { n: countdown.days });
    }
    if (countdown.days > 0) {
      return t("In {d}d {h}h {m}m", {
        d: countdown.days,
        h: countdown.hours,
        m: countdown.minutes,
      });
    }
    if (countdown.hours > 0) return t("In {h}h {m}m", { h: countdown.hours, m: countdown.minutes });
    return t("In {n} min", { n: countdown.minutes });
  };
}

export function releaseTime(
  date: string | null | undefined,
  label: string | undefined,
  className: string,
) {
  if (!label) return null;
  return (
    <time dateTime={date ?? undefined} className={`text-accent tabular-nums ${className}`}>
      {label}
    </time>
  );
}

export function EpisodeReleaseCountdown({
  date,
  className = "text-[12px]",
}: {
  date: string | null | undefined;
  className?: string;
}) {
  const label = useReleaseLabel(episodeReleaseCountdown(date) != null);
  return releaseTime(date, label(date), className);
}
