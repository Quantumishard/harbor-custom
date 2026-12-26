import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { pushBackHandler } from "@/lib/back-intercept";

/** Keep page actions aligned with their page as the navigation rail changes size. */
export function FloatingPageActions({
  children,
  onBack,
}: {
  children: ReactNode;
  /** Ends what the bar is for, so Back does that instead of leaving the page or the app. */
  onBack?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const backRef = useRef(onBack);
  backRef.current = onBack;
  const handlesBack = !!onBack;
  useEffect(() => {
    if (!handlesBack) return;
    return pushBackHandler(() => {
      // A page kept behind another one leaves Back to the page on screen.
      if (!ref.current?.getClientRects().length || ref.current.style.visibility === "hidden")
        return false;
      backRef.current?.();
      return true;
    });
  }, [handlesBack]);
  useLayoutEffect(() => {
    const bar = ref.current;
    const page = bar?.closest("main");
    if (!bar) return;
    const align = () => {
      const bounds = page?.getBoundingClientRect();
      bar.style.left = `${Math.max(0, bounds?.left ?? 0)}px`;
      bar.style.right = `${Math.max(0, window.innerWidth - (bounds?.right ?? window.innerWidth))}px`;
      bar.style.visibility = !bounds || bounds.width > 0 ? "visible" : "hidden";
    };
    align();
    const observer = new ResizeObserver(align);
    if (page) observer.observe(page);
    const direction = new MutationObserver(align);
    direction.observe(document.documentElement, { attributes: true, attributeFilter: ["dir"] });
    window.addEventListener("resize", align);
    return () => {
      observer.disconnect();
      direction.disconnect();
      window.removeEventListener("resize", align);
    };
  }, []);
  return (
    <div
      ref={ref}
      data-floating-page-actions
      style={{
        bottom:
          "calc(24px + var(--harbor-phone-nav-height, 0px) + var(--harbor-music-dock, 0px) + var(--harbor-viewport-bottom, 0px))",
        visibility: "hidden",
      }}
      className="pointer-events-none fixed inset-x-0 z-[130] flex justify-center px-4"
    >
      {children}
    </div>
  );
}
