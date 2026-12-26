import { memo, useContext, useEffect, useRef, useState } from "react";
import type { Meta } from "@/lib/cinemeta";
import type { RailDef } from "@/lib/feed";
import { FeedShelf } from "@/components/feed-shelf";
import { LazyMount } from "@/components/lazy-mount";
import { resolveRowScrollRoot, ScrollRootContext } from "@/components/row";
import { useT } from "@/lib/i18n";
import { useViewActions } from "@/lib/view";
import { isTvBuild } from "@/lib/platform";
import { observeWithin } from "@/lib/visibility";

// Memoized, and it takes only its own items rather than the whole deduped map. With the map, one
// rail finishing its load gave every rail a new prop and re-rendered all of them.
export const Rail = memo(function Rail({
  active = true,
  railId,
  allRails,
  items,
  loadMore,
  ensureLoaded,
  titleOverride,
}: {
  active?: boolean;
  railId: string;
  allRails: RailDef[];
  items: Meta[] | null;
  loadMore: (id: string) => void | Promise<unknown>;
  ensureLoaded?: (id: string) => void;
  titleOverride?: string;
}) {
  const { openGrid } = useViewActions();
  const t = useT();
  const root = useContext(ScrollRootContext);
  const element = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [gaveUp, setGaveUp] = useState(false);
  // The next opening and the next loading of the page ask anew.
  useEffect(() => setGaveUp(false), [active, ensureLoaded]);
  useEffect(() => {
    const el = element.current;
    if (!active || !el) return;
    const scrollRoot = resolveRowScrollRoot(root, el);
    if (!scrollRoot) return;
    if (typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    // Fetch metadata ahead of the TV's mount window. Only LazyMount and
    // Row decide when to allocate cards and decode their images.
    const margin = isTvBuild() ? "4400px 0px" : "2400px 0px";
    return observeWithin(el, margin, (entry) => setNear(entry.isIntersecting), scrollRoot);
  }, [active, root]);
  useEffect(() => {
    if (!active || !near) return;
    ensureLoaded?.(railId);
    // Bounded retries for transient failures; successful pages are a no-op.
    const retry = window.setTimeout(() => ensureLoaded?.(railId), 5000);
    const lastRetry = window.setTimeout(() => ensureLoaded?.(railId), 15000);
    const end = window.setTimeout(() => setGaveUp(true), 25000);
    return () => {
      clearTimeout(retry);
      clearTimeout(lastRetry);
      clearTimeout(end);
    };
  }, [active, near, railId, ensureLoaded]);
  const def = allRails.find((r) => r.id === railId);
  if (!def) return null;
  const empty = items ? items.length === 0 : gaveUp;
  const shelf = {
    ...def.shelf,
    title: titleOverride === undefined ? t(def.shelf.title) : titleOverride,
    kicker: def.shelf.kicker ? t(def.shelf.kicker) : def.shelf.kicker,
  };
  return (
    <div
      ref={element}
      data-scroll-anchor={`discover:${railId}`}
      className={empty ? "hidden" : undefined}
      onFocusCapture={() => setNear(true)}
    >
      <LazyMount minHeight={340}>
        <FeedShelf
          shelf={shelf}
          items={items}
          onEndReached={active && near && items !== null ? () => loadMore(railId) : undefined}
          scrollKey={`discover:${railId}`}
          onViewAll={() =>
            openGrid({
              title: shelf.title,
              fetcher: (page) => def.fetch(page),
              initial: items ?? undefined,
            })
          }
        />
      </LazyMount>
    </div>
  );
});
