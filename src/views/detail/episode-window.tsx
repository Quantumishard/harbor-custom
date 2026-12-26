import {
  startTransition,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { queueRowCardUpdate } from "@/components/row";
import { observeWithin } from "@/lib/visibility";

// Keep a direct sibling at every episode's real position. Remote navigation,
// the heatmap and auto-scroll all locate episodes before their controls mount.
export function EpisodeWindow({
  episode,
  episodeId,
  heatmapSeason,
  heatmapEpisode,
  label,
  initial,
  children,
}: {
  episode: number;
  episodeId?: number;
  heatmapSeason?: number | null;
  heatmapEpisode?: number;
  label: string;
  initial: boolean;
  children: () => ReactNode;
}) {
  const [mounted, setMounted] = useState(initial);
  const slot = useRef<HTMLDivElement>(null);
  const height = useRef<number | undefined>(undefined);
  const focus = useRef(false);

  useLayoutEffect(() => {
    if (mounted && focus.current) {
      focus.current = false;
      slot.current?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
    }
  }, [mounted]);

  useEffect(() => {
    const el = slot.current;
    if (!el) return;
    const root = el.closest("main");
    let cancel: (() => void) | undefined;
    // A wider release margin keeps short direction changes warm.
    const stop = observeWithin(
      el,
      mounted ? "4600px 0px" : "2300px 0px",
      (entry) => {
        if (mounted) {
          if (entry.isIntersecting || el.contains(document.activeElement)) return;
          if (entry.boundingClientRect.height) height.current = entry.boundingClientRect.height;
          startTransition(() => setMounted(false));
        } else if (entry.isIntersecting) {
          cancel ??= queueRowCardUpdate(() => setMounted(true));
        } else {
          cancel?.();
          cancel = undefined;
        }
      },
      root,
    );
    return () => {
      stop();
      cancel?.();
    };
  }, [mounted]);

  // Replacing a direct sibling in the list invalidates structural CSS
  // selectors on every following row in webOS Chromium. Keep the sibling
  // stable and change only its contents, including the focusable jump target.
  return (
    <div ref={slot} data-episode-slot="">
      {mounted ? (
        children()
      ) : (
        <div
          data-ep={episode}
          data-epid={episodeId}
          data-heatmap-season={heatmapSeason}
          data-heatmap-episode={heatmapEpisode ?? episode}
          data-episode-list-row
          data-episode-pending=""
          tabIndex={0}
          aria-label={label}
          style={{ height: height.current ?? 153 }}
          onFocus={() => {
            focus.current = true;
            setMounted(true);
          }}
        />
      )}
    </div>
  );
}
