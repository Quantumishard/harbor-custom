import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import * as ReactDOM from "react-dom";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";
import ts from "typescript";
import { renderBbcode } from "../src/lib/social/bbcode.ts";
function load(file, deps) {
  const output = ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const api = {};
  new Function("require", "exports", output)((name) => {
    assert.ok(name in deps, name);
    return deps[name];
  }, api);
  return api;
}
function setup() {
  const dom = new JSDOM("<div id='root'></div>");
  dom.window.HTMLElement.prototype.attachEvent = () => {};
  dom.window.HTMLElement.prototype.detachEvent = () => {};
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    requestAnimationFrame: (fn) => {
      fn();
      return 1;
    },
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  return { dom, root: createRoot(document.getElementById("root")) };
}
const text = "[media]tt123|series|A Series|[/media]";
const t = (text, vars) =>
  Object.entries(vars || {}).reduce(
    (out, [key, value]) => out.replaceAll("{" + key + "}", String(value)),
    text,
  );
test("group composer exposes title insertion before typing and submits the selected reference", async () => {
  const f = setup(),
    posts = [];
  const deps = {
    react: React,
    "react/jsx-runtime": jsx,
    "lucide-react": new Proxy({}, { get: () => () => null }),
    "@/lib/i18n": { useT: () => t },
    "@/lib/use-autosize": { useAutosize: () => {} },
    "@/lib/ratings/quote": {},
    "@/lib/ratings/trigger": {},
    "@/lib/social/group-posts": {
      createGroupPost: async (id, body) => {
        posts.push({ id, body });
        return { id: "post" };
      },
    },
    "@/views/profile/rating-picker": {
      RatingPicker: () => null,
      useRatingSources: () => [],
      useRatingSuggest: () => ({}),
      ratingPickerKey: () => false,
    },
    "@/components/embed-prompt": { EmbedPrompt: () => null },
    "./media-picker": {
      MediaPicker: ({ onInsert }) =>
        React.createElement("button", { onClick: () => onInsert(text) }, "Choose series"),
    },
    "./post-body": { PostBody: () => null },
    "@/views/profile/profile-bits": { Avatar: () => null },
  };
  const { PostCompose } = load("../src/views/group/post-compose.tsx", deps);
  try {
    await React.act(() =>
      f.root.render(
        React.createElement(PostCompose, {
          groupId: "group",
          groupName: "Friends",
          meAlias: "Me",
          onPosted: () => {},
        }),
      ),
    );
    let link = document.querySelector('button[aria-label="Link a title"]');
    assert.ok(link);
    assert.equal(document.querySelector("textarea").value, "");
    await React.act(() => link.click());
    await React.act(() =>
      [...document.querySelectorAll("button")]
        .find((b) => b.textContent === "Choose series")
        .click(),
    );
    assert.match(document.querySelector("textarea").value, /tt123/);
    await React.act(async () =>
      [...document.querySelectorAll("button")].find((b) => b.textContent === "Post").click(),
    );
    assert.equal(posts[0].id, "group");
    assert.equal(posts[0].body, text);
  } finally {
    await React.act(() => f.root.unmount());
    f.dom.window.close();
  }
});
test("group media references render shared cards, preserve surrounding text and update cleanly", async () => {
  const f = setup(),
    opened = [];
  const deps = {
    react: React,
    "react/jsx-runtime": jsx,
    "react-dom": ReactDOM,
    "@/lib/i18n": { useT: () => t },
    "@/lib/ratings/quote": { parseQuotedBody: (body) => ({ text: body }) },
    "@/lib/social/bbcode": { renderBbcode },
    "@/lib/social/link-out-activation": { handleLinkOutActivation: () => {} },
    "@/lib/social/mentions": { scanMentions: () => ({ notified: [] }) },
    "@/lib/social/link-out": { openLinkOut: () => {} },
    "@/lib/social/open-profile": { requestOpenProfile: () => {} },
    "@/lib/view": { useView: () => ({ openMeta: () => {}, openManga: () => {} }) },
    "@/components/context-menu/rendered-content-context": {
      useRenderedContentContext: () => () => {},
    },
    "@/components/youtube-embed-frame": { YouTubeEmbedFrame: () => null },
    "@/views/profile/quoted-rating": { QuotedRating: () => null },
    "@/components/shared-title-card": {
      SharedTitleCard: ({ title }) =>
        React.createElement(
          "button",
          {
            onClick: (e) => {
              e.stopPropagation();
              opened.push(title);
            },
          },
          title.title,
        ),
    },
    "@/views/profile/user-hover-card": {
      HOVER_CARD_CLOSE_MS: 100,
      HOVER_CARD_OPEN_MS: 100,
      ProfileHoverCard: () => null,
    },
  };
  const { PostBody } = load("../src/views/group/post-body.tsx", deps);
  try {
    await React.act(() =>
      f.root.render(React.createElement(PostBody, { body: "Before " + text + " After" })),
    );
    assert.match(document.body.textContent, /Before/);
    assert.match(document.body.textContent, /After/);
    assert.equal(document.querySelectorAll("button").length, 1);
    await React.act(() => document.querySelector("button").click());
    assert.equal(opened[0].id, "tt123");
    assert.equal(opened[0].mediaType, "series");
    await React.act(() =>
      f.root.render(React.createElement(PostBody, { body: "A replacement without a title" })),
    );
    assert.equal(document.querySelectorAll("button").length, 0);
    assert.match(document.body.textContent, /A replacement/);
  } finally {
    await React.act(() => f.root.unmount());
    f.dom.window.close();
  }
});
