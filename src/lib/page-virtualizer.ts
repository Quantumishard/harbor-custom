import { useLayoutEffect } from "react";
import {
  measureElement,
  useVirtualizer,
  type ReactVirtualizerOptions,
} from "@tanstack/react-virtual";

type OwnParts = "observeElementRect" | "observeElementOffset" | "scrollToFn";

type Options<TScroll extends Element, TItem extends Element> = Omit<
  ReactVirtualizerOptions<TScroll, TItem>,
  OwnParts
> &
  Partial<Pick<ReactVirtualizerOptions<TScroll, TItem>, OwnParts>> & {
    /** Which list this is. Opened again, it knows how high its rows were instead of estimating. */
    listName?: string;
  };

type Key = string | number | bigint;

const heightsOf = new Map<string, Map<Key, number>>();

/**
 * useVirtualizer for a list inside a page that scrolls as a whole. Taking hold of its scroller, the
 * virtualizer scrolls it to where it believes the list stands, and a new list believes in 0. By then
 * Back has already put the page where it was left, so the list takes over the page's place first.
 */
export function usePageVirtualizer<TScroll extends Element, TItem extends Element>({
  listName,
  ...options
}: Options<TScroll, TItem>) {
  "use no memo";
  // Before useVirtualizer, because it takes hold in a layout effect of its own.
  useLayoutEffect(() => {
    if (options.enabled === false) return;
    const page = options.getScrollElement();
    if (page && page !== virtualizer.scrollElement) virtualizer.scrollOffset = page.scrollTop;
  });
  const keyOf = (index: number) => options.getItemKey?.(index) ?? index;
  const estimateSize = (index: number) =>
    heightsOf.get(listName ?? "")?.get(keyOf(index)) ?? options.estimateSize(index);
  const virtualizer = useVirtualizer<TScroll, TItem>({
    ...options,
    estimateSize,
    measureElement: (row, entry, list) => {
      // Covered by another page, a row has no height. It keeps the one it had.
      if (row instanceof HTMLElement && row.offsetHeight === 0) {
        const index = list.indexFromElement(row);
        return list.itemSizeCache.get(keyOf(index)) ?? estimateSize(index);
      }
      return (options.measureElement ?? measureElement)(row, entry, list);
    },
  });
  // With other heights above it, the same place in pixels would show other rows after Back.
  useLayoutEffect(() => {
    if (!listName) return;
    return () => {
      const heights = heightsOf.get(listName) ?? new Map<Key, number>();
      virtualizer.itemSizeCache.forEach((height, key) => heights.set(key, height));
      heightsOf.set(listName, heights);
    };
  }, [listName, virtualizer]);
  return virtualizer;
}
