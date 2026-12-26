import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";
import * as React from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import ts from "typescript";
import type { AutoScrollTarget } from "../src/views/detail/use-episode-auto-scroll.ts";

const ROW = 100;
const HEIGHT = 400;
const EPISODES = [1, 2].flatMap((season) =>
  Array.from({ length: 10 }, (_, i) => ({ season, episode: i + 1 })),
);

function autoScroll(): (options: object) => unknown {
  const { outputText } = ts.transpileModule(
    readFileSync("src/views/detail/use-episode-auto-scroll.ts", "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  );
  const settings = { episodeAutoScroll: true, episodeLayout: "list" };
  const imports: Record<string, unknown> = {
    react: React,
    "@/lib/settings": { useSettings: () => ({ settings }) },
  };
  const exports: Record<string, (options: object) => unknown> = {};
  new Function("require", "exports", outputText)((name: string) => {
    assert.ok(name in imports, `Unexpected import: ${name}`);
    return imports[name];
  }, exports);
  return exports.useEpisodeAutoScroll;
}

/** A list of two seasons in one, in rows of the same height, and the episode in its middle. */
async function withList(
  run: (go: (target: AutoScrollTarget) => Promise<string>) => Promise<void>,
): Promise<void> {
  const dom = new JSDOM("<div id='root'></div>", { pretendToBeVisual: true });
  const quiet = class {
    observe() {}
    disconnect() {}
  };
  const frames: FrameRequestCallback[] = [];
  const names = {
    window: dom.window,
    document: dom.window.document,
    ResizeObserver: quiet,
    MutationObserver: quiet,
    requestAnimationFrame: (frame: FrameRequestCallback) => frames.push(frame),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const before = Object.keys(names).map(
    (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  );
  Object.assign(globalThis, names);
  dom.window.HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    const list = this.closest("main")!;
    const at = [...list.children].indexOf(this);
    const top = at < 0 ? 0 : at * ROW - list.scrollTop;
    return { top, height: at < 0 ? HEIGHT : ROW } as DOMRect;
  };
  const useEpisodeAutoScroll = autoScroll();
  function List({ target }: { target: AutoScrollTarget }) {
    const scrollRef = React.useRef<HTMLElement>(null);
    useEpisodeAutoScroll({ scrollRef, scopeKey: "tt1", seasonKey: "order", target, ready: true });
    return (
      <main ref={scrollRef}>
        {EPISODES.map(({ season, episode }) => (
          <i
            key={`${season}:${episode}`}
            data-ep={episode}
            data-heatmap-season={season}
            data-heatmap-episode={episode}
          />
        ))}
      </main>
    );
  }
  const { createRoot } = await import("react-dom/client");
  const root: Root = createRoot(dom.window.document.getElementById("root")!);
  try {
    await run(async (target) => {
      await act(async () => root.render(<List target={target} />));
      for (const frame of frames.splice(0)) frame(0);
      const middle = dom.window.document.querySelector("main")!.scrollTop + HEIGHT / 2;
      const { season, episode } = EPISODES[Math.floor(middle / ROW)];
      return `${season}:${episode}`;
    });
  } finally {
    await act(async () => root.unmount());
    for (const [name, old] of before)
      if (old) Object.defineProperty(globalThis, name, old);
      else Reflect.deleteProperty(globalThis, name);
    dom.window.close();
  }
}

test("in a list of several seasons the page goes to the next episode of its season", () =>
  withList(async (go) => {
    assert.equal(await go({ season: 2, episode: 5, first: false }), "2:5");
  }));

test("the page follows when the same number of another season is next", () =>
  withList(async (go) => {
    assert.equal(await go({ season: 1, episode: 5, first: false }), "1:5");
    assert.equal(await go({ season: 2, episode: 5, first: false }), "2:5");
  }));

test("in a list of one season the number is enough", () =>
  withList(async (go) => {
    assert.equal(await go({ episode: 5, first: false }), "1:5");
  }));
