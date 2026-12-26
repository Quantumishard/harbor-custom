import assert from "node:assert/strict";
import test from "node:test";
import { hookHarness, flushPromises } from "./helpers/hook-harness.ts";

function setup() {
  const auth: { authKey: string | null } = { authKey: "first" };
  const cache = new Map([["first", ["saved"]]]);
  const calls: { key: string; finish: (items: string[]) => void; fail: () => void }[] = [];
  const hook = hookHarness("src/views/big-picture/use-bp-library-items.ts", "useStremioItems", {
    "@/lib/auth": { useAuth: () => auth },
    "@/lib/stremio": {
      cachedLibrary: (key: string) => cache.get(key),
      libraryIfChanged: (key: string) =>
        new Promise<string[]>((finish, fail) => calls.push({ key, finish, fail })),
    },
  });
  return { auth, calls, hook };
}

test("Big Picture Library shows the current account's cached items while checking for changes", async () => {
  const { auth, calls, hook } = setup();
  assert.deepEqual(hook.render(true, 0), { items: ["saved"], status: "loading", signedIn: true });
  auth.authKey = "second";
  assert.deepEqual(hook.render(true, 0).items, []);
  assert.deepEqual(
    calls.map((c) => c.key),
    ["first", "second"],
  );
  calls[1].finish(["new"]);
  calls[0].finish(["old"]);
  await flushPromises();
  assert.deepEqual(hook.render(true, 0), { items: ["new"], status: "ready", signedIn: true });
  auth.authKey = null;
  assert.deepEqual(hook.render(true, 0), { items: [], status: "ready", signedIn: false });
  hook.unmount();
});

test("a failed revision check leaves cached items usable and an explicit retry checks again", async () => {
  const { calls, hook } = setup();
  hook.render(false, 0);
  assert.equal(calls.length, 0);
  hook.render(true, 0);
  calls[0].fail();
  await flushPromises();
  assert.deepEqual(hook.render(true, 0), { items: ["saved"], status: "error", signedIn: true });
  hook.render(true, 1);
  calls[1].finish(["fresh"]);
  await flushPromises();
  assert.deepEqual(hook.render(true, 1), { items: ["fresh"], status: "ready", signedIn: true });
  hook.unmount();
});
