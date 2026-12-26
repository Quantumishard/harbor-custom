import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { afterEach } from "node:test";
import { JSDOM } from "jsdom";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import ts from "typescript";
import type { Root } from "react-dom/client";
import { artAtWidth } from "../src/lib/image-rung.ts";

const dom = new JSDOM("<div id=app></div>", { url: "http://localhost/" });
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const { createRoot } = await import("react-dom/client");

let settings = { tmdbKey: "" };
let stills: string[] = [];
let opened: { images: string[]; startIndex: number } | undefined;
const nothing = () => {};
const modules: Record<string, unknown> = {
  react: React,
  "react/jsx-runtime": jsx,
  "lucide-react": { Star: nothing },
  "@/lib/feed/tags": { pickRandom: (urls: string[], count: number) => urls.slice(-count) },
  "@/lib/providers/tmdb": { tmdbMovieImages: async () => stills },
  "@/lib/settings": { useSettings: () => ({ settings }) },
  "@/lib/use-localized-overview": { useLocalizedOverview: nothing },
  "@/lib/live-imdb": { useLiveImdbRating: () => ({}) },
  "@/lib/i18n": { useT: () => (key: string) => key },
  "@/lib/image-rung": { artAtWidth },
  "@/components/context-menu/use-title-context": { useTitleContext: nothing },
  "../icons/imdb-icon": { ImdbIcon: nothing },
};
const { outputText } = ts.transpileModule(
  readFileSync(
    new URL("../src/components/featured-banner/side-panel.tsx", import.meta.url),
    "utf8",
  ),
  {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  },
);
const exports = {} as Record<string, React.ComponentType<Record<string, unknown>>>;
new Function("require", "exports", outputText)((name: string) => modules[name], exports);

const host = document.querySelector<HTMLElement>("#app")!;
let root: Root | undefined;
afterEach(async () => {
  await React.act(async () => root?.unmount());
  root = undefined;
  opened = undefined;
});

const tmdb = (size: string, name: string) => `https://image.tmdb.org/t/p/${size}/${name}.jpg`;
const names = () => [...host.querySelectorAll("img")].map((img) => /(\w+)\.jpg$/.exec(img.src)![1]);

async function show(own: string[], picture: { background?: string; poster?: string }) {
  settings = { tmdbKey: own.length > 0 ? "key" : "" };
  stills = own;
  root = createRoot(host);
  const meta = { id: "tt1", type: "movie", name: "Title", ...picture };
  await React.act(async () =>
    root!.render(
      <exports.SidePanel
        meta={meta}
        activeIndex={0}
        total={1}
        onOpenLightbox={(state: typeof opened) => {
          opened = state;
        }}
      />,
    ),
  );
}
const own = (...list: string[]) => list.map((name) => tmdb("w1280", name));

test("four different pictures fill the four fields", async () => {
  await show(own("a", "b", "c", "d"), { background: tmdb("original", "a") });
  assert.deepEqual(names(), ["a", "b", "c", "d"]);
});

test("the title's own picture completes three others", async () => {
  await show(own("a", "b", "c"), { background: tmdb("original", "d") });
  assert.deepEqual(names(), ["a", "b", "c", "d"]);
  await React.act(() => host.querySelectorAll("button")[3].click());
  assert.deepEqual(opened!.images, [...stills, tmdb("original", "d")]);
  assert.equal(opened!.startIndex, 3);
});

test("a title without pictures of its own shows its one picture once", async () => {
  await show([], { background: tmdb("original", "a") });
  assert.deepEqual(names(), ["a"]);
  await React.act(async () => host.querySelector("button")!.click());
  assert.deepEqual(opened!.images, [tmdb("original", "a")]);
});

test("fewer than four different pictures give one large picture", async () => {
  // The same picture in another size is still the same picture.
  await show(own("a", "b", "c"), { background: tmdb("original", "a") });
  assert.deepEqual(names(), ["a"]);
});

test("three pictures and no picture of the title's own leave no empty field", async () => {
  await show(own("a", "b", "c"), {});
  assert.deepEqual(names(), ["a"]);
  assert.equal(host.querySelectorAll("button").length, 1);
});

test("a title without any picture keeps an empty field", async () => {
  await show([], {});
  assert.deepEqual(names(), []);
  assert.equal(host.querySelectorAll('[class*="bg-elevated/45"]').length, 1);
  assert.equal(host.querySelectorAll("button").length, 0);
});
