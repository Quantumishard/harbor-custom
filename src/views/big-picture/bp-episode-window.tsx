import { useMemo, useState, type ReactNode } from "react";
import { isTvBuild } from "@/lib/platform";
import { getBigPictureState, routeKey } from "@/lib/big-picture";
import { readBpRowPosition } from "./bp-restore";
import { BP_DETAIL_TRACK_GAP } from "./detail/bp-detail-chrome";
import { BP_EPISODE_CARD_W } from "./bp-episode-still";

export const BP_EPISODE_WINDOW = 60;

export const BP_EPISODE_GROW_EDGE = 8;

const TV_WINDOW = 18;
const TV_STEP = 12;

export type BpEpisodeWindow = {
  base: number;
  end: number;
  grow: () => void;
  anchor: (index: number) => void;
};

export function useBpEpisodeWindow({
  total,
  reach,
  resetKey,
  savedIndex,
}: {
  total: number;
  reach: number;
  resetKey: string;
  savedIndex: (key: string) => number;
}): BpEpisodeWindow {
  const tv = isTvBuild();
  // Capture once before focus starts changing the row memory. The episodes
  // can arrive later, so resolve the key against the current list below.
  const [saved] = useState(() => {
    if (!tv) return null;
    const { stack } = getBigPictureState();
    const route = stack[stack.length - 1];
    return route && readBpRowPosition(routeKey(route), "episodes");
  });
  const initial = tv ? TV_WINDOW : BP_EPISODE_WINDOW;
  const step = tv ? TV_STEP : BP_EPISODE_WINDOW;
  const [end, setEnd] = useState<number | null>(null);
  const [block, setBlock] = useState(0);
  const [key, setKey] = useState(resetKey);

  const stale = key !== resetKey;
  if (stale) {
    setKey(resetKey);
    setEnd(null);
    setBlock(0);
  }
  const from = stale ? null : end;
  const restored = saved && from === null ? savedIndex(saved) : -1;
  const live = Math.min(
    total,
    tv && from !== null
      ? from
      : Math.max(from ?? initial, reach, restored + BP_EPISODE_GROW_EDGE + 1),
  );
  const base = stale ? 0 : Math.min(block, episodeBlock(live - 1, step));

  return useMemo<BpEpisodeWindow>(
    () => ({
      base,
      end: live,
      grow: () => {
        if (live < total) setEnd((e) => Math.min(total, Math.max(e ?? 0, live + step)));
      },
      anchor: (index) => {
        // Focus belongs to the rail. Only a window boundary should rerender the page.
        const next = episodeBlock(index, step);
        // Restore the leading block and retire distant trailing cards in the
        // same commit. Otherwise a full round trip mounts the entire season.
        if (tv && next < block) setEnd(Math.min(live, index + TV_WINDOW));
        if (next !== block) setBlock(next);
      },
    }),
    [base, live, total, step, tv, block],
  );
}

function episodeBlock(index: number, step: number) {
  return Math.max(0, Math.floor((index - step) / step) * step);
}

export function bpTrackHoldsRing(el: HTMLElement): boolean {
  return el.contains(document.activeElement) || el.querySelector("[data-bp-focus='true']") !== null;
}

// glideBpTrack translates a single strip on webOS. The scroll container
// keeps the final offset, so its paging listener only runs once per glide.
export function BpEpisodeTrack({ children }: { children: ReactNode }) {
  return isTvBuild() ? (
    <div
      data-bp-strip
      className="flex shrink-0"
      style={{ gap: "inherit", willChange: "transform" }}
    >
      {children}
    </div>
  ) : (
    children
  );
}

export function BpEpisodeSpacer({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span
      aria-hidden
      className="shrink-0"
      style={{
        width: `calc(${count} * (${BP_EPISODE_CARD_W} + ${BP_DETAIL_TRACK_GAP}) - ${BP_DETAIL_TRACK_GAP})`,
      }}
    />
  );
}
