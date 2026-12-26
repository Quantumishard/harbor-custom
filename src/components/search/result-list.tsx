import {
  createContext,
  startTransition,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactElement,
} from "react";
import { isTvBuild } from "@/lib/platform";

export const RestoringResults = createContext(false);

// Give the two above-fold columns priority, then share one mount budget
// across providers. Separate frame callbacks per list would all run at once.
const columns = new Set<() => void>();
const groups = new Set<() => void>();
const distant = new Set<() => void>();
let frame: number | undefined;
let background: number | undefined;
let rendering: (() => void) | undefined;
function schedule() {
  if (rendering) return;
  if (background !== undefined) {
    clearTimeout(background);
    background = undefined;
  }
  if (columns.size || groups.size) {
    frame ??= requestAnimationFrame(advance);
  } else if (distant.size && frame === undefined) {
    // Let the first posters and their entrance animations finish. Still
    // populate distant groups for keyboard navigation and scrollbar jumps.
    background = window.setTimeout(() => {
      background = undefined;
      frame = requestAnimationFrame(advance);
    }, 350);
  }
}
function advance() {
  frame = undefined;
  const queue = columns.size ? columns : groups.size ? groups : distant;
  const next = queue.values().next().value;
  if (!next) return;
  queue.delete(next);
  // A transition can span several frames. Wait for its effect cleanup
  // before starting another list, or React can commit every batch at once.
  rendering = next;
  startTransition(next);
}

export function ResultList({
  children,
  primary = false,
  className,
}: {
  children: ReactElement[];
  primary?: boolean;
  className: string;
}) {
  const restoring = useContext(RestoringResults);
  const list = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(() =>
    !isTvBuild() || restoring ? Infinity : primary ? 3 : 0,
  );
  const pending = count < children.length;
  const defer = pending && !primary && typeof IntersectionObserver !== "undefined";
  const [nearby, setNearby] = useState(false);
  useEffect(() => {
    const node = list.current;
    if (!defer || !node) return;
    const observer = new IntersectionObserver(
      (entries) => setNearby(entries[entries.length - 1].isIntersecting),
      { root: node.closest(".harbor-search-body"), rootMargin: "125% 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [defer]);
  const queue = primary ? columns : defer && !nearby ? distant : groups;
  useEffect(() => {
    if (!pending) return;
    const step = () => setCount(count + 3);
    queue.add(step);
    schedule();
    return () => {
      queue.delete(step);
      if (rendering === step) rendering = undefined;
      if (!columns.size && !groups.size && !distant.size && frame !== undefined) {
        cancelAnimationFrame(frame);
        frame = undefined;
      }
      schedule();
    };
  }, [count, pending, queue]);
  return (
    <div ref={list} data-tv-list className={className}>
      {pending ? children.slice(0, count) : children}
    </div>
  );
}
