import assert from "node:assert/strict";
import test from "node:test";
import { ModelJobQueue } from "../src/lib/manga/upscale/model-job-queue.ts";
import { FramePressure, UpscaleDemand } from "../src/lib/manga/upscale/gpu-scheduler.ts";

test("render pressure pauses speculative work, not visible work; promotion retains the original job", async () => {
  const q = new ModelJobQueue();
  const trace: string[] = [];
  q.setBackgroundPaused(true);
  let preloadValid = true;
  const demand = new UpscaleDemand(true, () => preloadValid);
  const preload = q.run(
    async () => {
      trace.push("promoted");
    },
    demand.background,
    demand.valid,
  );
  const next = q.run(async () => {
    trace.push("next");
  }, true);
  await q.run(async () => {
    trace.push("visible");
  });
  assert.deepEqual(trace, ["visible"]);
  assert.equal(q.snapshot.background, 2);
  demand.add(false, () => true);
  preloadValid = false;
  q.wake();
  await preload;
  assert.deepEqual(trace, ["visible", "promoted"]);
  q.setBackgroundPaused(false);
  await next;
  assert.deepEqual(trace, ["visible", "promoted", "next"]);
});

test("speculative queue bounds memory and cancels obsolete work", async () => {
  const q = new ModelJobQueue();
  q.setBackgroundPaused(true);
  let valid = true;
  const queued = Array.from({ length: 9 }, () =>
    q
      .run(
        async () => 1,
        true,
        () => valid,
      )
      .catch(() => -1),
  );
  assert.equal(q.snapshot.background, 6);
  valid = false;
  q.wake();
  assert.deepEqual(await Promise.all(queued), Array(9).fill(-1));
  assert.equal(q.snapshot.background, 0);
});

test("frame pressure has hysteresis and recovers after healthy delivery", () => {
  const p = new FramePressure();
  for (let i = 0; i < 3; i++) assert.equal(p.sample(45), false);
  assert.equal(p.sample(45), true);
  for (let i = 0; i < 29; i++) assert.equal(p.sample(16.7), true);
  assert.equal(p.sample(16.7), false);
});
