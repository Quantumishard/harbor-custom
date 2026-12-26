import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { JSDOM } from "jsdom";
import * as React from "react";
import { createRoot } from "react-dom/client";

const code = ts.transpileModule(
  readFileSync("src/views/mobile/manga-read/hooks/use-reader-wake-lock.ts", "utf8"),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  },
).outputText;

function fixture() {
  const dom = new JSDOM("<div id='root'></div>", { url: "http://192.0.2.10:11471/reader" });
  const win = dom.window;
  const prior = {
    window: globalThis.window,
    document: globalThis.document,
    IS_REACT_ACT_ENVIRONMENT: (globalThis as any).IS_REACT_ACT_ENVIRONMENT,
  };
  Object.assign(globalThis, {
    window: win,
    document: win.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  let visible = true;
  Object.defineProperty(win.document, "visibilityState", {
    get: () => (visible ? "visible" : "hidden"),
  });
  let request: (() => Promise<any>) | undefined;
  let nativeCalls = 0;
  const nav = {
    get wakeLock() {
      return request
        ? {
            request(type: string) {
              assert.equal(type, "screen");
              nativeCalls++;
              return request!();
            },
          }
        : undefined;
    },
  };
  const playing = new WeakSet<HTMLMediaElement>();
  let allowPlay = true;
  let playCalls = 0;
  let loads = 0;
  Object.defineProperty(win.HTMLMediaElement.prototype, "paused", {
    get() {
      return !playing.has(this);
    },
  });
  win.HTMLMediaElement.prototype.play = async function () {
    playCalls++;
    if (!allowPlay) throw Error("NotAllowedError");
    playing.add(this);
  };
  win.HTMLMediaElement.prototype.pause = function () {
    playing.delete(this);
  };
  win.HTMLMediaElement.prototype.load = function () {
    loads++;
  };
  let interval: (() => void) | undefined;
  let intervalCleared = false;
  win.setInterval = ((fn: () => void, delay: number) => {
    assert.ok(delay >= 1000);
    interval = fn;
    intervalCleared = false;
    return 1;
  }) as typeof win.setInterval;
  win.clearInterval = (() => {
    interval = undefined;
    intervalCleared = true;
  }) as typeof win.clearInterval;
  const deps: Record<string, unknown> = {
    react: React,
    "@/assets/reader-keep-awake.mp4": "/assets/reader-keep-awake.mp4",
    "@/lib/ambient-video": {
      markAmbientVideo: (v: Element) => v.setAttribute("data-ambient-video", ""),
    },
  };
  const exports: Record<string, any> = {};
  new Function("require", "exports", "window", "document", "navigator", code)(
    (name: string) => {
      assert.ok(name in deps, name);
      return deps[name];
    },
    exports,
    win,
    win.document,
    nav,
  );
  function Reader({ active }: { active: boolean }) {
    exports.useReaderWakeLock(active);
    return null;
  }
  const root = createRoot(win.document.getElementById("root")!);
  const render = (active: boolean) =>
    React.act(async () => root.render(React.createElement(Reader, { active })));
  const video = () => win.document.querySelector<HTMLVideoElement>("[data-reader-wake-fallback]");
  const event = (name: string, target: EventTarget = win.document) =>
    React.act(async () => {
      target.dispatchEvent(new win.Event(name, { bubbles: true }));
    });
  function sentinel() {
    const s = new win.EventTarget() as EventTarget & {
      released: boolean;
      release(): Promise<void>;
    };
    s.released = false;
    s.release = async () => {
      s.released = true;
      s.dispatchEvent(new win.Event("release"));
    };
    return s;
  }
  return {
    render,
    video,
    event,
    sentinel,
    win,
    calls: () => ({ nativeCalls, playCalls, loads, intervalCleared }),
    setRequest: (next: typeof request) => {
      request = next;
    },
    setPlayAllowed: (allowed: boolean) => {
      allowPlay = allowed;
    },
    async visibility(next: boolean) {
      visible = next;
      await event("visibilitychange");
    },
    tick: () => React.act(async () => interval?.()),
    async dispose() {
      await React.act(async () => root.unmount());
      Object.assign(globalThis, prior);
      win.close();
    },
  };
}

test("HTTP reader automatically uses one muted viewport-sized video regardless of old preference", async () => {
  const f = fixture();
  try {
    f.win.localStorage.setItem("harbor.manga.remote.keepAwake.v1", "false");
    await f.render(false);
    assert.equal(f.video(), null);
    await f.render(true);
    const v = f.video()!;
    assert.ok(v);
    assert.equal(v.paused, false);
    assert.equal(v.style.width, "100%");
    assert.equal(v.style.height, "100%");
    assert.equal(v.style.pointerEvents, "none");
    assert.ok(v.muted && v.loop && v.playsInline);
    assert.ok(v.hasAttribute("data-ambient-video"));
    await f.event("click");
    await f.tick();
    assert.equal(f.calls().playCalls, 1);
    await f.render(false);
    assert.equal(f.video(), null);
    assert.equal(v.paused, true);
    assert.equal(v.hasAttribute("src"), false);
    assert.equal(f.calls().intervalCleared, true);
  } finally {
    await f.dispose();
  }
});

test("blocked autoplay retries on real input and paused fallback recovers without duplication", async () => {
  const f = fixture();
  try {
    f.setPlayAllowed(false);
    await f.render(true);
    const v = f.video()!;
    assert.equal(v.paused, true);
    f.setPlayAllowed(true);
    await f.event("pointerup");
    assert.equal(f.video(), v);
    assert.equal(v.paused, false);
    v.pause();
    await f.tick();
    assert.equal(v.paused, false);
    assert.equal(f.calls().playCalls, 3);
    await f.visibility(false);
    assert.equal(f.video(), null);
    await f.tick();
    assert.equal(f.video(), null);
    await f.visibility(true);
    assert.notEqual(f.video(), v);
    assert.equal(f.video()?.paused, false);
    await f.event("pagehide", f.win);
    assert.equal(f.video(), null);
    await f.event("click");
    assert.equal(f.video(), null);
    await f.event("pageshow", f.win);
    assert.equal(f.video()?.paused, false);
  } finally {
    await f.dispose();
  }
});

test("native wake lock is preferred, retried when released, and cleaned up on hide or exit", async () => {
  const f = fixture();
  try {
    const locks: ReturnType<typeof f.sentinel>[] = [];
    f.setRequest(async () => {
      const s = f.sentinel();
      locks.push(s);
      return s;
    });
    await f.render(true);
    assert.equal(f.video(), null);
    assert.equal(f.calls().nativeCalls, 1);
    await f.tick();
    assert.equal(f.calls().nativeCalls, 1);
    await locks[0].release();
    await f.tick();
    assert.equal(f.calls().nativeCalls, 2);
    await f.visibility(false);
    assert.equal(locks[1].released, true);
    await f.visibility(true);
    assert.equal(f.calls().nativeCalls, 3);
    await f.render(false);
    assert.equal(locks[2].released, true);
  } finally {
    await f.dispose();
  }
});

test("late native lock is released after reader exits; rejected native requests use video fallback", async () => {
  const f = fixture();
  try {
    const s = f.sentinel();
    let resolve!: (value: typeof s) => void;
    f.setRequest(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    await f.render(true);
    await f.render(false);
    await React.act(async () => resolve(s));
    assert.equal(s.released, true);
    assert.equal(f.video(), null);
    f.setRequest(async () => {
      throw Error("not allowed");
    });
    await f.render(true);
    assert.equal(f.video()?.paused, false);
  } finally {
    await f.dispose();
  }
});

test("both phone reader views acquire automatically, with no preference or toggle", () => {
  const local = readFileSync("src/views/mobile/manga-read/manga-local-reader.tsx", "utf8");
  const remote = readFileSync("src/views/mobile/manga-remote/manga-remote.tsx", "utf8");
  assert.match(local, /useReaderWakeLock\(Boolean\(m\?\.open\)\)/);
  assert.match(remote, /useReaderWakeLock\(Boolean\(m\?\.open\) && active\)/);
  for (const code of [local, remote]) assert.doesNotMatch(code, /ReaderWakeButton|wake\.enabled/);
});
