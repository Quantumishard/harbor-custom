import assert from "node:assert/strict";
import test from "node:test";
import { flushPromises, hookHarness } from "./helpers/hook-harness";

function playerHook(load) {
  return hookHarness("src/lib/use-lottie.ts", "useLottie", {
    get "lottie-web"() {
      return { default: load() };
    },
  });
}

test("animation loading stays dormant until enabled and ignores a stale request", async () => {
  const player = {};
  let imports = 0;
  const hook = playerHook(() => {
    imports++;
    return player;
  });
  hook.render(false);
  await flushPromises();
  assert.equal(imports, 0);
  hook.render(true);
  hook.render(false);
  await flushPromises();
  assert.equal(hook.render(false), undefined);
  hook.render(true);
  await flushPromises();
  assert.equal(hook.render(true), player);
  assert.equal(imports, 1);
  hook.unmount();
});

test("an unavailable animation chunk can be retried", async () => {
  const player = {};
  let attempts = 0;
  const hook = playerHook(() => {
    if (!attempts++) throw new Error("offline");
    return player;
  });
  hook.render();
  await flushPromises();
  assert.equal(hook.render(false), undefined);
  hook.render();
  await flushPromises();
  assert.equal(hook.render(), player);
  hook.unmount();
});
