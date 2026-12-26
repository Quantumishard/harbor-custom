import { lruSet } from "@/lib/cache";
import { recentFailures } from "@/lib/recent-failures";

function holdsNothing(value: unknown): boolean {
  if (value == null) return true;
  if (value instanceof Map) return value.size === 0;
  return typeof value === "object" && Object.keys(value).length === 0;
}

/**
 * Remembers answers until Harbor is closed, so that stepping back on a D-pad never asks again. An
 * empty one is also what an outage looks like, so it is kept only for the pause of a failure.
 */
export function sessionMemo(max: number) {
  const memo = new Map<string, { answer: Promise<unknown>; empty: boolean }>();
  const misses = recentFailures(max);
  return function once<T>(slot: string, run: () => Promise<T>): Promise<T> {
    const hit = memo.get(slot);
    if (hit && (!hit.empty || misses.has(slot))) return hit.answer as Promise<T>;
    const answer = run();
    const entry = { answer, empty: false };
    const missed = () => {
      entry.empty = true;
      misses.add(slot);
    };
    lruSet(memo, slot, entry, max);
    void answer.then((value) => {
      if (holdsNothing(value)) missed();
    }, missed);
    return answer;
  };
}
