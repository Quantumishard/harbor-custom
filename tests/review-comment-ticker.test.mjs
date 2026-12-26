import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";
function load(file, deps) {
  const api = {};
  const source = ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  new Function("require", "exports", source)((name) => {
    assert.ok(name in deps, name);
    return deps[name];
  }, api);
  return api;
}
test("comment previews automatically advance across pages, loop without controls and open the canonical discussion", async () => {
  const dom = new JSDOM('<div id="root"></div>', { pretendToBeVisual: true });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    getComputedStyle: dom.window.getComputedStyle,
    IntersectionObserver: undefined,
    ResizeObserver: undefined,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  Object.defineProperty(dom.window.HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get: () => 500,
  });
  let reduced = false,
    opened = 0,
    version = 0,
    single = false;
  window.matchMedia = () => ({ matches: reduced });
  const calls = [];
  const { ReviewCommentTicker } = load("../src/components/ratings/review-comment-ticker.tsx", {
    react: React,
    "react/jsx-runtime": jsx,
    "lucide-react": { ChevronRight: () => null, Pause: () => null, Play: () => null },
    "@/views/profile/profile-bits": {
      Avatar: ({ src, alias }) =>
        src
          ? React.createElement("img", { src, alt: "", "data-avatar": true })
          : React.createElement("span", { "data-avatar-fallback": true }, alias[0]),
    },
    "@/lib/i18n": { useT: () => (x) => x },
    "@/lib/theme-auth": { captureSessionScope: () => () => true },
    "@/lib/social/review-engagement": {
      useReviewEngagement: () => ({ value: { threadVersion: version } }),
    },
    "@/lib/social/review-comment-preview": {
      loadCommentPreviewPage: async (id, v, cursor) => {
        calls.push([id, v, cursor]);
        return {
          comments: (single ? ["Only"] : cursor ? ["Third"] : ["First", "Second"]).map((body) => ({
            id: body,
            body,
            author: {
              displayName: "Friend",
              avatarUrl: body === "Third" ? undefined : `https://avatars.test/${body}.webp`,
            },
          })),
          nextCursor: single || cursor ? undefined : "next",
          total: single ? 1 : 3,
        };
      },
    },
    "@/lib/ratings/quote": { parseQuotedBody: (body) => ({ text: body }) },
    "@/views/profile/text-safety": { segmentProfanity: (text) => [{ text }] },
    "./review-comment-ticker.css": {},
  });
  const root = createRoot(document.getElementById("root"));
  const render = async () =>
    React.act(async () =>
      root.render(
        React.createElement(ReviewCommentTicker, {
          reviewId: "canonical-42",
          onOpen: () => opened++,
        }),
      ),
    );
  const current = () => document.querySelector(".review-comment-ticker-line").textContent;
  const click = async (label) =>
    React.act(async () => document.querySelector(`[aria-label="${label}"]`).click());
  const end = async () =>
    React.act(async () =>
      document
        .querySelector(".review-comment-ticker-line")
        .dispatchEvent(new dom.window.Event("animationend", { bubbles: true })),
    );
  try {
    await render();
    assert.match(current(), /First/);
    assert.equal(
      document.querySelector("[data-avatar]").getAttribute("src"),
      "https://avatars.test/First.webp",
    );
    assert.equal(calls.length, 1);
    await end();
    assert.match(current(), /Second/);
    assert.equal(
      document.querySelector("[data-avatar]").getAttribute("src"),
      "https://avatars.test/Second.webp",
    );
    assert.equal(calls.length, 1);
    assert.equal(document.querySelectorAll(".review-comment-ticker button").length, 1);
    await end();
    assert.match(current(), /Third/);
    assert.equal(document.querySelector("[data-avatar]"), null);
    assert.equal(document.querySelector("[data-avatar-fallback]").textContent, "F");
    assert.equal(calls[1][2], "next");
    await end();
    assert.match(current(), /First/);
    reduced = true;
    await end();
    assert.match(current(), /Second/);
    await click("Comments");
    assert.equal(opened, 1);
    version++;
    await render();
    assert.match(current(), /First/);
    assert.equal(calls.at(-1)[1], 1);
    single = true;
    version++;
    await render();
    const only = document.querySelector(".review-comment-ticker-line");
    assert.match(current(), /Only/);
    assert.equal(only.dataset.static, "true");
    await end();
    await end();
    assert.equal(document.querySelector(".review-comment-ticker-line"), only);
    single = false;
    version++;
    await render();
    assert.equal(document.querySelector(".review-comment-ticker-line").dataset.static, "false");
    await end();
    assert.match(current(), /Second/);
  } finally {
    await React.act(async () => root.unmount());
    dom.window.close();
  }
});
test("preview page cache is viewer/version scoped and rejects late account responses", async () => {
  let viewer = "a",
    generation = 0,
    resolve,
    reads = 0;
  const { loadCommentPreviewPage } = load("../src/lib/social/review-comment-preview.ts", {
    "@/lib/theme-auth": {
      currentAuthor: () => ({ id: viewer }),
      captureSessionScope: () => {
        const n = generation;
        return () => generation === n;
      },
    },
    "./review-comment-api": {
      loadReviewCommentPage: async () => {
        reads++;
        return new Promise((r) => {
          resolve = r;
        });
      },
    },
  });
  const task = loadCommentPreviewPage("r", 0);
  assert.equal(loadCommentPreviewPage("r", 0), task);
  generation++;
  viewer = "b";
  resolve({ comments: [], total: 0 });
  await assert.rejects(task, /Account changed/);
  const next = loadCommentPreviewPage("r", 0);
  resolve({ comments: [], total: 0 });
  await next;
  assert.equal(reads, 2);
  const fresh = loadCommentPreviewPage("r", 1);
  resolve({ comments: [], total: 0 });
  await fresh;
  assert.equal(reads, 3);
});
