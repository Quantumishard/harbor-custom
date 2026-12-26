import assert from "node:assert/strict";
import test from "node:test";
import { hookHarness } from "./helpers/hook-harness";

function strip(tv: boolean, saved?: string) {
  const hook = hookHarness("src/views/big-picture/bp-episode-window.tsx", "useBpEpisodeWindow", {
    "react/jsx-runtime": {},
    "@/lib/platform": { isWebOsTv: () => tv, isTvBuild: () => tv },
    "@/lib/big-picture": { getBigPictureState: () => ({ stack: ["detail"] }), routeKey: String },
    "./bp-restore": { readBpRowPosition: () => saved },
    "./detail/bp-detail-chrome": {},
    "./bp-episode-still": {},
  });
  return (total = 170, resetKey = "first", reach = 0) =>
    hook.render({
      total,
      resetKey,
      reach,
      savedIndex: (key: string) => (resetKey === "first" ? Number(key) : -1),
    });
}

test("a webOS episode round trip keeps the focused card and a bounded strip", () => {
  const render = strip(true);
  let win = render();
  assert.equal(render(), win);
  for (const dir of [1, -1]) {
    for (let n = 0; n < 170; n++) {
      const index = dir > 0 ? n : 169 - n;
      assert.ok(index >= win.base && index < win.end);
      win.anchor(index);
      if (index >= win.end - 8) win.grow();
      win = render();
      assert.ok(win.end - win.base <= 42);
    }
  }
  assert.equal(win.base, 0);
});

test("saved episodes and resume targets are reachable when data arrives", () => {
  const render = strip(true, "62");
  assert.equal(render(0).end, 0);
  assert.ok(render().end > 62);
  assert.equal(render(170, "second").end, 18);
  assert.equal(render(170, "second", 92).end, 92);
  assert.equal(strip(false)().end, 60);
});
