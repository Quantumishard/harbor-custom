import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";
import ts from "typescript";
import {
  DEFAULT_DEFAULT_CONFIG,
  phonePlayerLayout,
  DEFAULT_STREMIO_CONFIG,
  CONTROL_META,
} from "../src/lib/player-chrome.ts";
import * as seekStep from "../src/lib/seek-step.ts";
import { sanitizeClipLength } from "../src/lib/seek-step.ts";
import * as hotkeys from "../src/lib/hotkeys.ts";
import * as jumpMarks from "../src/lib/player/jump-marks.ts";

function loadExtras(
  settings: Record<string, unknown> = {},
  update: (patch: Record<string, unknown>) => void = () => {},
  {
    android = false,
    overrides = {},
  }: {
    android?: boolean;
    overrides?: Record<string, unknown>;
  } = {},
) {
  const compiled = ts.transpileModule(
    readFileSync("src/components/player/transport/extra-controls.tsx", "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  const icon = (name: string) => () => React.createElement("svg", { "data-icon": name });
  const mocks: Record<string, unknown> = {
    react: React,
    "react/jsx-runtime": jsxRuntime,
    "lucide-react": new Proxy({}, { get: (_t, name) => icon(String(name)) }),
    "@/lib/i18n": {
      useT: () => (key: string, vars?: Record<string, string>) =>
        key.replace(/\{(\w+)\}/g, (_m, name) => vars?.[name] ?? ""),
    },
    "@/lib/hotkeys": hotkeys,
    "@/lib/use-reduced-motion": { useReducedMotion: () => false },
    "@/lib/platform": { isAndroid: () => android },
    "@/lib/player/overlay-dismiss": { watchOutsideMouseDown: () => () => {} },
    "../menu-keys": { PlayerMenuKeys: () => null },
    "@/lib/settings": { useSettings: () => ({ settings: { hotkeys: {}, ...settings }, update }) },
    "@/lib/settings/defaults": { DEFAULT: { clipLengthSec: 30 } },
    "@/lib/seek-step": seekStep,
    "./transport-utils": { fmtTime: (s: number) => `${s}s` },
    "@/lib/player/jump-marks": jumpMarks,
    "@/lib/trickplay": {
      thumbCacheGet: () => undefined,
      thumbCacheNearest: () => undefined,
      subscribeThumbnails: () => () => {},
      trickplayRequestFrames: () => {},
      trickplayCancelRequests: () => {},
    },
    "@/lib/seekr": {
      EMPTY_WINDOW: { tiles: [], index: 0 },
      useSeekrState: () => ({ status: "idle", session: 0, error: null }),
      seekrTileAt: () => null,
      seekrTilesNear: () => ({ tiles: [], index: 0 }),
    },
    "@/components/player/thumb-preview": {
      BUCKET_SECONDS: 2,
      CARD_WIDTH: 192,
      CARD_HEIGHT: 108,
      NEAREST_WINDOW: 5,
      SeekrSprite: () => null,
    },
    "./hotkey-label": {
      withHotkey: (label: string, id: string) => `${label} [${id}]`,
      KeyChips: ({ ids, keys }: { ids?: string[]; keys?: string[] }) =>
        React.createElement("kbd", null, [...(ids ?? []), ...(keys ?? [])].join(" ")),
    },
    "./tooltip": {
      Tooltip: ({ label, children }: any) =>
        typeof label === "string"
          ? React.createElement("span", { "data-tip": label }, children)
          : React.createElement("span", null, React.createElement("i", null, label), children),
    },
  };
  const exports = {} as typeof import("../src/components/player/transport/extra-controls");
  new Function("require", "exports", compiled)((name: string) => {
    if (name in overrides) return overrides[name];
    assert.ok(name in mocks, `unexpected import ${name}`);
    return mocks[name];
  }, exports);
  return exports;
}

const Button = ({ onClick, ariaLabel, disabled, active, children }: any) =>
  React.createElement(
    "button",
    {
      "aria-label": ariaLabel,
      disabled,
      onClick,
      "data-wired": onClick ? "yes" : "no",
      "data-active": active ? "yes" : "no",
    },
    children,
  );

test("the recovery buttons call their actions and show their hotkeys", () => {
  const { ExtraControl } = loadExtras();
  const html = (id: "reload-source" | "restart-server", extras: object) =>
    renderToStaticMarkup(
      React.createElement(ExtraControl, { id, ctx: { extras, Button, iconSize: 22 } }),
    );
  const reload = html("reload-source", { onReloadSource: () => {} });
  assert.match(reload, /aria-label="Reload source"/);
  assert.match(reload, /data-tip="Reload source \[playerReloadSource\]"/);
  assert.match(reload, /data-wired="yes"/);
  const restart = html("restart-server", { onRestartServer: () => {} });
  assert.match(restart, /data-tip="Restart streaming server \[playerRestartServer\]"/);
});

test("a button whose action is unavailable is not shown, except in the layout editor", () => {
  const { ExtraControl } = loadExtras();
  const render = (editing: boolean) =>
    renderToStaticMarkup(
      React.createElement(ExtraControl, {
        id: "restart-server",
        ctx: { extras: {}, editing, Button, iconSize: 22 },
      }),
    );
  assert.equal(render(false), "");
  assert.match(render(true), /disabled=""/);
});

test("lock and previous channel call their actions and only show when they can run", () => {
  const { ExtraControl } = loadExtras();
  const render = (id: "screen-lock" | "prev-channel", extras: object, editing = false) =>
    renderToStaticMarkup(
      React.createElement(ExtraControl, { id, ctx: { extras, editing, Button, iconSize: 22 } }),
    );
  assert.match(
    render("screen-lock", { screenLock: () => {} }),
    /data-tip="Lock player controls \[playerScreenLock\]"/,
  );
  assert.match(
    render("prev-channel", { onPrevChannel: () => {} }),
    /data-tip="Previous channel \[playerPrevChannel\]"/,
  );
  assert.equal(render("prev-channel", {}), "", "not on a film or episode");
  assert.equal(render("screen-lock", {}), "", "not while the lock is turned off");
  assert.match(render("prev-channel", {}, true), /disabled=""/);
});

test("the GIF button follows the recorder's state and the clip button opens the chooser", () => {
  const { ExtraControl } = loadExtras();
  const gif = (state: string) =>
    renderToStaticMarkup(
      React.createElement(ExtraControl, {
        id: "gif-record",
        ctx: { extras: { gif: { state, toggle: () => {} } }, Button, iconSize: 22 },
      }),
    );
  assert.match(gif("idle"), /data-tip="Record GIF \[playerGifRecord\]"/);
  assert.match(gif("recording"), /aria-label="Stop GIF recording"/);
  assert.match(gif("encoding"), /disabled=""/, "no second press while the GIF saves");
  const clip = renderToStaticMarkup(
    React.createElement(ExtraControl, {
      id: "clip-record",
      ctx: { extras: { onClip: () => {} }, Button, iconSize: 22 },
    }),
  );
  assert.match(clip, /Save the last 30 seconds \[playerClipRecord\]/);
  assert.match(clip, /data-wired="yes"/, "a click opens the chooser");
  assert.match(clip, /Right-click or hold for more options/);
});

for (const android of [false, true]) {
  test("clip length and subtitle options on " + (android ? "Android" : "desktop"), async () => {
    const { JSDOM } = await import("jsdom");
    const { createRoot } = await import("react-dom/client");
    const dom = new JSDOM("<div id='root'></div>");
    const previous = {
      window: globalThis.window,
      document: globalThis.document,
      IS_REACT_ACT_ENVIRONMENT: (globalThis as any).IS_REACT_ACT_ENVIRONMENT,
    };
    Object.assign(globalThis, {
      window: dom.window,
      document: dom.window.document,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    const updates: unknown[] = [];
    const saves: boolean[] = [];
    const { ExtraControl } = loadExtras({ clipLengthSec: 30 }, (patch) => updates.push(patch), {
      android,
    });
    const root = createRoot(dom.window.document.getElementById("root")!);
    try {
      await React.act(async () =>
        root.render(
          React.createElement(ExtraControl, {
            id: "clip-record",
            ctx: {
              extras: { onClip: () => {}, onClipSave: (subs: boolean) => saves.push(subs) },
              Button: ({ onClick, ariaLabel, children }: any) =>
                React.createElement("button", { onClick, "aria-label": ariaLabel }, children),
              iconSize: 22,
            },
          }),
        ),
      );
      const wrap = dom.window.document.querySelector(".relative")!;
      await React.act(async () => {
        wrap.dispatchEvent(
          new dom.window.MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
        );
      });
      const byLabel = (label: string) =>
        dom.window.document.querySelector(`[aria-label="${label}"]`) as HTMLElement;
      await React.act(async () => byLabel("Longer").click());
      await React.act(async () => byLabel("Shorter").click());
      assert.deepEqual(updates, [{ clipLengthSec: 60 }, { clipLengthSec: 20 }]);
      const items = [...dom.window.document.querySelectorAll('[role="menuitem"]')] as HTMLElement[];
      assert.deepEqual(
        items.map((b) => b.textContent),
        android ? ["Without subtitles"] : ["With subtitles", "Without subtitles"],
      );
      await React.act(async () => items[items.length - 1].click());
      assert.deepEqual(saves, [false]);
      assert.equal(
        dom.window.document.querySelector('[role="menu"]'),
        null,
        "saving closes the menu",
      );
    } finally {
      await React.act(async () => root.unmount());
      Object.assign(globalThis, previous);
      dom.window.close();
    }
  });
}

test("the jump buttons seek to the start, the end and the 0-9 grid, and stay off live", () => {
  const { ExtraControl } = loadExtras();
  const seeks: number[] = [];
  const jump = { to: (sec: number) => seeks.push(sec), durationSec: 600 };
  const render = (id: "jump-start" | "jump-end" | "jump-digits", extras: object) =>
    renderToStaticMarkup(
      React.createElement(ExtraControl, { id, ctx: { extras, Button, iconSize: 22 } }),
    );
  assert.match(render("jump-start", { jump }), /data-tip="Jump to start \[playerStart\]"/);
  assert.match(render("jump-end", { jump }), /data-tip="Jump to end \[playerEnd\]"/);
  assert.match(render("jump-digits", { jump }), /aria-label="Jump through video 0-9"/);
  assert.match(render("jump-digits", { jump }), /data-wired="yes"/);
  assert.match(
    render("jump-digits", { jump: { ...jump, durationSec: 0 } }),
    /data-wired="no"/,
    "no grid before the duration is known",
  );
  for (const id of ["jump-start", "jump-end", "jump-digits"] as const) {
    assert.equal(render(id, {}), "", `${id} is not shown on a live channel`);
  }
  assert.deepEqual(jumpMarks.jumpTargets(600), [0, 60, 120, 180, 240, 300, 360, 420, 480, 540]);
});

test("the jump button's tooltip range follows the tooltip settings", () => {
  const jump = { to: () => {}, durationSec: 600 };
  const tip = (settings: Record<string, unknown>) => {
    const { ExtraControl } = loadExtras({ playerHotkeyTooltipsEnabled: true, ...settings });
    const html = renderToStaticMarkup(
      React.createElement(ExtraControl, {
        id: "jump-digits",
        ctx: { extras: { jump }, Button, iconSize: 22 },
      }),
    );
    return /<i>.*<kbd>/.test(html);
  };
  assert.equal(tip({}), true, "shown by default");
  assert.equal(tip({ playerHotkeyTooltipsEnabled: false }), false, "master switch off");
  assert.equal(
    tip({ playerHotkeyTooltipHidden: ["playerJumpDigits"] }),
    false,
    "hidden by its eye",
  );
});

test("jump marks pin, flash and only notify on a change", async () => {
  let calls = 0;
  const off = jumpMarks.subscribeJumpMarks(() => calls++);
  jumpMarks.setJumpMarksPinned(true);
  jumpMarks.setJumpMarksPinned(true);
  assert.equal(calls, 1);
  assert.equal(jumpMarks.jumpMarksVisible(), true);
  jumpMarks.setJumpMarksPinned(false);
  jumpMarks.flashJumpMarks(20);
  assert.equal(jumpMarks.jumpMarksVisible(), true);
  await new Promise<void>((resolve) => {
    const stop = jumpMarks.subscribeJumpMarks(() => {
      if (!jumpMarks.jumpMarksVisible()) {
        stop();
        resolve();
      }
    });
  });
  assert.equal(jumpMarks.jumpMarksVisible(), false);
  off();
});

test("the stats button toggles the overlay and names what a press does", () => {
  const { ExtraControl } = loadExtras();
  const stats = (on: boolean) =>
    renderToStaticMarkup(
      React.createElement(ExtraControl, {
        id: "stats",
        ctx: { extras: { stats: { on, toggle() {} } }, Button, iconSize: 22 },
      }),
    );
  assert.match(stats(false), /aria-label="Show stats"/);
  assert.match(stats(true), /aria-label="Hide stats"/);
  assert.match(stats(true), /data-active="yes"/);
  assert.match(stats(false), /data-wired="yes"/);
  const offline = renderToStaticMarkup(
    React.createElement(ExtraControl, { id: "stats", ctx: { extras: {}, Button, iconSize: 22 } }),
  );
  assert.equal(offline, "");
});

test("the A-B loop button names the loop's state and opens a menu with its keys", () => {
  const { ExtraControl } = loadExtras();
  const loop = (a: number | null, b: number | null) =>
    renderToStaticMarkup(
      React.createElement(ExtraControl, {
        id: "ab-loop",
        ctx: {
          extras: { loop: { a, b, setA() {}, setB() {}, clear() {} } },
          Button,
          iconSize: 22,
        },
      }),
    );
  assert.match(loop(null, null), /aria-label="A-B loop"/);
  assert.match(loop(null, null), />Off</);
  assert.match(loop(12, null), /Start set at 12s/);
  assert.match(loop(12, 40), /Looping 12s – 40s/);
  assert.match(loop(12, 40), /data-wired="yes"/);
  const offline = renderToStaticMarkup(
    React.createElement(ExtraControl, { id: "ab-loop", ctx: { extras: {}, Button, iconSize: 22 } }),
  );
  assert.equal(offline, "", "not shown to a Together guest or a live channel");
});

test("clip length keeps whole seconds inside mpv's reach and defaults to 30", () => {
  assert.equal(sanitizeClipLength(45, 30), 45);
  assert.equal(sanitizeClipLength(12.6, 30), 13);
  assert.equal(sanitizeClipLength(2, 30), 30);
  assert.equal(sanitizeClipLength(600, 30), 30);
  assert.equal(sanitizeClipLength("60", 30), 30);
  const recorder = readFileSync("src/views/player/hooks/use-clip-recorder.ts", "utf8");
  assert.match(recorder, /beforeSec: seconds/);
  assert.match(readFileSync("src/lib/settings/defaults.ts", "utf8"), /clipLengthSec: 30,/);
});

test("the new buttons ship hidden in both layouts so no bar changes on update", () => {
  for (const config of [DEFAULT_DEFAULT_CONFIG, DEFAULT_STREMIO_CONFIG]) {
    for (const id of [
      "reload-source",
      "restart-server",
      "screen-lock",
      "prev-channel",
      "gif-record",
      "clip-record",
      "ab-loop",
      "stats",
      "jump-start",
      "jump-end",
      "jump-digits",
    ] as const) {
      const entry = config.controls.find((c) => c.id === id);
      assert.ok(entry, id);
      assert.equal(entry.hidden, true, id);
    }
  }
  assert.equal(CONTROL_META["reload-source"].label, "Reload source");
});

test("the default player offers the editor and saved phone positions win over defaults", () => {
  const base = DEFAULT_DEFAULT_CONFIG;
  assert.ok(base.controls.some((c) => c.id === "edit-layout" && !c.hidden));
  const phone = phonePlayerLayout(base);
  assert.ok(phone.controls.some((c) => c.id === "stats" && c.slot === "top-right" && !c.hidden));
  const saved = { ...phone, controls: phone.controls.map((c) => ({ ...c, hidden: true })) };
  assert.equal(phonePlayerLayout(saved), saved);
});

test("the edit-layout button opens the in-player editor and shows its key", () => {
  const { ExtraControl } = loadExtras();
  let opened = 0;
  const render = (extras: object, editing = false) =>
    renderToStaticMarkup(
      React.createElement(ExtraControl, {
        id: "edit-layout",
        ctx: { extras, editing, Button, iconSize: 22 },
      }),
    );
  const html = render({ onEditLayout: () => opened++ });
  assert.match(html, /data-tip="Edit player layout \[playerEditLayout\]"/);
  assert.match(html, /data-wired="yes"/);
  assert.equal(render({}), "", "hidden where the editor can't open (Big Picture)");
  assert.match(render({}, true), /aria-label="Edit player layout"/, "still listed in the editor");
  assert.equal(opened, 0);
});

const cueStamp = (seconds: number) => {
  const minutes = String(Math.floor(seconds / 60)).padStart(2, "0");
  const rest = String(seconds % 60).padStart(2, "0");
  return `00:${minutes}:${rest}.000`;
};

/** Serves a Seekr lookup and a VTT with one 10s cue per start time. */
function seekrFetch(cueStarts: number[]): typeof fetch {
  const vtt = ["WEBVTT", ""];
  for (const start of cueStarts) {
    vtt.push(
      `${cueStamp(start)} --> ${cueStamp(start + 10)}`,
      `https://sprites.test/cue-${start}.jpg#xywh=0,0,320,180`,
      "",
    );
  }
  return (async (input: RequestInfo | URL) =>
    String(input).includes("/sprites?")
      ? new Response(JSON.stringify({ vtt_url: "https://sprites.test/thumbnails.vtt", scale: 1 }))
      : new Response(vtt.join("\n"))) as typeof fetch;
}

async function openJumpGrid(overrides: Record<string, unknown> = {}) {
  const dom = new JSDOM("<div id='root'></div>");
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    IS_REACT_ACT_ENVIRONMENT: (globalThis as any).IS_REACT_ACT_ENVIRONMENT,
  };
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  // JumpFrame reads the timer through `window`; route it through the mocked globals.
  dom.window.setInterval = ((...args: any[]) =>
    (globalThis.setInterval as any)(...args)) as typeof dom.window.setInterval;
  dom.window.clearInterval = ((...args: any[]) =>
    (globalThis.clearInterval as any)(...args)) as typeof dom.window.clearInterval;
  const { ExtraControl } = loadExtras({}, () => {}, { overrides });
  const seeks: number[] = [];
  const root = createRoot(dom.window.document.getElementById("root")!);
  await React.act(async () =>
    root.render(
      React.createElement(ExtraControl, {
        id: "jump-digits",
        ctx: {
          extras: { jump: { to: (sec: number) => seeks.push(sec), durationSec: 600 } },
          Button,
          iconSize: 22,
        },
      }),
    ),
  );
  const tiles = () =>
    [...dom.window.document.querySelectorAll('[role="menuitem"]')] as HTMLElement[];
  const sprite = (index: number) =>
    tiles()[index]?.querySelector("img")?.getAttribute("src") ?? null;
  const toggle = () =>
    React.act(async () =>
      (
        dom.window.document.querySelector('[aria-label="Jump through video 0-9"]') as HTMLElement
      ).click(),
    );
  const cleanup = async () => {
    await React.act(async () => root.unmount());
    Object.assign(globalThis, previous);
    dom.window.close();
  };
  return { dom, seeks, tiles, sprite, toggle, cleanup };
}

test("the jump grid opens on its own cue, ticks nearby and drops the hover when closed", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const seekr = await import("../src/lib/seekr.ts");
  const trickplay = await import("../src/lib/trickplay.ts");
  const thumbPreview = await import("../src/components/player/thumb-preview.tsx");
  const originalFetch = globalThis.fetch;
  globalThis.fetch = seekrFetch(
    Array.from({ length: 60 }, (_, index) => index * 10).filter((start) => start !== 60),
  );
  let grid: Awaited<ReturnType<typeof openJumpGrid>> | undefined;
  try {
    await seekr.seekrStart({ apiKey: "k", metaId: "tmdb:movie:603", durationSec: 600 });
    grid = await openJumpGrid({
      "@/lib/seekr": seekr,
      "@/lib/trickplay": trickplay,
      "@/components/player/thumb-preview": thumbPreview,
    });
    await grid.toggle();
    assert.match(grid.sprite(1) ?? "", /cue-50\.jpg$/, "a static gap uses its closest cue");
    assert.match(grid.sprite(3) ?? "", /cue-180\.jpg$/, "180s shows its own sprite");
    await React.act(async () => {
      grid!
        .tiles()[3]
        .dispatchEvent(new grid!.dom.window.MouseEvent("pointerover", { bubbles: true }));
    });
    assert.match(
      grid.sprite(3) ?? "",
      /cue-180\.jpg$/,
      "a hover starts on the target, not on the window's first cue",
    );
    await React.act(async () => t.mock.timers.tick(400));
    assert.match(grid.sprite(3) ?? "", /cue-190\.jpg$/, "then it steps through nearby cues");
    await grid.toggle();
    await grid.toggle();
    assert.match(grid.sprite(3) ?? "", /cue-180\.jpg$/, "reopening starts on the target again");
    await React.act(async () => t.mock.timers.tick(400));
    assert.match(grid.sprite(3) ?? "", /cue-180\.jpg$/, "the closed menu forgot its hover");
  } finally {
    await grid?.cleanup();
    seekr.seekrStop();
    globalThis.fetch = originalFetch;
    t.mock.timers.reset();
  }
});

test("reduced motion keeps a focused jump preview still", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const grid = await openJumpGrid({
    "@/lib/use-reduced-motion": { useReducedMotion: () => true },
    "@/lib/seekr": {
      useSeekrState: () => ({ status: "active", session: 1 }),
      seekrTilesNear: (_time: number, count: number) => ({
        tiles: [{ url: "first" }, { url: "next" }].slice(0, count),
        index: 0,
      }),
    },
    "@/components/player/thumb-preview": {
      SeekrSprite: ({ tile }: { tile: { url: string } }) =>
        React.createElement("img", { src: tile.url }),
    },
  });
  try {
    await grid.toggle();
    await React.act(async () => grid.tiles()[1].focus());
    await React.act(async () => t.mock.timers.tick(400));
    assert.equal(grid.sprite(1), "first");
  } finally {
    await grid.cleanup();
  }
});

test("a source change empties the jump grid instead of keeping the old frames", async () => {
  const trickplay = await import("../src/lib/trickplay.ts");
  trickplay.thumbCacheSet(30, "frame-60");
  trickplay.thumbCacheSet(60, "frame-120");
  const grid = await openJumpGrid({ "@/lib/trickplay": trickplay });
  try {
    await grid.toggle();
    assert.equal(grid.sprite(1), "frame-60");
    assert.equal(grid.sprite(2), "frame-120");
    await React.act(async () => {
      await trickplay.trickplayStop();
    });
    assert.equal(grid.sprite(1), null);
    assert.equal(grid.sprite(2), null);
  } finally {
    await grid.cleanup();
    await trickplay.trickplayStop();
  }
});

test("the jump grid asks the cache for frames when Seekr is inactive", async () => {
  const requested: number[] = [];
  let cancelled = 0;
  const grid = await openJumpGrid({
    "@/lib/trickplay": {
      thumbCacheGet: () => undefined,
      thumbCacheNearest: () => undefined,
      subscribeThumbnails: () => () => {},
      trickplayRequestFrames: (times: number[]) => requested.push(...times),
      trickplayCancelRequests: () => cancelled++,
    },
  });
  try {
    await grid.toggle();
    assert.deepEqual(requested, [10, 60, 120, 180, 240, 300, 360, 420, 480, 540]);
    await React.act(async () => grid.tiles()[0].click());
    assert.deepEqual(grid.seeks, [0]);
    assert.equal(cancelled, 1, "closing the grid stops its queued frames");
  } finally {
    await grid.cleanup();
  }
});

test("the jump grid asks for its own frame even when a nearby one is cached", async () => {
  const requested: number[] = [];
  const grid = await openJumpGrid({
    "@/lib/trickplay": {
      thumbCacheGet: () => undefined,
      thumbCacheNearest: () => "frame-0",
      subscribeThumbnails: () => () => {},
      trickplayRequestFrames: (times: number[]) => requested.push(...times),
      trickplayCancelRequests: () => {},
    },
  });
  try {
    await grid.toggle();
    assert.equal(grid.sprite(1), "frame-0");
    assert.deepEqual(requested, [10, 60, 120, 180, 240, 300, 360, 420, 480, 540]);
  } finally {
    await grid.cleanup();
  }
});

test("the jump grid lets Seekr fill previews while it loads", async () => {
  const requested: number[] = [];
  const grid = await openJumpGrid({
    "@/lib/seekr": {
      EMPTY_WINDOW: { tiles: [], index: 0 },
      useSeekrState: () => ({ status: "loading", session: 1, error: null }),
      seekrTileAt: () => null,
      seekrTilesNear: () => ({ tiles: [], index: 0 }),
    },
    "@/lib/trickplay": {
      thumbCacheGet: () => undefined,
      thumbCacheNearest: () => undefined,
      subscribeThumbnails: () => () => {},
      trickplayRequestFrames: (times: number[]) => requested.push(...times),
      trickplayCancelRequests: () => {},
    },
  });
  try {
    await grid.toggle();
    assert.deepEqual(requested, []);
  } finally {
    await grid.cleanup();
  }
});
