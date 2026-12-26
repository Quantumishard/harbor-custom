import { startTransition, useEffect, useState, type ReactElement } from "react";
import { isTvBuild } from "@/lib/platform";
import { readBpPosition } from "./bp-restore";

// Mount enough for several screens before accepting input. Growing just
// this fragment leaves the hero, keyboard and existing cells untouched.
export function BpProgressiveList({
  route,
  initial,
  batch,
  children,
}: {
  route: string;
  initial: number;
  batch: number;
  children: ReactElement[];
}) {
  const [count, setCount] = useState(() =>
    isTvBuild() && !readBpPosition(route) ? initial : Infinity,
  );
  const total = children.length;
  useEffect(() => {
    if (count >= total) return;
    const advance = () => startTransition(() => setCount(count + batch));
    if (typeof requestIdleCallback === "function") {
      const handle = requestIdleCallback(advance, { timeout: 120 });
      return () => cancelIdleCallback(handle);
    }
    const timer = window.setTimeout(advance, 50);
    return () => window.clearTimeout(timer);
  }, [count, total, batch]);
  return count >= total ? children : children.slice(0, count);
}
