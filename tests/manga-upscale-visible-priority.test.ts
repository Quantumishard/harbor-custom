import assert from "node:assert/strict";
import test from "node:test";
import { ModelJobQueue } from "../src/lib/manga/upscale/model-job-queue";
import {
  registerVisibleUpscaleDemand,
  hasVisibleUpscaleDemand,
} from "../src/lib/manga/upscale/gpu-scheduler";

test("a visible page reserves priority while its original bytes are being decoded", () => {
  let pending = true;
  const release = registerVisibleUpscaleDemand(() => pending);
  assert.equal(hasVisibleUpscaleDemand(), true);
  pending = false;
  assert.equal(hasVisibleUpscaleDemand(), false);
  release();
});
test("running speculative work can observe a newly queued visible request", async () => {
  const q = new ModelJobQueue();
  let finish!: () => void;
  const background = q.run(
    () =>
      new Promise<void>((r) => {
        finish = r;
      }),
    true,
  );
  const visible = q.run(async () => 42, false);
  assert.equal(q.hasForeground, true);
  finish();
  await background;
  assert.equal(await visible, 42);
  assert.equal(q.hasForeground, false);
});
