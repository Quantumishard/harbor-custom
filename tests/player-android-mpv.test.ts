import { mockIPC } from "@tauri-apps/api/mocks";
import assert from "node:assert/strict";
import test from "node:test";
import { ANDROID_MPV_STATE, createAndroidMpvBridge } from "../src/lib/player/android-mpv.ts";

test("Android playback follows mpv, ignores previous loads and releases the surface", async (t) => {
  const events = new EventTarget();
  const requests: Record<string, unknown>[] = [];
  const dataset: Record<string, string> = {};
  const setup = {
    window: Object.assign(events, {
      __TAURI_INTERNALS__: {
        invoke: async (_name: string, args: { request: Record<string, unknown> }) => {
          requests.push(args.request);
        },
      },
    }),
    document: { documentElement: { dataset } },
  };
  for (const [key, value] of Object.entries(setup)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (old) Object.defineProperty(globalThis, key, old);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  const bridge = createAndroidMpvBridge({
    renderer: "gpu",
    extraOptions: "hwdec=no",
    volumeBoostMax: 2.5,
    forceYuv420p: true,
  });
  const states: string[] = [];
  bridge.attach({} as HTMLElement);
  bridge.subscribe((s) => states.push(s.status));
  await bridge.load({ url: "https://example.test/a" });
  assert.equal(requests[0].renderer, "gpu");
  assert.equal(requests[0].volumeMax, 250);
  assert.equal(requests[0].tuning, "hwdec=no");
  assert.equal(requests[0].forceYuv420p, true);
  const first = requests[0].session;
  await bridge.load({ url: "https://example.test/b" });
  const second = requests.find((r) => r.url === "https://example.test/b")?.session;
  assert.notEqual(first, second);
  const push = (session: unknown, status: string) =>
    events.dispatchEvent(new CustomEvent(ANDROID_MPV_STATE, { detail: { session, status } }));
  push(first, "ended");
  assert.equal(states.at(-1), "loading");
  push(second, "playing");
  bridge.pause();
  assert.equal(states.at(-1), "playing");
  push(second, "paused");
  assert.equal(states.at(-1), "paused");
  bridge.destroy();
  assert.equal(requests.at(-1)?.action, "stop");
  assert.equal(dataset.mpvEmbed, undefined);
  push(second, "ended");
  assert.equal(states.at(-1), "paused");
});

test("Android manual subtitle choices survive late selection until a new load", async (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: new EventTarget() });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else Reflect.deleteProperty(globalThis, "window");
  });
  const commands: string[] = [];
  const renderers: string[] = [];
  mockIPC((_command, args) => {
    const { request } = args as { request: { action?: string; value: string; renderer: string } };
    if (!request.action) renderers.push(request.renderer);
    if (request.action === "sid") commands.push(request.value);
  });
  const bridge = createAndroidMpvBridge();
  await bridge.load({ url: "https://example.org/one" });
  bridge.setSubtitleTrack(null);
  bridge.setSubtitleTrack("1", "automatic");
  bridge.setSubtitleTrack("2", "restore");
  assert.equal(bridge.canAutoSelectSubtitle?.(), false);
  assert.equal(
    await bridge.addSubtitle(
      "https://example.org/sub.srt",
      "en",
      "English",
      true,
      undefined,
      "automatic",
    ),
    false,
  );
  bridge.setSubtitleTrack("3");
  assert.deepEqual(commands, ["no", "3"]);
  await bridge.load({ url: "https://example.org/two" });
  assert.equal(bridge.canAutoSelectSubtitle?.(), true);
  bridge.setSubtitleTrack("1", "automatic");
  assert.deepEqual(commands, ["no", "3", "1"]);
  assert.deepEqual(renderers, ["gpu-next", "gpu-next"]);
});

test("Android recovery loads of the same address keep the first load's choice of tracks", async (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: new EventTarget() });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else Reflect.deleteProperty(globalThis, "window");
  });
  let session = "";
  const commands: string[] = [];
  mockIPC((_command, args) => {
    const { request } = args as { request: { session: string; action?: string; value: string } };
    if (!request.action) session = request.session;
    if (request.action === "aid" || request.action === "sid")
      commands.push(`${request.action} ${request.value}`);
  });
  const document = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: { documentElement: { dataset: {} } },
  });
  t.after(() => {
    if (document) Object.defineProperty(globalThis, "document", document);
    else Reflect.deleteProperty(globalThis, "document");
  });
  const bridge = createAndroidMpvBridge();
  bridge.attach({} as HTMLElement);
  const tracks = () =>
    window.dispatchEvent(
      new CustomEvent(ANDROID_MPV_STATE, {
        detail: { session, status: "playing", audioTracks: [], subtitleTracks: [] },
      }),
    );
  const url = "https://example.test/a";
  await bridge.load({ url, selectInitialTracks: () => ({ audioId: "1", subtitleId: "2" }) });
  tracks();
  await bridge.load({ url });
  tracks();
  await bridge.load({ url: "https://example.test/b" });
  tracks();
  assert.deepEqual(commands, ["aid 1", "sid 2", "aid 1", "sid 2"]);
});
