import assert from "node:assert/strict";
import test from "node:test";
import {
  SHOWN_EVENT,
  applyEarlyZoom,
  waitForWindowShown,
  type ShownDeps,
} from "../src/lib/boot-splash/shown.ts";

const START = 1_000_000;

function harness(options: { inTauri?: boolean; visible?: boolean; listenFails?: boolean } = {}) {
  let now = START;
  let nextId = 1;
  const timers: { id: number; at: number; fn: () => void }[] = [];
  const calls: string[] = [];
  let listener: (() => void) | null = null;
  let visibleListener: (() => void) | null = null;
  let shown: number | null = null;
  let unlistened = 0;

  const deps: ShownDeps = {
    inTauri: options.inTauri ?? true,
    listen: (event, cb) => {
      calls.push(`listen ${event}`);
      if (options.listenFails) return Promise.reject(new Error("no event api"));
      listener = cb;
      return Promise.resolve(() => {
        unlistened += 1;
        listener = null;
      });
    },
    timeline: () => {
      calls.push("timeline");
      return Promise.resolve({ windowShownUnixMs: shown });
    },
    visible: () => options.visible ?? false,
    onVisible: (cb) => {
      visibleListener = cb;
      return () => {
        visibleListener = null;
      };
    },
    setTimeout: ((fn: () => void, ms: number) => {
      const id = nextId++;
      timers.push({ id, at: now + ms, fn });
      return id;
    }) as unknown as typeof setTimeout,
    nowUnixMs: () => now,
  };

  const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

  async function advance(ms: number) {
    const until = now + ms;
    for (;;) {
      await flush();
      const next = timers.filter((t) => t.at <= until).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      timers.splice(timers.indexOf(next), 1);
      now = next.at;
      next.fn();
    }
    now = until;
    await flush();
  }

  return {
    deps,
    calls,
    advance,
    flush,
    get now() {
      return now;
    },
    get unlistened() {
      return unlistened;
    },
    setShown: (unixMs: number) => {
      shown = unixMs;
    },
    fire: () => listener?.(),
    becomeVisible: () => visibleListener?.(),
    listening: () => listener !== null,
    watchingVisibility: () => visibleListener !== null,
    queries: () => calls.filter((c) => c === "timeline").length,
  };
}

function track(promise: Promise<number>) {
  const state: { value?: number } = {};
  void promise.then((value) => {
    state.value = value;
  });
  return state;
}

test("resolves from the event", async () => {
  const h = harness();
  const result = track(waitForWindowShown(h.deps));
  await h.advance(50);
  assert.equal(result.value, undefined);
  assert.ok(h.listening());
  h.fire();
  await h.flush();
  assert.equal(result.value, START + 50);
  assert.equal(h.unlistened, 1, "the listener is removed once resolved");
  const queries = h.queries();
  await h.advance(1000);
  assert.equal(h.queries(), queries, "polling stops once resolved");
});

test("an event that arrives while the listener is being set up still lets go of it", async () => {
  const h = harness();
  let unlistened = 0;
  const result = track(
    waitForWindowShown({
      ...h.deps,
      listen: (_event, cb) => {
        cb();
        return Promise.resolve(() => void (unlistened += 1));
      },
    }),
  );
  await h.flush();
  assert.equal(result.value, START);
  assert.equal(unlistened, 1);
});

test("resolves from startup_timeline when the event came before the listener", async () => {
  const h = harness();
  const result = track(waitForWindowShown(h.deps));
  await h.flush();
  assert.deepEqual(h.calls.slice(0, 2), [`listen ${SHOWN_EVENT}`, "timeline"]);
  assert.equal(result.value, undefined);
  h.setShown(START - 30);
  await h.advance(199);
  assert.equal(result.value, undefined, "the next query waits 200 ms");
  await h.advance(1);
  assert.equal(result.value, START - 30);
  assert.equal(h.queries(), 2);
  assert.equal(h.unlistened, 1);
});

test("an already visible window resolves at once on reload", async () => {
  const h = harness();
  h.setShown(START - 60_000);
  const result = track(waitForWindowShown(h.deps));
  await h.flush();
  assert.equal(result.value, START - 60_000);
  assert.equal(h.now, START, "no timer was needed");
});

test("a failing listener still polls startup_timeline", async () => {
  const h = harness({ listenFails: true });
  const result = track(waitForWindowShown(h.deps));
  await h.flush();
  assert.equal(h.queries(), 1);
  h.setShown(START + 150);
  await h.advance(200);
  assert.equal(result.value, START + 150);
});

test("browser waits until visible", async () => {
  const shown = harness({ inTauri: false, visible: true });
  const atOnce = track(waitForWindowShown(shown.deps));
  await shown.flush();
  assert.equal(atOnce.value, START);
  assert.equal(shown.queries(), 0, "no native timeline in a browser");

  const h = harness({ inTauri: false });
  const result = track(waitForWindowShown(h.deps));
  await h.advance(1500);
  assert.equal(result.value, undefined);
  assert.ok(h.watchingVisibility());
  h.becomeVisible();
  await h.flush();
  assert.equal(result.value, START + 1500);
  assert.equal(h.watchingVisibility(), false, "the visibility watch is removed");
});

test("never answers before the window is on screen: polling stops after 4 s, the event still counts", async () => {
  // A sail-in started while the window is hidden would be over, or half over, when it appears.
  const h = harness();
  const result = track(waitForWindowShown(h.deps));
  await h.advance(4000);
  const queries = h.queries();
  assert.ok(queries >= 20 && queries <= 21, `about one query per 200 ms: ${queries}`);
  await h.advance(6000);
  assert.equal(result.value, undefined, "no start without a shown signal");
  assert.equal(h.queries(), queries, "polling stops after 4 s");
  assert.ok(h.listening(), "the native event is still awaited");
  h.fire();
  await h.flush();
  assert.equal(result.value, START + 10_000);
  assert.equal(h.unlistened, 1);
});

test("a browser window hidden for long still waits until it is visible", async () => {
  const h = harness({ inTauri: false });
  const result = track(waitForWindowShown(h.deps));
  await h.advance(10_000);
  assert.equal(result.value, undefined);
  assert.ok(h.watchingVisibility());
  h.becomeVisible();
  await h.flush();
  assert.equal(result.value, START + 10_000);
});

test("early zoom applies what the settings' zoom will, for any real scale but 1", async () => {
  // settings.tsx zooms to any positive scale after mount; the splash only gets there first.
  const zooms: number[] = [];
  const setZoom = (scale: number) => {
    zooms.push(scale);
    return Promise.resolve();
  };
  for (const scale of [undefined, Number.NaN, Infinity, 0, -1, 1, 0.8, 1.25, 1.6, 1.75]) {
    applyEarlyZoom(scale, setZoom);
  }
  applyEarlyZoom("1.25" as unknown as number, setZoom);
  assert.deepEqual(zooms, [0.8, 1.25, 1.6, 1.75]);

  applyEarlyZoom(1.25, () => Promise.reject(new Error("no webview")));
  applyEarlyZoom(1.25, () => {
    throw new Error("no webview");
  });
  // A rejected zoom must not surface as an unhandled rejection.
  await new Promise<void>((resolve) => setImmediate(resolve));
});
