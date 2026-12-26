import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";
import ts from "typescript";

function load(file, dependencies) {
  const output = ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  const api = {};
  new Function("require", "exports", output)((name) => {
    assert.ok(name in dependencies, name);
    return dependencies[name];
  }, api);
  return api;
}

async function fixture(copy = async () => true) {
  const dom = new JSDOM("<div id='root'></div>", { url: "http://localhost/" });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const opens = [];
  const copies = [];
  const common = { react: React, "react/jsx-runtime": jsx };
  const linkify = load("../src/components/linkify.tsx", {
    ...common,
    "@/lib/social/link-out": { openLinkOut: (url) => opens.push(url) },
  });
  const api = load("../src/components/dm/dm-message-content.tsx", {
    ...common,
    "lucide-react": { Check: () => null, Copy: () => null },
    "@/components/linkify": linkify,
    "@/lib/clipboard-text": {
      copyText: (text) => {
        copies.push(text);
        return copy(text);
      },
    },
    "@/lib/i18n": { useT: () => (text) => text },
  });
  const root = createRoot(document.getElementById("root"));
  return {
    ...api,
    dom,
    opens,
    copies,
    render: async (element) =>
      React.act(async () => {
        root.render(element);
      }),
    close: async () => {
      await React.act(() => root.unmount());
      dom.window.close();
    },
  };
}

async function click(f, element, detail = 1) {
  await React.act(async () => {
    element.dispatchEvent(new f.dom.window.MouseEvent("click", { bubbles: true, detail }));
  });
}

test("DM images open the Harbor viewer and close when the conversation is hidden", async () => {
  const f = await fixture();
  const { DmImage } = load("../src/components/dm/dm-image.tsx", {
    react: React,
    "react/jsx-runtime": jsx,
    "@/components/context-image-viewer": {
      ContextImageViewer: ({ image, onClose }) =>
        React.createElement("button", { onClick: onClose, role: "dialog" }, image.src),
    },
    "@/lib/i18n": { useT: () => (text) => text },
    "@/lib/social/client": {},
  });
  const image = { url: "blob:shared-image", width: 180, height: 100 };
  const render = (visible) => f.render(React.createElement(DmImage, { image, visible }));
  try {
    await render(true);
    const trigger = document.querySelector('button[aria-label="Open image"]');
    assert.ok(trigger);
    assert.equal(trigger.querySelector("svg"), null);
    assert.equal(document.querySelector("a"), null);
    await click(f, trigger);
    assert.equal(document.querySelector('[role="dialog"]').textContent, image.url);
    await render(false);
    assert.equal(document.querySelector('[role="dialog"]'), null);
    await render(true);
    assert.equal(document.querySelector('[role="dialog"]'), null);
  } finally {
    await f.close();
  }
});

test("DM title replies show a mini poster, the title and IMDb, and hide deleted shares", async () => {
  const f = await fixture();
  const { DmReplyPreview } = load("../src/components/dm/dm-reply-preview.tsx", {
    react: React,
    "react/jsx-runtime": jsx,
    "lucide-react": { Film: () => null, Reply: () => null },
    "@/components/icons/imdb-icon": { ImdbIcon: () => null },
    "@/lib/auth": { readActiveStremioAuthKey: () => null },
    "@/lib/i18n": { useT: () => (text) => text },
    "@/lib/social/shared-title-metadata": {
      loadSharedTitleMetadata: async ({ id }) => ({ meta: { id, imdbRating: "8.7" } }),
    },
  });
  const reply = {
    id: "original",
    senderName: "Friend",
    share: {
      type: "title",
      id: "tt123",
      title: "فيلم English",
      poster: "https://example.com/p.jpg",
    },
  };
  let jumped = false;
  try {
    await f.render(
      React.createElement(DmReplyPreview, {
        reply,
        onJump: () => {
          jumped = true;
        },
      }),
    );
    assert.match(document.body.textContent, /Reply.*Friend.*فيلم English.*8.7/);
    assert.equal(document.querySelector("img").getAttribute("src"), reply.share.poster);
    await click(f, document.querySelector("button"));
    assert.equal(jumped, true);
    await f.render(React.createElement(DmReplyPreview, { reply: { ...reply, deleted: true } }));
    assert.match(document.body.textContent, /Message deleted/);
    assert.doesNotMatch(document.body.textContent, /فيلم English|8.7/);
    assert.equal(document.querySelector("img"), null);
  } finally {
    await f.close();
  }
});

test("DM text preserves mixed languages, emoji and line breaks while opening web links through Harbor", async () => {
  const f = await fixture();
  try {
    const text =
      "شوف الرابط 😭 https://example.com/watch?episode=2&lang=ar#story\nثم www.example.org/page. <b>literal</b>";
    await f.render(React.createElement(f.DmMessageText, { text }));
    const paragraph = document.querySelector("p");
    assert.equal(paragraph.textContent, text);
    assert.equal(paragraph.dir, "auto");
    assert.ok(paragraph.classList.contains("select-text"));
    assert.equal(paragraph.querySelector("b"), null);
    const links = paragraph.querySelectorAll("button");
    assert.equal(links.length, 2);
    await click(f, links[0]);
    await click(f, links[1]);
    assert.deepEqual(f.opens, [
      "https://example.com/watch?episode=2&lang=ar#story",
      "https://www.example.org/page",
    ]);
  } finally {
    await f.close();
  }
});

test("selecting a link does not open it; keyboard activation and selections outside the message still work", async () => {
  const f = await fixture();
  try {
    await f.render(
      React.createElement(
        "div",
        null,
        React.createElement("span", { id: "other" }, "Other text"),
        React.createElement(f.DmMessageText, { text: "https://example.com/story" }),
      ),
    );
    const link = document.querySelector("p button");
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(link);
    selection.addRange(range);
    await click(f, link);
    assert.deepEqual(f.opens, []);
    assert.equal(selection.toString(), "https://example.com/story");
    await click(f, link, 0);
    assert.equal(f.opens.length, 1);
    selection.removeAllRanges();
    range.selectNodeContents(document.getElementById("other"));
    selection.addRange(range);
    await click(f, link);
    assert.equal(f.opens.length, 2);
    await f.render(
      React.createElement(f.DmMessageText, {
        text: "javascript:alert(1) data:text/html,<script>alert(1)</script> 😭😭😭",
      }),
    );
    assert.equal(document.querySelectorAll("button,script").length, 0);
  } finally {
    await f.close();
  }
});

test("Copy message copies the exact message and reports success or a retryable failure", async () => {
  let result = true;
  const f = await fixture(async () => result);
  try {
    const text = "السطر الأول 😭\n  https://example.com/?a=1&b=2  ";
    await f.render(React.createElement(f.DmCopyMessage, { text }));
    await click(f, document.querySelector("button"));
    assert.deepEqual(f.copies, [text]);
    assert.equal(document.querySelector("[role=status]").textContent, "Copied");
    assert.equal(document.querySelector("button").disabled, false);
    await f.render(React.createElement(f.DmCopyMessage, { text: "Another message" }));
    assert.equal(document.querySelector("button").textContent, "");
    assert.equal(document.querySelector("[role=status]").textContent, "");
    result = false;
    await click(f, document.querySelector("button"));
    assert.equal(
      document.querySelector('[role="alert"]').textContent,
      "Could not copy to the clipboard.",
    );
    result = true;
    await click(f, document.querySelector("button"));
    assert.equal(document.querySelector('[role="alert"]'), null);
  } finally {
    await f.close();
  }
});

test("an old clipboard request cannot change the state of a different message", async () => {
  let finish;
  const f = await fixture(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  try {
    await f.render(React.createElement(f.DmCopyMessage, { text: "First message" }));
    await click(f, document.querySelector("button"));
    assert.equal(document.querySelector("button").disabled, true);
    await f.render(React.createElement(f.DmCopyMessage, { text: "Second message" }));
    await React.act(async () => finish(true));
    assert.equal(document.querySelector("[role=status]").textContent, "");
    assert.equal(document.querySelector("button").disabled, false);
  } finally {
    await f.close();
  }
});
