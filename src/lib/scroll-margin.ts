import { useLayoutEffect, useState, type RefObject } from "react";

/**
 * How much of the page stands above a list that draws only the rows in sight. Such a list begins at
 * 0 for itself, so without this number it draws the rows of another place in the page.
 */
export function useScrollMargin(
  host: RefObject<HTMLElement | null>,
  getScroller: () => HTMLElement | null,
  /** False while the list is not on the page. */
  drawn = true,
): number {
  const [margin, setMargin] = useState(0);
  useLayoutEffect(() => {
    const element = host.current;
    const scroller = getScroller();
    if (!drawn || !element || !scroller) return;
    const measure = () =>
      setMargin(
        element.getBoundingClientRect().top -
          scroller.getBoundingClientRect().top +
          scroller.scrollTop -
          scroller.clientTop,
      );
    measure();
    const observer = new ResizeObserver(measure);
    // What stands above the list can get higher or lower while the window stays the same.
    for (let node: HTMLElement | null = element; node; node = node.parentElement) {
      observer.observe(node);
      if (node === scroller) break;
    }
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the scroller of a list never changes
  }, [host, drawn]);
  return margin;
}
