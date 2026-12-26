import { useEffect, useState } from "react";
import type { SearchResults } from "@/lib/search";

const HOLD_MS = 700;

/**
 * The lists are often found a moment before it is known which title gets the large place above
 * them, and it would push them down under the reader's eyes. So the first results wait for that
 * word, but not for long: `placeTaken` or a slow source lets them in.
 */
export function useHeldResults(
  results: SearchResults | null,
  placeTaken: boolean,
): SearchResults | null {
  const [waitedFor, setWaitedFor] = useState<string | null>(null);
  const query = results?.query ?? null;
  const pending = !!results?.topMatchPending && !placeTaken;
  useEffect(() => {
    if (query === null || !pending) return;
    const timer = window.setTimeout(() => setWaitedFor(query), HOLD_MS);
    return () => window.clearTimeout(timer);
  }, [query, pending]);
  return pending && waitedFor !== query ? null : results;
}
