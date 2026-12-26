import { strict as assert } from "node:assert";
import test from "node:test";
import { JSDOM } from "jsdom";
import { installAbortMethods } from "../src/lib/abort-methods";
import { evaluateModule } from "./helpers/module-dom";

test("the standalone TV entry loads older engine support before the app", () => {
  const stop = new Error("stop before mounting");
  const mocks = {
    get "./lib/older-engines"() {
      throw stop;
    },
  };
  assert.throws(() => evaluateModule("src/main-tv.tsx", mocks), stop);
});

function legacy() {
  const { window } = new JSDOM();
  const { AbortSignal, AbortController } = window;
  for (const method of ["abort", "timeout", "any"]) Reflect.deleteProperty(AbortSignal, method);
  Reflect.deleteProperty(AbortSignal.prototype, "reason");
  Reflect.deleteProperty(AbortSignal.prototype, "throwIfAborted");
  installAbortMethods(AbortSignal, AbortController);
  return { AbortSignal, AbortController };
}

test("webOS delivers the first cancellation reason to ordinary and once listeners exactly once", () => {
  const { AbortController, AbortSignal } = legacy();
  const first = new AbortController(),
    second = new AbortController();
  const reasons: unknown[] = [];
  const combined = AbortSignal.any([first.signal, second.signal]);
  first.signal.addEventListener("abort", () => reasons.push(first.signal.reason), { once: true });
  first.signal.addEventListener("abort", () => reasons.push(first.signal.reason));
  combined.addEventListener("abort", () => reasons.push(combined.reason), { once: true });
  const reason = new Error();
  first.abort(reason);
  first.abort("ignored");
  second.abort("late");
  assert.deepEqual(reasons, [reason, reason, reason]);
  assert.equal(combined.reason, reason);
  assert.throws(
    () => combined.throwIfAborted(),
    (e) => e === reason,
  );
  assert.equal(AbortSignal.any([first.signal, second.signal]).reason, reason);
  assert.equal(AbortSignal.abort().reason.name, "AbortError");
});

test("webOS abort timeouts trigger a native signal with the timeout reason", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { AbortSignal } = legacy();
  const deadline = AbortSignal.timeout(100);
  assert.equal(deadline instanceof AbortSignal, true);
  assert.equal(deadline.aborted, false);
  t.mock.timers.tick(100);
  assert.equal(deadline.aborted, true);
  assert.equal(deadline.reason.name, "TimeoutError");
});

test("current engines retain their native abort methods", () => {
  const abort = AbortController.prototype.abort;
  const any = AbortSignal.any;
  installAbortMethods(AbortSignal, AbortController);
  assert.equal(AbortController.prototype.abort, abort);
  assert.equal(AbortSignal.any, any);
});
