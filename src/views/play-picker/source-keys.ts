import type { ScoredStream } from "@/lib/streams/types";
import { addonInstanceKey, streamIdentity } from "./picker-utils";

/**
 * One key for each line. Its place is no part of it: a line that is made anew because another
 * came in above loses the focus of the keys.
 */
export function sourceKeys(list: ScoredStream[]): string[] {
  const seen = new Map<string, number>();
  return list.map((s) => {
    const id = `${addonInstanceKey(s)}|${streamIdentity(s)}|${s.url ?? s.externalUrl ?? ""}`;
    const nth = seen.get(id) ?? 0;
    seen.set(id, nth + 1);
    return `${id}|${nth}`;
  });
}
