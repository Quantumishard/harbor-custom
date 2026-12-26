import assert from "node:assert/strict";
import test from "node:test";
import { settleWithinSteps, waitFor } from "./helpers/bounded-wait";

test("a missing request and an unfinished transfer both fail after bounded steps", async () => {
  let steps = 0;
  const advance = async () => {
    if (++steps > 1000) throw new Error("wait exceeded its limit");
  };
  await assert.rejects(
    waitFor(() => false, "a read", advance),
    /Still waiting for a read/,
  );
  await assert.rejects(
    settleWithinSteps(new Promise(() => {}), advance),
    /Still waiting for the primary profile transfer/,
  );
});

test("the transfer's rejection reaches the test", async () => {
  const error = new Error("transfer failed");
  await assert.rejects(
    settleWithinSteps(Promise.reject(error), async () => {}),
    error,
  );
});
