import assert from "node:assert/strict";
import test from "node:test";
import {
  bpOverscan,
  setBpOverscan,
  subscribeBpOverscan,
} from "../src/views/big-picture/bp-safe-area";

test("edge margin subscribers see the same live value as the safe area, including Off", () => {
  const before = bpOverscan();
  const seen: number[] = [];
  setBpOverscan(0.02);
  const unsubscribe = subscribeBpOverscan(() => seen.push(bpOverscan()));
  try {
    setBpOverscan(0.05);
    setBpOverscan(0.05);
    setBpOverscan(0);
    unsubscribe();
    setBpOverscan(0.02);
    assert.deepEqual(seen, [0.05, 0]);
  } finally {
    unsubscribe();
    setBpOverscan(before);
  }
});
