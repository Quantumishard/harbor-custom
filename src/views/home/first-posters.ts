import { releaseSceneImage } from "@/lib/scene/local-artwork";
import { requestPixels } from "@/lib/scene/local-artwork";
import { requestPosterBitmap } from "@/lib/scene/poster-bitmap";
import { bpCardArt } from "../big-picture/bp-art";
import type { SceneRow, SceneItem } from "./scene-model";

export function posterSource(row: SceneRow, item: SceneItem) {
  return (row.wide ? item.meta.background : undefined) || item.meta.poster || item.meta.background;
}

export function firstPosters(row: SceneRow, width: number, create = () => new Image()) {
  const batch = openingPosters([row], [{ w: width }], create);
  // The hero is already visible. Let its first five decodes overlap the
  // ResizeObserver and renderer commit. Speculative batches stay compressed.
  batch.decode();
  return batch;
}

// The episode strip can already be visible when its observer first fires.
// Request only the stills around the initial selection, including on resume.
export function episodePosters(
  row: SceneRow,
  shelf: { w: number; h: number },
  create = () => new Image(),
) {
  const batch = posterBatch(create);
  const start = row.episodes?.start ?? 0;
  const first = Math.max(0, Math.min(start - 2, row.items.length - 5));
  for (let i = first; i < first + 5 && i < row.items.length; i++) {
    const item = row.items[i];
    if (item.episode && !item.artwork) batch.start(row, item, shelf);
  }
  return batch;
}

// Overlap the first network requests with measuring the strip and opening
// the page canvas. A single hero result leaves room for the next shelf.
export function openingPosters(
  rows: readonly SceneRow[],
  shelves: readonly { w: number; h?: number }[],
  create = () => new Image(),
  cached?: (row: number, col: number) => boolean,
  limit = 5,
  opening?: (row: number, col: number) => boolean,
) {
  const batch = posterBatch(create);
  let remaining = limit;
  for (let i = 0; i < rows.length && remaining && i < shelves.length; i++) {
    if (opening && !opening(i, 0)) break;
    const row = rows[i];
    const shelf = shelves[i];
    for (let j = 0; j < row.items.length && remaining; j++) {
      // When geometry is known, spend GPU hits on the next visible
      // shelf instead of fetching columns beyond the right edge.
      if (opening && !opening(i, j)) break;
      const item = row.items[j];
      if (!opening) remaining--;
      if (item.artwork || item.episode || cached?.(i, j)) continue;
      batch.start(row, item, shelf);
      if (opening) remaining = limit - batch.size;
    }
  }
  return batch;
}

type BitmapRequest = NonNullable<ReturnType<typeof requestPosterBitmap>>;

// Search providers can move a title between differently sized shelves while
// the first GPU upload is pending. Reuse its decoded pixels for the repaint.
// take transfers ownership, so expiry cannot close a bitmap being drawn.
export function recentPosterBitmaps(budget = 3 * 1024 * 1024) {
  const entries = new Map<string, { request: BitmapRequest; bytes: number }>();
  let used = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function take(src: string) {
    const hit = entries.get(src);
    if (!hit) return;
    entries.delete(src);
    used -= hit.bytes;
    return hit.request;
  }
  function clear() {
    clearTimeout(timer);
    timer = undefined;
    for (const { request } of entries.values()) request.cancel();
    entries.clear();
    used = 0;
  }
  return {
    take,
    clear,
    has: (src: string) => entries.has(src),
    keep(request: BitmapRequest, image: ImageBitmap) {
      const bytes = image.width * image.height * 4;
      if (!bytes || bytes > budget) {
        request.cancel();
        return;
      }
      take(request.src)?.cancel();
      while (used + bytes > budget || entries.size >= 6) {
        take(entries.keys().next().value!)?.cancel();
      }
      entries.set(request.src, { request, bytes });
      used += bytes;
      clearTimeout(timer);
      timer = setTimeout(clear, 700);
    },
  };
}

// A preparation pass builds a fresh queue for its current catalog and
// geometry. Reuse the chosen CDN size as the decode window advances.
export type QueuedPoster = { row: number; col: number; priority?: number; src?: string };

export function orderPosters(queue: QueuedPoster[], row: number, direction: number) {
  queue.sort((a, b) => {
    const priority = (b.priority ?? 0) - (a.priority ?? 0);
    if (priority) return priority;
    // Keep visible cells first. For prefetch, a newly inserted row behind
    // the user can otherwise displace a whole strip of in-flight posters.
    if (direction && a.priority === 1) {
      const behind = (a.row - row) * direction < 0;
      if (behind !== (b.row - row) * direction < 0) return behind ? 1 : -1;
    }
    return Math.abs(a.row - row) - Math.abs(b.row - row);
  });
}

// Network priority can be stale by the time the worker finishes. Choose
// from the bounded decode queue against the current destination and keep
// completion order within each group. A spare paint slot is for visible
// posters only.
export function takeDecodedPoster<T extends { row: number; col: number }>(
  queue: T[],
  visible?: (row: number, col: number) => boolean,
  visibleOnly = false,
) {
  if (!visible) return queue.shift();
  for (let i = 0; i < queue.length; i++) {
    const card = queue[i];
    if (!visible(card.row, card.col)) continue;
    for (let j = i + 1; j < queue.length; j++) queue[j - 1] = queue[j];
    queue.pop();
    return card;
  }
  if (!visibleOnly) return queue.shift();
}

type SpeculativePosters = {
  take: (src: string) => HTMLImageElement | BitmapRequest | undefined;
};

export function posterBatch(create = () => new Image()) {
  const slots = new Map<string, HTMLImageElement | BitmapRequest>();
  return {
    decode() {
      for (const image of slots.values()) if ("bitmap" in image) void image.bitmap();
    },
    get size() {
      return slots.size;
    },
    start(
      row: SceneRow,
      item: SceneItem,
      shelf: { w: number; h?: number },
      slot?: QueuedPoster,
      speculative?: SpeculativePosters,
    ) {
      const src =
        slot?.src ?? bpCardArt(posterSource(row, item), item.artWidth ?? shelf.w, shelf.h);
      if (slot && !slot.src) slot.src = src;
      if (!src?.startsWith("https://") || slots.has(src)) return;
      const pending = speculative?.take(src) ?? requestPosterBitmap(src);
      if (pending) {
        slots.set(src, pending);
        return;
      }
      const image = create();
      image.decoding = "async";
      image.referrerPolicy = "no-referrer";
      requestPixels(image, src);
      image.src = src;
      slots.set(src, image);
    },
    has(src: string) {
      return slots.has(src);
    },
    // The first Down can reveal parts of two shelves at once. Reserve
    // both for visible and entering columns. Keep the same lead during
    // a forward glide. An idle shelf may have fetched only a few columns
    // before navigation interrupted it. Claim those by URL and start
    // the rest now, without waiting for individual decode slots.
    prime(
      rows: readonly SceneRow[],
      shelves: readonly { w: number; h?: number }[],
      queue: readonly QueuedPoster[],
      ahead?: ReadonlyMap<number, SpeculativePosters>,
      advancing = false,
    ) {
      for (let i = 0; i < 16 && slots.size < 16 && queue[i]?.priority; i++) {
        if (!advancing && i >= 8 && queue[i].priority === 1) break;
        const { row, col } = queue[i];
        const item = rows[row]?.items[col];
        if (item && !item.artwork && !item.episode)
          this.start(rows[row], item, shelves[row], queue[i], ahead?.get(row));
      }
    },
    // A new provider can move an existing result to another shelf. Hand
    // off its in-flight decode only until the new visible slots claim it.
    adopt(request: BitmapRequest, limit = 5) {
      if (slots.has(request.src) || slots.size >= limit) return false;
      slots.set(request.src, request);
      return true;
    },
    take(src: string) {
      const image = slots.get(src);
      slots.delete(src);
      return image;
    },
    clear(keep?: ReadonlySet<string>) {
      for (const [src, image] of slots) {
        if (keep?.has(src)) continue;
        slots.delete(src);
        if ("bitmap" in image) image.cancel();
        else releaseSceneImage(image);
      }
    },
  };
}

// Start at the next unmounted shelf, never a whole catalog. A partially
// visible last column needs the same lead time as the first.
export function nextShelfPosters(
  row: SceneRow,
  shelf: { w: number; h: number; step: number; pad: number },
  available: number,
  cached: (column: number) => boolean,
  create = () => new Image(),
  idle?: Pick<Window, "requestIdleCallback" | "cancelIdleCallback">,
) {
  const count = Math.min(row.items.length, 8, Math.ceil((available - shelf.pad) / shelf.step));
  const batch = posterBatch(create);
  let column = 0;
  let pending: number | undefined;
  function stop() {
    if (pending !== undefined) idle?.cancelIdleCallback(pending);
    pending = undefined;
  }
  // Even starting a fetch takes a few milliseconds on LG. Keep speculative
  // work out of the first visible frame and yield between requests.
  function advance(deadline?: IdleDeadline) {
    pending = undefined;
    while (column < count) {
      const item = row.items[column];
      if (item.artwork || item.episode || cached(column)) {
        column++;
        continue;
      }
      if (idle && (!deadline || (!deadline.didTimeout && deadline.timeRemaining() < 5))) {
        pending = idle.requestIdleCallback(advance, { timeout: 80 });
        return;
      }
      batch.start(row, item, shelf);
      column++;
      deadline = undefined;
    }
  }
  advance();
  return {
    queued: false,
    get exhausted() {
      return pending === undefined && batch.size === 0;
    },
    take(src: string) {
      // Once mounted, the renderer queues all remaining columns itself.
      stop();
      return batch.take(src);
    },
    clear() {
      stop();
      batch.clear();
    },
  };
}

export function releaseSkippedPosters(
  ahead: Map<number, ReturnType<typeof nextShelfPosters>>,
  selected: number,
) {
  // A jump can skip a strip before it enters the queue. Once queued, keep
  // its requests only until the decoder takes ownership of the last one.
  for (const [row, batch] of ahead) {
    if (batch.queued ? !batch.exhausted : row >= selected) continue;
    batch.clear();
    ahead.delete(row);
  }
}
