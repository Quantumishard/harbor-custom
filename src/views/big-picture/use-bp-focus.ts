import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { adjacentPoster } from "@/lib/keyboard-navigation/poster-grid";
import { SFX } from "@/lib/sfx";
import {
  readBpPosition,
  rememberBpPosition,
  rememberBpRowPosition,
  findByRestoreKey,
  restoreKeyOf,
  rowKeyOf,
  scrollerOf,
} from "./bp-restore";
import { bpGuideHandledKey } from "./bp-guide-key";
import { isBpNavJumpKey } from "./bp-logic";
import { isTvBuild } from "@/lib/platform";
import { bpPressOff, bpPressOn } from "./bp-press";
import { bpSeeAllEnter, bpSeeAllExit, isBpRowSeeAll } from "./bp-row-see-all";
import { bpOnboardHandledKey } from "./onboarding/bp-onboard-key";
import { bpQueueHandledKey } from "./queue/bp-queue-key";
import {
  afterBpLayout,
  applyBpFocus,
  belowBpChrome,
  bpChromeOrder,
  bpFirstFocusable,
  bpFocusables,
  bpFocusScope,
  bpFocusScrollTarget,
  bpInSelfRail,
  bpInteractionSeq,
  bpOverlayOpen,
  bpRailStep,
  bpTrackScope,
  candidatesFor,
  currentBpFocus,
  bpInChrome,
  focusBpTopBar,
  focusFirstOf,
  isBpFocusable,
  isBpMeasurable,
  landBpFocusIn,
  markBpInteracted,
  measureFocusables,
  rankMeasured,
  recoverBpFocus,
  resetBpAnchor,
  revealBpRows,
  revealBpVertical,
  setBpAnchorFrom,
  setBpFocus,
  setBpRailRoute,
  splitBpChrome,
  NO_REVERT,
  type BpDir,
  type BpRevert,
  type Measured,
} from "./bp-focus-core";

export {
  afterBpLayout,
  bpFirstFocusable,
  bpFocusables,
  bpFocusScope,
  bpOverlayOpen,
  currentBpFocus,
  focusBpTopBar,
  landBpFocusIn,
  markBpInteracted,
  measureFocusables,
  rankMeasured,
  recoverBpFocus,
  resetBpAnchor,
  setBpFocus,
  type BpDir,
};

const SETTLE_WINDOW_MS = 6000;
const directions: Record<string, BpDir> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
};

type BpPick = { el: HTMLElement | null; revert: BpRevert };

function nudge(from: HTMLElement, dir: BpDir): void {
  // translate, never transform: the focus lift is a CSS transform and a Web
  // Animation on transform would replace it for the whole shake.
  const to =
    dir === "up" ? "0 6px" : dir === "down" ? "0 -6px" : dir === "left" ? "6px 0" : "-6px 0";
  if (!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    from.animate?.([{ translate: "0 0" }, { translate: to }, { translate: "0 0" }], {
      duration: 190,
      easing: "cubic-bezier(0.22,1,0.36,1)",
    });
  }
  SFX.hover();
}

function moveVertically(
  from: HTMLElement,
  root: HTMLElement,
  pool: Measured[],
  dir: BpDir,
  /**
   * The origin is on a rail that is its own scroller AND bpRailStep has already
   * run out of indices in this direction. See the reveal below.
   */
  railDead = false,
): BpPick {
  const { page, chrome } = splitBpChrome(pool);
  const fromChrome = chrome.some((m) => m.el === from);
  if (fromChrome && dir === "up") return { el: null, revert: NO_REVERT };
  if (fromChrome && dir === "down") {
    // The canvas covers the viewport behind the bar. Its single focus
    // target therefore fails the usual below-the-bar geometry filter.
    const home = page.find(({ el }) => el.dataset?.sceneHome === "picture")?.el;
    if (home && applyBpFocus(home, { dir })) return { el: home, revert: NO_REVERT };
  }

  const order = (ms: Measured[]): HTMLElement[] =>
    fromChrome ? rankMeasured(from, belowBpChrome(ms), dir) : candidatesFor(from, ms, dir);

  const near = focusFirstOf(order(page), { dir });
  if (near) return { el: near, revert: NO_REVERT };

  // Off-screen rows are skipped content and measure as nothing, so a dead
  // end is not proof there is no target. Pay for a full reveal only here.
  //
  // Except on a rail that is its own scroller, where the ONLY thing the reveal
  // can un-skip is another rail row, and a rail row is reachable only by index,
  // and bpRailStep has just proved there is no further index. So the second pass
  // is guaranteed to rebuild the same refused pool at full price: on home that
  // is 253 rects, 253 checkVisibility, a document-wide querySelectorAll, and an
  // inline content-visibility write plus its revert across all 25 rail rows,
  // which is two whole-rail style invalidations. Un-skipping wholesale is the
  // same poison bp-home's warmer doses one row at a time (long tasks 70 to 152
  // with containment off), and this press always ends in the nav or a nudge.
  //
  // The chrome fallback below is NOT skipped: Up out of row 0 reaching the top
  // bar is the whole reason this branch exists on that direction.
  const revert = railDead ? NO_REVERT : revealBpRows(root);
  // A reveal that un-skipped nothing leaves the identical tree, and revealBpRows
  // answers NO_REVERT exactly then, so the second measure would rebuild the pool
  // that just refused every candidate.
  const again = revert === NO_REVERT ? null : splitBpChrome(measureFocusables(root)).page;
  let el = again ? focusFirstOf(order(again), { dir }) : null;
  if (!el && !fromChrome && dir === "up") {
    el = focusFirstOf(bpChromeOrder(chrome.map((m) => m.el)), { dir });
  }
  return { el, revert };
}

// Eleven steps a second on a hold. Fast enough to cross a long row without
// waiting, slow enough that each step is a step the eye can follow.
const REPEAT_MIN_MS = 90;

export function useBpFocusRoot(params: {
  rootRef: React.RefObject<HTMLElement | null>;
  onBack: () => void;
  onOptions?: () => void;
  onTab?: (delta: number) => void;
  /**
   * A surface inside this root that steps by its own model, asked before
   * spatial navigation runs. A false return falls straight through, so nothing
   * is swallowed. This is the only sanctioned way to claim a direction: a
   * second window listener also fires, because stopPropagation does not stop a
   * sibling on the same object.
   */
  onDir?: (dir: BpDir) => boolean;
  enabled: boolean;
  routeKey: string;
}): { move: (dir: BpDir) => void; select: () => void } {
  const { rootRef, onBack, onOptions, onTab, onDir, enabled, routeKey } = params;
  const interactedRef = useRef(false);
  const repeatAtRef = useRef(0);
  const routeKeyRef = useRef(routeKey);
  routeKeyRef.current = routeKey;

  const remember = useCallback((el: HTMLElement) => {
    // A see-all is the way OUT of a row, never a position in it. Remembered, it
    // makes Down then Up return to the heading rather than to the card, and it
    // makes a route restore put the ring on a row heading on arrival.
    if (isBpRowSeeAll(el)) return;
    const key = restoreKeyOf(el);
    if (!key) return;
    rememberBpPosition(routeKeyRef.current, {
      key,
      rowKey: rowKeyOf(el),
      // Translated rails have no native vertical scroll. Reading scrollTop
      // just after moving the ring forces another style flush on webOS.
      scrollTop:
        isTvBuild() && bpInSelfRail(el)
          ? 0
          : (bpFocusScrollTarget(el) ?? scrollerOf(el)?.scrollTop ?? 0),
    });
    const rk = rowKeyOf(el);
    if (rk) rememberBpRowPosition(routeKeyRef.current, rk, key);
  }, []);

  const move = useCallback(
    (dir: BpDir) => {
      const root = bpFocusScope(rootRef.current);
      if (!root) return;
      interactedRef.current = true;
      markBpInteracted();

      // A canvas step keeps the same DOM focus. Only measure direction and
      // build spatial navigation helpers when focus leaves the scene.
      const ring = currentBpFocus(root);
      if (
        ring?.dataset?.sceneHome &&
        !ring.dispatchEvent(new CustomEvent("harbor:scene-move", { detail: dir, cancelable: true }))
      ) {
        if (!root.contains(ring)) recoverBpFocus(root);
        return;
      }
      const across = dir === "left" || dir === "right";
      let opening: BpRevert = NO_REVERT;
      let deep: BpRevert = NO_REVERT;
      let landed: HTMLElement | null = null;
      // Set only where bpRailStep answered null, never where it answered a pick
      // that focus() then refused: a refused pick means the index exists and the
      // reveal in moveVertically still has somewhere to look.
      let railMissed = false;

      const isRtl = getComputedStyle(root).direction === "rtl";
      const navDir = isRtl ? "right" : "left";

      // Apple's tvOS rule is that focus returns to the tab bar from anywhere
      // rather than by walking every row upward. Left already runs out at the
      // start of a row (Right in RTL), so that dead end becomes the direct path
      // to the nav: one press from any depth instead of one per row.
      //
      // The row names the tab it belongs to, so Left out of a movies row lands
      // on Movies rather than on whichever tab is active. That is what replaced
      // the lead tile: the tile was Left, Left, Enter to reach Movies, and this
      // is Left, Enter, with the whole nav still reachable from the same
      // landing. A row with no data-bp-row-tab keeps the plain active-tab
      // behaviour. Read off the row rather than the cell so every card in the
      // row escapes to the same place.
      const toNav = (from: HTMLElement): HTMLElement | null => {
        if (dir !== navDir || bpInChrome(from)) return null;
        const tab = from.closest<HTMLElement>("[data-bp-row]")?.dataset.bpRowTab;
        return focusBpTopBar(root, tab) ? currentBpFocus(root) : null;
      };

      // Both ends of a row lead somewhere now. In LTR, Left at the start reaches
      // the nav, Right at the end reaches the row's own see-all, and Left off that
      // see-all comes back to the cell it was pressed from. In RTL, these
      // horizontal endpoints are mirrored.
      //
      // Shared by the fast path and the slow path because they answer
      // identically once the origin is known, and the two drifting apart is how
      // a surface ends up with Right behaving differently depending on whether
      // the ring was measurable that frame. The pool arrives as a thunk: neither
      // see-all branch reads it, and on the fast path building it is a
      // measureFocusables over the whole track.
      const stepAcross = (from: HTMLElement, pool: () => Measured[]): HTMLElement | null => {
        if (isBpRowSeeAll(from)) return bpSeeAllExit(from, dir, isRtl);
        return (
          focusFirstOf(candidatesFor(from, pool(), dir), { dir }) ??
          bpSeeAllEnter(from, dir, isRtl) ??
          toNav(from)
        );
      };

      try {
        const live = ring !== null && isBpMeasurable(ring);

        // Fast paths, before the page is measured at all. Measuring all 271
        // focusables costs 16ms on a settled TV stick and 1577ms over a subtree
        // the browser has not laid out yet, and no one move needs more than one
        // container. Each of these narrows to the container candidatesFor would
        // have filtered the page pool down to anyway, so the candidate list is
        // identical rather than an approximation.
        if (ring && live) {
          if (dir === "down" && isBpRowSeeAll(ring)) {
            landed = bpSeeAllExit(ring, dir);
            if (landed) return;
          }

          const grid = ring.closest<HTMLElement>("[data-bp-grid]");
          if (grid) {
            if (isTvBuild() && ring.parentElement === grid && ring.hasAttribute("data-bp-tile")) {
              const next = adjacentPoster(ring, dir, true);
              if (next?.hasAttribute("data-bp-tile") && isBpMeasurable(next)) {
                landed = focusFirstOf([next], { dir });
                if (landed) return;
              }
            }
            landed = focusFirstOf(candidatesFor(ring, measureFocusables(grid), dir), { dir });
            if (landed) return;
            // A stack of heading + grid sections has no controls between grids.
            // Rank the adjacent section first, keeping the full page fallback
            // for the ends, hidden sections and refused focus.
            const section = grid.parentElement;
            if (
              !across &&
              isTvBuild() &&
              section?.parentElement?.hasAttribute("data-bp-grid-stack")
            ) {
              const sibling =
                dir === "up" ? section.previousElementSibling : section.nextElementSibling;
              const neighbor = sibling?.querySelector<HTMLElement>(":scope > [data-bp-grid]");
              if (neighbor) {
                landed = focusFirstOf(rankMeasured(ring, measureFocusables(neighbor), dir), {
                  dir,
                });
                if (landed) return;
              }
            }
            // gridEscapes refuses horizontal, so a horizontal dead end inside a
            // grid is the whole answer and no page-wide pool can change it.
            // Vertical does escape, and that escape needs the rest of the page.
            if (across) {
              landed = toNav(ring);
              if (!landed) nudge(ring, dir);
              return;
            }
          }

          const track = bpTrackScope(ring, dir);
          if (track) {
            // Only flat tracks guarantee DOM order matches screen order.
            // Ranked wrappers, disabled tiles and row ends use geometry below.
            if (
              isTvBuild() &&
              track.hasAttribute("data-bp-linear") &&
              (ring.parentElement === track || ring.parentElement?.hasAttribute("data-bp-strip")) &&
              (bpInSelfRail(ring) || !!track.closest("[data-bp-detail-scroll]"))
            ) {
              const next =
                (dir === "right") !== isRtl ? ring.nextElementSibling : ring.previousElementSibling;
              if (
                next instanceof HTMLElement &&
                next.hasAttribute("data-bp-tile") &&
                isBpMeasurable(next) &&
                applyBpFocus(next, { dir, adjacent: true })
              ) {
                landed = next;
                return;
              }
            }
            // Terminal on purpose. The slow path would narrow the page pool back
            // down to this same track and reach the identical dead end, so all
            // that is left after it is the two row escapes and the shake.
            landed = stepAcross(ring, () => measureFocusables(track));
            if (!landed) nudge(ring, dir);
            return;
          }

          // The home rail animates its transform, so cross-row geometry is in
          // flight for 420ms. Stepping by row index keeps vertical deterministic.
          if (!across) {
            const quick = bpRailStep(ring, dir);
            if (quick) {
              const ok = applyBpFocus(quick.el, { dir });
              quick.revert();
              if (ok) {
                landed = quick.el;
                return;
              }
            } else {
              railMissed = true;
            }
          }
        }

        // The mark and the browser's own focus can come apart: anything that
        // focuses a cell without going through applyBpFocus leaves the page
        // with a real activeElement and nothing marked. currentBpFocus then
        // answers null, every arrow press falls into the seed branch below, and
        // vertical navigation is dead while Left and Right still appear to work
        // because those are the browser moving between siblings. Adopting the
        // live activeElement as the origin is what keeps Down alive.
        const active = document.activeElement;
        const adopted =
          active instanceof HTMLElement && root.contains(active) && isBpFocusable(active)
            ? active
            : null;
        const marked = ring ?? adopted;
        // A ring parked on a skipped row measures as nothing. Treating that as
        // nothing focused seeds from the top of the page and throws the user
        // somewhere random, so prove the source is gone before giving up on it.
        // isBpMeasurable is the one-element form of the pool test, so asking it
        // here rather than checking the pool afterwards is what stops a lost
        // ring costing two full page measures instead of one.
        const lost = marked !== null && isBpFocusable(marked) && !isBpMeasurable(marked);
        if (lost) opening = revealBpRows(root);

        let pool = measureFocusables(root);
        if (pool.length === 0 && !lost) {
          opening = revealBpRows(root);
          pool = measureFocusables(root);
        }
        if (pool.length === 0) return;

        // An arrow press with nothing focused has to put the ring somewhere
        // rather than swallow the key and leave the screen stuck.
        const from = marked && pool.some((m) => m.el === marked) ? marked : null;
        if (!from) {
          const seed = root.querySelector<HTMLElement>("[data-bp-autofocus='true']");
          // Seeding answers "nothing is focused", not "go this way", so the nav
          // must stay out of it. The whole pool was offered here and the first
          // cell that accepted was the top bar, so a Down out of a detail hero
          // teleported into the nav the moment the ring left the pool.
          const { page } = splitBpChrome(pool);
          const all = (page.length > 0 ? page : pool).map((m) => m.el);
          const order = seed ? [seed, ...all.filter((el) => el !== seed)] : all;
          landed = focusFirstOf(order, { dir });
          return;
        }

        if (!across) {
          // Skipped when the fast path above already ran it: same origin, same
          // tree, and bpRailStep measures a whole row per candidate index.
          if (!(live && from === ring)) {
            const stepped = bpRailStep(from, dir);
            if (stepped) {
              const ok = applyBpFocus(stepped.el, { dir });
              stepped.revert();
              if (ok) {
                landed = stepped.el;
                return;
              }
            } else {
              railMissed = true;
            }
          }
          const picked = moveVertically(from, root, pool, dir, railMissed && bpInSelfRail(from));
          deep = picked.revert;
          landed = picked.el;
        } else {
          landed = stepAcross(from, () => pool);
        }

        if (!landed) nudge(from, dir);
      } finally {
        deep();
        opening();
        if (landed) {
          if (across) setBpAnchorFrom(landed);
          remember(landed);
        } else if (!currentBpFocus(root)) {
          // A press that lands nothing still has to leave a ring. The two paths
          // that give up without a nudge, an empty pool and a seed pass where
          // every candidate refused, otherwise swallow every later press and
          // the surface is stuck for good.
          recoverBpFocus(root);
        }
      }
    },
    [rootRef, remember],
  );

  const select = useCallback(() => {
    // Scoped, never raw root: an open dialog must not let Enter reach the row
    // behind it that still carries data-bp-focus.
    const root = bpFocusScope(rootRef.current);
    const el = currentBpFocus(root);
    if (!el) {
      recoverBpFocus(rootRef.current);
      return;
    }
    SFX.click();
    // Before the click, not after. The click may push a route that unmounts this
    // tile in the same task, in which case nothing is ever painted pressed and
    // the press costs nothing. When the route is a lazy chunk that has to load,
    // which is the case this exists for, the yield lets the pressed frame paint
    // and the wait stops reading as a dropped press.
    bpPressOn(el);
    el.click();
  }, [rootRef]);

  useEffect(() => {
    if (!enabled) return;
    void routeKey;

    let observer: MutationObserver | null = null;
    const deadline = Date.now() + SETTLE_WINDOW_MS;
    const seq = bpInteractionSeq();
    interactedRef.current = false;
    resetBpAnchor();
    setBpRailRoute(routeKey);

    const saved = readBpPosition(routeKey);
    let restored = false;
    let layout: ResizeObserver | undefined;
    let settle: number | undefined;

    const attempt = () => {
      if (bpOverlayOpen() || bpInteractionSeq() !== seq) return;
      const root = bpFocusScope(rootRef.current);
      if (!root) return;
      const focused = currentBpFocus(root);

      if (!restored && saved) {
        const previous = findByRestoreKey(root, saved.key, saved.rowKey);
        if (previous) {
          const scroller = scrollerOf(previous);
          if (scroller && !(isTvBuild() && bpInSelfRail(previous)))
            scroller.scrollTop = saved.scrollTop;
          // Only a landed restore may disarm the seed pass below. A remembered
          // key can resolve to an element that refuses focus.
          restored = setBpFocus(previous, { silent: true });
          // Route restore never goes through move(), so the per-row memory that
          // vertical entry reads would still be empty and the first Down then Up
          // would drop the ring on card one of the row just returned to.
          if (restored) {
            remember(previous);
            // Episodes and cast can arrive after the saved row. Keep the
            // ring in view without replaying focus or horizontal motion.
            if (
              scroller?.hasAttribute("data-bp-detail-scroll") &&
              typeof ResizeObserver !== "undefined"
            ) {
              layout = new ResizeObserver(() => {
                if (
                  !previous.isConnected ||
                  bpInteractionSeq() !== seq ||
                  currentBpFocus(root) !== previous ||
                  bpOverlayOpen()
                ) {
                  layout?.disconnect();
                  return;
                }
                revealBpVertical(previous, previous.getBoundingClientRect(), "auto");
              });
              for (const child of scroller.children) layout.observe(child);
              settle = window.setTimeout(() => layout?.disconnect(), SETTLE_WINDOW_MS);
            }
            return;
          }
        }
      }

      if (
        focused &&
        (interactedRef.current || restored || focused.dataset.bpAutofocus === "true")
      ) {
        return;
      }
      const marked = root.querySelector<HTMLElement>("[data-bp-autofocus='true']");
      const target = marked ?? (focused ? null : bpFirstFocusable(root));
      if (!target || target === focused) return;
      setBpFocus(target, { silent: true });
    };

    // Late shelves and action buttons can arrive after the first focus
    // attempt. Their retries also need the browser's completed layout.
    const root = bpFocusScope(rootRef.current);
    let cancelPending: (() => void) | undefined;
    const tick = () => {
      cancelPending = undefined;
      attempt();
      if (Date.now() > deadline) observer?.disconnect();
    };

    const schedule = () => {
      if (cancelPending) return;
      if (isTvBuild() && bpInteractionSeq() !== seq) {
        observer?.disconnect();
        return;
      }
      cancelPending = afterBpLayout(rootRef.current, tick);
    };

    schedule();
    if (root) {
      observer = new MutationObserver(schedule);
      observer.observe(root, { childList: true, subtree: true });
    }
    const keepAlive = window.setInterval(() => {
      if (Date.now() > deadline) {
        window.clearInterval(keepAlive);
        return;
      }
      schedule();
    }, 400);

    return () => {
      window.clearInterval(keepAlive);
      window.clearTimeout(settle);
      cancelPending?.();
      layout?.disconnect();
      observer?.disconnect();
    };
  }, [enabled, routeKey, rootRef, interactedRef, remember]);

  // Recovery only ever ran when setBpFocus refused a candidate, so nothing
  // watched for the marked element being unmounted. A row re-rendering as its
  // catalog lands takes the ring with it: the mark count drops to zero, the
  // browser drops focus to whatever is left, and every later arrow press finds
  // no origin and re-seeds instead of moving. During a normal move there are
  // briefly two marks and never zero, so zero is only ever the broken state.
  // Cancel the outgoing route's blur during commit, before recovery can
  // focus the first card of the new route ahead of its saved card.
  useLayoutEffect(() => {
    if (!enabled) return;
    let cancel: (() => void) | undefined;
    const onOut = () => {
      if (cancel) return;
      cancel = afterBpLayout(rootRef.current, () => {
        cancel = undefined;
        if (routeKeyRef.current !== routeKey) return;
        const root = bpFocusScope(rootRef.current);
        if (!root || bpOverlayOpen()) return;
        // A preserved canvas can retain the mark while Chromium has
        // returned native focus to the body during a dialog teardown.
        if (currentBpFocus(root) && document.activeElement !== document.body) return;
        recoverBpFocus(root);
      });
    };
    document.addEventListener("focusout", onOut, true);
    return () => {
      document.removeEventListener("focusout", onOut, true);
      cancel?.();
    };
  }, [rootRef, enabled, routeKey]);

  useEffect(() => {
    if (!enabled) return;
    const editing = (): boolean => {
      const active = document.activeElement as HTMLElement | null;
      return active?.tagName === "INPUT" || active?.tagName === "TEXTAREA";
    };
    const onKey = (e: KeyboardEvent) => {
      if (bpOverlayOpen()) return;
      const dir = directions[e.key];
      if (dir) {
        e.preventDefault();
        e.stopPropagation();
        // The guide steps by time and channel index, which geometry cannot
        // reproduce. It declines whenever the ring is outside it or the move
        // would leave it, and that falls through to normal spatial nav.
        if (bpGuideHandledKey(dir)) return;
        // The queue steps by pool cursor, which is not a geometry the pool of
        // focusables can express: its deck is one full-screen cell with no
        // horizontal sibling to rank. It declines both vertical directions and
        // declines at either end of the run, so Up and Down still reach the
        // rail and a press with nowhere to go still gets the shake.
        if (bpQueueHandledKey(dir)) return;
        // Setup's held-Down jump to its action rail. The only handler here that
        // is given e.repeat, because a hold and a burst of taps are otherwise
        // identical. It declines every direction but Down, and declines that
        // one too unless the rail is genuinely the next thing.
        if (bpOnboardHandledKey(dir, e.repeat)) return;
        if (onDir?.(dir)) return;
        // A held remote key repeats about twenty times a second and every one
        // of those runs a full move: a reveal, a measure, and a :has() recalc
        // across the whole rail. The device cannot retire them at that rate, so
        // the queue grows faster than it drains and the app stops answering
        // until the key is released. Dropping a repeat costs one timestamp
        // compare, which is what lets the queue drain at all. Only repeats are
        // gated; a real press always moves in the frame it arrives.
        if (e.repeat) {
          const now = performance.now();
          if (now - repeatAtRef.current < REPEAT_MIN_MS) return;
          repeatAtRef.current = now;
        } else {
          repeatAtRef.current = performance.now();
        }
        move(dir);
        return;
      }
      if (isBpNavJumpKey(e.key) && !editing()) {
        e.preventDefault();
        e.stopPropagation();
        interactedRef.current = true;
        markBpInteracted();
        focusBpTopBar(rootRef.current);
        return;
      }
      if (e.key === "Enter" || e.key === " ") {
        if (editing()) return;
        e.preventDefault();
        e.stopPropagation();
        select();
        return;
      }
      if (e.key === "Escape" || e.key === "Backspace") {
        if (e.key === "Backspace" && editing()) return;
        e.preventDefault();
        e.stopPropagation();
        SFX.close();
        onBack();
        return;
      }
      if (e.key === "PageUp" || e.key === "PageDown") {
        e.preventDefault();
        e.stopPropagation();
        interactedRef.current = true;
        SFX.pageTurn(e.key === "PageDown" ? "next" : "prev");
        onTab?.(e.key === "PageDown" ? 1 : -1);
        return;
      }
      if (
        (e.key === "Tab" || e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) &&
        onOptions
      ) {
        e.preventDefault();
        e.stopPropagation();
        SFX.open();
        onOptions();
      }
    };
    // The release. A press that survived its own click, anything that did not
    // navigate, hands the tile back on key up; bp-press has its own timeout for
    // the far commoner case where the route took the tile with it.
    const onUp = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") bpPressOff();
    };
    // Keep the ring and viewport together on Magic Remote wheel input.
    // A wheel turn sends several ticks, so advance by rows, like the D-pad.
    let wheelAt = -Infinity;
    let wheelDir = 0;
    const onWheel = (e: WheelEvent) => {
      if (!e.deltaY || e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      const viewport = e.target instanceof Element && e.target.closest("[data-bp-viewport]");
      if (!viewport || !rootRef.current?.contains(viewport) || editing() || bpOverlayOpen()) return;
      if (bpFocusScope(rootRef.current) !== rootRef.current) return;
      e.preventDefault();
      const now = performance.now();
      const sign = Math.sign(e.deltaY);
      if (wheelDir === sign && now - wheelAt < 280) return;
      wheelAt = now;
      wheelDir = sign;
      move(sign > 0 ? "down" : "up");
    };
    if (isTvBuild()) window.addEventListener("wheel", onWheel, { passive: false });
    // OK acts on the highlighted control, so a click moves the highlight with it.
    const onClick = (e: MouseEvent) => {
      const el =
        e.isTrusted && e.target instanceof Element
          ? e.target.closest<HTMLElement>("[data-bp-focusable]")
          : null;
      const root = bpFocusScope(rootRef.current);
      if (!el || !root?.contains(el) || el === currentBpFocus(root) || editing()) return;
      markBpInteracted();
      if (setBpFocus(el, { silent: true }) && !bpInChrome(el)) remember(el);
    };
    window.addEventListener("click", onClick, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onUp, true);
    return () => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onUp, true);
      bpPressOff();
    };
  }, [enabled, move, select, remember, onBack, onOptions, onTab, onDir, rootRef]);

  return { move, select };
}
