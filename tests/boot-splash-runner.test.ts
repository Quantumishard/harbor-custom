import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";
import { fitViewBox, flipFor, type Box } from "../src/lib/boot-splash/geometry.ts";
import type { Ink } from "../src/lib/boot-splash/ink.ts";
import { createBootSplash, type SplashEnv } from "../src/lib/boot-splash/runner.ts";
import type { DockTargets } from "../src/lib/boot-splash/targets.ts";
import {
  ARRIVAL_END_MS,
  BACKDROP_FADE_MS,
  FLIGHT_MS,
  FOLD_MS,
  LAND_MS,
  MARK_GAP,
  READY_FOLD_MS,
  MARK_W,
  SETTLE_MS,
  arrivalKeyframes,
} from "../src/lib/boot-splash/timeline.ts";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

// The resting lockup in a 1280x800 window, as Chromium lays it out.
const MARK_BOX: Box = { x: 417.19, y: 352, width: 96, height: 96 };
const WORD_BOX: Box = { x: 517.98, y: 352, width: 344.83, height: 105.6 };
const SIDEBAR_MARK: Box = { x: 28, y: 20, width: 40, height: 40 };
const SIDEBAR_WORD: Box = { x: 70, y: 18, width: 143.68, height: 44 };

type Fake = {
  el: Element;
  frames: Keyframe[];
  opts: KeyframeAnimationOptions;
  // The animation's own clock, which is all a compositor is given.
  startTime: number;
  playbackRate: number;
  /** A rate from updatePlaybackRate is still waiting for the next frame. */
  readonly pending: boolean;
  rateCalls: number[];
  canceled: boolean;
  fired: boolean;
  onfinish: (() => void) | null;
  updatePlaybackRate(rate: number): void;
  frame(): void;
  cancel(): void;
  /** How far in it is at `time`, in its own milliseconds. */
  at(time: number): number;
  end(): number;
};

function setup(
  options: {
    targets?: (doc: Document) => DockTargets;
    ink?: (el: Element) => Partial<Ink>;
    /** Animations never report their finish (a lost `finish` event). */
    silent?: boolean;
    onPress?: SplashEnv["onPress"];
    /** index.html's still logo has already faded in (the window showed late). */
    restingShown?: boolean;
    /** Animations the page refuses to start. */
    refuse?: (el: Element, opts: KeyframeAnimationOptions) => boolean;
    /** How old the page's last frame is when script runs: the document timeline shows its time. */
    frameAge?: number;
  } = {},
) {
  const dom = new JSDOM(html);
  const document = dom.window.document;
  const root = document.getElementById("harbor-boot")!;
  root.setAttribute("data-boot-mode", "sail");
  document.body.insertAdjacentHTML(
    "beforeend",
    '<aside><svg id="tmark" viewBox="0 0 700 642.88" data-boot-dock="mark"></svg><span id="tword" data-boot-dock="word">Harbor</span></aside>',
  );
  let now = 1000;
  let nextId = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const animations: Fake[] = [];
  const marks: string[] = [];
  const events: { name: string; detail: Record<string, unknown> }[] = [];
  const rects = new Map<Element, Box>([
    [document.getElementById("tmark")!, SIDEBAR_MARK],
    [document.getElementById("tword")!, SIDEBAR_WORD],
  ]);
  let pressListener: (() => void) | null = null;
  const revealed: number[] = [];
  const gone: number[] = [];
  const ended: number[] = [];

  const animate = (el: Element, frames: Keyframe[], opts: KeyframeAnimationOptions) => {
    if (options.refuse?.(el, opts)) throw new Error("no animation");
    // A browser applies a rate from updatePlaybackRate at its next frame, and moves the clock then.
    let waiting: number | null = null;
    const fake: Fake = {
      el,
      frames,
      opts,
      startTime: now,
      playbackRate: 1,
      get pending() {
        return waiting !== null;
      },
      rateCalls: [],
      canceled: false,
      fired: false,
      onfinish: null,
      updatePlaybackRate(rate: number) {
        waiting = rate;
        fake.rateCalls.push(rate);
      },
      frame() {
        if (waiting === null) return;
        const done = fake.at(now);
        fake.playbackRate = waiting;
        waiting = null;
        fake.startTime = now - done / fake.playbackRate;
      },
      cancel() {
        fake.canceled = true;
      },
      at: (time: number) => (time - fake.startTime) * fake.playbackRate,
      end() {
        const iterations = fake.opts.iterations ?? 1;
        if (fake.canceled || iterations === Infinity) return Infinity;
        return fake.startTime + ((fake.opts.duration as number) * iterations) / fake.playbackRate;
      },
    };
    // As in a browser: a new rate keeps the animation where the last frame had it, and a start
    // time applies a rate that was still waiting.
    const proxy = new Proxy(fake, {
      set(target, key, value) {
        if (key === "playbackRate") {
          const drawn = now - (options.frameAge ?? 0);
          const done = target.at(drawn);
          waiting = null;
          target.playbackRate = value;
          target.startTime = drawn - done / value;
          target.rateCalls.push(value);
          return true;
        }
        if (key === "startTime") {
          if (waiting !== null) target.playbackRate = waiting;
          waiting = null;
          target.startTime = value;
          return true;
        }
        (target as Record<string | symbol, unknown>)[key] = value;
        return true;
      },
    });
    animations.push(proxy);
    return proxy as unknown as Animation;
  };

  function advance(ms: number) {
    const until = now + ms;
    for (const animation of animations) animation.frame();
    for (;;) {
      const nextTimer = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      const nextAnimation = animations
        .filter((a) => !options.silent && !a.fired && a.end() <= until)
        .sort((a, b) => a.end() - b.end())[0];
      const timerAt = nextTimer && nextTimer[1].at <= until ? nextTimer[1].at : Infinity;
      const animationAt = nextAnimation ? nextAnimation.end() : Infinity;
      if (timerAt === Infinity && animationAt === Infinity) break;
      if (animationAt <= timerAt) {
        now = Math.max(now, animationAt);
        nextAnimation.fired = true;
        nextAnimation.onfinish?.();
      } else {
        now = Math.max(now, timerAt);
        timers.delete(nextTimer[0]);
        nextTimer[1].fn();
      }
    }
    now = until;
  }

  const defaultTargets = (doc: Document): DockTargets => ({
    mark: doc.getElementById("tmark"),
    word: doc.getElementById("tword"),
    reason: "ok",
    why: "ok",
  });

  const env: SplashEnv = {
    root,
    animate,
    now: () => now,
    setTimeout: (fn: () => void, ms: number) => {
      const id = nextId++;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    findTargets: () => (options.targets ?? defaultTargets)(document),
    rect: (el: Element) => {
      if (rects.has(el)) return rects.get(el)!;
      if (el.closest("#hb-mark-slot")) return MARK_BOX;
      if (el.classList.contains("hb-clip")) return { ...WORD_BOX, y: WORD_BOX.y - 20 };
      if (el.closest("#hb-word-slot")) return WORD_BOX;
      return { x: 0, y: 0, width: 0, height: 0 };
    },
    ink: (el: Element) => {
      const ink = {
        color: "rgb(245, 245, 245)",
        alpha: 1,
        opacity: 1,
        glow: "",
        ...options.ink?.(el),
      };
      // As a canvas would: the same color text paints the same pixel.
      return { pixel: `${ink.color} at ${ink.alpha}`, ...ink };
    },
    onPress:
      options.onPress ??
      ((listener) => {
        pressListener = listener;
        return () => {
          if (pressListener === listener) pressListener = null;
        };
      }),
    restingShown: () => options.restingShown ?? false,
    mark: (name: string) => void marks.push(name),
    event: (name: string, detail: Record<string, unknown>) => void events.push({ name, detail }),
  };
  const handle = createBootSplash(env);
  const hooks = {
    revealHome: () => void revealed.push(now),
    backdropGone: () => void gone.push(now),
    dockEnded: () => void ended.push(now),
  };
  return {
    document,
    root,
    handle,
    hooks,
    animations,
    marks,
    events,
    rects,
    revealed,
    gone,
    ended,
    advance,
    get now() {
      return now;
    },
    /** A key, a click or a controller press, as the page reports them. */
    press: () => pressListener?.(),
    listening: () => pressListener !== null,
    live: () => animations.filter((a) => !a.canceled),
    /** Animations still playing now: neither cancelled nor run to their end. */
    running: () =>
      animations.filter((a) => !a.canceled && a.end() > now).map((a) => a.el.getAttribute("class")),
    on: (selector: string) => animations.filter((a) => a.el.matches(selector)),
    arrival: () => animations.filter((a) => a.opts.duration === ARRIVAL_END_MS),
  };
}

function parseFlip(transform: string) {
  const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\((-?[\d.]+)\)/.exec(transform);
  assert.ok(m, `a translate/scale transform: ${transform}`);
  return { tx: Number(m[1]), ty: Number(m[2]), scale: Number(m[3]) };
}

function assertFlight(
  fake: { frames: Keyframe[] },
  origin: { x: number; y: number },
  from: Box,
  to: Box,
) {
  const want = flipFor(origin, from, to);
  const got = parseFlip(String(fake.frames.at(-1)!.transform));
  for (const key of ["tx", "ty", "scale"] as const) {
    assert.ok(Math.abs(got[key] - want[key]) < 0.01, `${key}: ${got[key]} != ${want[key]}`);
  }
}

const boatOrigin = { x: MARK_BOX.x + 0.5 * 96, y: MARK_BOX.y + 0.6 * 96 };
const clipOrigin = { x: WORD_BOX.x, y: WORD_BOX.y - 20 };

test("nothing moves before start", () => {
  const s = setup();
  assert.equal(s.handle.state, "waiting");
  assert.equal(s.animations.length, 0);
  assert.equal(s.root.querySelectorAll(".hb-boat, .hb-word").length, 0);
  assert.equal(s.root.hasAttribute("data-boot-started"), false);
});

test("start builds the copies and plays the arrival with a rock on every boat", () => {
  const s = setup();
  s.handle.start();
  assert.equal(s.handle.state, "arriving");
  assert.equal(s.root.hasAttribute("data-boot-started"), true);
  assert.equal(s.root.querySelectorAll("#hb-mark-slot .hb-boat").length, 6);
  assert.equal(s.root.querySelectorAll("#hb-word-slot .hb-clip .hb-word").length, 8);
  assert.equal(s.arrival().length, 6 + 1 + 8, "six boats, the clip and eight words");
  const rocks = s.on(".hb-rock");
  assert.equal(rocks.length, 6);
  for (const rock of rocks) {
    const rocksFor = (rock.opts.iterations as number) * (rock.opts.duration as number);
    assert.ok(rocksFor >= 60_000 && Number.isFinite(rocksFor), "rocks for a minute, then stops");
  }
  for (const boat of s.root.querySelectorAll(".hb-boat")) {
    assert.ok(boat.querySelector(".hb-rock svg use"), "a boat is an HTML box around an svg");
  }
});

test("start anchors to the window's show time, at most 250 ms back", () => {
  for (const [at, want] of [
    [undefined, 1000],
    [900, 900],
    [400, 750],
    [1200, 1000],
  ] as const) {
    const s = setup();
    s.handle.start(at);
    for (const a of [...s.arrival(), ...s.on(".hb-rock")])
      assert.equal(a.startTime, want, `at ${at}`);
  }
});

test("a reload starts at rest and never holds Home", () => {
  const s = setup();
  // The native timeline keeps the first launch's show time; this page began at 0.
  s.handle.start(-40_000);
  assert.equal(s.handle.state, "resting");
  for (const anim of s.arrival()) assert.equal(anim.startTime, s.now - ARRIVAL_END_MS);
  const fadeIn = s.on("#hb-lockup");
  assert.equal(fadeIn.length, 1, "the resting logo fades in");
  assert.deepEqual(
    fadeIn[0].frames.map((f) => f.opacity),
    [0, 1],
  );
  s.handle.dock(s.hooks);
  assert.equal(s.revealed.length, 1, "Home is revealed at once");
  assert.deepEqual(s.events.find((e) => e.name === "splash.at-rest")?.detail, { why: "reload" });
});

test("a window shown after the still logo faded in starts at rest without wiping it", () => {
  const s = setup({ restingShown: true });
  s.handle.start(s.now);
  assert.equal(s.handle.state, "resting");
  for (const anim of s.arrival()) assert.equal(anim.startTime, s.now - ARRIVAL_END_MS);
  assert.equal(s.on("#hb-lockup").length, 0, "the still logo is on screen already");
  assert.deepEqual(s.events.find((e) => e.name === "splash.at-rest")?.detail, { why: "late" });
  s.handle.dock(s.hooks);
  assert.equal(s.revealed.length, 1);
});

test("dock waits for the arrival end", () => {
  const s = setup();
  s.handle.start();
  s.advance(400);
  s.handle.dock(s.hooks);
  assert.deepEqual(s.revealed, []);
  assert.equal(s.handle.state, "arriving");
  s.advance(ARRIVAL_END_MS - 400 - 1);
  assert.deepEqual(s.revealed, []);
  s.advance(2);
  assert.equal(s.revealed.length, 1);
  assert.equal(s.handle.state, "docking");
});

test("slow start rests, then docks", () => {
  const s = setup();
  s.handle.start();
  s.advance(5000);
  assert.equal(s.handle.state, "resting");
  assert.equal(s.on(".hb-rock").filter((a) => !a.canceled).length, 1, "the ink boat still rocks");
  assert.equal(s.root.querySelectorAll(".hb-boat").length, 1, "the trails are gone");
  assert.equal(s.root.querySelectorAll(".hb-word").length, 1);
  s.handle.dock(s.hooks);
  s.handle.dock(s.hooks);
  assert.equal(s.revealed.length, 1, "one dock");
  s.advance(FLIGHT_MS + LAND_MS + 1);
  assert.equal(s.handle.state, "done");
  assert.equal(s.revealed.length, 1);
  assert.equal(s.gone.length, 1);
});

test("skip folds within 150 ms and docks as soon as Home is ready", () => {
  const s = setup();
  s.handle.start();
  s.advance(300);
  s.handle.skip();
  for (const a of s.arrival()) {
    assert.deepEqual(a.rateCalls, [(ARRIVAL_END_MS - 300) / FOLD_MS]);
  }
  for (const rock of s.on(".hb-rock"))
    assert.deepEqual(rock.rateCalls, [], "the rock keeps its pace");
  s.advance(20);
  s.handle.dock(s.hooks);
  s.advance(FOLD_MS - 20 + 1);
  assert.equal(s.revealed.length, 1);
  assert.ok(s.revealed[0] <= 1000 + 300 + FOLD_MS + 0.001);
  assert.ok(s.marks.includes("splash.skipped"));
});

test("a fold sets the logo's own clock at once, leaving nothing to the next frame", () => {
  // updatePlaybackRate leaves the new start to the browser's next frame. With the main thread
  // busy just then, Chromium's logo jumped back.
  for (const [fold, ms] of [
    ["skip", FOLD_MS],
    ["hurry", READY_FOLD_MS],
  ] as const) {
    const s = setup({ frameAge: 12 });
    s.handle.start();
    s.advance(300);
    s.handle[fold]();
    for (const a of s.arrival()) {
      assert.equal(a.pending, false, `${fold}: no rate waits for a frame`);
      assert.ok(Math.abs(a.at(s.now) - 300) < 1e-9, `${fold}: the logo stays where it was`);
      assert.ok(Math.abs(a.at(s.now + ms) - ARRIVAL_END_MS) < 1e-9, `${fold}: ends ${ms} ms on`);
    }
  }
});

test("a fold of a sail-in anchored to an earlier show time starts from where the logo is", () => {
  // The window showed 200 ms before the splash could start, so 100 ms later the logo is 300 ms in.
  const s = setup();
  s.handle.start(s.now - 200);
  s.advance(100);
  s.handle.hurry();
  for (const a of s.arrival()) {
    assert.ok(Math.abs(a.at(s.now) - 300) < 1e-9, `the logo jumps to ${a.at(s.now)}`);
    assert.ok(Math.abs(a.at(s.now + READY_FOLD_MS) - ARRIVAL_END_MS) < 1e-9);
  }
  s.handle.dock(s.hooks);
  s.advance(READY_FOLD_MS - 1);
  assert.equal(s.revealed.length, 0);
  s.advance(2);
  assert.equal(s.revealed.length, 1);
});

test("skip with Home not ready rests until the dock", () => {
  const s = setup();
  s.handle.start();
  s.advance(300);
  s.handle.skip();
  s.advance(FOLD_MS + 1);
  assert.equal(s.handle.state, "resting");
  s.advance(500);
  s.handle.dock(s.hooks);
  assert.equal(s.revealed.length, 1);
});

test("a held key skips once", () => {
  const s = setup();
  s.handle.start();
  s.advance(200);
  for (let i = 0; i < 20; i++) {
    s.press();
    s.advance(30);
  }
  for (const a of s.arrival()) assert.equal(a.rateCalls.length, 1, "one fold");
  assert.equal(s.marks.filter((mark) => mark === "splash.skipped").length, 1);
});

test("presses are left alone once the sail-in is over", () => {
  // Home's own key handling is already running by then, and a press belongs to it alone.
  const s = setup();
  s.handle.start();
  assert.equal(s.listening(), true);
  s.advance(ARRIVAL_END_MS + 1);
  assert.equal(s.handle.state, "resting");
  assert.equal(s.listening(), false);
  s.press();
  assert.equal(s.marks.includes("splash.skipped"), false);
  s.handle.dock(s.hooks);
  s.advance(FLIGHT_MS + LAND_MS + 100);
  assert.equal(s.events.find((e) => e.name === "splash.dock")?.detail.skipped, false);
});

test("a press on a splash dismissed during the sail-in is no skip", () => {
  // Boot recovery took the splash away today's way: there is nothing left to hurry.
  const s = setup();
  s.handle.start();
  s.advance(300);
  s.root.classList.add("gone");
  s.press();
  assert.equal(s.listening(), false);
  assert.equal(s.marks.includes("splash.skipped"), false);
  for (const a of s.arrival()) assert.deepEqual(a.rateCalls, []);
});

test("the sail-in is laid out for the word's real width", () => {
  // Every copy starts a share of the whole lockup away, so a wider word starts further out.
  const s = setup();
  s.handle.start();
  const expected = arrivalKeyframes({ markW: MARK_W, gap: MARK_GAP, wordW: WORD_BOX.width });
  assert.deepEqual(s.on(".hb-boat")[0].frames[0], expected.marks[0][0]);
});

test("a start that throws once it listens for presses stops listening", () => {
  // A reload fades the resting logo in; that animation is the last thing a start asks for.
  const s = setup({ refuse: (el) => el.id === "hb-lockup" });
  s.handle.start(-1);
  assert.equal(s.events.at(-1)?.name, "splash.error");
  assert.equal(s.listening(), false);
});

test("a skip in the last moment of the sail-in changes no pace", () => {
  // Less than the fold is left: speeding up would mean slowing down.
  const s = setup();
  s.handle.start();
  s.advance(ARRIVAL_END_MS - 50);
  s.press();
  assert.ok(s.marks.includes("splash.skipped"));
  for (const a of s.arrival()) assert.deepEqual(a.rateCalls, []);
});

test("dock before start fades without an arrival", () => {
  const s = setup();
  s.handle.dock(s.hooks);
  assert.equal(s.revealed.length, 1);
  assert.ok(s.root.classList.contains("gone"));
  assert.equal(s.animations.length, 0);
  s.advance(BACKDROP_FADE_MS - 1);
  assert.ok(s.root.isConnected);
  s.advance(2);
  assert.equal(s.root.isConnected, false);
  assert.equal(s.gone.length, 1);
  assert.equal(s.handle.state, "done");
  s.handle.start();
  assert.equal(s.animations.length, 0, "a late start is ignored");
  assert.equal(s.events.at(-1)?.detail.outcome, "late");
});

test("a second start, or one during the flight, changes nothing", () => {
  const s = setup();
  s.handle.start();
  const built = s.animations.length;
  s.handle.start();
  assert.equal(s.animations.length, built, "a second start is ignored");
  assert.equal(s.root.querySelectorAll("#hb-mark-slot .hb-boat").length, 6);
  assert.equal(s.handle.state, "arriving");
  s.advance(ARRIVAL_END_MS + 10);
  s.handle.dock(s.hooks);
  assert.equal(s.handle.state, "docking");
  const flying = s.animations.length;
  s.handle.start();
  assert.equal(s.animations.length, flying, "a start during the flight is ignored");
  assert.equal(s.handle.state, "docking");
  assert.equal(s.marks.filter((m) => m === "splash.arrival-start").length, 1);
});

test("targets are measured at the dock, not at the start", () => {
  const s = setup();
  s.handle.start();
  s.advance(ARRIVAL_END_MS + 10);
  const moved = { x: 1212, y: 30, width: 40, height: 40 };
  s.rects.set(s.document.getElementById("tmark")!, moved);
  s.handle.dock(s.hooks);
  const boat = s.root.querySelector(".hb-boat")!;
  const flight = s.animations.filter((a) => a.el === boat && a.opts.duration === FLIGHT_MS);
  assert.equal(flight.length, 1);
  assertFlight(flight[0], boatOrigin, MARK_BOX, moved);
  const clip = s.root.querySelector(".hb-clip")!;
  const wordFlight = s.animations.filter((a) => a.el === clip && a.opts.duration === FLIGHT_MS);
  assert.equal(wordFlight.length, 1);
  assertFlight(wordFlight[0], clipOrigin, WORD_BOX, SIDEBAR_WORD);
});

test("the mark flies ink box to ink box, its viewBox fitted into each box", () => {
  const s = setup();
  const tmark = s.document.getElementById("tmark")!;
  const tall = { x: 28, y: 20, width: 40, height: 60 };
  s.rects.set(tmark, tall);
  s.handle.start();
  s.advance(ARRIVAL_END_MS + 10);
  s.handle.dock(s.hooks);
  const boat = s.root.querySelector(".hb-boat")!;
  const flight = s.animations.filter((a) => a.el === boat && a.opts.duration === FLIGHT_MS);
  assert.equal(flight.length, 1);
  assertFlight(
    flight[0],
    boatOrigin,
    fitViewBox(MARK_BOX, 700, 642.88),
    fitViewBox(tall, 700, 642.88),
  );
});

test("a lost finish event never holds Home", () => {
  const s = setup({ silent: true });
  s.handle.start();
  s.advance(400);
  s.handle.dock(s.hooks);
  s.advance(ARRIVAL_END_MS - 400 + 249);
  assert.equal(s.revealed.length, 0);
  s.advance(2);
  assert.equal(s.revealed.length, 1, "the arrival ends by its due time plus 250 ms");
  s.advance(FLIGHT_MS + 250 + LAND_MS + 1);
  assert.equal(s.root.isConnected, false, "the landing runs by its due time plus 250 ms");
  assert.equal(s.gone.length, 1);
  assert.equal(s.events.at(-1)?.detail.outcome, "ok");
  assert.equal(s.document.querySelectorAll("[data-boot-hidden]").length, 0);
});

test("the rock settles and the backdrop fades while the logo flies", () => {
  const s = setup();
  s.handle.start();
  s.advance(ARRIVAL_END_MS + 10);
  s.handle.dock(s.hooks);
  const settle = s.on(".hb-rock").filter((a) => a.opts.duration === SETTLE_MS);
  assert.equal(settle.length, 1);
  assert.equal(settle[0].frames.at(-1)!.transform, "translateY(0px) rotate(0deg)");
  const rocking = s.on(".hb-rock").filter((a) => a.opts.duration !== SETTLE_MS);
  assert.equal(rocking.length, 6, "a rock on every boat");
  assert.ok(
    rocking.every((a) => a.canceled),
    "the rock stops when the settle starts",
  );
  const backdrop = s.on(".hb-backdrop");
  assert.equal(backdrop.length, 1);
  assert.equal(backdrop[0].opts.duration, BACKDROP_FADE_MS);
  assert.equal(backdrop[0].frames.at(-1)!.opacity, 0);
  s.advance(BACKDROP_FADE_MS + 1);
  assert.equal(s.gone.length, 1, "the backdrop is gone before the logo lands");
  assert.ok(s.root.isConnected);
});

test("real logo is hidden during the flight and shows at once under the landed copy", () => {
  // Fading the real logo in while the copy fades out would dim the logo by a quarter halfway
  // (two half-opaque layers); the copy fading out over the shown logo keeps it whole.
  const s = setup();
  const mark = s.document.getElementById("tmark")!;
  const word = s.document.getElementById("tword")!;
  s.handle.start();
  s.advance(ARRIVAL_END_MS + 10);
  s.handle.dock(s.hooks);
  assert.ok(mark.hasAttribute("data-boot-hidden"));
  assert.ok(word.hasAttribute("data-boot-hidden"));
  s.advance(FLIGHT_MS + 1);
  assert.equal(mark.hasAttribute("data-boot-hidden"), false);
  assert.equal(word.hasAttribute("data-boot-hidden"), false);
  assert.equal(s.animations.filter((a) => a.el === mark || a.el === word).length, 0);
  for (const copy of [".hb-boat", ".hb-clip"]) {
    const out = s.on(copy).filter((a) => a.opts.duration === LAND_MS);
    assert.equal(out.length, 1, `${copy} fades out at landing`);
    assert.deepEqual(
      out[0].frames.map((f) => f.opacity),
      [1, 0],
    );
  }
  s.advance(LAND_MS + 1);
  assert.equal(s.root.isConnected, false);
  assert.equal(s.handle.state, "done");
  assert.deepEqual(s.events.at(-1), {
    name: "splash.dock",
    detail: { outcome: "ok", why: "ok", skipped: false },
  });
});

test("a target replaced during the flight ends in a plain fade and nothing stays hidden", () => {
  const s = setup();
  const mark = s.document.getElementById("tmark")!;
  s.handle.start();
  s.advance(ARRIVAL_END_MS + 10);
  s.handle.dock(s.hooks);
  s.advance(200);
  const fresh = s.document.createElement("img");
  mark.replaceWith(fresh);
  s.advance(FLIGHT_MS);
  assert.equal(mark.hasAttribute("data-boot-hidden"), false);
  assert.equal(fresh.hasAttribute("data-boot-hidden"), false);
  assert.equal(s.document.querySelectorAll("[data-boot-hidden]").length, 0);
  assert.equal(s.animations.filter((a) => a.el === fresh || a.el === mark).length, 0);
  s.advance(LAND_MS + 1);
  assert.equal(s.root.isConnected, false);
  assert.equal(s.events.at(-1)?.detail.outcome, "moved");
});

test("a target that moved during the flight also ends in a plain fade", () => {
  const s = setup();
  const word = s.document.getElementById("tword")!;
  s.handle.start();
  s.advance(ARRIVAL_END_MS + 10);
  s.handle.dock(s.hooks);
  s.rects.set(word, { ...SIDEBAR_WORD, x: SIDEBAR_WORD.x + 30 });
  s.advance(FLIGHT_MS + LAND_MS + 2);
  assert.equal(s.document.querySelectorAll("[data-boot-hidden]").length, 0);
  assert.equal(s.root.isConnected, false);
  assert.equal(s.events.at(-1)?.detail.outcome, "moved");
});

test("no target fades the lockup with the backdrop", () => {
  const s = setup({ targets: () => ({ mark: null, word: null, reason: "none", why: "no-mark" }) });
  s.handle.start();
  s.advance(ARRIVAL_END_MS + 10);
  s.handle.dock(s.hooks);
  assert.equal(s.revealed.length, 1);
  assert.ok(s.root.classList.contains("gone"));
  s.advance(BACKDROP_FADE_MS + 1);
  assert.equal(s.root.isConnected, false);
  assert.equal(s.gone.length, 1);
  assert.deepEqual(s.events.at(-1)?.detail, { outcome: "none", why: "no-mark", skipped: false });
});

type Run = ReturnType<typeof setup>;
const arriveAndDock = (s: Run) => {
  s.handle.start();
  s.advance(ARRIVAL_END_MS + 10);
  s.handle.dock(s.hooks);
};
const endings: [string, Parameters<typeof setup>[0], (s: Run) => void][] = [
  ["a landing", {}, arriveAndDock],
  [
    "a mark-only landing",
    {
      targets: (doc) => ({
        mark: doc.getElementById("tmark"),
        word: null,
        reason: "mark-only",
        why: "word-font",
      }),
    },
    arriveAndDock,
  ],
  [
    "a plain fade with no target",
    { targets: () => ({ mark: null, word: null, reason: "none", why: "no-mark" }) },
    arriveAndDock,
  ],
  [
    "a target that moved on the way",
    {},
    (s) => {
      arriveAndDock(s);
      s.rects.set(s.document.getElementById("tword")!, { ...SIDEBAR_WORD, x: SIDEBAR_WORD.x + 30 });
    },
  ],
  [
    "a splash removed by another path, then docked",
    {},
    (s) => {
      s.handle.start();
      s.advance(ARRIVAL_END_MS + 10);
      s.root.classList.add("gone");
      s.root.remove();
      s.handle.dock(s.hooks);
    },
  ],
  [
    "a dock that throws",
    {
      ink: () => {
        throw new Error("no style");
      },
    },
    arriveAndDock,
  ],
  ["a dock before the start", {}, (s) => s.handle.dock(s.hooks)],
];
for (const [name, options, act] of endings) {
  test(`no animation outlives the splash: ${name}`, () => {
    const s = setup(options);
    act(s);
    s.advance(BACKDROP_FADE_MS + FLIGHT_MS + LAND_MS + 2 * 250);
    assert.equal(s.root.isConnected, false);
    assert.equal(s.handle.state, "done");
    const left = s.animations.filter((a) => !a.canceled).map((a) => a.el.getAttribute("class"));
    assert.deepEqual(left, [], "every animation the splash started is cancelled");
  });
}

test("a start that throws after building its copies stops them and leaves today's way", () => {
  const s = setup({
    onPress: () => {
      throw new Error("no listener");
    },
  });
  s.handle.start();
  assert.ok(s.animations.length > 0, "the copies were animating when it threw");
  assert.deepEqual(
    s.animations.filter((a) => !a.canceled),
    [],
  );
  assert.equal(s.root.querySelectorAll(".hb-boat, .hb-clip, .hb-backdrop").length, 0);
  assert.equal(s.root.hasAttribute("data-boot-started"), false);
  assert.equal(s.handle.state, "waiting", "main.tsx takes today's path");
  s.handle.dock(s.hooks);
  assert.equal(s.revealed.length, 1, "Home is revealed at once");
});

test("a dock after the rock has stopped settles from level", () => {
  const s = setup();
  s.handle.start();
  s.advance(ARRIVAL_END_MS + 60_500);
  s.handle.dock(s.hooks);
  const settle = s.on(".hb-rock").filter((a) => a.opts.duration === SETTLE_MS);
  assert.equal(settle.length, 1);
  assert.equal(settle[0].frames[0].transform, "translateY(0px) rotate(0deg)");
});

test("a splash dismissed by another path stops its animations by itself", () => {
  // During the arrival: everything stops when the arrival ends.
  const early = setup();
  early.handle.start();
  early.advance(300);
  early.root.classList.add("gone");
  early.root.remove();
  early.advance(ARRIVAL_END_MS);
  assert.deepEqual(early.running(), []);
  // While resting, with no dock ever coming: the rock stops within a minute.
  const resting = setup();
  resting.handle.start();
  resting.advance(ARRIVAL_END_MS + 10);
  resting.root.classList.add("gone");
  resting.root.remove();
  resting.advance(60_000);
  assert.deepEqual(resting.running(), []);
});

test("a landing that cannot measure its target still shows the real logo and ends", () => {
  const s = setup();
  const mark = s.document.getElementById("tmark")!;
  arriveAndDock(s);
  s.rects.set(mark, {
    get x(): number {
      throw new Error("no layout");
    },
    y: 0,
    width: 0,
    height: 0,
  });
  s.advance(FLIGHT_MS + LAND_MS + 2);
  assert.equal(mark.hasAttribute("data-boot-hidden"), false);
  assert.equal(s.document.querySelectorAll("[data-boot-hidden]").length, 0);
  assert.equal(s.root.isConnected, false);
  assert.equal(s.handle.state, "done");
  assert.deepEqual(s.events.at(-1)?.detail, { outcome: "error", why: "landing", skipped: false });
  assert.deepEqual(s.running(), []);
});

test("mark only flies the mark and fades the word with the backdrop", () => {
  const s = setup({
    targets: (doc) => ({
      mark: doc.getElementById("tmark"),
      word: null,
      reason: "mark-only",
      why: "word-font",
    }),
  });
  s.handle.start();
  s.advance(ARRIVAL_END_MS + 10);
  s.handle.dock(s.hooks);
  const slot = s.on("#hb-word-slot");
  assert.equal(slot.length, 1);
  assert.equal(slot[0].opts.duration, BACKDROP_FADE_MS);
  assert.equal(slot[0].frames.at(-1)!.opacity, 0);
  assert.equal(
    s.animations.filter((a) => a.el.matches(".hb-clip") && a.opts.duration === FLIGHT_MS).length,
    0,
  );
  assert.ok(s.document.getElementById("tword")!.hasAttribute("data-boot-hidden") === false);
  s.advance(FLIGHT_MS + LAND_MS + 2);
  assert.equal(s.events.at(-1)?.detail.outcome, "mark-only");
});

test("a target in another color gets a tinted copy that fades in on the way", () => {
  const accent = "rgb(235, 160, 24)";
  const s = setup({ ink: (el) => (el.id === "tmark" ? { color: accent } : {}) });
  s.handle.start();
  s.advance(ARRIVAL_END_MS + 10);
  s.handle.dock(s.hooks);
  const tints = s.root.querySelectorAll(".hb-boat .hb-tint");
  assert.equal(tints.length, 1);
  assert.equal((tints[0] as HTMLElement).style.color, accent);
  const fade = s.animations.filter((a) => a.el === tints[0]);
  assert.equal(fade.length, 1);
  assert.equal(fade[0].opts.duration, FLIGHT_MS);
  assert.deepEqual(
    fade[0].frames.map((f) => f.opacity),
    [0, 1],
  );
  assert.equal(s.root.querySelectorAll(".hb-clip .hb-tint").length, 0, "the word keeps its ink");
});

test("a flight that fails after the real logo was hidden shows it again", () => {
  // The mark's target is hidden by the time the word's flight is refused.
  const s = setup({
    refuse: (el, opts) => el.classList.contains("hb-clip") && opts.duration === FLIGHT_MS,
  });
  s.handle.start();
  s.advance(ARRIVAL_END_MS + 10);
  s.handle.dock(s.hooks);
  assert.equal(s.document.querySelectorAll("[data-boot-hidden]").length, 0);
  assert.ok(s.root.classList.contains("gone"), "today's fade takes over");
  s.advance(BACKDROP_FADE_MS);
  assert.deepEqual(s.events.at(-1)?.detail, { outcome: "error", why: "dock", skipped: false });
});

test("the splash is see-through over Home, with its backdrop in the theme's canvas", () => {
  const s = setup();
  s.handle.start();
  const backdrop = s.root.querySelector<HTMLElement>(".hb-backdrop")!;
  assert.match(backdrop.style.background, /^var\(--hb-canvas\b/);
  // Home shows through the splash as the backdrop fades, and the logo stays above the backdrop.
  assert.equal(s.root.style.background, "transparent");
  const lockup = s.document.getElementById("hb-lockup")!;
  assert.equal(lockup.style.position, "relative");
  assert.ok(
    backdrop.compareDocumentPosition(lockup) &
      s.document.defaultView!.Node.DOCUMENT_POSITION_FOLLOWING,
    "the lockup is drawn after the backdrop",
  );
});

test("the backdrop is reported gone when its fade is over, not before", () => {
  const s = setup();
  s.handle.start();
  s.advance(ARRIVAL_END_MS + 10);
  s.handle.dock(s.hooks);
  const docked = s.now;
  s.advance(BACKDROP_FADE_MS - 1);
  assert.deepEqual(s.gone, []);
  s.advance(1);
  assert.deepEqual(s.gone, [docked + BACKDROP_FADE_MS]);
});

test("the word's window reaches 20 px past the word above and below and 40 px to its right", () => {
  // The copies sit 20 px inside it, so glyphs that overhang the label's box are not cut off.
  const s = setup();
  s.handle.start();
  const clip = s.root.querySelector<HTMLElement>(".hb-clip")!;
  assert.deepEqual(
    [clip.style.left, clip.style.top, clip.style.right, clip.style.bottom],
    ["0px", "-20px", "-40px", "-20px"],
  );
  assert.equal(clip.style.overflow, "hidden");
  for (const word of s.root.querySelectorAll<HTMLElement>(".hb-word")) {
    assert.deepEqual(
      [word.style.left, word.style.top, word.style.width, word.style.height],
      ["0px", "20px", "calc(100% - 40px)", "calc(100% - 40px)"],
    );
  }
  s.advance(ARRIVAL_END_MS + 10);
  s.handle.dock(s.hooks);
  assert.match(clip.style.transformOrigin, /^(0 0|0px 0px|left top)/, "it flies about its corner");
});

test("the same color written another way gets no tinted copy", () => {
  // Chromium computes the Stremio rail's text-white/90 as oklab; the splash's ink is rgba.
  const pixel = "255,255,255,230";
  const s = setup({
    ink: (el) =>
      el.id === "tmark"
        ? { color: "oklab(0.999994 0.0000455678 0.0000200868 / 0.9)", pixel, alpha: 0.9 }
        : { color: "rgba(255, 255, 255, 0.9)", pixel, alpha: 0.9 },
  });
  s.handle.start();
  s.advance(ARRIVAL_END_MS + 10);
  s.handle.dock(s.hooks);
  assert.equal(s.root.querySelectorAll(".hb-tint").length, 0);
});

test("a logo shown dimmed: the copy arrives at that strength and is cut, not faded", () => {
  // The hybrid title bar shows its mark at 45%. A copy landing at full strength would dim in a
  // step, and a copy fading over a see-through logo would add up with it and flash.
  const s = setup({ ink: (el) => (el.id === "tmark" ? { opacity: 0.45 } : {}) });
  s.handle.start();
  s.advance(ARRIVAL_END_MS + 10);
  s.handle.dock(s.hooks);
  const boat = s.root.querySelector(".hb-boat:last-of-type")!;
  const dim = s.on(".hb-boat").filter((a) => a.el === boat && a.opts.duration === FLIGHT_MS);
  assert.deepEqual(
    dim.flatMap((a) => a.frames.map((f) => f.opacity)).filter((o) => o !== undefined),
    [1, 0.45],
  );
  const clip = s.root.querySelector(".hb-clip")!;
  assert.deepEqual(
    s.animations
      .filter((a) => a.el === clip && a.opts.duration === FLIGHT_MS)
      .flatMap((a) => a.frames.map((f) => f.opacity))
      .filter((o) => o !== undefined),
    [],
    "the word's target is shown in full, so the word keeps its strength",
  );
  s.advance(FLIGHT_MS + 1);
  assert.equal(s.document.querySelectorAll("[data-boot-hidden]").length, 0, "the real logo shows");
  const landings = s.animations.filter((a) => a.opts.duration === LAND_MS);
  assert.deepEqual(
    landings.find((a) => a.el === boat)?.frames.map((f) => f.opacity),
    [0, 0],
    "the dimmed mark's copy is gone in the same frame",
  );
  assert.deepEqual(
    landings.find((a) => a.el === clip)?.frames.map((f) => f.opacity),
    [1, 0],
    "the word's copy fades over its solid label",
  );
});

test("a logo in a see-through color is cut at the landing as well", () => {
  const s = setup({ ink: () => ({ color: "rgba(255, 255, 255, 0.9)", alpha: 0.9 }) });
  s.handle.start();
  s.advance(ARRIVAL_END_MS + 10);
  s.handle.dock(s.hooks);
  s.advance(FLIGHT_MS + 1);
  const landings = s.animations.filter((a) => a.opts.duration === LAND_MS);
  assert.equal(landings.length, 2);
  for (const landing of landings) {
    assert.deepEqual(
      landing.frames.map((f) => f.opacity),
      [0, 0],
    );
  }
});

test("only transform and opacity are ever animated", () => {
  const s = setup({
    ink: (el) => (el.id === "tword" ? { color: "rgb(1, 2, 3)", opacity: 0.45 } : {}),
  });
  s.handle.start(900);
  s.advance(300);
  s.handle.skip();
  s.handle.dock(s.hooks);
  s.advance(3000);
  assert.ok(s.animations.length > 20);
  for (const a of s.animations) {
    for (const frame of a.frames) {
      for (const key of Object.keys(frame)) {
        assert.ok(["offset", "transform", "opacity"].includes(key), `animated ${key}`);
      }
    }
  }
});

test("marks are recorded in order", () => {
  const s = setup();
  s.handle.start();
  s.advance(300);
  s.handle.skip();
  // As in main.tsx: the reveal marks root.revealed, the backdrop's end splash.removed, and the
  // startup trace is finished once the dock has recorded its outcome.
  s.handle.dock({
    revealHome: () => void s.marks.push("root.revealed"),
    backdropGone: () => void s.marks.push("splash.removed"),
    dockEnded: () => void s.marks.push(`trace finished with ${s.events.at(-1)?.name}`),
  });
  s.advance(3000);
  assert.deepEqual(s.marks, [
    "splash.arrival-start",
    "splash.skipped",
    "splash.arrival-end",
    "splash.dock-start",
    "root.revealed",
    "splash.removed",
    "splash.dock-end",
    "trace finished with splash.dock",
  ]);
  assert.deepEqual(s.events.at(-1), {
    name: "splash.dock",
    detail: { outcome: "ok", why: "ok", skipped: true },
  });
});

test("the dock's end is reported once, when the logo has landed", () => {
  const s = setup();
  s.handle.start();
  s.advance(ARRIVAL_END_MS + 1);
  s.handle.dock(s.hooks);
  const docked = s.now;
  s.advance(FLIGHT_MS + LAND_MS - 1);
  assert.deepEqual(s.ended, [], "not while the logo still lands");
  s.advance(1);
  assert.deepEqual(s.ended, [docked + FLIGHT_MS + LAND_MS]);
  s.advance(5000);
  assert.equal(s.ended.length, 1);
});

test("a plain fade reports its end too", () => {
  const s = setup({
    targets: () => ({ mark: null, word: null, reason: "none", why: "no-mark" }),
  });
  s.handle.start();
  s.advance(ARRIVAL_END_MS + 1);
  s.handle.dock(s.hooks);
  const docked = s.now;
  s.advance(BACKDROP_FADE_MS);
  assert.deepEqual(s.ended, [docked + BACKDROP_FADE_MS]);
});

test("a hook that throws at the dock's end is recorded and holds nothing", () => {
  const s = setup();
  s.handle.start();
  s.advance(ARRIVAL_END_MS + 1);
  s.handle.dock({
    ...s.hooks,
    dockEnded: () => {
      throw new Error("no trace");
    },
  });
  s.advance(FLIGHT_MS + LAND_MS + 1);
  assert.equal(s.handle.state, "done");
  assert.deepEqual(s.events.at(-1), {
    name: "splash.error",
    detail: { at: "dock-ended", message: "Error: no trace" },
  });
});

test("a splash already fading today's way does not start", () => {
  const s = setup();
  s.root.classList.add("gone");
  s.handle.start();
  assert.equal(s.animations.length, 0);
  assert.equal(s.root.querySelector(".hb-boat"), null);
  assert.equal(s.root.hasAttribute("data-boot-started"), false);
  assert.equal(s.handle.state, "waiting");
});

test("a splash removed today's way during the sail-in never flies", () => {
  const s = setup();
  s.handle.start();
  s.advance(ARRIVAL_END_MS + 10);
  s.root.classList.add("gone");
  s.root.remove();
  s.press();
  assert.equal(s.listening(), false, "presses are let go once the splash is gone");
  assert.ok(!s.marks.includes("splash.skipped"));
  const before = s.animations.length;
  s.handle.dock(s.hooks);
  assert.equal(s.revealed.length, 1);
  assert.equal(s.animations.length, before, "nothing flies");
  assert.equal(s.document.querySelectorAll("[data-boot-hidden]").length, 0);
  s.advance(BACKDROP_FADE_MS + 1);
  assert.equal(s.gone.length, 1);
  assert.deepEqual(s.events.at(-1)?.detail, { outcome: "none", why: "removed", skipped: false });
});

test("a broken lockup falls back to today's fade", () => {
  const s = setup();
  s.document.getElementById("hb-word-template")!.remove();
  s.handle.start();
  assert.equal(s.root.hasAttribute("data-boot-started"), false, "the CSS fallback stays on");
  assert.equal(s.root.querySelectorAll(".hb-boat, .hb-clip, .hb-backdrop").length, 0);
  s.handle.dock(s.hooks);
  assert.equal(s.revealed.length, 1);
  assert.ok(s.root.classList.contains("gone"));
  s.advance(BACKDROP_FADE_MS + 1);
  assert.equal(s.root.isConnected, false);
  assert.equal(s.events.find((e) => e.name === "splash.dock")?.detail.outcome, "error");
});

test("a start that throws after its arrival began hands Home over today's way", () => {
  // The reload's fade-in is refused after the state became "arriving": nothing would ever end
  // that arrival, so a dock parked behind it would keep Home hidden for good.
  const s = setup({ refuse: (el) => el.id === "hb-lockup" });
  s.handle.start(-1);
  assert.equal(s.handle.state, "waiting", "main.tsx takes today's path");
  s.handle.dock(s.hooks);
  assert.equal(s.revealed.length, 1, "Home is revealed at once, not parked behind the splash");
  s.advance(BACKDROP_FADE_MS);
  assert.equal(s.root.isConnected, false);
  assert.equal(s.ended.length, 1);
  assert.deepEqual(s.events.at(-1)?.detail, { outcome: "error", why: "start", skipped: false });
});

test("a start that fails shows today's boat, not an empty splash", () => {
  // In sail mode index.html hides today's boat and keeps the still logo hidden for 3 s.
  for (const refuse of [() => true, (el: Element) => el.id === "hb-lockup"]) {
    const s = setup({ refuse });
    s.handle.start(-1);
    assert.equal(s.root.getAttribute("data-boot-mode"), "classic");
    const boat = s.document.querySelector("#harbor-boot > svg")!;
    assert.notEqual(s.document.defaultView!.getComputedStyle(boat).display, "none");
  }
});

test("a landing that throws still drops the copies and ends the dock", () => {
  const s = setup({ refuse: (_el, opts) => opts.duration === LAND_MS });
  s.handle.start();
  s.advance(ARRIVAL_END_MS + 10);
  s.handle.dock(s.hooks);
  s.advance(FLIGHT_MS + 1);
  assert.equal(s.root.isConnected, false, "no copy is left over the real logo");
  assert.equal(s.document.querySelectorAll("[data-boot-hidden]").length, 0);
  assert.equal(s.ended.length, 1, "the trace is finished and the handle released");
  assert.equal(s.gone.length, 1);
  assert.equal(s.events.find((e) => e.name === "splash.error")?.detail.at, "land");
  assert.deepEqual(s.events.at(-1)?.detail, { outcome: "error", why: "land", skipped: false });
});

test("a glowing logo: the copy brings that glow in on the way and is cut at the landing", () => {
  // Dracula, Forest, Nord and the side rail give their mark a drop shadow. Without it on the copy
  // the glow would pop in at the landing; with it, a copy fading over the real logo would add
  // its glow to the real one for a moment.
  const glow = "drop-shadow(rgba(136, 192, 208, 0.36) 0px 0px 10px)";
  const s = setup({ ink: (el) => (el.id === "tmark" ? { glow } : {}) });
  s.handle.start();
  s.advance(ARRIVAL_END_MS + 10);
  s.handle.dock(s.hooks);
  const boat = s.root.querySelector<HTMLElement>(".hb-boat:last-of-type")!;
  const { scale } = parseFlip(
    String(
      s.animations.find((a) => a.el === boat && a.opts.duration === FLIGHT_MS)!.frames[1].transform,
    ),
  );
  const tints = boat.querySelectorAll<HTMLElement>(".hb-tint");
  assert.equal(tints.length, 1, "a copy carries the glow, though the color is the same");
  // The copy is drawn in the splash's size and scaled down on the way: its blur is scaled up by
  // as much, so it lands at the real logo's 10 px.
  const blur = /0px 0px ([\d.]+)px\)$/.exec(tints[0].style.filter);
  assert.ok(blur, tints[0].style.filter);
  assert.ok(Math.abs(Number(blur[1]) * scale - 10) < 0.01, `${blur[1]} px at scale ${scale}`);
  assert.deepEqual(
    s.animations.filter((a) => a.el === tints[0]).map((a) => a.frames.map((f) => f.opacity)),
    [[0, 1]],
  );
  assert.equal(s.root.querySelectorAll(".hb-clip .hb-tint").length, 0, "the word has no glow");
  s.advance(FLIGHT_MS + 1);
  const landings = s.animations.filter((a) => a.opts.duration === LAND_MS);
  assert.deepEqual(
    landings.find((a) => a.el === boat)?.frames.map((f) => f.opacity),
    [0, 0],
    "the glowing mark's copy is gone in the same frame",
  );
  assert.deepEqual(
    landings.find((a) => a.el === s.root.querySelector(".hb-clip"))?.frames.map((f) => f.opacity),
    [1, 0],
  );
});

test("Home ready during the sail-in folds the rest within 300 ms, and that is no skip", () => {
  const s = setup();
  s.handle.start();
  s.advance(300);
  s.handle.hurry();
  s.handle.hurry();
  for (const a of s.arrival()) {
    assert.deepEqual(a.rateCalls, [(ARRIVAL_END_MS - 300) / READY_FOLD_MS]);
  }
  for (const rock of s.on(".hb-rock"))
    assert.deepEqual(rock.rateCalls, [], "the rock keeps its pace");
  s.handle.dock(s.hooks);
  s.advance(READY_FOLD_MS - 1);
  assert.equal(s.revealed.length, 0, "the sail-in ends first");
  s.advance(2);
  assert.equal(s.revealed.length, 1);
  assert.equal(s.marks.filter((mark) => mark === "splash.hurried").length, 1);
  assert.equal(s.marks.includes("splash.skipped"), false);
  s.advance(FLIGHT_MS + LAND_MS + 10);
  assert.equal(s.events.at(-1)?.detail.skipped, false);
});

test("a press after Home's fold still folds the rest within 150 ms", () => {
  const s = setup({ frameAge: 12 });
  s.handle.start();
  s.advance(300);
  s.handle.hurry();
  const first = (ARRIVAL_END_MS - 300) / READY_FOLD_MS;
  s.advance(100);
  s.press();
  const left = ARRIVAL_END_MS - 300 - 100 * first;
  for (const a of s.arrival()) {
    assert.equal(a.rateCalls.length, 2);
    assert.ok(Math.abs(a.rateCalls[1] - left / FOLD_MS) < 1e-9, `${a.rateCalls[1]}`);
    assert.equal(a.pending, false);
    assert.ok(Math.abs(a.at(s.now) - (ARRIVAL_END_MS - left)) < 1e-9, "no step at the press");
    assert.ok(Math.abs(a.at(s.now + FOLD_MS) - ARRIVAL_END_MS) < 1e-9);
  }
  assert.equal(s.marks.filter((mark) => mark === "splash.skipped").length, 1);
  s.handle.dock(s.hooks);
  s.advance(FOLD_MS + 1);
  assert.equal(s.revealed.length, 1);
  assert.ok(s.revealed[0] <= 1000 + 400 + FOLD_MS + 0.001);
});

test("Home's fold changes nothing once less than its 300 ms is left, or after a skip", () => {
  const late = setup();
  late.handle.start();
  late.advance(ARRIVAL_END_MS - 200);
  late.handle.hurry();
  for (const a of late.arrival()) assert.deepEqual(a.rateCalls, []);
  assert.ok(late.marks.includes("splash.hurried"), "Home was still ready during the sail-in");
  const skipped = setup();
  skipped.handle.start();
  skipped.advance(300);
  skipped.press();
  skipped.handle.hurry();
  for (const a of skipped.arrival()) assert.equal(a.rateCalls.length, 1, "the skip's pace stays");
  assert.equal(
    skipped.marks.includes("splash.hurried"),
    false,
    "a skipped start is no fold of Home's",
  );
  const resting = setup();
  resting.handle.start();
  resting.advance(ARRIVAL_END_MS + 10);
  resting.handle.hurry();
  assert.equal(resting.marks.includes("splash.hurried"), false);
});

test("a press late in Home's fold never slows the logo down", () => {
  // Home's fold plays the arrival about three times faster. A press with less than a skip's
  // 150 ms left at that pace keeps the pace instead of working out a slower one.
  const s = setup();
  s.handle.start();
  s.advance(100);
  s.handle.hurry();
  s.advance(240);
  s.press();
  for (const a of s.arrival()) assert.equal(a.rateCalls.length, 1, "the fold's pace stays");
  s.handle.dock(s.hooks);
  s.advance(READY_FOLD_MS - 240 + 1);
  assert.equal(s.revealed.length, 1, "Home shows when the fold ends, not later");
});

test("a lost finish event after Home's fold holds Home 250 ms past the fold's end", () => {
  const s = setup({ silent: true });
  s.handle.start();
  s.advance(300);
  s.handle.hurry();
  s.handle.dock(s.hooks);
  s.advance(READY_FOLD_MS + 249);
  assert.equal(s.revealed.length, 0, "the timer leaves the logo's own finish its room");
  s.advance(2);
  assert.equal(s.revealed.length, 1, "not the full sail-in's end");
});

test("a glow's fractional, negative and exponent lengths are scaled whole", () => {
  const glow = "drop-shadow(rgba(0, 0, 0, 0.5) 1e-7px -1.5px 12.5px)";
  const s = setup({ ink: (el) => (el.id === "tmark" ? { glow } : {}) });
  s.handle.start();
  s.advance(ARRIVAL_END_MS + 10);
  s.handle.dock(s.hooks);
  const boat = s.root.querySelector<HTMLElement>(".hb-boat:last-of-type")!;
  const { scale } = parseFlip(
    String(
      s.animations.find((a) => a.el === boat && a.opts.duration === FLIGHT_MS)!.frames[1].transform,
    ),
  );
  const filter = boat.querySelector<HTMLElement>(".hb-tint")!.style.filter;
  const lengths = /\) 0px (-?[\d.]+)px ([\d.]+)px\)$/.exec(filter);
  assert.ok(lengths, filter);
  assert.ok(Math.abs(Number(lengths[1]) * scale + 1.5) < 0.01, filter);
  assert.ok(Math.abs(Number(lengths[2]) * scale - 12.5) < 0.01, filter);
});

test("a glow that links an SVG filter keeps its link", () => {
  // The last link has a bracket and a quote of its own inside the quotes.
  for (const link of ['url("#glow-2px")', "url(#glow-2px)", String.raw`url("#glow(2px)\"-12px")`]) {
    const glow = `${link} drop-shadow(rgba(0, 0, 0, 0.5) 0px 0px 10px)`;
    const s = setup({ ink: (el) => (el.id === "tmark" ? { glow } : {}) });
    s.handle.start();
    s.advance(ARRIVAL_END_MS + 10);
    s.handle.dock(s.hooks);
    const tint = s.root.querySelector<HTMLElement>(".hb-boat:last-of-type .hb-tint")!;
    assert.ok(tint.style.filter.includes(link), tint.style.filter);
    assert.ok(!tint.style.filter.includes("0px 0px 10px"), "the shadow is still scaled");
  }
});
