import { useEffect, useRef, useState } from "react";

const FOLLOW_IDLE_MS = 1200;

function clamp(n: number, total: number): number {
  if (total <= 0) return 0;
  return Math.max(0, Math.min(total - 1, n));
}

export function useLocalPager(
  chapterId: string,
  total: number,
  snapshotPage: number,
  followRemote = true,
) {
  const [page, setPageRaw] = useState(() => clamp(snapshotPage, total));
  const seen = useRef(chapterId);
  const lastLocal = useRef(0);
  const pageRef = useRef(page);
  pageRef.current = page;

  if (seen.current !== chapterId) {
    seen.current = chapterId;
    lastLocal.current = 0;
    setPageRaw(clamp(snapshotPage, total));
  }

  const setPage = (n: number) => {
    lastLocal.current = performance.now();
    setPageRaw(clamp(n, total));
  };

  useEffect(() => {
    if (!followRemote) return;
    const target = clamp(snapshotPage, total);
    if (target === pageRef.current) return;
    const remaining = FOLLOW_IDLE_MS - (performance.now() - lastLocal.current);
    if (remaining <= 0) setPageRaw(target);
    else {
      const timer = window.setTimeout(() => setPageRaw(target), remaining);
      return () => window.clearTimeout(timer);
    }
  }, [snapshotPage, chapterId, total, followRemote, page]);

  return { page, setPage };
}
