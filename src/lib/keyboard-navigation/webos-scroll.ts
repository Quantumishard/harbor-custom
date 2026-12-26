import { scrollDeltaToRevealCard } from "../poster-backdrop-expansion";

// Chromium 87 restarts interrupted native glides from an older compositor
// position. Let ordinary presses run on the compositor, and take over only
// when repeats arrive faster than a row can settle.
type Glide = { top: number; started: number; short?: boolean; cancel?: () => void };
const glides = new WeakMap<HTMLElement, Glide>();

export function scrollWebOsRow(page: HTMLElement, top: number, behavior: ScrollBehavior) {
  if (behavior !== "smooth") {
    glides.get(page)?.cancel?.();
    glides.delete(page);
    page.scrollTo({ top, behavior });
    return;
  }
  const prior = glides.get(page);
  const started = performance.now();
  const recent = prior && started - prior.started < 420;
  if (recent && Math.abs(prior.top - top) <= 1) return;
  const position = page.scrollTop;
  // A reversal should turn immediately. Waiting for the old animation
  // would carry the selection farther away from the newly focused row.
  const reversing = recent && (prior.top - position) * (top - position) < 0;
  const repeating =
    recent &&
    !reversing &&
    (prior.cancel ||
      Math.abs(position - prior.top) > 1 ||
      (prior.short && started - prior.started < 290));
  prior?.cancel?.();

  const glide: Glide = { top, started };
  glides.set(page, glide);
  if (!repeating) {
    page.scrollTo({ top, behavior: "smooth" });
    return;
  }

  let frame: number;
  let from = position;
  let start: number | undefined = prior.short ? started : undefined;
  // Big Picture converts wheel input into row moves. Only a native
  // wheel scroll in Standard should interrupt the current glide.
  const nativeWheel = !page.hasAttribute("data-bp-viewport");
  const cancel = () => {
    cancelAnimationFrame(frame);
    page.removeEventListener("wheel", cancel);
    page.removeEventListener("pointerdown", cancel);
    glides.delete(page);
  };
  const step = () => {
    if (!page.isConnected || !page.contains(document.activeElement)) return cancel();
    const now = performance.now();
    if (start === undefined) {
      from = page.scrollTop;
      // Wait for the tail of the first native glide, never queue old targets.
      if (!prior.cancel && Math.abs(prior.top - from) > 1 && now - started < 150) {
        frame = requestAnimationFrame(step);
        return;
      }
      // A tap at the very end of a glide can still use compositor
      // scrolling. Switch to short frames only if it would fall behind.
      if (!prior.cancel && started - prior.started >= 290 && now - started <= 70) {
        cancel();
        glide.cancel = undefined;
        glides.set(page, glide);
        page.scrollTo({ top, behavior: "smooth" });
        return;
      }
      start = now;
    }
    glide.short = true;
    const t = Math.min(1, (now - start) / 165);
    page.scrollTop = from + (top - from) * t * (2 - t);
    if (t < 1) frame = requestAnimationFrame(step);
    else {
      // Keep a held direction on the same cadence, even when the next
      // repeat comes just after a short glide finished.
      cancel();
      glide.cancel = undefined;
      glides.set(page, glide);
    }
  };
  glide.cancel = cancel;
  if (nativeWheel) page.addEventListener("wheel", cancel, { passive: true });
  page.addEventListener("pointerdown", cancel, { passive: true });
  frame = requestAnimationFrame(step);
}

const shelfPage = "[data-home-page], .harbor-detail-enter, [data-catalog-page]";

// Only the row being browsed sideways needs a native horizontal layer.
// Switching it on for every focus change also slows down vertical moves.
export function revealWebOsCard(el: HTMLElement): boolean {
  const track = el.closest<HTMLElement>(".harbor-row-track");
  const page = track?.closest<HTMLElement>(shelfPage);
  if (!track || !page) return false;
  const viewport = page.getBoundingClientRect();
  const card = el.getBoundingClientRect();
  if (card.top < viewport.top || card.bottom > viewport.bottom) return false;
  const distance = scrollDeltaToRevealCard(card, track.getBoundingClientRect(), 8);
  if (Math.abs(distance) < 1) return true;
  if (!track.hasAttribute("data-webos-horizontal")) {
    const leave = (event: FocusEvent) => {
      if (event.relatedTarget instanceof Node && track.contains(event.relatedTarget)) return;
      track.removeAttribute("data-webos-horizontal");
      track.removeEventListener("focusout", leave);
    };
    track.setAttribute("data-webos-horizontal", "");
    track.addEventListener("focusout", leave);
  }
  track.scrollTo({
    left: track.scrollLeft + distance,
    behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
  });
  return true;
}

export function centerWebOsShelf(el: HTMLElement): boolean {
  const shell = el.closest<HTMLElement>(".harbor-row-shell, [data-scene-catalog]");
  const page = shell?.closest<HTMLElement>(shelfPage);
  if (!shell || !page) return false;
  const track = el.closest<HTMLElement>(".harbor-row-track");
  if (track) {
    const card = el.getBoundingClientRect();
    const row = track.getBoundingClientRect();
    if (card.left < row.left || card.right > row.right) return false;
  }
  // A header and its cards share a destination. Focusing the header in
  // the first column shouldn't pan up and then down on the same shelf.
  const shelf = shell.getBoundingClientRect();
  const viewport = page.getBoundingClientRect();
  if (!shelf.height || shelf.height > viewport.height) return false;
  // A sticky WebGL viewport shares the page scroll position. Centering it
  // again would offset the scene under the header after a focus change.
  if (shell.closest("[data-scene-range]")) return true;
  const top = page.scrollTop + shelf.top - viewport.top + (shelf.height - viewport.height) / 2;
  scrollWebOsRow(
    page,
    Math.round(Math.max(0, Math.min(page.scrollHeight - page.clientHeight, top))),
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
  );
  return true;
}
