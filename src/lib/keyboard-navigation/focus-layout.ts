import { isTvBuild } from "@/lib/platform";

// On webOS a focusout can precede insertion of the next dialog. A frame
// callback runs before layout and measuring the first candidate there
// forces synchronous layout of the entire incoming page.
export function afterFocusLayout(root: HTMLElement | null, run: () => void) {
  if (root && isTvBuild() && typeof ResizeObserver !== "undefined") {
    const observer = new ResizeObserver(() => {
      observer.disconnect();
      run();
    });
    observer.observe(root);
    return () => observer.disconnect();
  }
  const frame = window.requestAnimationFrame(run);
  return () => window.cancelAnimationFrame(frame);
}
