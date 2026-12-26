import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";
import ts from "typescript";
const output = ts.transpileModule(
  readFileSync(
    new URL("../src/components/notification-center/review-notification.tsx", import.meta.url),
    "utf8",
  ),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
    },
  },
).outputText;
async function fixture(available = true, written = true, spoiler = true) {
  const dom = new JSDOM("<div id='root'></div>");
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const requests = [],
    opened = [],
    replies = [];
  let closed = 0;
  const longComment = "😭😭😭 " + "A long comment. ".repeat(18) + "Final sentence.";
  const t = (text) => text;
  const deps = {
    react: React,
    "react/jsx-runtime": jsx,
    "@/lib/i18n": { useT: () => t },
    "@/views/profile/text-safety": { COMMENT_MAX: 280, validateComment: () => null },
    "@/lib/social/client": {
      socialGet: async (path) => {
        requests.push(path);
        return {
          id: "r",
          contentId: "tt123",
          contentType: "movie",
          title: "فيلم English 😭",
          review: written ? "Secret ending" : "",
          score: 8,
          spoiler,
        };
      },
    },
    "@/lib/view": {
      useView: () => ({
        openMeta: (meta) => opened.push(meta),
        openManga: (id) => opened.push(id),
      }),
    },
    "@/lib/social/profile-media-meta": {
      profileMediaMeta: (id, type, hint) => ({ id, type, ...hint }),
    },
    "lucide-react": {
      Film: () => null,
      Heart: () => null,
      MessageSquare: () => null,
      Send: () => null,
    },
    "@/components/cover-img": { CoverImg: (props) => React.createElement("img", props) },
    "@/lib/social/review-comment-api": {
      loadReviewCommentPage: async (_reviewId, cursor) =>
        cursor
          ? { comments: [{ id: "c", body: longComment }] }
          : { comments: [{ id: "unrelated", body: "A different comment." }], nextCursor: "older" },
      createReviewComment: async (...args) => {
        replies.push(args);
      },
    },
  };
  const api = {};
  new Function("require", "exports", output)((name) => {
    assert.ok(name in deps, name);
    return deps[name];
  }, api);
  const root = createRoot(document.getElementById("root"));
  await React.act(async () =>
    root.render(
      React.createElement(api.ReviewNotificationDetail, {
        notif: {
          kind: "review_comment",
          data: {
            available,
            reviewId: "r",
            commentId: "c",
            titleName: "فيلم English 😭",
            commentPreview: available ? longComment.slice(0, 240) : undefined,
            commentBody: available ? undefined : longComment,
            actor: {
              handle: "friend",
              name: "Friend",
              avatarUrl: "https://example.test/avatar.webp",
            },
          },
        },
        onOpenProfile: () => {},
        onNavigate: () => closed++,
      }),
    ),
  );
  return {
    requests,
    opened,
    replies,
    get closed() {
      return closed;
    },
    async click(text) {
      const button = [...document.querySelectorAll("button")].find((b) => b.textContent === text);
      assert.ok(button, text);
      await React.act(async () => {
        button.click();
      });
    },
    async close() {
      await React.act(() => root.unmount());
      dom.window.close();
    },
  };
}
test("review alerts show their title and comment, reply to the original comment, and hide spoilers", async () => {
  const f = await fixture();
  try {
    assert.match(document.body.textContent, /فيلم English 😭/);
    assert.match(document.body.textContent, /😭😭😭/);
    assert.match(document.body.textContent, /Final sentence/);
    assert.doesNotMatch(document.body.textContent, /A different comment/);
    assert.equal(
      document.querySelector("img").getAttribute("src"),
      "https://example.test/avatar.webp",
    );
    assert.doesNotMatch(document.body.textContent, /View review|Hide review/);
    assert.equal(document.querySelector("textarea"), null);
    assert.doesNotMatch(document.body.textContent, /Secret ending/);
    await f.click("Show spoiler");
    assert.match(document.body.textContent, /Secret ending/);
    await f.click("Reply");
    const textarea = document.querySelector("textarea");
    const props = textarea[Object.keys(textarea).find((key) => key.startsWith("__reactProps$"))];
    await React.act(() => props.onChange({ target: { value: "Thanks!" } }));
    await React.act(async () => {
      textarea.form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    });
    assert.deepEqual(f.replies, [["r", "Thanks!", "c"]]);
    await f.click("فيلم English 😭");
    assert.equal(f.opened[0].id, "tt123");
    assert.equal(f.closed, 1);
  } finally {
    await f.close();
  }
});
test("unavailable review alerts do not fetch or expose a reply action", async () => {
  const f = await fixture(false);
  try {
    assert.equal(f.requests.length, 0);
    assert.match(document.body.textContent, /no longer available/);
    assert.doesNotMatch(document.body.textContent, /View review|Final sentence/);
  } finally {
    await f.close();
  }
});

test("rating without written review still shows the notified comment", async () => {
  const f = await fixture(true, false);
  try {
    assert.match(document.body.textContent, /Final sentence/);
    assert.doesNotMatch(document.body.textContent, /Secret ending|Show spoiler|Your review/);
  } finally {
    await f.close();
  }
});

test("a written review without spoilers appears immediately", async () => {
  const f = await fixture(true, true, false);
  try {
    const titleCard = [...document.querySelectorAll("button")]
      .find((button) => button.textContent === "فيلم English 😭")
      .closest(".rounded-xl");
    assert.match(titleCard.textContent, /Your rating.*Your review.*Secret ending/);
    const activityCard = document.querySelector("blockquote").closest(".rounded-xl");
    assert.notEqual(activityCard, titleCard);
    assert.equal(titleCard.nextElementSibling, activityCard);
    assert.match(activityCard.textContent, /Friend.*Final sentence/);
    assert.doesNotMatch(document.body.textContent, /View review|Hide review|Show spoiler/);
  } finally {
    await f.close();
  }
});
