import test from "node:test";
import assert from "node:assert/strict";
import { hookHarness } from "./helpers/hook-harness";

test("returning before the next title fades in restores the previous copy", () => {
  let id = 0;
  const timers = new Map<number, () => void>();
  const window = {
    setTimeout(fn: () => void) {
      timers.set(++id, fn);
      return id;
    },
    clearTimeout(token: number) {
      timers.delete(token);
    },
  };
  const gate = hookHarness(
    "src/views/big-picture/bp-backdrop-commit.ts",
    "useBpCopyGate",
    { "@/lib/platform": { isWebOsTv: () => true, isTvBuild: () => true } },
    { window },
  );
  const show = (key: string, value = key) => {
    gate.render(value, key);
    return gate.render(value, key);
  };
  assert.deepEqual(show("first"), { shown: "first", on: true });
  assert.deepEqual(show("second"), { shown: "first", on: false });
  assert.ok(timers.size);
  assert.deepEqual(show("first", "enriched"), { shown: "enriched", on: true });
  assert.equal(timers.size, 0);
  assert.equal(show("").on, false);
  assert.equal(show("first").on, true);
  show("second");
  for (const fire of timers.values()) fire();
  assert.deepEqual(show("second"), { shown: "second", on: true });
  gate.unmount();
  assert.equal(timers.size, 0);
});
