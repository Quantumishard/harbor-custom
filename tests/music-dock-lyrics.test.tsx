import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { JSDOM } from "jsdom";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import { lyricIndexAt, type LyricLine } from "../src/lib/music/lyrics";
import { applyLyricSync } from "../src/lib/music/lyric-sync";
import { shiftedLyricTime } from "../src/lib/music/lyric-offset";
import * as scroll from "../src/lib/music/karaoke-scroll";
import { musicDockCanAutoHide } from "../src/lib/music/dock-auto-hide";

const compile = (file: string) =>
  ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
function load(code: string, dependencies: Record<string, unknown>) {
  const exports: Record<string, any> = {};
  new Function("require", "exports", code)((name: string) => {
    assert.ok(name in dependencies, name);
    return dependencies[name];
  }, exports);
  return exports;
}

const layoutCode = compile("src/lib/music/dock-layout.ts");
test("the single lyric shortcut is enabled on old and new profiles without overwriting stored choices", () => {
  const stored = new Map<string, string>([
    ["harbor.music.docklayout.v1", JSON.stringify({ source: false, queue: false })],
  ]);
  const dependencies = {
    react: { useSyncExternalStore: (_: unknown, read: () => unknown) => read() },
    "./preferences": {
      readMusicPreference: (key: string) => stored.get(key) ?? null,
      writeMusicPreference: (key: string, value: string) => {
        stored.set(key, value);
      },
    },
  };
  const first = load(layoutCode, dependencies);
  assert.equal(first.useMusicDockLayout().lyrics, true);
  assert.equal(first.useMusicDockLayout().source, false);
  assert.equal(first.useMusicDockLayout().queue, false);
  first.setMusicDockLayout({ lyrics: false });
  assert.equal(first.MUSIC_DOCK_PARTS.filter((part: string) => /lyrics/i.test(part)).length, 1);
  const restored = load(layoutCode, dependencies);
  assert.equal(restored.useMusicDockLayout().lyrics, false);
  assert.equal(restored.useMusicDockLayout().queue, false);
  restored.resetMusicDockLayout();
  assert.equal(restored.useMusicDockLayout().lyrics, true);
  stored.clear();
  const fresh = load(layoutCode, dependencies);
  assert.equal(fresh.useMusicDockLayout().lyrics, true);
});

test("dock exposes a single configurable split control and keeps the dock visible", () => {
  const dock = readFileSync("src/components/music/music-dock.tsx", "utf8");
  assert.match(dock, /dockParts\.lyrics && \(\s*<MusicDockLyricsButton/);
  assert.doesNotMatch(dock, /dockParts\.compactLyrics/);
  assert.match(dock, /id: "lyrics",[\s\S]*?run: \(\) => toggleLyrics\("compact"\)/);
  assert.match(dock, /lyricsOpen: lyricsMode !== null \|\| lyricsMenuOpen/);
  assert.match(dock, /<MusicKaraoke\s+open\s+compact=\{lyricsMode === "compact"\}/);
  assert.equal(
    musicDockCanAutoHide({
      enabled: true,
      visible: true,
      collapsed: false,
      expanded: false,
      queueOpen: false,
      sourceOpen: false,
      dragging: false,
      closing: false,
      error: false,
      lyricsOpen: true,
    }),
    false,
  );
});

const karaokeCode = compile("src/components/music/music-karaoke.tsx");
function fixture() {
  const dom = new JSDOM("<button id='outside'>Browse</button><div id='root'></div>", {
    url: "https://fixture.invalid",
    pretendToBeVisual: true,
  });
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
  const scrollCalls: number[] = [];
  dom.window.HTMLElement.prototype.scrollTo = function (options: ScrollToOptions) {
    this.scrollTop = options.top ?? this.scrollTop;
    scrollCalls.push(this.scrollTop);
  };
  let player = {
    current: { id: "one", connectorId: "local", title: "Fixture One", artist: "Fixture Artist" },
    currentTime: 13,
  };
  const seeks: number[] = [];
  const requests: Array<{
    id: string;
    signal: AbortSignal;
    resolve: (lines: LyricLine[] | null) => void;
  }> = [];
  let toggleCount = 0;
  let closeCount = 0;
  const component = load(karaokeCode, {
    react: React,
    "react/jsx-runtime": jsx,
    "@/components/icons/music-icons": { Loader2: () => null, MicVocal: () => null, X: () => null },
    "@/components/icons/music-glyph": { MusicGlyph: () => null },
    "@/lib/i18n": { useT: () => (key: string) => key },
    "@/lib/use-reduced-motion": { useReducedMotion: () => true },
    "@/lib/music/player": {
      useMusicPlayer: () => player,
      seekMusic: (at: number) => seeks.push(at),
    },
    "@/lib/music/lyrics": {
      lyricIndexAt,
      loadTrackLyrics: (track: typeof player.current, signal: AbortSignal) =>
        new Promise<LyricLine[] | null>((resolve) =>
          requests.push({ id: track.id, signal, resolve }),
        ),
    },
    "@/lib/music/use-lyrics-provider-settings": { useNeteaseLyricsEnabled: () => false },
    "@/lib/music/lyric-offset": { shiftedLyricTime, getLyricOffset: () => 1 },
    "@/lib/music/lyric-sync": { applyLyricSync },
    "@/lib/music/use-lyric-sync": { useLyricSync: () => [[{ t: 10, at: 12 }]] },
    "@/lib/music/karaoke-scroll": scroll,
    "@/lib/music/use-lyric-auto-follow": load(compile("src/lib/music/use-lyric-auto-follow.ts"), {
      react: React,
    }),
    "@/lib/music/use-lyric-translation": {
      useLyricTranslation: () => ({ target: "en", lines: null }),
      visibleLyricTranslation: () => null,
    },
    "./music-lyric-translation-controls": { MusicLyricTranslationControls: () => null },
    "./music-karaoke.css": {},
  }).MusicKaraoke;
  const root = createRoot(document.getElementById("root")!);
  const panel = () => document.querySelector<HTMLElement>(".music-karaoke");
  const button = (label: string) =>
    [...panel()!.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === label)!;
  return {
    requests,
    seeks,
    scrollCalls,
    panel,
    button,
    toggleCount: () => toggleCount,
    closeCount: () => closeCount,
    setTime: (currentTime: number) => {
      player = { ...player, currentTime };
    },
    setTrack: (id: string) => {
      player = { ...player, current: { ...player.current, id, title: "Fixture " + id } };
    },
    async render(compact: boolean, open = true) {
      await React.act(async () =>
        root.render(
          React.createElement(component, {
            open,
            compact,
            inset: 200,
            onClose: () => {
              closeCount++;
            },
            onToggleSize: () => {
              toggleCount++;
            },
          }),
        ),
      );
    },
    async resolve(index: number, lines: LyricLine[] | null) {
      await React.act(async () => requests[index].resolve(lines));
    },
    async dispose() {
      await React.act(async () => root.unmount());
      Object.assign(globalThis, prior);
      dom.window.close();
    },
  };
}

test("compact lyrics share karaoke timing, seek, and size changes without refetching", async () => {
  const f = fixture();
  try {
    await f.render(true);
    assert.equal(f.panel()?.getAttribute("aria-modal"), null);
    assert.ok(f.panel()?.classList.contains("music-karaoke-compact"));
    assert.equal(f.panel()?.dataset.state, "loading");
    await f.resolve(0, [
      { at: 10, text: "First fixture line" },
      { at: 20, text: "Second fixture line" },
    ]);
    assert.equal(
      f.panel()?.querySelector('[aria-current="true"]')?.textContent,
      "First fixture line",
    );
    f.setTime(24);
    await f.render(true);
    assert.equal(
      f.panel()?.querySelector('[aria-current="true"]')?.textContent,
      "Second fixture line",
    );
    await React.act(async () => {
      (f.panel()!.querySelector('[aria-current="true"]') as HTMLButtonElement).click();
    });
    assert.deepEqual(f.seeks, [23]);
    await React.act(async () => f.button("Full-page lyrics").click());
    assert.equal(f.toggleCount(), 1);
    await f.render(false);
    assert.equal(f.panel()?.getAttribute("aria-modal"), "true");
    assert.equal(f.panel()?.style.insetInlineStart, "200px");
    assert.equal(f.requests.length, 1);
    assert.equal(
      f.panel()?.querySelector('[aria-current="true"]')?.textContent,
      "Second fixture line",
    );
    await f.render(true);
    assert.equal(f.requests.length, 1);
    await React.act(async () => f.button("common.close").click());
    assert.equal(f.closeCount(), 1);
  } finally {
    await f.dispose();
  }
});

test("track changes abort stale requests and compact view covers unsynced and missing lyrics", async () => {
  const f = fixture();
  try {
    await f.render(true);
    f.setTrack("two");
    await f.render(true);
    assert.ok(f.requests[0].signal.aborted);
    await f.resolve(0, [{ at: 10, text: "Stale" }]);
    assert.equal(f.panel()?.dataset.state, "loading");
    assert.ok(!f.panel()?.textContent?.includes("Stale"));
    await f.resolve(1, [{ at: 0, text: "Unsynced fixture", unsynced: true }]);
    assert.equal(f.panel()?.querySelector("[data-plain]")?.textContent, "Unsynced fixture");
    assert.equal(f.panel()?.querySelector("ol button"), null);
    f.setTrack("three");
    await f.render(true);
    await f.resolve(2, null);
    assert.equal(f.panel()?.dataset.state, "missing");
    assert.match(f.panel()?.textContent ?? "", /No lyrics for this track/);
    await f.render(true, false);
    assert.equal(f.panel(), null);
  } finally {
    await f.dispose();
  }
});

test("lyrics split button opens compact directly and shares the full-page menu with right-click", async () => {
  const dom = new JSDOM("<div id='root'></div>", { pretendToBeVisual: true });
  const win = dom.window;
  const prior = {
    window: globalThis.window,
    document: globalThis.document,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
    IS_REACT_ACT_ENVIRONMENT: (globalThis as any).IS_REACT_ACT_ENVIRONMENT,
  };
  Object.assign(globalThis, {
    window: win,
    document: win.document,
    requestAnimationFrame: win.requestAnimationFrame.bind(win),
    cancelAnimationFrame: win.cancelAnimationFrame.bind(win),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const selected: string[] = [];
  const { MusicDockLyricsButton } = load(
    compile("src/components/music/music-dock-lyrics-button.tsx"),
    {
      react: React,
      "react/jsx-runtime": jsx,
      "@/components/icons/music-glyph": { MusicGlyph: () => null },
      "@/components/icons/music-icons": { ChevronUp: () => null },
      "@/lib/i18n": { useT: () => (key: string) => key },
      "@/components/anchored-menu": {
        AnchoredMenu: ({
          open,
          children,
          anchorRef,
          align,
        }: {
          open: boolean;
          children: React.ReactNode;
          anchorRef: React.RefObject<HTMLElement | null>;
          align: string;
        }) => {
          if (open) {
            assert.equal(anchorRef.current?.getAttribute("role"), "group");
            assert.equal(align, "center");
          }
          return open ? children : null;
        },
      },
      "./music-dock-overflow.css": {},
    },
  );
  function Host() {
    const [mode, setMode] = React.useState<"karaoke" | "compact" | null>(null);
    const [open, setOpen] = React.useState(false);
    return React.createElement(MusicDockLyricsButton, {
      mode,
      menuOpen: open,
      onMenuOpenChange: setOpen,
      onSelect: (next: "karaoke" | "compact") => {
        selected.push(next);
        setMode(next);
        setOpen(false);
      },
    });
  }
  const root = createRoot(document.getElementById("root")!);
  const primary = () => document.querySelector<HTMLButtonElement>("[data-dock-lyrics]")!;
  const arrow = () => document.querySelector<HTMLButtonElement>("[data-dock-lyrics-menu]")!;
  try {
    await React.act(async () => root.render(React.createElement(Host)));
    await React.act(async () => primary().click());
    assert.deepEqual(selected, ["compact"]);
    assert.equal(primary().getAttribute("aria-pressed"), "true");
    assert.equal(document.querySelector('[role="menu"]'), null);
    const rightClick = new win.MouseEvent("contextmenu", {
      button: 2,
      bubbles: true,
      cancelable: true,
    });
    await React.act(async () => primary().dispatchEvent(rightClick));
    assert.equal(rightClick.defaultPrevented, true);
    assert.equal(arrow().getAttribute("aria-expanded"), "true");
    assert.equal(document.querySelector('[role="menuitem"]')?.textContent, "Full-page lyrics");
    assert.deepEqual(selected, ["compact"]);
    await React.act(async () => arrow().click());
    assert.equal(document.querySelector('[role="menu"]'), null);
    await React.act(async () => arrow().click());
    assert.deepEqual(selected, ["compact"]);
    assert.equal(arrow().getAttribute("aria-expanded"), "true");
    const karaoke = document.querySelector<HTMLButtonElement>('[role="menuitem"]')!;
    assert.equal(karaoke.textContent, "Full-page lyrics");
    await React.act(async () => karaoke.click());
    assert.deepEqual(selected, ["compact", "karaoke"]);
    assert.equal(arrow().getAttribute("aria-expanded"), "false");
    assert.equal(document.querySelector('[role="menu"]'), null);
    assert.equal(primary().getAttribute("aria-pressed"), "false");
    await React.act(async () => arrow().click());
    await React.act(async () =>
      document
        .querySelector('[role="menuitem"]')!
        .dispatchEvent(
          new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
        ),
    );
    assert.equal(arrow().getAttribute("aria-expanded"), "false");
    assert.deepEqual(selected, ["compact", "karaoke"]);
  } finally {
    await React.act(async () => root.unmount());
    Object.assign(globalThis, prior);
    win.close();
  }
});

test("manual scrolling holds position across timed lyrics and resumes only when requested", async () => {
  const f = fixture();
  try {
    await f.render(true);
    await f.resolve(
      0,
      Array.from({ length: 12 }, (_, i) => ({ at: 10 + i * 10, text: "Fixture " + i })),
    );
    const view = f.panel()!.querySelector<HTMLElement>(".music-karaoke-scroll")!;
    Object.defineProperties(view, {
      clientHeight: { value: 180 },
      scrollHeight: { value: 1000 },
    });
    for (const [i, line] of [...view.querySelectorAll("li")].entries()) {
      Object.defineProperties(line, { offsetTop: { value: i * 70 }, offsetHeight: { value: 70 } });
    }
    f.setTime(24);
    await f.render(true);
    await React.act(async () => {
      view.dispatchEvent(new window.WheelEvent("wheel", { deltaY: 240, bubbles: true }));
      view.scrollTop = 450;
      view.dispatchEvent(new window.Event("scroll"));
    });
    const calls = f.scrollCalls.length;
    f.setTime(35);
    await f.render(true);
    assert.equal(view.scrollTop, 450, "the next lyric must not steal manual scroll position");
    assert.equal(f.scrollCalls.length, calls);
    assert.equal(f.panel()?.querySelector('[aria-current="true"]')?.textContent, "Fixture 2");
    await React.act(async () => f.button("Follow lyrics").click());
    assert.ok(view.scrollTop < 450);
    assert.ok(!f.button("Follow lyrics"));
    // A second manual scroll remains suspended across presentation changes.
    await React.act(async () => {
      view.dispatchEvent(new window.WheelEvent("wheel", { deltaY: -240, bubbles: true }));
      view.scrollTop = 65;
    });
    f.setTime(55);
    await f.render(false);
    assert.equal(view.scrollTop, 65);
    assert.ok(f.button("Follow lyrics")?.closest(".music-karaoke-follow-footer"));
    await f.render(true);
    assert.ok(f.button("Follow lyrics")?.closest(".music-karaoke-actions"));
    assert.equal(f.panel()?.querySelector(".music-karaoke-follow-footer"), null);
    await f.render(false);
    assert.ok(f.button("Follow lyrics")?.closest(".music-karaoke-follow-footer"));
    f.setTrack("new");
    await f.render(false);
    await f.resolve(1, [
      { at: 10, text: "New track" },
      { at: 20, text: "Another line" },
    ]);
    assert.equal(f.button("Follow lyrics"), undefined);
  } finally {
    await f.dispose();
  }
});

test("Now Playing lyrics tab keeps manual scroll through line transitions and resumes on demand", async () => {
  const dom = new JSDOM("<div id='root'></div>", { pretendToBeVisual: true });
  const win = dom.window;
  const prior = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: (globalThis as any).IS_REACT_ACT_ENVIRONMENT,
  };
  Object.assign(globalThis, {
    window: win,
    document: win.document,
    HTMLElement: win.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  win.matchMedia = (() => ({ matches: true })) as typeof win.matchMedia;
  win.HTMLElement.prototype.scrollTo = function (options: ScrollToOptions) {
    this.scrollTop = options.top ?? this.scrollTop;
  };
  const original = readFileSync("src/components/music/music-now-playing.tsx", "utf8");
  const start = original.indexOf("function NowPlayingLyricList(");
  const end = original.indexOf("export const MusicNowPlaying", start);
  assert.ok(start >= 0 && end > start);
  const code = ts.transpileModule(
    original.slice(start, end) + "\nexports.NowPlayingLyricList = NowPlayingLyricList;",
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  let time = 10;
  // Use the actual hook, lyric clock and renderer; inject the clock only.
  const deps: Record<string, unknown> = {
    useRef: React.useRef,
    useEffect: React.useEffect,
    useT: () => (key: string) => key,
    useMusicClock: () => time,
    lyricIndexAt,
    shiftedLyricTime,
    karaokeScrollTop: scroll.karaokeScrollTop,
    useLyricAutoFollow: load(compile("src/lib/music/use-lyric-auto-follow.ts"), { react: React })
      .useLyricAutoFollow,
    MusicGlyph: () => null,
  };
  const exports: Record<string, any> = {};
  new Function("require", "exports", ...Object.keys(deps), code)(
    (name: string) => {
      assert.equal(name, "react/jsx-runtime");
      return jsx;
    },
    exports,
    ...Object.values(deps),
  );
  const root = createRoot(document.getElementById("root")!);
  const lines = Array.from({ length: 20 }, (_, i) => ({ at: i * 10, text: "Line " + i }));
  const props = {
    lines,
    lyricOffset: 0,
    translation: null,
    target: "en",
    syncPoints: [],
    liveSync: false,
    syncPick: null,
    onPick() {},
    onSeek() {},
    onAlign() {},
  };
  const render = () =>
    React.act(async () => root.render(React.createElement(exports.NowPlayingLyricList, props)));
  try {
    await render();
    const view = document.querySelector<HTMLOListElement>(".music-now-lyrics")!;
    Object.defineProperties(view, { clientHeight: { value: 200 }, scrollHeight: { value: 1200 } });
    for (const [i, line] of [...view.children].entries()) {
      Object.defineProperties(line, { offsetTop: { value: i * 50 }, clientHeight: { value: 50 } });
    }
    time = 30;
    await render();
    await React.act(async () => {
      view.dispatchEvent(new win.WheelEvent("wheel", { deltaY: -50, bubbles: true }));
      view.scrollTop = 600;
    });
    time = 40;
    await render();
    assert.equal(view.scrollTop, 600);
    assert.equal(view.querySelector('[data-active="1"]')?.textContent, "Line 4");
    await React.act(async () =>
      document.querySelector<HTMLButtonElement>('[aria-label="Follow lyrics"]')!.click(),
    );
    assert.equal(view.scrollTop, 125);
    time = 50;
    await render();
    assert.equal(view.scrollTop, 175);
    // Keyboard scrolling pauses as well.
    await React.act(async () => {
      view.dispatchEvent(new win.KeyboardEvent("keydown", { key: "PageDown", bubbles: true }));
      view.scrollTop = 700;
    });
    time = 60;
    await render();
    assert.equal(view.scrollTop, 700);
  } finally {
    await React.act(async () => root.unmount());
    Object.assign(globalThis, prior);
    win.close();
  }
});

test("queue and lyrics open independently without discarding the lyrics mode", () => {
  const dock = readFileSync("src/components/music/music-dock.tsx", "utf8");
  const openQueue = dock.slice(
    dock.indexOf("const openQueue = useCallback"),
    dock.indexOf("if (!visible || !current || !display)"),
  );
  const toggleLyrics = dock.slice(
    dock.indexOf("const toggleLyrics = useCallback"),
    dock.indexOf("const toggleLyricSize"),
  );
  assert.match(openQueue, /setQueueOpen\(\(open\) => !open\)/);
  assert.doesNotMatch(openQueue, /setLyricsMode/);
  assert.doesNotMatch(toggleLyrics, /setQueueOpen/);
  assert.match(dock, /if \(queueOpen\) setQueueOpen\(false\);\s*else closeLyrics\(\)/);
  assert.match(dock, /<MusicKaraoke[\s\S]*?queueOpen=\{queueOpen\}/);
  assert.match(dock, /<MusicQueue[\s\S]*?lyricsMode=\{lyricsMode\}/);
});

test("returning manually to the active karaoke anchor resumes follow only after scrolling settles", async () => {
  const f = fixture();
  try {
    await f.render(false);
    await f.resolve(
      0,
      Array.from({ length: 12 }, (_, i) => ({ at: 10 + i * 10, text: "Fixture " + i })),
    );
    const view = f.panel()!.querySelector<HTMLElement>(".music-karaoke-scroll")!;
    Object.defineProperties(view, { clientHeight: { value: 180 }, scrollHeight: { value: 1000 } });
    for (const [i, line] of [...view.querySelectorAll("li")].entries()) {
      Object.defineProperties(line, { offsetTop: { value: i * 70 }, offsetHeight: { value: 70 } });
    }
    f.setTime(35);
    await f.render(false);
    const anchor = view.scrollTop;
    const scrollTo = async (top: number, deltaY: number) => {
      await React.act(async () => {
        view.dispatchEvent(new window.WheelEvent("wheel", { deltaY, bubbles: true }));
        view.scrollTop = top;
        view.dispatchEvent(new window.Event("scroll", { bubbles: true }));
      });
    };
    const settle = () =>
      React.act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 230));
      });
    await scrollTo(450, 240);
    await settle();
    assert.ok(f.button("Follow lyrics"));
    assert.equal(view.scrollTop, 450);
    await scrollTo(anchor, -240);
    assert.ok(f.button("Follow lyrics"), "do not resume in the middle of scrolling");
    await settle();
    assert.equal(f.button("Follow lyrics"), undefined);
    assert.equal(view.scrollTop, anchor);
    f.setTime(55);
    await f.render(false);
    assert.ok(view.scrollTop > anchor, "follow advances with the next lyric");
  } finally {
    await f.dispose();
  }
});

test("lyrics use a microphone immediately before the listening queue", () => {
  const split = readFileSync("src/components/music/music-dock-lyrics-button.tsx", "utf8");
  assert.match(split, /<MusicGlyph name="microphone"/);
  const dock = readFileSync("src/components/music/music-dock.tsx", "utf8");
  assert.match(
    dock,
    /<MusicDockLyricsButton[\s\S]*?\)\}\s*<button\s+type="button"\s+onClick=\{openQueue\}/,
  );
});
