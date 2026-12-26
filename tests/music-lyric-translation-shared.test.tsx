import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { JSDOM } from "jsdom";
import * as React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { lyricIndexAt } from "../src/lib/music/lyrics.ts";
import { createRoot } from "react-dom/client";
import type { LyricLine } from "../src/lib/music/lyrics";
import type { LyricTranslationController } from "../src/lib/music/use-lyric-translation";

const code = ts.transpileModule(readFileSync("src/lib/music/use-lyric-translation.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

const track = { id: "one", connectorId: "local", title: "Original", artist: "Fixture" };
const source: LyricLine[] = [
  { at: 0, text: "Bonjour" },
  { at: 5, text: "Au revoir" },
];
const translated = ["Hello", "Goodbye"];

function fixture() {
  const dom = new JSDOM("<div id='root'></div>", { pretendToBeVisual: true });
  const prior = {
    window: globalThis.window,
    document: globalThis.document,
    IS_REACT_ACT_ENVIRONMENT: (globalThis as any).IS_REACT_ACT_ENVIRONMENT,
  };
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const stored = new Map([["harbor.lyrics.translate-to.v1", "en"]]);
  const settings = {};
  const requests: {
    lines: LyricLine[];
    target: string;
    resolve: (result: (string | null)[]) => void;
    reject: (reason: Error) => void;
  }[] = [];
  const deps: Record<string, unknown> = {
    react: React,
    "@/lib/i18n": {
      getUiLanguage: () => "fr",
      LANGUAGES: ["en", "fr", "es"].map((code) => ({ code })),
    },
    "@/lib/settings": { useSettings: () => ({ settings }) },
    "@/lib/ai-models": { aiKey: () => "", aiIsGroq: () => false },
    "./preferences": {
      readMusicPreference: (key: string) => stored.get(key) ?? null,
      writeMusicPreference: (key: string, value: string) => {
        stored.set(key, value);
      },
    },
    "./lyrics": { prepareLyricTranslation: async (_track: unknown, lines: LyricLine[]) => lines },
    "./lyrics-translation": {
      translateLyrics: (lines: LyricLine[], target: string) =>
        new Promise<(string | null)[]>((resolve, reject) => {
          requests.push({ lines, target, resolve, reject });
        }),
    },
  };
  const exports: Record<string, any> = {};
  new Function("require", "exports", code)((name: string) => {
    assert.ok(name in deps, name);
    return deps[name];
  }, exports);
  const useController = exports.useLyricTranslation as (
    song: typeof track,
    lines: LyricLine[],
    enabled: boolean,
  ) => LyricTranslationController;
  const controlsCode = ts.transpileModule(
    readFileSync("src/components/music/music-video-controls.tsx", "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    },
  ).outputText;
  const controlsExports: Record<string, any> = {};
  const icon = () => null;
  const controlDeps: Record<string, unknown> = {
    "react/jsx-runtime": jsxRuntime,
    "@/components/icons/music-icons": new Proxy({}, { get: () => icon }),
    "@/lib/i18n": { useT: () => (key: string) => key },
    "@/components/dropdown": { Dropdown: () => null },
    "@/lib/music/appearance": { useMusicAppearance: () => ({}), setMusicAppearance: () => {} },
    "@/lib/music/lyrics": { lyricIndexAt },
    "@/lib/music/video-quality": {
      MUSIC_VIDEO_QUALITIES: ["auto"],
      useMusicVideoQuality: () => "auto",
      setMusicVideoSessionQuality: () => {},
    },
    "./music-video-surface.css": {},
  };
  new Function("require", "exports", controlsCode)((name: string) => {
    assert.ok(name in controlDeps, name);
    return controlDeps[name];
  }, controlsExports);
  const VideoControls =
    controlsExports.MusicVideoControls as typeof import("../src/components/music/music-video-controls").MusicVideoControls;
  const controllers = new Map<string, LyricTranslationController>();
  type View = {
    name: string;
    track?: typeof track;
    lines?: LyricLine[];
    enabled?: boolean;
    time?: number;
    captions?: boolean;
  };
  function View({
    name,
    track: song = track,
    lines = source,
    enabled = true,
    time = 0,
    captions = true,
  }: View) {
    const state = useController(song, lines, enabled);
    controllers.set(name, state);
    if (name === "video")
      return (
        <VideoControls
          lyrics={lines}
          translatedLyrics={state.lines}
          lyricsState={captions ? "on" : "off"}
          currentTime={time}
          fullscreen={false}
          onToggleFullscreen={() => {}}
          onToggleLyrics={() => {}}
        />
      );
    return null;
  }
  const root = createRoot(document.getElementById("root")!);
  const state = (name: string) => controllers.get(name)!;
  return {
    stored,
    requests,
    caption: () => dom.window.document.querySelector(".music-video-subtitle")?.textContent ?? null,
    state,
    render: async (...views: View[]) => {
      await React.act(async () =>
        root.render(
          React.createElement(
            React.Fragment,
            null,
            ...views.map((view) => React.createElement(View, { ...view, key: view.name })),
          ),
        ),
      );
    },
    toggle: async (name: string) => {
      await React.act(async () => {
        void state(name).toggle();
      });
    },
    setTarget: async (name: string, value: "en" | "es" | "fr") => {
      await React.act(async () => state(name).setTarget(value));
    },
    resolve: async (index: number, result: (string | null)[]) => {
      await React.act(async () => requests[index].resolve(result));
    },
    reject: async (index: number) => {
      await React.act(async () => requests[index].reject(new Error("network failed")));
    },
    dispose: async () => {
      await React.act(async () => root.unmount());
      Object.assign(globalThis, prior);
      dom.window.close();
    },
  };
}

test("pending and visible translation are shared by all lyric views and survive unmount", async () => {
  const f = fixture();
  try {
    await f.render({ name: "compact" }, { name: "now" });
    assert.equal(f.state("compact").target, "en");
    await f.toggle("compact");
    assert.equal(f.state("now").pending, true);
    await f.toggle("now");
    assert.equal(f.requests.length, 1);
    await f.render({ name: "full" });
    assert.equal(f.state("full").pending, true);
    await f.resolve(0, translated);
    assert.deepEqual(f.state("full").lines, translated);
    await f.render({ name: "now" }, { name: "compact" });
    assert.deepEqual(f.state("now").lines, translated);
    assert.deepEqual(f.state("compact").lines, translated);
    await f.toggle("now");
    assert.equal(f.state("compact").visible, false);
    assert.equal(f.state("compact").lines, null);
    await f.toggle("compact");
    assert.deepEqual(f.state("now").lines, translated);
    assert.equal(f.requests.length, 1);
  } finally {
    await f.dispose();
  }
});

test("changing target invalidates old requests and persists the shared preference", async () => {
  const f = fixture();
  try {
    await f.render({ name: "compact" }, { name: "full" });
    await f.toggle("compact");
    await f.setTarget("full", "es");
    assert.equal(f.state("compact").target, "es");
    assert.equal(f.stored.get("harbor.lyrics.translate-to.v1"), "es");
    assert.equal(f.state("compact").pending, false);
    await f.toggle("full");
    assert.equal(f.requests[1].target, "es");
    await f.resolve(0, translated);
    assert.equal(f.state("full").pending, true);
    assert.equal(f.state("full").lines, null);
    await f.resolve(1, ["Hola", "Adiós"]);
    assert.deepEqual(f.state("compact").lines, ["Hola", "Adiós"]);
  } finally {
    await f.dispose();
  }
});

test("another song, changed original text, and inactive views never receive a stale translation", async () => {
  const f = fixture();
  try {
    await f.render({ name: "compact" });
    await f.toggle("compact");
    const other = { ...track, id: "two" };
    await f.render({ name: "compact", track: other });
    assert.equal(f.state("compact").pending, false);
    await f.resolve(0, translated);
    assert.equal(f.state("compact").lines, null);
    await f.render({ name: "compact" }, { name: "full", enabled: false });
    assert.deepEqual(f.state("compact").lines, translated);
    assert.equal(f.state("full").lines, null);
    await f.render({ name: "compact", lines: [{ at: 0, text: "A different lyric" }, source[1]] });
    assert.equal(f.state("compact").lines, null);
    assert.equal(f.requests.length, 1);
  } finally {
    await f.dispose();
  }
});

test("failed translations retry, and identical translations never turn visibility on", async () => {
  const f = fixture();
  try {
    await f.render({ name: "compact" });
    await f.toggle("compact");
    await f.reject(0);
    assert.equal(f.state("compact").failed, true);
    await f.toggle("compact");
    await f.resolve(1, [null, null]);
    assert.equal(f.state("compact").failed, true);
    await f.toggle("compact");
    await f.resolve(
      2,
      source.map((line) => line.text),
    );
    assert.equal(f.state("compact").failed, false);
    assert.equal(f.state("compact").visible, false);
    await f.toggle("compact");
    assert.equal(f.state("compact").visible, false);
    assert.equal(f.requests.length, 3);
  } finally {
    await f.dispose();
  }
});

test("music video captions follow shared translations, visibility, timing and track changes", async () => {
  const f = fixture();
  try {
    await f.render({ name: "compact" }, { name: "video" });
    assert.equal(f.caption(), "Bonjour");
    await f.toggle("compact");
    assert.equal(f.caption(), "Bonjour");
    await f.resolve(0, ["Hello", null]);
    assert.equal(f.caption(), "Hello");
    await f.render({ name: "compact" }, { name: "video", time: 5 });
    assert.equal(f.caption(), "Au revoir");
    await f.render({ name: "compact" }, { name: "video" });
    await f.toggle("compact");
    assert.equal(f.caption(), "Bonjour");
    await f.toggle("compact");
    assert.equal(f.caption(), "Hello");
    await f.render({ name: "video", captions: false });
    assert.equal(f.caption(), null);
    await f.render({ name: "video" });
    assert.equal(f.caption(), "Hello");
    await f.render({ name: "video", track: { ...track, id: "two" } });
    assert.equal(f.caption(), "Bonjour");
    await f.render({ name: "video" });
    assert.equal(f.caption(), "Hello");
    await f.setTarget("video", "es");
    assert.equal(f.caption(), "Bonjour");
    assert.equal(f.requests.length, 1);
  } finally {
    await f.dispose();
  }
});
