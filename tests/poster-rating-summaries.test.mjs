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
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));
function fixture(hold = false) {
  let author = { id: "a" },
    generation = 0;
  const calls = [],
    remembered = [];
  const { queuePosterRatingSummary: queue } = load("../src/lib/social/poster-rating-summaries.ts", {
    "@/lib/theme-auth": {
      currentAuthor: () => author,
      captureSessionScope: () => {
        const n = generation;
        return () => n === generation;
      },
    },
    "./friend-review-index": { rememberTitleHoverSummary: (...args) => remembered.push(args) },
    "./client": {
      socialPost: async (path, body, signal) => {
        assert.equal(path, "/social/reviews/summaries");
        assert.ok(signal instanceof AbortSignal);
        const call = { body, resolve: null };
        calls.push(call);
        if (hold)
          await new Promise((resolve) => {
            call.resolve = resolve;
          });
        return {
          items: body.items.map((item) => ({
            ...item,
            totalVisible: 9,
            averageScore: 7.2,
            friendsCount: 8,
            friends: [
              { handle: "friend", displayName: "Friend", avatarUrl: "https://avatars.test/friend" },
            ],
            recentRaters: [{ handle: "stranger" }],
            ratersCount: 9,
          })),
        };
      },
    },
  });
  return {
    queue,
    calls,
    remembered,
    switchAccount() {
      generation++;
      author = { id: "b" };
    },
  };
}
test("visible poster reads batch and deduplicate titles, cancel offscreen entries, cache by media and share hover data", async () => {
  const f = fixture();
  f.queue("movie", "title");
  const duplicate = f.queue("movie", "title");
  duplicate();
  f.queue("series", "show");
  const cancel = f.queue("movie", "offscreen");
  cancel();
  await settle();
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].body.items.length, 2);
  assert.equal(f.remembered.length, 2);
  const summary = f.remembered[0][2];
  assert.equal(summary.friends[0].totalCount, 8);
  assert.equal(summary.friends[0].avatarUrl, "https://avatars.test/friend");
  assert.equal(summary.averageScore, 7.2);
  assert.equal(summary.community[0].handle, "stranger");
  f.queue("movie", "title");
  await settle();
  assert.equal(f.calls.length, 1);
  f.queue("series", "title");
  await settle();
  assert.equal(f.calls.length, 2);
});
test("poster bulk reads cap requests at 50 titles and two simultaneous batches", async () => {
  const f = fixture(true),
    cancel = [];
  for (let i = 0; i < 125; i++) cancel.push(f.queue("movie", "title-" + i));
  await settle();
  assert.equal(f.calls.length, 2);
  assert.deepEqual(
    f.calls.map((call) => call.body.items.length),
    [50, 50],
  );
  for (let i = 100; i < 125; i++) cancel[i]();
  for (const call of f.calls) call.resolve();
  await settle();
  assert.equal(f.calls.length, 2);
  assert.equal(f.remembered.length, 100);
});
test("account switches discard queued and late old-account poster summaries", async () => {
  const f = fixture(true);
  f.queue("movie", "old");
  await settle();
  f.queue("movie", "queued-old");
  f.switchAccount();
  f.queue("movie", "new");
  await settle();
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[1].body.items[0].contentId, "new");
  f.calls[0].resolve();
  f.calls[1].resolve();
  await settle();
  assert.deepEqual(
    f.remembered.map((row) => row[1]),
    ["new"],
  );
});
test("faces that share a line take no room until a friend has rated, and stay observed", async () => {
  const dom = new JSDOM('<div id="root"></div>', { pretendToBeVisual: true });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  let summary;
  const watched = [],
    queued = [],
    sizes = [];
  const { PosterFriendRatings } = load("../src/components/ratings/poster-friend-ratings.tsx", {
    react: React,
    "react/jsx-runtime": jsx,
    "@/lib/theme-auth": { currentAuthor: () => author, subscribeAuthor: () => () => {} },
    "@/lib/ratings/types": { inferRatingMediaType: () => "movie" },
    "@/lib/social/friend-review-index": { useTitleHoverSummary: () => summary },
    "@/lib/social/poster-rating-summaries": {
      queuePosterRatingSummary: (...args) => {
        queued.push(args);
        return () => {};
      },
    },
    "@/lib/visibility": {
      observeWithin: (element, _margin, callback) => {
        watched.push({ element, callback });
        return () => {};
      },
    },
    "@/lib/i18n": { useT: () => (text) => text },
    "@/views/profile/profile-bits": {
      Avatar: ({ size }) => {
        sizes.push(size);
        return React.createElement("img", { alt: "" });
      },
    },
    "./friend-review-badges": {
      friendBadgePlan: (marks) => ({ shown: marks, extra: 0, total: marks.length }),
    },
  });
  const author = { id: "a" };
  const root = createRoot(document.getElementById("root"));
  const render = () =>
    React.act(async () =>
      root.render(
        React.createElement(PosterFriendRatings, {
          metaId: "title",
          kind: "movie",
          inline: { face: 16, height: 16.5, marginTop: 6 },
        }),
      ),
    );
  try {
    await render();
    const box = document.querySelector("[data-poster-friend-ratings]");
    // Out of the flow, yet a real box: an observer never reports display none or contents.
    assert.match(box.className, /(^| )absolute( |$)/);
    assert.match(box.className, /(^| )h-px( |$)/);
    assert.doesNotMatch(box.className, /(^| )(hidden|contents|invisible)( |$)/);
    assert.equal(box.style.height, "");
    assert.equal(box.style.marginTop, "");
    assert.equal(box.childElementCount, 0);
    assert.equal(watched.length, 1);
    assert.equal(watched[0].element === box, true);
    await React.act(async () => watched[0].callback({ isIntersecting: true }));
    assert.deepEqual(queued, [["movie", "title"]]);
    summary = { friends: [{ handle: "one" }, { handle: "two" }], community: [] };
    await render();
    // The same element now holds the faces at the line's end; it is not observed anew.
    assert.equal(document.querySelector("[data-poster-friend-ratings]") === box, true);
    assert.equal(watched.length, 1);
    assert.doesNotMatch(box.className, /(^| )absolute( |$)/);
    assert.match(box.className, /(^| )ms-auto( |$)/);
    assert.equal(box.style.height, "16.5px");
    assert.equal(box.style.marginTop, "6px");
    assert.deepEqual(sizes, [16, 16]);
  } finally {
    await React.act(async () => root.unmount());
    dom.window.close();
  }
});
test("poster badge loads only while visible and displays only friends, with full count and no outside score or icon", async () => {
  const dom = new JSDOM('<div id="root"></div>', { pretendToBeVisual: true });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  let intersect, summary;
  const queued = [],
    cancelled = [];
  const { PosterFriendRatings } = load("../src/components/ratings/poster-friend-ratings.tsx", {
    react: React,
    "react/jsx-runtime": jsx,
    "@/lib/theme-auth": { currentAuthor: () => author, subscribeAuthor: () => () => {} },
    "@/lib/ratings/types": { inferRatingMediaType: () => "movie" },
    "@/lib/social/friend-review-index": { useTitleHoverSummary: () => summary },
    "@/lib/social/poster-rating-summaries": {
      queuePosterRatingSummary: (...args) => {
        queued.push(args);
        return () => cancelled.push(args);
      },
    },
    "@/lib/visibility": {
      observeWithin: (_element, _margin, callback) => {
        intersect = callback;
        return () => {};
      },
    },
    "@/lib/i18n": {
      useT:
        () =>
        (text, args = {}) =>
          text.replace("{count}", args.count),
    },
    "@/views/profile/profile-bits": {
      Avatar: ({ src }) => React.createElement("img", { src, alt: "" }),
    },
    "@/components/icons/harbor-mark": {
      HarborMark: ({ className }) => React.createElement("svg", { className }),
    },
    "./friend-review-badges": {
      friendBadgePlan: (marks) => ({
        shown: marks.slice(0, 3),
        extra: Math.max(0, (marks[0]?.totalCount ?? marks.length) - 3),
        total: marks[0]?.totalCount ?? marks.length,
      }),
    },
  });
  const author = { id: "a" };
  const root = createRoot(document.getElementById("root"));
  const render = () =>
    React.act(async () =>
      root.render(React.createElement(PosterFriendRatings, { metaId: "title", kind: "movie" })),
    );
  try {
    await render();
    assert.equal(queued.length, 0);
    await React.act(async () => intersect({ isIntersecting: true }));
    assert.equal(queued.length, 1);
    summary = {
      averageScore: 7.2,
      friends: [0, 1, 2].map((i) => ({
        handle: "friend-" + i,
        avatarUrl: "https://avatars.test/" + i,
        totalCount: 8,
      })),
      community: [{ handle: "stranger" }],
    };
    await render();
    const badge = document.querySelector('[role="img"]');
    assert.equal(badge.getAttribute("aria-label"), "8 friends rated this");
    assert.equal(badge.querySelectorAll("img").length, 3);
    assert.match(badge.textContent, /\+5/);
    assert.doesNotMatch(badge.textContent, /7.2/);
    assert.equal(badge.querySelector("svg"), null);
    assert.doesNotMatch(badge.className, /border|bg-surface/);
    await React.act(async () => intersect({ isIntersecting: false }));
    assert.equal(cancelled.length, 1);
    summary = { averageScore: 8, friends: [], community: [{ handle: "stranger" }] };
    await render();
    assert.equal(document.querySelector('[role="img"]'), null);
  } finally {
    await React.act(async () => root.unmount());
    dom.window.close();
  }
});
