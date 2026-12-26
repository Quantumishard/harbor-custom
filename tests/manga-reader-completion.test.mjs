import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";
import ts from "typescript";

test("completion respects horizontal scroll extent and actual book spread; same-page scroll saves the latest anchor", async () => {
  const dom = new JSDOM("<div id='root'></div><div id='scroll'></div>");
  const prior = {
    window: globalThis.window,
    document: globalThis.document,
    IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
  };
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    cancelAnimationFrame: clearTimeout,
  });
  const writes = [];
  let completions = 0;
  const source = readFileSync(
    new URL("../src/views/manga/manga-reader/hooks/use-reader-progress.ts", import.meta.url),
    "utf8",
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const mod = { exports: {} };
  const deps = {
    react: React,
    "@/lib/manga-progress": { recordMangaProgress: (_pid, e) => writes.push(e) },
    "@/lib/manga-reading-state": { setMangaReading() {} },
    "@/lib/manga/sources": { activeMangaSourceId: () => "fixture" },
  };
  new Function("require", "module", "exports", outputText)(
    (name) => {
      assert.ok(name in deps, name);
      return deps[name];
    },
    mod,
    mod.exports,
  );
  const root = createRoot(document.getElementById("root"));
  const el = document.getElementById("scroll");
  Object.defineProperties(el, {
    scrollWidth: { value: 2000 },
    clientWidth: { value: 500 },
    scrollHeight: { value: 500 },
    clientHeight: { value: 500 },
  });
  let report = () => {};
  const settled = { current: true },
    scrollRef = { current: el };
  const Fixture = ({
    page = 7,
    book = false,
    fraction = 0.3,
    chapter = "horizontal",
    ready = true,
    paged = book,
  }) => {
    report = mod.exports.useReaderProgress({
      pid: "fixture",
      manga: { id: "m", title: "Fixture" },
      chapter: { id: chapter, chapter: "1", language: "en", pages: 8 },
      label: "Chapter",
      total: 8,
      currentPage: page,
      index: 0,
      loading: false,
      failed: false,
      paged,
      book,
      horizontal: !paged,
      readingPosition: { page, fraction },
      settled,
      scrollRef,
      resumeReady: ready,
      onCompleted: () => completions++,
    });
    return null;
  };
  const render = (props) => React.act(async () => root.render(React.createElement(Fixture, props)));
  const wait = () => new Promise((r) => setTimeout(r, 750));
  try {
    el.scrollLeft = 300;
    await render({});
    await wait();
    assert.equal(completions, 0, "last page is not completion until its end is reached");
    assert.equal(writes.at(-1).fraction, 0.3);
    await render({ fraction: 0.7 });
    await wait();
    assert.equal(writes.at(-1).fraction, 0.7);
    el.scrollLeft = -1500;
    await React.act(async () => {
      el.dispatchEvent(new dom.window.Event("scroll"));
      await new Promise((r) => setTimeout(r, 30));
    });
    assert.equal(completions, 1, "RTL end reached");
    await render({ book: true, page: 6, chapter: "book" });
    report(6, 7);
    assert.equal(completions, 1, "penultimate single page must not complete");
    report(6, 8);
    assert.equal(completions, 2, "last spread contains the final page");
    report(6, 8);
    assert.equal(completions, 2, "repeated progress callback cannot double-complete");
    await render({ page: 7, chapter: "loading", ready: false });
    await wait();
    assert.equal(completions, 2, "unrestored chapter cannot complete");
  } finally {
    await React.act(async () => root.unmount());
    Object.assign(globalThis, prior);
    dom.window.close();
  }
});
