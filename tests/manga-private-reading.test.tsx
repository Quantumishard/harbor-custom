import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";
import ts from "typescript";
import type { useReaderProgress as ProgressHook } from "../src/views/manga/manga-reader/hooks/use-reader-progress";

test("private reading blocks already scheduled progress, book callbacks and completion, then resumes normally", async () => {
  const dom = new JSDOM("<div id='root'></div>");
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
  const writes: unknown[] = [];
  const presence: unknown[] = [];
  let completions = 0;
  let privateReading = false;
  const deps: Record<string, unknown> = {
    react: React,
    "@/lib/manga-progress": { recordMangaProgress: (...args: unknown[]) => writes.push(args) },
    "@/lib/manga-reading-state": { setMangaReading: (state: unknown) => presence.push(state) },
    "@/lib/manga/sources": { activeMangaSourceId: () => "fixture" },
  };
  const source = readFileSync(
    new URL("../src/views/manga/manga-reader/hooks/use-reader-progress.ts", import.meta.url),
    "utf8",
  );
  const output = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", output)(
    (id: string) => {
      assert.ok(id in deps, id);
      return deps[id];
    },
    mod,
    mod.exports,
  );
  const useReaderProgress = (mod.exports as { useReaderProgress: typeof ProgressHook })
    .useReaderProgress;
  const root = createRoot(dom.window.document.getElementById("root")!);
  const settled = { current: true };
  const scrollRef = { current: null };
  let report: (page: number) => void = () => {};
  function Fixture({ page, book = false }: { page: number; book?: boolean }) {
    report = useReaderProgress({
      pid: "fixture",
      manga: { id: "manga", title: "Fixture" },
      chapter: { id: "chapter", chapter: "1", language: "en", pages: 8 },
      label: "Chapter 1",
      total: 8,
      currentPage: page,
      index: 0,
      loading: false,
      failed: false,
      paged: true,
      book,
      settled,
      scrollRef,
      disabled: privateReading,
      isDisabled: () => privateReading,
      onCompleted: () => completions++,
    });
    return null;
  }
  const render = (page: number, book = false) =>
    React.act(async () => root.render(<Fixture page={page} book={book} />));
  const wait = () => new Promise((resolve) => setTimeout(resolve, 750));
  try {
    await render(2);
    assert.ok(presence.length > 0);
    privateReading = true;
    // The setting is changed before React renders: pending timer and old callback must not write.
    const count = presence.length;
    report(7);
    await wait();
    assert.equal(writes.length, 0);
    assert.equal(completions, 0);
    assert.equal(presence.length, count);
    await render(8);
    await render(6, true);
    report(7);
    assert.equal(completions, 0);
    assert.equal(writes.length, 0);
    assert.equal(presence.length, count);
    privateReading = false;
    await render(2);
    await wait();
    assert.equal(writes.length, 1);
    assert.ok(presence.length > count);
  } finally {
    await React.act(async () => root.unmount());
    Object.assign(globalThis, prior);
    dom.window.close();
  }
});
