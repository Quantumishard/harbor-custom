import { useInsertionEffect, useLayoutEffect, useRef, type RefObject } from "react";

/** An unfinished page waits this long under the old one. */
const HOLD_MS = 300;
/** One that has nothing at all to show waits longer: what comes instead would be a black window. */
const EMPTY_HOLD_MS = 1200;
export const HANDOVER_FADE_MS = 140;

const FRONT = ":scope > .harbor-layer-active";
const CONTENT = "h1, h2, h3, p, img, button, input";
// Also parts of a page (LazyMount) and places in a row (Row) that are not built yet.
const UNFINISHED = ".animate-pulse, [aria-busy='true'], .harbor-lazy-cull[aria-hidden='true']";

type State = "empty" | "unfinished" | "drawn";

function inWindow(el: Element): boolean {
  const r = el.getBoundingClientRect();
  return (
    r.width >= 40 && r.height >= 40 && r.bottom > 0 && r.top < innerHeight && r.left < innerWidth
  );
}

/** The page is still looking for its scroll place (useScrollMemory). */
function isPlacing(page: Element): boolean {
  return (page as HTMLElement).style.opacity === "0";
}

function stateOf(layer: Element): State {
  const page = layer.firstElementChild;
  if (!page || !(page.matches(CONTENT) || page.querySelector(CONTENT))) return "empty";
  if (isPlacing(page)) return "unfinished";
  for (const el of page.querySelectorAll(UNFINISHED)) if (inWindow(el)) return "unfinished";
  for (const img of page.querySelectorAll("img"))
    if (!img.complete && inWindow(img)) return "unfinished";
  return "drawn";
}

/**
 * Keeps the page one leaves in front until the next one has something to show, so that a change
 * of page is never black. Works on the layers of App.tsx after React has changed them.
 */
export function createPageHandover(host: HTMLElement) {
  let front: Element | null = null;
  let page: Element | null = null;
  let size = { width: 0, height: 0, left: 0 };
  const seen = new WeakSet<Element>();
  /** Where the page in front was scrolled to: what React removes forgets it. */
  const scrolled = new Map<Element, { top: number; left: number }>();
  const onScroll = ({ target }: Event) => {
    if (target instanceof Element && front?.contains(target))
      scrolled.set(target, { top: target.scrollTop, left: target.scrollLeft });
  };
  host.addEventListener("scroll", onScroll, { capture: true, passive: true });
  let running: {
    old: HTMLElement;
    size: typeof size;
    waiting: boolean;
    mark: () => void;
    end: (keep?: boolean) => void;
  } | null = null;
  const measured =
    typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(([entry]) => {
          const { width, height } = entry.contentRect;
          size = { width, height, left: host.getBoundingClientRect().left };
        });
  measured?.observe(host);

  // The code of a page can come later than its layer, without a word to App.tsx. What is gone at
  // the next change was then taken away by that change.
  const swapped = new MutationObserver(() => {
    page = front?.firstElementChild ?? page;
    running?.mark();
  });

  const remember = (layer: Element | null) => {
    front = layer;
    page = layer?.firstElementChild ?? null;
    swapped.disconnect();
    if (layer) swapped.observe(layer, { childList: true });
    scrolled.clear();
  };

  /** What stays in front: the layer itself or, when React has removed the page, what it removed. */
  const keepOld = (next: Element): HTMLElement | null => {
    if (front && front !== next && front.isConnected && page?.isConnected)
      return front as HTMLElement;
    const removed = front && !front.isConnected ? [...front.children] : page ? [page] : [];
    if (removed.length === 0 || removed[0].isConnected) return null;
    const shell = host.ownerDocument.createElement("div");
    shell.inert = true;
    shell.setAttribute("data-page-removed", "");
    // Put into the document again, these would start from the beginning.
    shell.append(...removed);
    for (const film of shell.querySelectorAll("iframe, video, audio")) film.remove();
    host.insertBefore(shell, next);
    return shell;
  };

  const change = (next: Element | null, allowed: boolean) => {
    if (next === front && (!page || page.isConnected)) return;
    if (page && !running?.waiting) seen.add(page);
    // A page that never came into sight is not what one leaves.
    const stillThere = running?.waiting && next && allowed ? running.old : null;
    // The page between them may have had more room, or less.
    const from = stillThere ? running!.size : size;
    running?.end(stillThere !== null && stillThere !== next);
    const old = !next || !allowed || stillThere === next ? null : (stillThere ?? keepOld(next));
    const known = !!next?.firstElementChild && seen.has(next.firstElementChild);
    const places = [...scrolled];
    remember(next);
    if (!next || !old) return;

    old.setAttribute("data-page-leaving", "");
    // Settings and others take the side menu away: the old page keeps the place it had.
    const { width, height, left } = from;
    old.style.setProperty("--page-width", width ? `${width}px` : "100%");
    old.style.setProperty("--page-height", height ? `${height}px` : "100%");
    const place = () => {
      if (running?.old !== old) return;
      const moved = width ? left - host.getBoundingClientRect().left : 0;
      old.style.setProperty("--page-left", `${moved}px`);
    };
    const madeInert = !old.inert;
    old.inert = true;
    let blocked = !next.hasAttribute("inert");
    if (blocked) next.setAttribute("inert", "");
    // On the page as well as on its layer: a rule for the layer's children would have the browser
    // style everything in the page anew at each step.
    const step = (state: "waiting" | "shown" | "done") => {
      if (blocked && state !== "waiting") {
        blocked = false;
        // React owns inert again if a second navigation has already parked this layer.
        if (!next.hasAttribute("data-layer-inactive")) next.removeAttribute("inert");
      }
      next.setAttribute("data-page-arriving", state);
      for (const part of next.children)
        if (state === "done") part.removeAttribute("data-page-part");
        else if (part.getAttribute("data-page-part") !== state)
          part.setAttribute("data-page-part", state);
    };
    step("waiting");
    // Last: it lays both pages out, and what changes their look later would do that again.
    if (old.hasAttribute("data-page-removed"))
      for (const [el, at] of places)
        if (old.contains(el)) el.scrollTo({ ...at, behavior: "instant" });
    const started = performance.now();
    let frame = 0;
    let timer = 0;
    const done = (keep = false) => {
      running = null;
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      step("done");
      if (madeInert) old.inert = false;
      old.removeAttribute("data-page-leaving");
      old.style.removeProperty("--page-width");
      old.style.removeProperty("--page-height");
      old.style.removeProperty("--page-left");
      if (!keep && old.hasAttribute("data-page-removed")) old.remove();
    };
    const mark = () => step(running?.waiting ? "waiting" : "shown");
    running = { old, size: from, waiting: true, mark, end: done };
    const release = () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      if (running) running.waiting = false;
      step("shown");
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) return done();
      old.setAttribute("data-page-leaving", "fading");
      timer = window.setTimeout(() => done(), HANDOVER_FADE_MS);
    };
    const look = () => {
      place();
      const state = stateOf(next);
      const waited = performance.now() - started;
      if (state === "drawn" || waited > (state === "empty" ? EMPTY_HOLD_MS : HOLD_MS)) release();
      else frame = requestAnimationFrame(look);
    };
    // A window that is not drawn gets no frames.
    timer = window.setTimeout(release, EMPTY_HOLD_MS + 100);
    // One that was here before is shown as it is: Back must not wait, unless for the scroll place.
    const ready = known && !isPlacing(next.firstElementChild!);
    if (ready) release();
    frame = requestAnimationFrame(ready ? place : look);
  };

  return {
    /** After every commit; not allowed where a page must not lie over the next one. */
    update: (allowed: boolean) => change(host.querySelector(FRONT), allowed),
    stop() {
      running?.end();
      measured?.disconnect();
      swapped.disconnect();
      host.removeEventListener("scroll", onScroll, { capture: true });
    },
  };
}

export function usePageHandover(host: RefObject<HTMLElement | null>, allowed: boolean): void {
  const handover = useRef<ReturnType<typeof createPageHandover> | null>(null);
  const wasAllowed = useRef(allowed);
  const update = () => {
    if (!host.current) return;
    handover.current ??= createPageHandover(host.current);
    handover.current.update(allowed && wasAllowed.current);
  };
  // Before any layout effect: one that measures would let the browser see the old page gone, and
  // everything in it that fades in would do so again.
  useInsertionEffect(update);
  // Once more here: the first page has no element before, and React does not promise that the
  // pages have changed by the time an insertion effect runs.
  useLayoutEffect(() => {
    update();
    wasAllowed.current = allowed;
  });
  useLayoutEffect(
    () => () => {
      handover.current?.stop();
      handover.current = null;
    },
    [],
  );
}
