import assert from "node:assert/strict";
import test from "node:test";
import type { BootSplashHandle, DockHooks } from "../src/lib/boot-splash/handle.ts";
import { handOffSplash } from "../src/lib/boot-splash/handoff.ts";

function fakeHandle(state: BootSplashHandle["state"], calls: string[] = []) {
  const docks: DockHooks[] = [];
  const handle: BootSplashHandle = {
    state,
    start() {},
    skip() {},
    hurry() {
      calls.push("hurry");
    },
    dock(hooks) {
      calls.push("dock");
      docks.push(hooks);
    },
  };
  return { handle, docks, calls };
}

function run(handle: BootSplashHandle | null, rememberColors = () => {}) {
  const calls: string[] = [];
  handOffSplash({
    handle,
    rememberColors,
    revealRoot: () => void calls.push("revealRoot"),
    dismissBootSplash: () => void calls.push("dismissBootSplash"),
    markRemoved: () => void calls.push("markRemoved"),
    finishTrace: () => void calls.push("finishTrace"),
    mark: (name: string) => void calls.push(`mark ${name}`),
  });
  return calls;
}

test("no handle: today's path", () => {
  assert.deepEqual(run(null), ["revealRoot", "dismissBootSplash"]);
});

test("handle waiting: today's path", () => {
  const fake = fakeHandle("waiting");
  assert.deepEqual(run(fake.handle), ["revealRoot", "dismissBootSplash"]);
  assert.equal(fake.docks.length, 0);
});

test("handle already docking or done: today's path", () => {
  for (const state of ["docking", "done"] as const) {
    const fake = fakeHandle(state);
    assert.deepEqual(run(fake.handle), ["revealRoot", "dismissBootSplash"], state);
    assert.equal(fake.docks.length, 0, state);
  }
});

test("handle arriving: dock, reveal comes from the handle", () => {
  for (const state of ["arriving", "resting"] as const) {
    const fake = fakeHandle(state);
    const calls = run(fake.handle);
    assert.equal(fake.docks.length, 1, state);
    assert.deepEqual(calls, ["mark splash.reveal-called"], `${state}: nothing is revealed yet`);
    fake.docks[0].revealHome();
    assert.deepEqual(calls.slice(1), ["revealRoot", "mark splash.fade-start"], state);
    fake.docks[0].backdropGone();
    assert.equal(calls.at(-1), "markRemoved", state);
    fake.docks[0].dockEnded();
    assert.equal(calls.at(-1), "finishTrace", state);
    assert.equal(calls.filter((call) => call === "finishTrace").length, 1, state);
    assert.ok(!calls.includes("dismissBootSplash"), `${state}: the handle owns the splash`);
  }
});

test("Home ready during the sail-in folds the rest before docking", () => {
  const fake = fakeHandle("arriving");
  run(fake.handle);
  assert.deepEqual(fake.calls, ["hurry", "dock"]);
  const resting = fakeHandle("resting");
  run(resting.handle);
  assert.deepEqual(resting.calls, ["dock"], "a sail-in that is over has nothing left to fold");
});

test("every hand-over saves the colors Home is painted in for the next start", () => {
  for (const state of [null, "waiting", "arriving", "resting", "done"] as const) {
    let saved = 0;
    run(state ? fakeHandle(state).handle : null, () => void (saved += 1));
    assert.equal(saved, 1, String(state));
  }
  // A page that cannot be read still hands over.
  const calls = run(null, () => {
    throw new Error("no computed style");
  });
  assert.deepEqual(calls, ["revealRoot", "dismissBootSplash"]);
});

test("a fold that throws still docks and reveals Home", () => {
  const fake = fakeHandle("arriving");
  fake.handle.hurry = () => {
    throw new Error("no rate");
  };
  run(fake.handle);
  assert.equal(fake.docks.length, 1);
});
