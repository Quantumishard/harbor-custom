import { useEffect, useState } from "react";
import type { TurnDir } from "./gesture-math";
import { adjacentSpread } from "@/lib/manga/spread-layout";

const REVERT_MS = 700;
// Book turns take 760ms before network/rendering overhead. Give the desktop
// time to finish, and renew the deadline only for actual forward progress.
const BOOK_REVERT_MS = 2500;

type Pending = { target: number; seq: number; dir: TurnDir; scope: string; observedPage: number };

export function useOptimisticPage(
  pageIndex: number,
  pageCount: number,
  scope: string,
  seq: number,
  groups?: number[][],
  book = false,
  connected = true,
) {
  const [pending, setPending] = useState<Pending | null>(null);
  const active = connected && pending?.scope === scope ? pending : null;

  useEffect(() => {
    setPending(null);
  }, [scope, connected]);

  useEffect(() => {
    setPending((prev) => {
      if (!prev || prev.scope !== scope || seq <= prev.seq || !connected) return prev;
      // Cache, zoom and other unrelated snapshots can increment seq without
      // confirming a page turn. Never acknowledge those as a turn.
      if (pageIndex === prev.observedPage) return prev;
      const reached = prev.dir === "next" ? pageIndex >= prev.target : pageIndex <= prev.target;
      if (reached) return null;
      const progressed =
        prev.dir === "next" ? pageIndex > prev.observedPage : pageIndex < prev.observedPage;
      return progressed ? { ...prev, observedPage: pageIndex, seq } : prev;
    });
  }, [pageIndex, seq, scope, connected]);

  useEffect(() => {
    if (!active) return;
    const id = window.setTimeout(
      () => {
        setPending((prev) => (prev === active ? null : prev));
      },
      book ? BOOK_REVERT_MS : REVERT_MS,
    );
    return () => window.clearTimeout(id);
  }, [active, book]);

  const advance = (dir: TurnDir) => {
    if (!connected) return;
    setPending((prev) => {
      const current = prev?.scope === scope ? prev : null;
      const base = current ? current.target : pageIndex;
      const max = Math.max(0, pageCount - 1);
      const target = groups?.length
        ? Math.max(0, Math.min(groups.at(-1)![0], adjacentSpread(groups, base, dir)))
        : dir === "next"
          ? Math.min(base + 1, max)
          : Math.max(base - 1, 0);
      if (target === base) return current;
      return { target, seq, dir, scope, observedPage: pageIndex };
    });
  };

  return { displayPage: active ? active.target : pageIndex, advance };
}
