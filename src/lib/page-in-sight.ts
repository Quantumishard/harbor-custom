import { useSearchOpen } from "@/lib/search-context";
import { usePageVisible } from "@/lib/visibility";

/** Whether somebody looks at the page itself: the search leaves no more than a blur of it. */
export function usePageInSight(): boolean {
  const isVisible = usePageVisible();
  return !useSearchOpen() && isVisible;
}
