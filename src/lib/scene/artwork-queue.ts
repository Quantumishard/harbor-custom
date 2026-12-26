// A result group can arrive in one React commit. Limit new image sources per
// frame, prioritizing visible artwork while still priming offscreen results.
export function artworkQueue(
  clock: Pick<Window, "requestAnimationFrame" | "cancelAnimationFrame">,
) {
  const waiting = new Map<HTMLImageElement, string>();
  const ahead = new Map<HTMLImageElement, string>();
  const visible = new Set<HTMLImageElement>();
  // Rebinding a recycled grid row on the return trip should not queue
  // already loaded covers behind fresh results. Remember URLs, never bitmaps.
  const recent = new Set<string>();
  // A lookahead can move through several pages while the first window
  // is still mounted. It must not evict covers needed for a reversal.
  const prefetched = new Set<string>();
  function remember(image: HTMLImageElement, cache: Set<string>, limit: number) {
    const src = image.getAttribute("src");
    if (!src || !image.naturalWidth || src.length > 2048) return;
    cache.delete(src);
    cache.add(src);
    if (cache.size > limit) cache.delete(cache.values().next().value!);
  }
  function loaded(this: HTMLImageElement) {
    remember(this, recent, 144);
  }
  function warm(src: string) {
    return recent.has(src) || prefetched.has(src);
  }
  let ticket: number | undefined;
  const observer =
    typeof IntersectionObserver === "undefined"
      ? undefined
      : new IntersectionObserver((entries) => {
          for (const entry of entries) {
            const image = entry.target as HTMLImageElement;
            if (entry.isIntersecting && waiting.has(image)) visible.add(image);
            else visible.delete(image);
          }
        });
  function remove(image: HTMLImageElement) {
    visible.delete(image);
    waiting.delete(image);
    observer?.unobserve(image);
  }
  function step() {
    ticket = undefined;
    for (let i = 0; i < 3; i++) {
      const image = visible.values().next().value ?? waiting.keys().next().value;
      if (image) {
        const src = waiting.get(image)!;
        remove(image);
        if (image.isConnected) image.src = src;
      } else {
        const next = ahead.keys().next().value;
        if (!next) break;
        next.src = ahead.get(next)!;
        ahead.delete(next);
      }
    }
    schedule();
  }
  function schedule() {
    if (waiting.size || ahead.size) {
      if (ticket === undefined) ticket = clock.requestAnimationFrame(step);
    } else if (ticket !== undefined) {
      clock.cancelAnimationFrame(ticket);
      ticket = undefined;
    }
  }
  function enqueue(image: HTMLImageElement, src: string) {
    image.addEventListener("load", loaded, { once: true });
    if (warm(src) && image.isConnected) {
      if (waiting.has(image)) remove(image);
      image.src = src;
      return () => image.removeEventListener("load", loaded);
    }
    waiting.set(image, src);
    observer?.observe(image);
    schedule();
    return () => {
      if (waiting.has(image) && waiting.get(image) !== src) return;
      image.removeEventListener("load", loaded);
      if (!waiting.has(image)) return;
      remove(image);
      schedule();
    };
  }

  // A recycled grid row may spend less than a second in overscan. Start
  // direct covers ahead of React, after mounted images take their turns.
  // Each grid owns only its current lookahead and drops it on pause.
  function lookahead(create = () => new Image()) {
    const active = new Map<string, HTMLImageElement>();
    function primed(this: HTMLImageElement) {
      remember(this, prefetched, 72);
      const src = this.getAttribute("src");
      // Only the browser cache needs the completed image. Keeping the
      // detached element would also retain full-size decodes under pressure.
      if (src && active.get(src) === this) active.delete(src);
    }
    return (sources: ReadonlySet<string>) => {
      for (const [src, image] of active) {
        if (sources.has(src)) continue;
        ahead.delete(image);
        image.removeEventListener("load", primed);
        active.delete(src);
      }
      for (const src of sources) {
        if (!src.startsWith("https://") || active.has(src) || warm(src)) continue;
        const image = create();
        image.decoding = "async";
        image.addEventListener("load", primed, { once: true });
        active.set(src, image);
        ahead.set(image, src);
      }
      schedule();
    };
  }
  return Object.assign(enqueue, { lookahead });
}

let pending: ReturnType<typeof artworkQueue> | undefined;
export function enqueueArtwork(image: HTMLImageElement, src: string) {
  pending ??= artworkQueue(window);
  return pending(image, src);
}

export function gridArtwork() {
  pending ??= artworkQueue(window);
  return pending.lookahead();
}
