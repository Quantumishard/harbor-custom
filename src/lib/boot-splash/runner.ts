import { fitViewBox, flipFor, type Box } from "./geometry";
import type { BootSplashHandle, DockHooks } from "./handle";
import type { Ink } from "./ink";
import type { DockTargets } from "./targets";
import {
  ARRIVAL_END_MS,
  BACKDROP_FADE_MS,
  BOAT_TINTS,
  FLIGHT_EASING,
  FLIGHT_MS,
  FOLD_MS,
  LAND_MS,
  MARK_GAP,
  MARK_W,
  READY_FOLD_MS,
  ROCK_CYCLE_MS,
  ROCK_KEYFRAMES,
  SETTLE_MS,
  WORD_TINTS,
  arrivalKeyframes,
  rockTransform,
} from "./timeline";

/** Everything the runner touches outside its own nodes, so tests can drive it with fakes. */
export type SplashEnv = {
  root: HTMLElement;
  animate: (el: Element, frames: Keyframe[], opts: KeyframeAnimationOptions) => Animation;
  now: () => number;
  setTimeout: (fn: () => void, ms: number) => unknown;
  findTargets: () => DockTargets;
  rect: (el: Element) => Box;
  ink: (el: Element) => Ink;
  /** A key, a click or a controller press while the sail-in plays. */
  onPress: (listener: () => void) => () => void;
  /** index.html's still logo is on screen already (the window showed after its fallback). */
  restingShown: () => boolean;
  mark: (name: string) => void;
  event: (name: string, detail: Record<string, unknown>) => void;
};

type Outcome = "ok" | "mark-only" | "none" | "late" | "moved" | "error";

const SVG = "http://www.w3.org/2000/svg";
// The arrival starts at the window's show time, but never skips more than this of it.
const ANCHOR_MAX_MS = 250;
// A lost finish event must never hold Home: each wait also ends this long after its due time.
const LATE_MS = 250;
// The resting rock stops by itself after a minute, so a splash dismissed by another path (boot
// recovery) never keeps a frame loop running for the rest of the session.
const ROCK_FOR_MS = 60 * ROCK_CYCLE_MS;
const BOX = "position:absolute;inset:0;";
const REST = "translate(0px, 0px) scale(1)";

const fmt = (v: number) => String(Math.round(v * 1000) / 1000 || 0);

/** Every length in a CSS filter, in px, times `factor`. A url() is left as it is. */
const scalePx = (filter: string, factor: number) =>
  filter.replace(
    /url\((?:"(?:\\.|[^"\\])*"|[^)]*)\)|(-?\d*\.?\d+(?:e[-+]?\d+)?)px/gi,
    (match, n?: string) => (n === undefined ? match : `${fmt(Number(n) * factor)}px`),
  );

/** The drawn area of an SVG box (the default xMidYMid meet); the box itself without a viewBox. */
function inkBox(box: Box, viewBox: string | null): Box {
  const size = viewBox
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  if (!size || size.length !== 4 || !(size[2] > 0) || !(size[3] > 0)) return box;
  return fitViewBox(box, size[2], size[3]);
}

export function createBootSplash(env: SplashEnv): BootSplashHandle {
  const { root } = env;
  const doc = root.ownerDocument;
  let state: BootSplashHandle["state"] = "waiting";
  let broken = false;
  let skipped = false;
  let hurried = false;
  let startAt = 0;
  // Where the arrival is on its own clock, from the last change of its pace.
  let pace = { at: 0, done: 0, rate: 1 };
  // Ends the arrival once. A fold sets an earlier timer for it, in case the finish event is lost.
  let arrivalEnd = () => {};
  let pendingDock: DockHooks | null = null;
  let dockEnded = () => {};
  let stopPresses = () => {};
  let arrival: Animation[] = [];
  let parts: {
    backdrop: HTMLElement;
    wordSlot: HTMLElement;
    boat: HTMLElement;
    rock: { el: HTMLElement; anim: Animation };
    clip: HTMLElement;
    word: HTMLElement;
    trails: { el: HTMLElement; rock?: Animation }[];
    markViewBox: string;
    wordViewBox: string;
  } | null = null;
  const built: Element[] = [];
  const hidden: Element[] = [];
  // Every animation the splash starts. Once its nodes are gone they are cancelled: Chromium keeps
  // ticking a running animation on a removed node.
  const running: Animation[] = [];
  // main.tsx's other paths (boot recovery) dismiss the splash today's way; after that it is not ours.
  const alive = () => root.isConnected && !root.classList.contains("gone");

  const box = (className: string, style: string) => {
    const el = doc.createElement("div");
    el.className = className;
    el.style.cssText = style;
    return el;
  };
  const glyph = (viewBox: string, href: string) => {
    const svg = doc.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", viewBox);
    svg.setAttribute("fill", "currentColor");
    const use = doc.createElementNS(SVG, "use");
    use.setAttribute("href", href);
    svg.append(use);
    return svg;
  };
  const animate = (el: Element, keyframes: Keyframe[], opts: KeyframeAnimationOptions) => {
    const anim = env.animate(el, keyframes, opts);
    running.push(anim);
    return anim;
  };
  const stopAll = () => {
    for (const anim of running.splice(0)) anim.cancel();
  };
  const once = (fn: () => void) => {
    let done = false;
    return () => {
      if (done) return;
      done = true;
      fn();
    };
  };
  /**
   * Runs `fn` when `anim` finishes, or `ms` plus a margin from now if its event is lost. Returns
   * the guarded `fn`, which a fold sets an earlier timer for.
   */
  const after = (anim: Animation, ms: number, fn: () => void) => {
    const run = once(fn);
    anim.onfinish = run;
    env.setTimeout(run, ms + LATE_MS);
    return run;
  };
  const safely = (what: string, fn: () => void) => {
    try {
      fn();
    } catch (error) {
      env.event("splash.error", { at: what, message: String(error) });
    }
  };

  // A press only skips. It is neither swallowed nor sent again: the app's own key handling is
  // already running during the sail-in and takes the press itself.
  function onPress() {
    if (alive()) handle.skip();
    else stopPresses();
  }

  function start(atMs?: number) {
    if (state !== "waiting" || broken || !alive()) return;
    try {
      const lockup = doc.getElementById("hb-lockup");
      const markSlot = doc.getElementById("hb-mark-slot");
      const wordSlot = doc.getElementById("hb-word-slot");
      const markViewBox = doc.getElementById("hb-mark-template")?.getAttribute("viewBox");
      const wordViewBox = doc.getElementById("hb-word-template")?.getAttribute("viewBox");
      if (!lockup || !markSlot || !wordSlot || !markViewBox || !wordViewBox) {
        throw new Error("the lockup is incomplete");
      }
      const now = env.now();
      const known = typeof atMs === "number" && Number.isFinite(atMs);
      // A show time from before this page is a reload (the timeline keeps the first launch's), and
      // a late window already shows the still logo: either way the logo starts at rest and never
      // holds Home.
      const reload = known && atMs < 0;
      const atRest = reload || env.restingShown();
      const at = known && atMs >= 0 ? atMs : now;
      startAt = atRest ? now - ARRIVAL_END_MS : Math.min(now, Math.max(at, now - ANCHOR_MAX_MS));
      pace = { at: startAt, done: 0, rate: 1 };

      // The backdrop gets its own layer so it can fade while the logo flies.
      const backdrop = box("hb-backdrop", `${BOX}background:var(--hb-canvas,#0a0a0a)`);
      lockup.before(backdrop);
      built.push(backdrop);
      lockup.style.position = "relative";
      root.style.background = "transparent";

      const boats = BOAT_TINTS.map((tint) => {
        const el = box(
          "hb-boat",
          `${BOX}transform-origin:50% 60%;opacity:0;will-change:transform,opacity`,
        );
        if (tint) el.style.color = tint;
        const rock = box("hb-rock", `${BOX}transform-origin:50% 60%`);
        rock.append(glyph(markViewBox, "#hb-mark-glyph"));
        el.append(rock);
        markSlot.append(el);
        built.push(el);
        return { el, rock };
      });
      const clip = box(
        "hb-clip",
        "position:absolute;left:0;top:-20px;right:-40px;bottom:-20px;overflow:hidden;will-change:transform",
      );
      const words = WORD_TINTS.map((tint) => {
        const el = box(
          "hb-word",
          "position:absolute;left:0;top:20px;width:calc(100% - 40px);height:calc(100% - 40px);opacity:0;will-change:transform,opacity",
        );
        if (tint) el.style.color = tint;
        el.append(glyph(wordViewBox, "#hb-word-glyphs"));
        clip.append(el);
        return el;
      });
      wordSlot.append(clip);
      built.push(clip);
      root.setAttribute("data-boot-started", "");

      // The lockup is smaller on a phone.
      const markBox = env.rect(markSlot);
      const frames = arrivalKeyframes({
        markW: markBox.width,
        gap: MARK_GAP * (markBox.width / MARK_W),
        wordW: env.rect(wordSlot).width,
      });
      const play = (el: Element, keyframes: Keyframe[], opts: KeyframeAnimationOptions) => {
        const anim = animate(el, keyframes, opts);
        anim.startTime = startAt;
        return anim;
      };
      const timing: KeyframeAnimationOptions = {
        duration: ARRIVAL_END_MS,
        easing: "linear",
        fill: "both",
      };
      const boatArrivals = boats.map((b, i) => play(b.el, frames.marks[i], timing));
      arrival = [
        ...boatArrivals,
        play(clip, frames.clip, timing),
        ...words.map((w, i) => play(w, frames.words[i], timing)),
      ];
      const rocks = boats.map((b) =>
        play(b.rock, ROCK_KEYFRAMES, {
          duration: ROCK_CYCLE_MS,
          iterations: ROCK_FOR_MS / ROCK_CYCLE_MS,
          easing: "linear",
        }),
      );
      const ink = boats.length - 1;
      parts = {
        backdrop,
        wordSlot,
        boat: boats[ink].el,
        rock: { el: boats[ink].rock, anim: rocks[ink] },
        clip,
        word: words[words.length - 1],
        trails: [
          ...boats.slice(0, ink).map((b, i) => ({ el: b.el, rock: rocks[i] })),
          ...words.slice(0, -1).map((el) => ({ el })),
        ],
        markViewBox,
        wordViewBox,
      };
      stopPresses = env.onPress(onPress);
      state = "arriving";
      env.mark("splash.arrival-start");
      if (atRest) {
        env.event("splash.at-rest", { why: reload ? "reload" : "late" });
        if (reload) animate(lockup, [{ opacity: 0 }, { opacity: 1 }], { duration: FOLD_MS });
        arrived();
      } else {
        arrivalEnd = after(boatArrivals[ink], startAt + ARRIVAL_END_MS - now, arrived);
      }
    } catch (error) {
      broken = true;
      // A throw after the arrival began would park a dock that no arrival ends: main.tsx hands
      // over today's way instead, from today's boat (sail mode hides it).
      state = "waiting";
      stopPresses();
      for (const el of built) el.remove();
      built.length = 0;
      stopAll();
      parts = null;
      root.removeAttribute("data-boot-started");
      root.style.removeProperty("background");
      root.setAttribute("data-boot-mode", "classic");
      env.event("splash.error", { at: "start", message: String(error) });
    }
  }

  function arrived() {
    if (state !== "arriving") return;
    state = "resting";
    stopPresses();
    env.mark("splash.arrival-end");
    // Dismissed today's way meanwhile (boot recovery): stop everything once its fade is over.
    if (!alive()) env.setTimeout(stopAll, BACKDROP_FADE_MS);
    // The trails are invisible by now; drop their layers.
    for (const trail of parts?.trails ?? []) {
      trail.rock?.cancel();
      trail.el.remove();
    }
    if (parts) parts.trails = [];
    if (pendingDock) {
      const hooks = pendingDock;
      pendingDock = null;
      dockNow(hooks);
    }
  }

  /** Plays what is left of the arrival in `ms`; with less than that left, the pace stays. */
  function fold(ms: number) {
    const now = env.now();
    const done = pace.done + (now - pace.at) * pace.rate;
    const left = ARRIVAL_END_MS - done;
    // Left in real time at the pace it has now, which an earlier fold may have raised.
    if (left / pace.rate <= ms) return;
    pace = { at: now, done, rate: left / ms };
    // The rate and the start time are both set by hand, the rate first, since its setter moves the
    // start time. updatePlaybackRate leaves the new start to the browser's next frame, and with the
    // main thread busy just then the logo jumped back.
    for (const anim of arrival) {
      anim.playbackRate = pace.rate;
      anim.startTime = now - done / pace.rate;
    }
    env.setTimeout(arrivalEnd, ms + LATE_MS);
  }

  function finish(outcome: Outcome, why: string) {
    if (state === "done") return;
    state = "done";
    env.mark("splash.dock-end");
    env.event("splash.dock", { outcome, why, skipped });
    dockEnded();
  }

  function restore() {
    for (const el of hidden) el.removeAttribute("data-boot-hidden");
    hidden.length = 0;
  }

  /** Today's hand-over: the whole splash fades in 280 ms. */
  function fadeOut(gone: () => void, outcome: Outcome, why: string) {
    root.classList.add("gone");
    env.setTimeout(() => {
      root.remove();
      stopAll();
      gone();
      finish(outcome, why);
    }, BACKDROP_FADE_MS);
  }

  function dockNow(hooks: DockHooks) {
    const wasStarted = state !== "waiting";
    state = "docking";
    env.mark("splash.dock-start");
    const gone = once(() => safely("backdrop-gone", hooks.backdropGone));
    dockEnded = () => safely("dock-ended", hooks.dockEnded);
    safely("reveal", hooks.revealHome);
    if (!wasStarted || !parts) {
      fadeOut(gone, broken ? "error" : "late", broken ? "start" : "late");
      return;
    }
    if (!alive()) {
      fadeOut(gone, "none", "removed");
      return;
    }
    let targets: DockTargets;
    try {
      targets = env.findTargets();
    } catch (error) {
      env.event("splash.error", { at: "targets", message: String(error) });
      targets = { mark: null, word: null, reason: "none", why: "error" };
    }
    if (!targets.mark) {
      fadeOut(gone, "none", targets.why);
      return;
    }
    try {
      fly(parts, targets, targets.mark, gone);
    } catch (error) {
      env.event("splash.error", { at: "dock", message: String(error) });
      restore();
      fadeOut(gone, "error", "dock");
    }
  }

  function fly(
    p: NonNullable<typeof parts>,
    targets: DockTargets,
    mark: Element,
    gone: () => void,
  ) {
    const fade = (el: Element, from: number, to: number, ms: number, easing = "linear") =>
      animate(el, [{ opacity: from }, { opacity: to }], {
        duration: ms,
        easing,
        fill: "forwards",
      });

    fade(p.backdrop, 1, 0, BACKDROP_FADE_MS, "ease-out");
    env.setTimeout(gone, BACKDROP_FADE_MS);

    // The rock eases back to level from wherever it is (level once its minute is over).
    p.rock.anim.cancel();
    animate(
      p.rock.el,
      [
        { transform: rockTransform(Math.min(env.now() - startAt, ROCK_FOR_MS)) },
        { transform: rockTransform(0) },
      ],
      { duration: SETTLE_MS, easing: "ease-out", fill: "forwards" },
    );

    const ink = env.ink(root);
    const flights: { el: HTMLElement; target: Element; to: Box; cut: boolean }[] = [];
    const launch = (
      el: HTMLElement,
      flip: { tx: number; ty: number; scale: number },
      target: Element,
      to: Box,
      tint: { carrier: HTMLElement; viewBox: string; href: string },
    ) => {
      // Read before the target is hidden.
      const real = env.ink(target);
      if (real.pixel !== ink.pixel || real.glow) {
        // The chrome's logo is another color, or glows: a copy in that color, with that glow,
        // fades in on the way. The copy is scaled by the flight, so its glow is scaled back.
        const copy = glyph(tint.viewBox, tint.href);
        copy.setAttribute("class", "hb-tint");
        copy.style.cssText = `${BOX}color:${real.color};opacity:0`;
        if (real.glow) copy.style.filter = scalePx(real.glow, 1 / flip.scale);
        tint.carrier.append(copy);
        fade(copy, 0, 1, FLIGHT_MS);
      }
      // A logo shown dimmed (the hybrid title bar's): the copy arrives at that strength.
      if (real.opacity < 1) fade(el, 1, real.opacity, FLIGHT_MS, FLIGHT_EASING);
      target.setAttribute("data-boot-hidden", "");
      hidden.push(target);
      // A glow is see-through as well: a copy fading over it would add its glow to the real one.
      flights.push({ el, target, to, cut: real.opacity * real.alpha < 1 || !!real.glow });
      return animate(
        el,
        [
          { transform: REST },
          {
            transform: `translate(${fmt(flip.tx)}px, ${fmt(flip.ty)}px) scale(${fmt(flip.scale)})`,
          },
        ],
        { duration: FLIGHT_MS, easing: FLIGHT_EASING, fill: "forwards" },
      );
    };

    // Ink box to ink box: the mark's viewBox fitted into each box. The word template's viewBox is
    // the sidebar label's own box (scripts/boot-wordmark.py), so its box is its ink box.
    const boatBox = env.rect(p.boat);
    const markTo = env.rect(mark);
    const markFlight = launch(
      p.boat,
      flipFor(
        { x: boatBox.x + 0.5 * boatBox.width, y: boatBox.y + 0.6 * boatBox.height },
        inkBox(boatBox, p.markViewBox),
        inkBox(markTo, mark.getAttribute("viewBox")),
      ),
      mark,
      markTo,
      { carrier: p.rock.el, viewBox: p.markViewBox, href: "#hb-mark-glyph" },
    );
    if (targets.word) {
      const clipBox = env.rect(p.clip);
      const wordTo = env.rect(targets.word);
      p.clip.style.transformOrigin = "0 0";
      launch(
        p.clip,
        flipFor({ x: clipBox.x, y: clipBox.y }, env.rect(p.word), wordTo),
        targets.word,
        wordTo,
        { carrier: p.word, viewBox: p.wordViewBox, href: "#hb-word-glyphs" },
      );
    } else {
      fade(p.wordSlot, 1, 0, BACKDROP_FADE_MS, "ease-out");
    }

    after(markFlight, FLIGHT_MS, () => {
      // A logo that was replaced or moved on the way gets no landing: the flying one fades.
      let outcome: Outcome = targets.reason;
      let why = targets.why;
      try {
        const intact = flights.every(({ target, to }) => {
          if (!target.isConnected) return false;
          const now = env.rect(target);
          return (
            Math.abs(now.x - to.x) <= 1 &&
            Math.abs(now.y - to.y) <= 1 &&
            Math.abs(now.width - to.width) <= 1 &&
            Math.abs(now.height - to.height) <= 1
          );
        });
        if (!intact) outcome = "moved";
      } catch (error) {
        env.event("splash.error", { at: "landing", message: String(error) });
        outcome = "error";
        why = "landing";
      }
      // The real logo shows at once under the landed copy, which fades out over it: fading the
      // logo in at the same time would dim it by a quarter halfway (two half-opaque layers).
      // Over a see-through logo the two would add up instead, so there the copy is cut.
      restore();
      let landMs = LAND_MS;
      try {
        for (const flight of flights) fade(flight.el, flight.cut ? 0 : 1, 0, LAND_MS);
      } catch (error) {
        // The copies must never outlive the dock over the real logo: drop them at once.
        env.event("splash.error", { at: "land", message: String(error) });
        outcome = "error";
        why = "land";
        landMs = 0;
      }
      env.setTimeout(() => {
        root.remove();
        stopAll();
        gone();
        finish(outcome, why);
      }, landMs);
    });
  }

  const handle: BootSplashHandle = {
    get state() {
      return state;
    },
    start,
    skip() {
      if (skipped || state !== "arriving") return;
      skipped = true;
      env.mark("splash.skipped");
      fold(FOLD_MS);
    },
    hurry() {
      if (hurried || skipped || state !== "arriving") return;
      hurried = true;
      env.mark("splash.hurried");
      fold(READY_FOLD_MS);
    },
    dock(hooks) {
      if (state === "docking" || state === "done" || pendingDock) return;
      if (state === "arriving") {
        pendingDock = hooks;
        return;
      }
      dockNow(hooks);
    },
  };
  return handle;
}
