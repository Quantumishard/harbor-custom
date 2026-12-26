// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import "./_localstorage-stub.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { afterEach } from "node:test";
import { JSDOM } from "jsdom";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import * as reactDom from "react-dom";
import * as icons from "lucide-react";
import ts from "typescript";

const { window } = new JSDOM("<!doctype html><html><body><div id=app></div></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
class Observer {
  observe() {}
  unobserve() {}
  disconnect() {}
}
Object.assign(globalThis, {
  window,
  document: window.document,
  Element: window.Element,
  HTMLElement: window.HTMLElement,
  getComputedStyle: window.getComputedStyle.bind(window),
  requestAnimationFrame: window.requestAnimationFrame.bind(window),
  cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
  ResizeObserver: Observer,
  IntersectionObserver: Observer,
  IS_REACT_ACT_ENVIRONMENT: true,
});
window.HTMLElement.prototype.scrollTo = () => {};
window.HTMLElement.prototype.scrollIntoView = () => {};
window.HTMLElement.prototype.scrollBy = () => {};

const { createRoot } = await import("react-dom/client");
const i18n = await import("../src/lib/i18n/index.ts");
const { ensureUiLocale } = await import("../src/lib/i18n/load-locale.ts");
await ensureUiLocale("ar");
const { setUiLanguage, t } = i18n;

const bookTurns: string[] = [];
const book = {
  prev: () => bookTurns.push("prev"),
  next: () => bookTurns.push("next"),
  goToPage() {},
};
function Book({ onReady }: { onReady: (api: typeof book) => void }) {
  React.useEffect(() => {
    onReady(book);
  }, []);
  return null;
}
const nothing = () => undefined;

/** A module whose other exports do nothing. */
const standIn = (parts: Record<string, unknown> = {}) =>
  new Proxy(parts, { get: (all, name: string) => all[name] ?? nothing });

/** Everything about turning and placing is real; what loads, stores or upscales pages is not. */
const known: Record<string, unknown> = {
  react: React,
  "react/jsx-runtime": jsx,
  "react-dom": reactDom,
  "lucide-react": icons,
  "@/lib/i18n": i18n,
  "@/lib/manga/reading-position": await import("../src/lib/manga/reading-position.ts"),
  "@/lib/manga/adaptive-preload": await import("../src/lib/manga/adaptive-preload.ts"),
  "@/lib/manga/spread-layout": await import("../src/lib/manga/spread-layout.ts"),
  "@/lib/manga/chapter-identity": await import("../src/lib/manga/chapter-identity.ts"),
  "@/lib/profiles": { useProfiles: () => ({ activeId: "p" }) },
  "@/lib/settings": { useSettings: () => ({ settings: { hotkeys: {} }, update: nothing }) },
  "@/lib/manga/use-night-reading": { useNightReading: () => ({ style: {}, active: false }) },
  "@/lib/manga/use-auto-scroll": {
    useAutoScrollState: () => ({ state: { running: false }, update: nothing }),
    useAutoScrollMotion: nothing,
    useAutoPageTurn: nothing,
  },
  "@/lib/manga/upscale": standIn({ mangaUpscaleStatus: () => ({}) }),
  "@/lib/manga/upscale/best": standIn({ bestModelStatus: () => ({ heights: [] }) }),
  "./manga-reader/reader-background": { useMangaReaderBackground: () => ({}) },
  "./manga-reader/use-remote-manga-upscale": { useRemoteMangaUpscale: () => ({}) },
  "./manga-reader/hooks/use-reader-progress": { useReaderProgress: () => nothing },
  "./manga-reader/hooks/use-reader-chrome": {
    useReaderChrome: () => ({ chromeOpen: true, showChrome: nothing }),
  },
  "./manga-reader/smart-book-flip": { SmartBookFlip: Book },
  "./manga-reader/book-view": { BookFlip: Book },
};
for (const name of [
  "reader-nav.tsx",
  "reader-footer.tsx",
  "reader-progress-meter.tsx",
  "reader-states.tsx",
  "reader-keyboard.ts",
  "reader-prefs.ts",
  "reader-utils.ts",
  "hooks/use-reader-paging.ts",
  "hooks/use-spread-aspects.ts",
  "hooks/use-book-turn-queue.ts",
])
  known[`./manga-reader/${name.replace(/\.tsx?$/, "")}`] = await import(
    `../src/views/manga/manga-reader/${name}`
  );
/** Runs a screen file with the modules above; every other import does nothing. */
function screen(path: string, stubs: Record<string, unknown> = {}) {
  const { outputText } = ts.transpileModule(
    readFileSync(new URL(`../src/views/${path}`, import.meta.url), "utf8"),
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
      },
    },
  );
  const exports = {} as Record<string, React.ComponentType<Record<string, unknown>>>;
  const all: Record<string, unknown> = { ...known, ...stubs };
  new Function("require", "exports", outputText)((name: string) => all[name] ?? standIn(), exports);
  return exports;
}
const { MangaReader } = screen("manga/manga-reader.tsx");

const WAYS = { prev: "Previous page", next: "Next page" } as const;
const CHAPTERS = { prevChapter: "Previous chapter", nextChapter: "Next chapter" } as const;
const pages = Array.from({ length: 8 }, (_, i) => ({ url: `data:image/png;base64,${i}` }));
const chapters = ["1", "2", "3"].map((n) => ({ id: n, chapter: n, pages: 8, language: "en" }));
let root: ReturnType<typeof createRoot> | undefined;
let chapterTurns: number[] = [];

type Case = { language: "en" | "ar"; rtl: boolean; mode: string; navPos?: string };

async function draw(language: Case["language"], element: React.ReactNode) {
  await close();
  setUiLanguage(language);
  document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
  root = createRoot(document.querySelector("#app")!);
  await React.act(async () => root!.render(element));
}
async function open({ language, ...prefs }: Case, startPage = 3) {
  localStorage.setItem(
    "prefs",
    JSON.stringify({ navPos: "sides", autoNextChapter: false, ...prefs }),
  );
  bookTurns.length = 0;
  chapterTurns = [];
  await draw(
    language,
    <MangaReader
      chapters={chapters}
      index={1}
      manga={{ id: "m", title: "M" }}
      startPage={startPage}
      pagesOverride={pages}
      prefsKey="prefs"
      disableMangaPersistence
      onExit={nothing}
      onChangeIndex={(i: number) => chapterTurns.push(i)}
    />,
  );
}
async function close() {
  await React.act(async () => root?.unmount());
  root = undefined;
}
afterEach(async () => {
  await close();
  setUiLanguage("en");
  document.documentElement.dir = "ltr";
});

const footer = () => document.querySelector("footer")!;
const button = (name: string, inFooter: boolean) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => b.getAttribute("aria-label") === t(name) && Boolean(b.closest("footer")) === inFooter,
  )!;
const directionOf = (el: Element) => el.closest("[dir]")!.getAttribute("dir");

/** JSDOM has no layout, so where a button lands is worked out from its place and the direction
 *  of the row it stands in. */
function isLeftOf(a: Element, b: Element): boolean {
  let row = a.parentElement!;
  while (!row.contains(b)) row = row.parentElement!;
  const branch = (el: Element) => [...row.children].find((child) => child.contains(el))!;
  const fixedTo = (el: Element) => {
    const side = /(?:^| )(left|right|start|end)-\d/.exec(el.className)?.[1];
    if (side === "left" || side === "right") return side;
    return side && (side === "start") === (directionOf(el) === "ltr") ? "left" : side && "right";
  };
  const side = fixedTo(branch(a));
  if (side) return side === "left" && fixedTo(branch(b)) === "right";
  const first = Boolean(branch(a).compareDocumentPosition(branch(b)) & 4);
  const backwards = (directionOf(row) === "rtl") !== row.classList.contains("flex-row-reverse");
  return first !== backwards;
}
const fromLeft = (names: Record<string, string>, inFooter: boolean) =>
  Object.keys(names).sort((a, b) =>
    isLeftOf(button(names[a], inFooter), button(names[b], inFooter)) ? -1 : 1,
  );

function points(el: Element): string {
  const svg = el.querySelector("svg")!;
  const icon = /lucide-(?:chevrons?|skip)-(\w+)/.exec(svg.getAttribute("class")!)?.[1];
  if (icon) return { back: "left", forward: "right" }[icon] ?? icon;
  const path = svg.firstElementChild!.getAttribute("transform") ?? "";
  const turned = /rotate\((-?\d+)/.exec(`${svg.getAttribute("style") ?? ""} ${path}`)?.[1] ?? "0";
  const way = { "0": "right", "180": "left", "90": "down", "-90": "up" }[turned]!;
  const mirrored = svg.classList.contains("dir-icon") && svg.closest('[dir="rtl"]') != null;
  return mirrored ? (way === "left" ? "right" : "left") : way;
}

const page = () => Number(footer().querySelector<HTMLInputElement>("input")!.value);
/** "next" or "prev", from what the reader really did. */
async function turnBy(act: () => void, mode: string) {
  const before = mode === "book" ? 0 : page();
  bookTurns.length = 0;
  await React.act(async () => act());
  if (mode === "book") return bookTurns.join();
  return page() > before ? "next" : page() < before ? "prev" : "";
}
const press = (key: string) => () =>
  document.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true }));

const READING = (["en", "ar"] as const).flatMap((language) =>
  [false, true].map((rtl) => ({ language, rtl })),
);
const said = (c: Case) => `${c.language}, ${c.rtl ? "right to left" : "left to right"}, ${c.mode}`;

for (const mode of ["paged", "double", "book"])
  for (const reading of READING)
    for (const navPos of ["sides", "bottom"]) {
      const place = { ...reading, mode, navPos };
      test(`the left button turns like the left arrow key: ${said(place)}, ${navPos}`, async () => {
        await open(place);
        const order = fromLeft(WAYS, false) as Array<keyof typeof WAYS>;
        assert.deepEqual(order, reading.rtl ? ["next", "prev"] : ["prev", "next"]);
        const [left, right] = order.map((way) => button(WAYS[way], false));
        assert.deepEqual([points(left), points(right)], ["left", "right"]);
        for (const [key, way] of [
          ["ArrowLeft", order[0]],
          ["ArrowRight", order[1]],
        ] as const) {
          await open(place);
          assert.equal(await turnBy(press(key), mode), way);
          await open(place);
          assert.equal(await turnBy(() => button(WAYS[way], false).click(), mode), way);
        }
      });
    }

test("the buttons in a corner stand above each other and stay up and down", async () => {
  for (const navPos of ["stack-br", "stack-bl"])
    for (const reading of READING) {
      await open({ ...reading, mode: "paged", navPos });
      const [prev, next] = [button(WAYS.prev, false), button(WAYS.next, false)];
      assert.deepEqual([points(prev), points(next)], ["up", "down"]);
      assert.equal(await turnBy(() => next.click(), "paged"), "next");
    }
});

for (const mode of ["paged", "double", "long-h"])
  for (const reading of READING)
    test(`the bar below turns with the pages: ${said({ ...reading, mode })}`, async () => {
      await open({ ...reading, mode });
      const names = { ...WAYS, ...CHAPTERS };
      const order = fromLeft(names, true) as Array<keyof typeof names>;
      const ltr = ["prevChapter", "prev", "next", "nextChapter"];
      assert.deepEqual(order, reading.rtl ? ltr.reverse() : ltr);
      assert.deepEqual(
        order.map((way) => points(button(names[way], true))),
        ["left", "left", "right", "right"],
      );
      const bar = footer().querySelector("input")!;
      assert.equal(directionOf(bar), reading.rtl ? "rtl" : "ltr");
      assert.equal(
        /to (left|right)/.exec(bar.getAttribute("style")!)?.[1],
        reading.rtl ? "left" : "right",
      );
      await React.act(async () => button(CHAPTERS.nextChapter, true).click());
      assert.deepEqual(chapterTurns, [2]);
    });

test("in the long strip the buttons keep following the language of the app", async () => {
  for (const reading of READING) {
    await open({ ...reading, mode: "long", navPos: "bottom" });
    const order = reading.language === "ar" ? ["next", "prev"] : ["prev", "next"];
    assert.deepEqual(fromLeft(WAYS, false), order);
    assert.deepEqual(fromLeft(WAYS, true), order);
    const nextLeft = order[0] === "next";
    assert.equal(await turnBy(press(nextLeft ? "ArrowLeft" : "ArrowRight"), "long"), "next");
    assert.equal(await turnBy(press(nextLeft ? "ArrowRight" : "ArrowLeft"), "long"), "prev");
  }
});

test("the thin line that replaces the bar fills from the same side", async () => {
  for (const reading of READING) {
    await open({ ...reading, mode: "paged" });
    const line = document.querySelector('[role="progressbar"]')!;
    assert.equal(directionOf(line), reading.rtl ? "rtl" : "ltr");
  }
});

test("the next chapter's arrow at the end of a chapter points where the pages go", async () => {
  for (const reading of READING) {
    await open({ ...reading, mode: "paged" }, 7);
    await React.act(async () => button(WAYS.next, false).click());
    const next = [...document.querySelectorAll("button")].find(
      (b) => b.textContent === t(CHAPTERS.nextChapter),
    )!;
    assert.equal(points(next), reading.rtl ? "left" : "right");
  }
});

const phoneRemote = (rtl: boolean, mode: string, sent: unknown[]) => ({
  connected: true,
  sendCommand: (command: { action: string; index: number }) =>
    command.action === "mangaJumpChapter" && sent.push(command.index),
  snapshot: {
    target: {},
    manga: {
      chapters: [],
      open: true,
      mangaId: "m",
      chapterId: "2",
      chapterIndex: 1,
      pageIndex: 3,
      pageCount: 8,
      pageUrls: pages.map((p) => p.url),
      hasPrev: true,
      hasNext: true,
      mode,
      rtl,
    },
  },
});
const readerDock = await import("../src/views/mobile/manga-read/reader-dock.tsx");
const localReaderTypes = await import("../src/views/mobile/manga-read/local-reader-types.ts");
const localPager = await import("../src/views/mobile/manga-read/hooks/use-local-pager.ts");
const PHONE = {
  "the remote": { file: "mobile/manga-remote/manga-remote.tsx", name: "MangaRemote" },
  "the phone's own reader": {
    file: "mobile/manga-read/manga-local-reader.tsx",
    name: "MangaLocalReader",
  },
};
for (const [where, { file, name }] of Object.entries(PHONE))
  test(`${where} places its chapter buttons like the reader`, async () => {
    for (const reading of READING)
      for (const [layout, mode] of [
        ["tap", "paged"],
        ["swipe", "book"],
        ["strip-h", "long-h"],
        ["strip", "long"],
      ]) {
        const sent: number[] = [];
        const remote = phoneRemote(reading.rtl, mode, sent);
        const Screen = screen(file, {
          "../mobile-remote": { useMobileRemote: () => remote },
          "./use-remote-layout": {
            useRemoteLayout: () => [layout, nothing],
            useStripPreview: () => [true, nothing],
          },
          "./use-optimistic-page": { useOptimisticPage: () => ({ page: 3 }) },
          "../manga-read/hooks/use-reader-fullscreen": { useReaderFullscreen: () => ({}) },
          "./hooks/use-reader-fullscreen": { useReaderFullscreen: () => ({}) },
          "./reader-dock": readerDock,
          "./local-reader-types": localReaderTypes,
          "./hooks/use-local-pager": localPager,
        })[name];
        await draw(reading.language, <Screen />);
        const nextLeft = layout === "strip" ? reading.language === "ar" : reading.rtl;
        const order = fromLeft(CHAPTERS, false) as Array<keyof typeof CHAPTERS>;
        assert.deepEqual(
          order,
          nextLeft ? ["nextChapter", "prevChapter"] : ["prevChapter", "nextChapter"],
          layout,
        );
        const buttons = order.map((way) => button(CHAPTERS[way], false));
        assert.deepEqual(buttons.map(points), ["left", "right"]);
        await React.act(async () => buttons[0].click());
        assert.deepEqual(sent, [nextLeft ? 2 : 0]);
      }
  });
