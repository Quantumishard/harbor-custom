// Keep a moving GL buffer inside the real scroll range. Hysteresis lets
// the compositor scroll existing pixels even if JS misses a frame. Anchor
// a short page at the bottom of the buffer so the canvas never adds space.
export function sceneBandTop(
  scroll: number,
  viewport: number,
  height: number,
  bottom: number,
  previous: number,
) {
  const last = Math.max(viewport, bottom) - height;
  const lead = height - viewport;
  if (last <= 0) return last;
  const center = Math.round(scroll - lead / 2);
  if (previous >= 0 && previous <= last && Math.abs(center - previous) <= lead / 4) return previous;
  return Math.max(0, Math.min(last, center));
}

function observeShelf(ready: () => void, options: IntersectionObserverInit) {
  return new IntersectionObserver((entries) => {
    if (entries.some((entry) => entry.isIntersecting)) ready();
  }, options);
}

// Measure inside the actual scrollport so overflow clipping doesn't hide
// approaching rails. Keep the first screen ahead of the gallery on entry,
// then warm the extra shelf before the next few Down presses.
export function approachShelf(
  element: HTMLElement,
  root: HTMLElement | null,
  height: number,
  mount: () => void,
  create: (
    ready: () => void,
    options: IntersectionObserverInit,
  ) => Pick<IntersectionObserver, "observe" | "disconnect"> = observeShelf,
) {
  let observer: Pick<IntersectionObserver, "observe" | "disconnect"> | undefined;
  function stop() {
    clearTimeout(timer);
    observer?.disconnect();
    observer = undefined;
  }
  function admit() {
    if (!observer) return;
    stop();
    mount();
  }
  function watch(lead: number) {
    observer?.disconnect();
    observer = create(admit, { root, rootMargin: Math.round(height * lead) + "px 0px" });
    observer.observe(element);
  }
  const timer = setTimeout(() => watch(2.05), 2200);
  watch(1.4);
  return stop;
}
