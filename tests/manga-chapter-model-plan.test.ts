import assert from "node:assert/strict";
import test from "node:test";
import {
  ChapterModelPlans,
  planChapterBestHeight,
} from "../src/lib/manga/upscale/chapter-model-plan.ts";
import { ModelJobQueue } from "../src/lib/manga/upscale/model-job-queue.ts";

test("next chapter model selection ignores color covers and uses representative monochrome height", () => {
  assert.equal(planChapterBestHeight([{ height: 10000, color: true }]), null);
  assert.equal(
    planChapterBestHeight([
      { height: 8000, color: true },
      { height: 1540, color: false },
      { height: 1610, color: false },
    ]),
    1600,
  );
  assert.equal(
    planChapterBestHeight([
      { height: 1200, color: false },
      { height: 1900, color: false },
      { height: 1930, color: false },
    ]),
    1920,
  );
});
test("prepared chapter height becomes active only on chapter transition", () => {
  const plans = new ChapterModelPlans();
  plans.activate("manga:chapter1");
  assert.equal(plans.height(1200), 1200);
  assert.equal(plans.remember("manga:chapter2", 1600), 1600);
  assert.equal(plans.preferred(), 1200);
  plans.activate("manga:chapter2");
  assert.equal(plans.preferred(), 1600);
  assert.equal(plans.height(1300), 1600);
  assert.equal(plans.height(1200, "manga:chapter1"), 1200);
  assert.equal(plans.preferred(), 1600);
});
test("model initialization and inference are atomic; foreground work overtakes queued preloads", async () => {
  const q = new ModelJobQueue();
  const trace: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const active = q.run(async () => {
    trace.push("load1200");
    await gate;
    trace.push("infer1200");
  });
  const preload = q.run(async () => {
    trace.push("load1600");
    trace.push("infer1600");
  }, true);
  const foreground = q.run(async () => {
    trace.push("foreground1200");
  });
  assert.deepEqual(trace, ["load1200"]);
  release();
  await Promise.all([active, preload, foreground]);
  assert.deepEqual(trace, ["load1200", "infer1200", "foreground1200", "load1600", "infer1600"]);
  await assert.rejects(
    q.run(async () => {
      throw Error("cancelled");
    }, true),
    /cancelled/,
  );
  await q.run(async () => {
    trace.push("recovered");
  });
  assert.equal(trace.at(-1), "recovered");
});
