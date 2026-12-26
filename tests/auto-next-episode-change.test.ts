import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { isNaturalEnd } from "../src/lib/player/playback-end.ts";
import { hookHarness } from "./helpers/hook-harness.ts";

test("an ended snapshot left over from the previous episode never advances the new one", () => {
  const calls: unknown[] = [];
  const auto = hookHarness(
    "src/views/player/hooks/use-auto-next-episode.ts",
    "useAutoNextEpisode",
    {
      "@/lib/player/playback-clock": { getPlaybackPosition: () => 1800 },
      "@/lib/player/playback-end": { isNaturalEnd },
    },
  );
  const goToEpisode = (ep: unknown) => calls.push(ep);
  const params = (url: string, status: string, nextEp: unknown) => ({
    src: { url },
    snap: { status, durationSec: 1800, errorCode: null },
    nextEp,
    canChangeEpisode: true,
    cancelled: false,
    startedNearEndRef: { current: false },
    goToEpisode,
  });
  auto.render(params("fixture://e1", "ended", { episode: 2 }));
  assert.deepEqual(calls, [{ episode: 2 }]);
  // Episode 2 replaces the source in place; mpv still reports episode 1 as ended until the new load starts.
  auto.render(params("fixture://e2", "ended", { episode: 3 }));
  assert.equal(calls.length, 1, "episode 2 has not played yet");
  auto.render(params("fixture://e2", "loading", { episode: 3 }));
  auto.render(params("fixture://e2", "ended", { episode: 3 }));
  assert.deepEqual(calls, [{ episode: 2 }, { episode: 3 }]);
});

function nearEndHarness() {
  let position = 0;
  let tick = () => {};
  const refs: Array<{ current: unknown }> = [];
  const effects: Array<{ deps: unknown[] } | undefined> = [];
  let ri = 0;
  let ei = 0;
  const react = {
    useRef: (value: unknown) => (refs[ri++] ??= { current: value }),
    useEffect: (run: () => unknown, deps: unknown[]) => {
      const i = ei++;
      const previous = effects[i];
      if (previous && previous.deps.every((d, k) => Object.is(d, deps[k]))) return;
      effects[i] = { deps };
      run();
    },
  };
  const clock = {
    getPlaybackPosition: () => position,
    subscribePlaybackClock: (fn: () => void) => {
      tick = fn;
      return () => {};
    },
  };
  const source = readFileSync(
    new URL("../src/views/player/hooks/use-started-near-end.ts", import.meta.url),
    "utf8",
  );
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const api: any = {};
  new Function("require", "exports", compiled)(
    (id: string) => (id === "react" ? react : clock),
    api,
  );
  return {
    render(url: string, status = "playing"): { current: boolean } {
      ri = ei = 0;
      return api.useStartedNearEnd(url, status, 1800);
    },
    tickAt(pos: number) {
      position = pos;
      tick();
    },
  };
}

test("the near-end check waits for the new episode instead of measuring the old file", () => {
  const h = nearEndHarness();
  h.render("fixture://e1");
  // Episode 2 replaces the source in place; the clock still reads episode 1 near its end.
  const ref = h.render("fixture://e2");
  h.tickAt(1700);
  assert.equal(ref.current, false, "episode 1's position is not episode 2's start");
  h.render("fixture://e2", "loading");
  h.render("fixture://e2");
  h.tickAt(4);
  assert.equal(ref.current, false);
});
