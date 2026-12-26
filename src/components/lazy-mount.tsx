import {
  startTransition,
  useContext,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { observeWithin } from "@/lib/visibility";
import { isTvBuild } from "@/lib/platform";
import { isScrollActive } from "@/lib/scroll-activity";
import { queueRowCardUpdate, resolveRowScrollRoot, ScrollRootContext } from "./row";

const CULL_PAD_Y = 24;

const CULL_STYLE: CSSProperties = {
  contentVisibility: "auto",
  paddingLeft: "48px",
  paddingRight: "48px",
  marginLeft: "-48px",
  marginRight: "-48px",
  paddingTop: `${CULL_PAD_Y}px`,
  paddingBottom: `${CULL_PAD_Y}px`,
  marginTop: `-${CULL_PAD_Y}px`,
  marginBottom: `-${CULL_PAD_Y}px`,
};

export function LazyMount({
  children,
  fallback,
  rootMargin = "1200px 0px",
  minHeight = 240,
}: {
  children: ReactNode;
  fallback?: ReactNode;
  rootMargin?: string;
  minHeight?: number;
}) {
  const pageScrollRoot = useContext(ScrollRootContext);
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (shown) return;
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      setShown(true);
      return;
    }
    const root = resolveRowScrollRoot(pageScrollRoot, el);
    let cancel: (() => void) | undefined;
    const tvCatalog = isTvBuild() && root?.matches(".harbor-detail-enter, [data-catalog-page]");
    const stop = observeWithin(
      el,
      tvCatalog && rootMargin === "1200px 0px" ? "2000px 0px" : rootMargin,
      (entry) => {
        if (!entry.isIntersecting) return;
        if (
          (tvCatalog || (root?.hasAttribute("data-home-page") && isTvBuild())) &&
          isScrollActive()
        ) {
          cancel ??= queueRowCardUpdate(() => setShown(true));
        } else startTransition(() => setShown(true));
      },
      root,
    );
    return () => {
      cancel?.();
      stop();
    };
  }, [shown, rootMargin, pageScrollRoot]);

  return (
    <div
      ref={ref}
      className="harbor-lazy-cull"
      style={
        {
          ...CULL_STYLE,
          "--harbor-cull-min": `${minHeight}px`,
          ...(shown ? null : { minHeight: minHeight + CULL_PAD_Y * 2 }),
        } as CSSProperties
      }
      aria-hidden={shown ? undefined : true}
    >
      {shown ? children : fallback}
    </div>
  );
}
