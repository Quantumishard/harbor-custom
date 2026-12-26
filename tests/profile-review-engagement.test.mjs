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
const rating = {
  id: "canonical-42",
  itemKey: "tt123",
  mediaType: "movie",
  score: 9,
  title: "A film",
  at: "2026-01-01",
};
const summary = {
  id: "canonical-42",
  contentId: "tt123",
  contentType: "movie",
  reactions: { count: 5, viewerReacted: false },
  comments: { count: 2 },
};
async function setup() {
  const dom = new JSDOM('<div id="root"></div>');
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    IntersectionObserver: undefined,
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  let author = { id: "account-a", handle: "a" },
    generation = 0,
    hold = false;
  const subs = new Set(),
    calls = [];
  const auth = {
    currentAuthor: () => author,
    subscribeAuthor: (fn) => {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    captureSessionScope: () => {
      const captured = generation;
      return () => captured === generation;
    },
  };
  const engagement = load("../src/lib/social/review-engagement.ts", {
    react: React,
    "@/lib/theme-auth": auth,
  });
  const actions = load("../src/components/ratings/use-review-actions.ts", {
    react: React,
    "@/lib/theme-auth": auth,
    "@/lib/social/quick-reviews": { findAuthorReviewId: async () => summary.id },
    "@/lib/social/review-engagement": engagement,
    "@/lib/social/review-reactions": {
      likeReview: async (id) => {
        calls.push(id);
        return { count: 6, reacted: true };
      },
      unlikeReview: async () => ({ count: 5, reacted: false }),
    },
  });
  const { ProfileReviewActions } = load("../src/components/ratings/profile-review-actions.tsx", {
    react: React,
    "react/jsx-runtime": jsx,
    "lucide-react": { Heart: () => null, Loader2: () => null, MessageSquare: () => null },
    "@/lib/i18n": { useT: () => (text) => text },
    "@/lib/theme-auth": auth,
    "@/lib/social/profile-review-summary": {
      loadProfileReviewSummary: () => (hold ? new Promise(() => {}) : Promise.resolve(summary)),
    },
    "./review-comment-ticker": { ReviewCommentTicker: () => null },
    "./use-review-actions": actions,
    "./review-comments": {
      ReviewDiscussion: ({ reviewId, onCount }) =>
        React.createElement(
          "div",
          { "data-thread": reviewId },
          React.createElement(
            "button",
            { onClick: () => onCount(3) },
            "Post a test review comment",
          ),
        ),
    },
  });
  const root = createRoot(document.getElementById("root"));
  await React.act(async () =>
    root.render(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(ProfileReviewActions, { handle: "rater", rating }),
        React.createElement(ProfileReviewActions, { handle: "rater", rating }),
      ),
    ),
  );
  return {
    calls,
    async switchAccount() {
      hold = true;
      generation++;
      author = { id: "account-b", handle: "b" };
      await React.act(async () => {
        for (const fn of subs) fn();
      });
    },
    async close() {
      await React.act(async () => root.unmount());
      dom.window.close();
    },
  };
}
test("profile likes and review comments use canonical IDs and stay synced between surfaces", async () => {
  const f = await setup();
  try {
    const likes = [...document.querySelectorAll('[aria-label="Like this review"]')];
    assert.equal(likes[0].title, "Likes");
    assert.equal(likes[0].textContent.trim(), "5");
    await React.act(async () => likes[0].click());
    assert.deepEqual(f.calls, ["canonical-42"]);
    assert.equal(document.querySelectorAll("[aria-pressed=true]").length, 2);
    assert.equal(document.querySelector("[aria-pressed=true]").textContent.trim(), "6");
    const comments = [...document.querySelectorAll('[aria-label="Comments"]')];
    assert.equal(comments[0].title, "Comments");
    assert.match(comments[0].textContent, /2/);
    await React.act(async () => comments[0].click());
    assert.equal(document.querySelector("[data-thread]").dataset.thread, "canonical-42");
    await React.act(async () =>
      [...document.querySelectorAll("button")]
        .find((button) => button.textContent === "Post a test review comment")
        .click(),
    );
    for (const button of document.querySelectorAll('[aria-label="Comments"]'))
      assert.match(button.textContent, /3/);
    assert.doesNotMatch(document.body.textContent, /Quote on profile|Comment on it/);
  } finally {
    await f.close();
  }
});
test("switching social identities closes the previous discussion and clears its private engagement snapshot", async () => {
  const f = await setup();
  try {
    await React.act(async () => document.querySelector('[aria-label="Comments"]').click());
    assert.ok(document.querySelector("[data-thread]"));
    await f.switchAccount();
    assert.equal(document.querySelector("[data-thread]"), null);
    assert.equal(document.querySelector('[aria-label="Like this review"]').textContent.trim(), "—");
    assert.equal(document.querySelector("[aria-pressed=true]"), null);
  } finally {
    await f.close();
  }
});
function loaderFixture() {
  let generation = 0;
  const requests = [];
  const api = load("../src/lib/social/profile-review-summary.ts", {
    "@/lib/theme-auth": {
      currentAuthor: () => ({ id: "account-" + generation }),
      captureSessionScope: () => {
        const captured = generation;
        return () => captured === generation;
      },
    },
    "./client": {
      socialGet: (path, signal) =>
        new Promise((resolve, reject) => requests.push({ path, signal, resolve, reject })),
    },
  });
  return { api, requests, switchAccount: () => generation++ };
}
test("profile summary reads share a cache, validate title identity and discard a late account response", async () => {
  const f = loaderFixture();
  const first = f.api.loadProfileReviewSummary("rater", rating);
  assert.equal(f.api.loadProfileReviewSummary("rater", rating), first);
  assert.equal(f.requests.length, 1);
  assert.equal(f.requests[0].path, "/social/reviews/canonical-42");
  f.requests[0].resolve(summary);
  assert.equal((await first).reactions.count, 5);
  const bad = f.api.loadProfileReviewSummary("rater", { ...rating, itemKey: "tt-other" });
  f.requests[1].resolve(summary);
  await assert.rejects(bad, /Review unavailable/);
  const pending = f.api.loadProfileReviewSummary("rater", { ...rating, id: "other-id" });
  f.switchAccount();
  f.requests[2].resolve(summary);
  await assert.rejects(pending, /Account changed/);
});
test("summary loading limits concurrent requests and resolves recent tiles through the existing author endpoint", async () => {
  const f = loaderFixture();
  const tasks = Array.from({ length: 6 }, (_, i) =>
    f.api.loadProfileReviewSummary("rater", { itemKey: "tt" + i, mediaType: "movie" }),
  );
  assert.equal(f.requests.length, 4);
  for (let i = 0; i < 6; i++) {
    const request = f.requests[i];
    assert.ok(request.path.startsWith("/social/u/rater/reviews?"));
    request.resolve({ items: [{ ...summary, contentId: "tt" + i }] });
    await tasks[i];
  }
  assert.equal(f.requests.length, 6);
});
