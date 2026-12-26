import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";

const dom = new JSDOM('<div id="root"></div>', { url: "http://localhost/" });
for (const [name, value] of Object.entries({
  window: dom.window,
  document: dom.window.document,
  localStorage: dom.window.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });

const { useWakeReconnect } = await import("../src/views/player/hooks/use-wake-reconnect.ts");

test("waking reconnects what was playing, unless another source was picked meanwhile", async (t) => {
  t.mock.method(console, "warn", () => {});
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  Object.assign(dom.window, { setInterval, setTimeout, clearInterval, clearTimeout });
  const loads: string[] = [];
  const bridgeRef = {
    current: {
      load: async (o: { url: string; reconnect?: boolean }) => {
        assert.equal(o.reconnect, true);
        loads.push(o.url);
      },
    },
  };
  const activeUrlRef = { current: "https://a.test/one.mkv" as string | null };
  const loadStateRef = { current: { token: 1, switching: false } };
  const src = { url: "https://a.test/one.mkv", meta: { id: "tt1" } };
  const snap = { status: "playing", durationSec: 100, rate: 1 };
  const Probe = () => {
    useWakeReconnect({ bridgeRef, src, snap, activeUrlRef, loadStateRef } as never);
    return null;
  };
  const root = createRoot(document.getElementById("root")!);
  await act(async () => root.render(createElement(Probe)));
  const sleepAndWake = () => {
    t.mock.timers.setTime(Date.now() + 60_000);
    t.mock.timers.tick(2_000);
  };
  sleepAndWake();
  t.mock.timers.tick(1_500);
  assert.deepEqual(loads, ["https://a.test/one.mkv"]);

  sleepAndWake();
  loadStateRef.current.token = 2;
  activeUrlRef.current = "https://b.test/two.mkv";
  t.mock.timers.tick(1_500);
  assert.equal(loads.length, 1, "the new source is left to open by itself");
  await act(async () => root.unmount());
});
