import assert from "node:assert/strict";
import { test } from "node:test";
import { mockIPC, clearMocks } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import { previewWindow } from "../src/lib/trickplay-policy";
import {
  trickplaySetUrl,
  trickplayStop,
  trickplayGet,
  trickplayWarm,
  trickplayPrefetchHover,
  thumbCacheGet,
  thumbCacheReceivedAt,
  thumbCacheSet,
  thumbCacheNearest,
  subscribeThumbnails,
  setTrickplayState,
  trickplayCancelRequests,
  trickplayRequestFrames,
} from "../src/lib/trickplay";
import { setPlaybackClock, setSeekHovering } from "../src/lib/player/playback-clock";

test("preview windows follow scrubbing direction and stay inside the title", () => {
  assert.deepEqual(previewWindow(20, 100, 1), [20, 22, 24, 26, 18]);
  assert.deepEqual(previewWindow(20, 100, -1), [20, 18, 16, 14, 22]);
  assert.deepEqual(previewWindow(0, 5, 1), [0, 2, 4]);
  assert.deepEqual(previewWindow(99, 100, 1), [98]);
  assert.deepEqual(previewWindow(10, Infinity, 1), []);
  assert.deepEqual(previewWindow(NaN, 100, 1), []);
});

test("thumbCacheNearest scans outward from the bucket", async () => {
  await trickplayStop();
  thumbCacheSet(10, "frame-10");
  thumbCacheSet(13, "frame-13");
  thumbCacheSet(14, "frame-14");
  assert.equal(thumbCacheNearest(10, 5), "frame-10");
  assert.equal(thumbCacheNearest(12, 5), "frame-13");
  assert.equal(thumbCacheNearest(12, 0), undefined);
  assert.equal(thumbCacheNearest(20, 5), undefined);
  // Ties resolve to the higher bucket.
  thumbCacheSet(4, "frame-4");
  thumbCacheSet(6, "frame-6");
  assert.equal(thumbCacheNearest(5, 5), "frame-6");
  // A hit exactly at the window edge still counts.
  thumbCacheSet(105, "frame-105");
  assert.equal(thumbCacheNearest(100, 5), "frame-105");
  assert.equal(thumbCacheNearest(100, 4), undefined);
  await trickplayStop();
});

test("thumbnail events and late requests cannot cross playback sessions", async () => {
  const originalWindow = globalThis.window;
  Object.assign(globalThis, { window: { crypto: globalThis.crypto } });
  let session = 0;
  let resolveFrame: ((value: string) => void) | undefined;
  const prefetch: number[][] = [];
  const handlers = new Map<number, number>();
  mockIPC((command, args) => {
    if (command === "plugin:event|listen") {
      handlers.set(args.handler as number, args.handler as number);
      return args.handler;
    }
    if (command === "plugin:event|unlisten") {
      handlers.delete(args.eventId as number);
      return;
    }
    if (command === "plugin:event|emit") {
      for (const handler of handlers.values()) {
        window.__TAURI_INTERNALS__.runCallback(handler, { payload: args.payload });
      }
      return;
    }
    if (command === "thumbs_set_url") return `session-${++session}`;
    if (command === "thumbs_get")
      return new Promise<string>((resolve) => {
        resolveFrame = resolve;
      });
    if (command === "thumbs_prefetch") prefetch.push(args.times as number[]);
  });
  const notifications: number[] = [];
  const unsubscribe = subscribeThumbnails((bucket) => notifications.push(bucket));
  try {
    await trickplaySetUrl("first");
    await emit("thumb-ready", { session: "session-1", bucket: 1, uri: "first-frame" });
    assert.equal(thumbCacheGet(1), "first-frame");
    assert.ok(thumbCacheReceivedAt(1)! <= performance.now());
    assert.deepEqual(notifications, [-1, 1]);
    const pending = trickplayGet(4);
    await new Promise((resolve) => setImmediate(resolve));
    await trickplaySetUrl("second");
    resolveFrame!("late-first-frame");
    assert.equal(await pending, null);
    await emit("thumb-ready", { session: "session-1", bucket: 1, uri: "stale" });
    assert.equal(thumbCacheGet(1), undefined);
    assert.equal(thumbCacheGet(2), undefined);
    await emit("thumb-ready", { session: "session-2", bucket: 3, uri: "second-frame" });
    assert.equal(thumbCacheGet(3), "second-frame");
    await trickplayWarm(20, 100, true);
    assert.deepEqual(prefetch.at(-1), [20, 30, 40, 50, 10]);
    await trickplayPrefetchHover(30);
    await trickplayPrefetchHover(20);
    assert.deepEqual(prefetch.at(-1), [20, 18, 16, 14, 22]);
    await trickplayWarm(20, 100, false);
    const count = prefetch.length;
    await trickplayPrefetchHover(40);
    assert.equal(prefetch.length, count);
    assert.deepEqual(prefetch.at(-1), []);
    for (let bucket = 0; bucket < 513; bucket++) thumbCacheSet(bucket, "frame");
    assert.equal(thumbCacheGet(0), undefined);
    assert.equal(thumbCacheReceivedAt(0), undefined);
    await trickplayStop();
    assert.equal(thumbCacheGet(512), undefined);
    assert.equal(thumbCacheReceivedAt(512), undefined);
  } finally {
    unsubscribe();
    await trickplayStop();
    clearMocks();
    Object.assign(globalThis, { window: originalWindow });
  }
});

test("queued frame requests wait for each frame instead of replacing the target", async () => {
  const originalWindow = globalThis.window;
  Object.assign(globalThis, { window: { crypto: globalThis.crypto } });
  const requested: number[] = [];
  const handlers = new Map<number, number>();
  mockIPC((command, args) => {
    if (command === "plugin:event|listen") {
      handlers.set(args.handler as number, args.handler as number);
      return args.handler;
    }
    if (command === "plugin:event|unlisten") {
      handlers.delete(args.eventId as number);
      return;
    }
    if (command === "plugin:event|emit") {
      for (const handler of handlers.values()) {
        window.__TAURI_INTERNALS__.runCallback(handler, { payload: args.payload });
      }
      return;
    }
    if (command === "thumbs_set_url") return "queue-session";
    if (command === "thumbs_get") {
      requested.push(args.timeSec as number);
      return null;
    }
  });
  const flush = async () => {
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
  };
  try {
    await trickplaySetUrl("queued");
    trickplayRequestFrames([10, 60, 120]);
    await flush();
    assert.deepEqual(requested, [10]);
    await emit("thumb-ready", { session: "queue-session", bucket: 5, uri: "frame-5" });
    await flush();
    assert.deepEqual(requested, [10, 60]);
    await emit("thumb-ready", { session: "queue-session", bucket: 30, uri: "frame-30" });
    await flush();
    assert.deepEqual(requested, [10, 60, 120]);
  } finally {
    await trickplayStop();
    clearMocks();
    Object.assign(globalThis, { window: originalWindow });
  }
});

test("torrent frame requests stay inside the buffered window", async () => {
  const originalWindow = globalThis.window;
  Object.assign(globalThis, { window: { crypto: globalThis.crypto } });
  const requested: number[] = [];
  const handlers = new Map<number, number>();
  mockIPC((command, args) => {
    if (command === "plugin:event|listen") {
      handlers.set(args.handler as number, args.handler as number);
      return args.handler;
    }
    if (command === "plugin:event|unlisten") {
      handlers.delete(args.eventId as number);
      return;
    }
    if (command === "plugin:event|emit") {
      for (const handler of handlers.values()) {
        window.__TAURI_INTERNALS__.runCallback(handler, { payload: args.payload });
      }
      return;
    }
    if (command === "thumbs_set_url") return "torrent-session";
    if (command === "thumbs_get") {
      requested.push(args.timeSec as number);
      return null;
    }
  });
  const flush = async () => {
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
  };
  try {
    await trickplaySetUrl("torrent");
    setTrickplayState({ active: true, bufferedOnly: true });
    setPlaybackClock(100, 20);
    trickplayRequestFrames([100, 110, 150]);
    await flush();
    assert.deepEqual(requested, [100]);
    await emit("thumb-ready", { session: "torrent-session", bucket: 50, uri: "frame-50" });
    await flush();
    assert.deepEqual(requested, [100, 110], "150s lies past the buffered window");
  } finally {
    setTrickplayState({ active: false, bufferedOnly: false });
    setPlaybackClock(0, 0);
    await trickplayStop();
    clearMocks();
    Object.assign(globalThis, { window: originalWindow });
  }
});

test("a hover during the first request parks the grid instead of waiting out the timer", async () => {
  const originalWindow = globalThis.window;
  Object.assign(globalThis, { window: { crypto: globalThis.crypto } });
  const requested: number[] = [];
  const handlers = new Map<number, number>();
  mockIPC((command, args) => {
    if (command === "plugin:event|listen") {
      handlers.set(args.handler as number, args.handler as number);
      return args.handler;
    }
    if (command === "plugin:event|unlisten") {
      handlers.delete(args.eventId as number);
      return;
    }
    if (command === "plugin:event|emit") {
      for (const handler of handlers.values()) {
        window.__TAURI_INTERNALS__.runCallback(handler, { payload: args.payload });
      }
      return;
    }
    if (command === "thumbs_set_url") return "mid-hover-session";
    if (command === "thumbs_get") {
      requested.push(args.timeSec as number);
      return null;
    }
  });
  const flush = async () => {
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
  };
  try {
    await trickplaySetUrl("mid-hover");
    trickplayRequestFrames([10]);
    await flush();
    assert.deepEqual(requested, [10]);
    // The queue was asked for more work while the first request was in flight.
    trickplayRequestFrames([60]);
    setSeekHovering(true);
    await flush();
    setSeekHovering(false);
    await flush();
    assert.deepEqual(requested, [10, 10], "the parked target resumes after the hover");
    await emit("thumb-ready", { session: "mid-hover-session", bucket: 5, uri: "frame-5" });
    await flush();
    assert.deepEqual(requested, [10, 10, 60]);
  } finally {
    setSeekHovering(false);
    await trickplayStop();
    clearMocks();
    Object.assign(globalThis, { window: originalWindow });
  }
});

test("queued frame requests yield to the seek bar and resume after its hover", async () => {
  const originalWindow = globalThis.window;
  Object.assign(globalThis, { window: { crypto: globalThis.crypto } });
  const requested: number[] = [];
  const handlers = new Map<number, number>();
  mockIPC((command, args) => {
    if (command === "plugin:event|listen") {
      handlers.set(args.handler as number, args.handler as number);
      return args.handler;
    }
    if (command === "plugin:event|unlisten") {
      handlers.delete(args.eventId as number);
      return;
    }
    if (command === "plugin:event|emit") {
      for (const handler of handlers.values()) {
        window.__TAURI_INTERNALS__.runCallback(handler, { payload: args.payload });
      }
      return;
    }
    if (command === "thumbs_set_url") return "hover-session";
    if (command === "thumbs_get") {
      requested.push(args.timeSec as number);
      return null;
    }
  });
  const flush = async () => {
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
  };
  try {
    await trickplaySetUrl("hovered");
    setSeekHovering(true);
    trickplayRequestFrames([10, 60]);
    await flush();
    assert.deepEqual(requested, [], "the seek bar owns thumbs_get while hovered");
    setSeekHovering(false);
    await flush();
    assert.deepEqual(requested, [10]);
    // A hover that starts mid-request keeps that target queued for later.
    setSeekHovering(true);
    await flush();
    setSeekHovering(false);
    await flush();
    assert.deepEqual(requested, [10, 10]);
    await emit("thumb-ready", { session: "hover-session", bucket: 5, uri: "frame-5" });
    await flush();
    assert.deepEqual(requested, [10, 10, 60]);
  } finally {
    setSeekHovering(false);
    await trickplayStop();
    clearMocks();
    Object.assign(globalThis, { window: originalWindow });
  }
});

test("a frame that never answers is dropped after a few tries so the rest load", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const originalWindow = globalThis.window;
  Object.assign(globalThis, { window: { crypto: globalThis.crypto } });
  const requested: number[] = [];
  const handlers = new Map<number, number>();
  mockIPC((command, args) => {
    if (command === "plugin:event|listen") {
      handlers.set(args.handler as number, args.handler as number);
      return args.handler;
    }
    if (command === "plugin:event|unlisten") {
      handlers.delete(args.eventId as number);
      return;
    }
    if (command === "plugin:event|emit") {
      for (const handler of handlers.values()) {
        window.__TAURI_INTERNALS__.runCallback(handler, { payload: args.payload });
      }
      return;
    }
    if (command === "thumbs_set_url") return "stuck-session";
    if (command === "thumbs_get") {
      requested.push(args.timeSec as number);
      return null;
    }
  });
  const flush = async () => {
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
  };
  try {
    await trickplaySetUrl("stuck");
    trickplayRequestFrames([10, 60]);
    await flush();
    assert.deepEqual(requested, [10]);
    // The frame never arrives; timeout makes the queue retry.
    t.mock.timers.tick(8000);
    await flush();
    assert.deepEqual(requested, [10, 10]);
    t.mock.timers.tick(8000);
    await flush();
    assert.deepEqual(requested, [10, 10, 10]);
    t.mock.timers.tick(8000);
    await flush();
    assert.deepEqual(requested, [10, 10, 10, 60], "a stuck target gives up and lets the rest load");
    await emit("thumb-ready", { session: "stuck-session", bucket: 30, uri: "frame-30" });
    await flush();
    assert.deepEqual(requested, [10, 10, 10, 60]);
  } finally {
    t.mock.timers.reset();
    await trickplayStop();
    clearMocks();
    Object.assign(globalThis, { window: originalWindow });
  }
});

test("a repeated hover cannot refund a dead target forever", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const originalWindow = globalThis.window;
  Object.assign(globalThis, { window: { crypto: globalThis.crypto } });
  const requested: number[] = [];
  const handlers = new Map<number, number>();
  mockIPC((command, args) => {
    if (command === "plugin:event|listen") {
      handlers.set(args.handler as number, args.handler as number);
      return args.handler;
    }
    if (command === "plugin:event|unlisten") {
      handlers.delete(args.eventId as number);
      return;
    }
    if (command === "plugin:event|emit") {
      for (const handler of handlers.values()) {
        window.__TAURI_INTERNALS__.runCallback(handler, { payload: args.payload });
      }
      return;
    }
    if (command === "thumbs_set_url") return "refund-session";
    if (command === "thumbs_get") {
      requested.push(args.timeSec as number);
      return null;
    }
  });
  const flush = async () => {
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
  };
  try {
    await trickplaySetUrl("refund");
    trickplayRequestFrames([10, 60]);
    await flush();
    assert.deepEqual(requested, [10]);

    // Hover before the timeout, then leave: this should not reset the attempt budget.
    setSeekHovering(true);
    await flush();
    setSeekHovering(false);
    await flush();
    assert.deepEqual(requested, [10, 10]);

    for (let i = 0; i < 8; i++) {
      t.mock.timers.tick(6000);
      await flush();
      setSeekHovering(true);
      await flush();
      setSeekHovering(false);
      await flush();
    }

    const deadAttempts = requested.filter((time) => time === 10).length;
    assert.ok(deadAttempts <= 4, `dead target should be bounded, got ${deadAttempts} attempts`);
    assert.ok(requested.includes(60), "a dead target must not block the queue forever");
  } finally {
    setSeekHovering(false);
    t.mock.timers.reset();
    await trickplayStop();
    clearMocks();
    Object.assign(globalThis, { window: originalWindow });
  }
});

test("cancelling queued frame requests stops the rest of the grid", async () => {
  const originalWindow = globalThis.window;
  Object.assign(globalThis, { window: { crypto: globalThis.crypto } });
  const requested: number[] = [];
  const handlers = new Map<number, number>();
  mockIPC((command, args) => {
    if (command === "plugin:event|listen") {
      handlers.set(args.handler as number, args.handler as number);
      return args.handler;
    }
    if (command === "plugin:event|unlisten") {
      handlers.delete(args.eventId as number);
      return;
    }
    if (command === "plugin:event|emit") {
      for (const handler of handlers.values()) {
        window.__TAURI_INTERNALS__.runCallback(handler, { payload: args.payload });
      }
      return;
    }
    if (command === "thumbs_set_url") return "cancel-session";
    if (command === "thumbs_get") {
      requested.push(args.timeSec as number);
      return null;
    }
  });
  const flush = async () => {
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
  };
  try {
    await trickplaySetUrl("cancelled");
    trickplayRequestFrames([10, 60, 120]);
    await flush();
    assert.deepEqual(requested, [10]);
    trickplayCancelRequests();
    await emit("thumb-ready", { session: "cancel-session", bucket: 5, uri: "frame-5" });
    await flush();
    assert.deepEqual(requested, [10], "a closed grid does not fetch the rest");
    trickplayRequestFrames([60]);
    await flush();
    assert.deepEqual(requested, [10, 60], "a reopened grid can request again");
  } finally {
    await trickplayStop();
    clearMocks();
    Object.assign(globalThis, { window: originalWindow });
  }
});
