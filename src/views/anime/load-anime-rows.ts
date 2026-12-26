import { EMPTY_ROW, ROW_MIN_VISIBLE, type RowState, type Spec } from "./anime-rows";
import type { Meta } from "@/lib/cinemeta";

type Clock = Pick<Window, "setTimeout" | "clearTimeout">;

function firstPage(metas: Meta[]): RowState {
  return { metas, page: 1, hasMore: metas.length >= ROW_MIN_VISIBLE, ready: true };
}

export function initialAnimeRows(specs: readonly Spec[], warm: boolean) {
  const rows: Record<string, RowState> = {};
  for (const spec of specs) {
    const metas = warm ? spec.fetcher.peek?.(1) : null;
    rows[spec.key] = metas?.length ? firstPage(metas) : EMPTY_ROW;
  }
  return rows;
}

export function loadAnimeRows(
  specs: readonly Spec[],
  publish: (rows: Record<string, RowState>) => void,
  mode: "scene" | "immediate" | "stagger",
  clock: Clock = window,
) {
  let cancelled = false;
  let pending: Record<string, RowState> = {};
  let remaining = specs.length;
  let first: "waiting" | "queued" | "sent" = "waiting";
  let timer = 0;
  function flush() {
    if (timer) clock.clearTimeout(timer);
    timer = 0;
    if (cancelled) return;
    const patch = pending;
    pending = {};
    publish(patch);
  }
  async function fetchRow(spec: Spec) {
    let row: RowState;
    try {
      const metas = await spec.fetcher(1);
      row = firstPage(metas);
    } catch {
      row = { ...EMPTY_ROW, ready: true, failed: true };
    }
    if (cancelled) return;
    pending[spec.key] = row;
    remaining--;
    if (mode !== "scene") return flush();
    // Collect cache hits from the same turn in one layout. A slow provider
    // must never hold up the first usable shelf or reset a pending deadline.
    if (first === "queued") return;
    if (first === "waiting" && row.metas.length) {
      first = "queued";
      queueMicrotask(() => {
        first = "sent";
        flush();
      });
    } else if (!remaining) flush();
    else if (!timer) timer = clock.setTimeout(flush, 500);
  }
  if (mode === "stagger") {
    let index = 0;
    async function batch() {
      const group = specs.slice(index, index + 6);
      index += group.length;
      await Promise.all(group.map(fetchRow));
      if (!cancelled && index < specs.length) timer = clock.setTimeout(batch, 350);
    }
    void batch();
  } else {
    // The provider already serializes network traffic. Cached pages can
    // resolve together even when a preceding row is still on the network.
    for (const spec of specs) void fetchRow(spec);
  }
  return () => {
    cancelled = true;
    if (timer) clock.clearTimeout(timer);
  };
}
