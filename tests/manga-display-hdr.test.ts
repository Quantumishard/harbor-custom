import assert from "node:assert/strict";
import test from "node:test";
import { flushPromises, hookHarness } from "./helpers/hook-harness.ts";

const FILE = "src/views/manga/manga-reader/use-display-hdr.ts";

function fakeWindow() {
  const listeners = new Map<string, Set<() => void>>();
  return {
    addEventListener(type: string, fn: () => void) {
      const set = listeners.get(type) ?? new Set();
      set.add(fn);
      listeners.set(type, set);
    },
    removeEventListener(type: string, fn: () => void) {
      listeners.get(type)?.delete(fn);
    },
    setInterval: () => 1,
    clearInterval: () => {},
    emit(type: string) {
      for (const fn of listeners.get(type) ?? []) fn();
    },
  };
}

test("HDR state is read once, shared and refreshed on a display change", async () => {
  let hdr = false;
  let white = 240;
  let reads = 0;
  const window = fakeWindow();
  const h = hookHarness(
    FILE,
    "useDisplayHdr",
    {
      "@tauri-apps/api/core": {
        invoke: async (name: string) => {
          reads++;
          assert.equal(name, "display_hdr_white_level");
          return [hdr, white];
        },
      },
      "@/lib/platform": { isWindowsDesktop: () => true },
    },
    { window },
  );
  assert.equal(h.render(), null);
  await flushPromises();
  assert.equal(reads, 1);
  hdr = true;
  window.emit("resize");
  await flushPromises();
  assert.deepEqual(h.render(), { whiteNits: 240 });
  white = 220;
  window.emit("focus");
  await flushPromises();
  assert.deepEqual(h.render(), { whiteNits: 220 });
  hdr = false;
  window.emit("resize");
  await flushPromises();
  assert.equal(h.render(), null);
  h.unmount();
});

test("displays without Windows HDR support are never queried", async () => {
  let reads = 0;
  const h = hookHarness(
    FILE,
    "useDisplayHdr",
    {
      "@tauri-apps/api/core": {
        invoke: async () => {
          reads++;
          return true;
        },
      },
      "@/lib/platform": { isWindowsDesktop: () => false },
    },
    { window: fakeWindow() },
  );
  assert.equal(h.render(), null);
  await flushPromises();
  assert.equal(reads, 0);
});

test("HDR presentation discards late crops and releases each display URL", async () => {
  const original = new Blob(["enhanced"]);
  const cropped = new Blob(["cropped"]);
  const crop = { left: 0.1, top: 0, right: 0, bottom: 0 };
  const published: Blob[] = [];
  const revoked: string[] = [];
  const h = hookHarness(
    "src/views/manga/manga-reader/use-enhanced-image-url.ts",
    "useEnhancedImageUrl",
    {
      "@/lib/manga/border-crop": {
        croppedPageBlob: async (input: Blob, bounds: unknown) => {
          assert.equal(input, original);
          assert.equal(bounds, crop);
          return cropped;
        },
      },
    },
    {
      URL: {
        createObjectURL: (blob: Blob) => String(published.push(blob)),
        revokeObjectURL: (url: string) => revoked.push(url),
      },
    },
  );
  h.render({ blob: original, crop });
  h.render({ blob: original });
  await flushPromises();
  assert.equal(h.render({ blob: original }), "1");
  assert.deepEqual(published, [original]);
  assert.equal(h.render({ blob: original, crop }), null);
  await flushPromises();
  assert.equal(h.render({ blob: original, crop }), "2");
  assert.deepEqual(published, [original, cropped]);
  assert.equal(h.render({ blob: null }), null);
  assert.deepEqual(revoked, ["1", "2"]);
  h.unmount();
});

test("a stale monitor response cannot overwrite the latest HDR white level", async () => {
  const window = fakeWindow();
  const pending: ((result: [boolean, number | null]) => void)[] = [];
  const h = hookHarness(
    FILE,
    "useDisplayHdr",
    {
      "@tauri-apps/api/core": {
        invoke: () => new Promise<[boolean, number | null]>((resolve) => pending.push(resolve)),
      },
      "@/lib/platform": { isWindowsDesktop: () => true },
    },
    { window },
  );
  h.render();
  window.emit("resize");
  pending[1]([true, null]);
  await flushPromises();
  pending[0]([true, 240]);
  await flushPromises();
  assert.deepEqual(h.render(), { whiteNits: null });
  h.unmount();
  window.emit("focus");
  assert.equal(pending.length, 2);
});
