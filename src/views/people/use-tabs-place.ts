import { type RefObject, type SyntheticEvent, useLayoutEffect, useRef } from "react";

/** The tabs come to stand here, right below the search bar that lies over every page. */
const BELOW_SEARCH = 80;

type Choice = { top: number; list: string; people: unknown };

/**
 * Keeps the ranking tabs where they are in the window while a choice changes what is above and
 * below them, or brings them back below the search bar if they were scrolled away. The filters
 * stand at the bottom of the window then, so the next one can be chosen at once.
 *
 * `list` names the ranking that is asked for: with a new one the page changes twice, when the old
 * list goes and when the new one comes.
 */
export function useTabsPlace(
  scrollRef: RefObject<HTMLElement | null>,
  { list, people, loading }: { list: string; people: unknown; loading: boolean },
) {
  const tabsRef = useRef<HTMLDivElement>(null);
  const choice = useRef<Choice | null>(null);
  // Only for scrolling on the page itself: a press in it may be on the next filter, and the menus of
  // the filters lie outside of it, though React passes their events on. The page's own scroll bar is
  // no element, a press on it names the page.
  const letGo = ({ type, target, currentTarget }: SyntheticEvent<HTMLElement>) => {
    const scrolls =
      type === "pointerdown" ? target === currentTarget : currentTarget.contains(target as Node);
    if (scrolls) choice.current = null;
  };

  useLayoutEffect(() => {
    const page = scrollRef.current;
    const tabs = tabsRef.current;
    if (!choice.current || !page || !tabs) return;
    page.scrollTop += tabs.getBoundingClientRect().top - choice.current.top;
    // A list is on its way, or was asked for and the loading has not begun yet.
    const waits = loading || (list !== choice.current.list && people === choice.current.people);
    if (!waits) choice.current = null;
  });

  return {
    tabsRef,
    /** To be called right before the choice changes the page. */
    hold: () => {
      const top = tabsRef.current?.getBoundingClientRect().top ?? BELOW_SEARCH;
      choice.current = { top: Math.max(top, BELOW_SEARCH), list, people };
    },
    /** For the page: whoever scrolls it meanwhile is not pulled back. */
    whenScrolled: { onWheel: letGo, onTouchMove: letGo, onPointerDown: letGo },
  };
}
