import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";
function load(file, deps) {
  const result = {};
  const output = ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  new Function("require", "exports", output)((name) => {
    assert.ok(name in deps, name);
    return deps[name];
  }, result);
  return result;
}
const presence = load("../src/lib/social/presence.ts", {
  react: React,
  "@/lib/theme-auth": {},
  "./client": {},
});
test("an offline profile overrides a stale busy preference and missing liveness remains unknown", () => {
  assert.equal(presence.verifiedProfilePresence({ online: false, status: "dnd" }), "offline");
  assert.equal(presence.verifiedProfilePresence({ status: "dnd" }), undefined);
  assert.equal(presence.verifiedProfilePresence(undefined), undefined);
  assert.equal(presence.verifiedProfilePresence({ online: true, status: "offline" }), "offline");
  for (const status of ["online", "away", "dnd"])
    assert.equal(presence.verifiedProfilePresence({ online: true, status }), status);
});
test("DM avatar uses current profile liveness, never the raw saved DM preference", async () => {
  const dom = new JSDOM('<div id="root"></div>');
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  let result = { summary: undefined, failed: false };
  const handles = [];
  const { DmAvatar } = load("../src/components/dm/dm-avatar.tsx", {
    react: React,
    "react/jsx-runtime": jsx,
    "@/lib/social/presence": presence,
    "@/lib/social/profile-card-summary": {
      useProfileCardSummary: (handle) => {
        handles.push(handle);
        return result;
      },
    },
  });
  const root = createRoot(document.getElementById("root"));
  const render = async (handle = "bob") =>
    React.act(() =>
      root.render(
        React.createElement(DmAvatar, {
          user: { handle, displayName: handle, presence: "dnd" },
          showPresence: true,
        }),
      ),
    );
  const dot = () => document.querySelector("[aria-hidden]");
  try {
    await render();
    assert.equal(dot(), null);
    result = { summary: { online: false, status: "dnd" }, failed: false };
    await render();
    assert.ok(dot().classList.contains("bg-ink-subtle"));
    result = { summary: { online: true, status: "dnd" }, failed: false };
    await render();
    assert.ok(dot().classList.contains("bg-danger"));
    result = { summary: { online: true, status: "online" }, failed: false };
    await render();
    assert.ok(dot().classList.contains("bg-success"));
    result = { summary: undefined, failed: false };
    await render("alice");
    assert.equal(dot(), null);
    assert.equal(handles.at(-1), "alice");
    result = { summary: { online: true, status: "dnd" }, failed: true };
    await render();
    assert.equal(dot(), null);
  } finally {
    await React.act(() => root.unmount());
    dom.window.close();
  }
});

test("New Message shows verified presence even when a friend's saved preference is stale", async () => {
  const dom = new JSDOM('<div id="root"></div>');
  Object.assign(dom.window.HTMLElement.prototype, { attachEvent() {}, detachEvent() {} });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  let summary;
  const avatarStates = [];
  const { DmNewMessage } = load("../src/components/dm/dm-new-message.tsx", {
    react: React,
    "react/jsx-runtime": jsx,
    "lucide-react": {
      ArrowLeft: () => null,
      Loader2: () => null,
      Search: () => null,
      UserCheck: () => null,
    },
    "@/lib/i18n": { useT: () => (text) => text },
    "@/lib/social/friends": {
      fetchFriends: async () => [{ handle: "friend", alias: "Friend", presence: "dnd" }],
    },
    "@/lib/social/dm": {},
    "@/lib/social/client": {},
    "@/lib/social/profile-card-summary": {
      useProfileCardSummary: (handle) => {
        assert.equal(handle, "friend");
        return { summary };
      },
    },
    "@/lib/social/presence": presence,
    "./dm-avatar": {
      DmAvatar: ({ resolvedPresence }) => {
        avatarStates.push(resolvedPresence);
        return null;
      },
    },
  });
  const root = createRoot(document.getElementById("root"));
  const render = () =>
    React.act(async () =>
      root.render(React.createElement(DmNewMessage, { onPick: () => {}, onCancel: () => {} })),
    );
  try {
    await render();
    assert.match(document.body.textContent, /@friend/);
    assert.doesNotMatch(document.body.textContent, /Do not disturb|Offline|Online/);
    assert.equal(avatarStates.at(-1), undefined);
    summary = { online: false, status: "dnd" };
    await render();
    assert.match(document.body.textContent, /Offline/);
    assert.equal(avatarStates.at(-1), "offline");
    summary = { online: true, status: "away" };
    await render();
    assert.match(document.body.textContent, /Away/);
    assert.equal(avatarStates.at(-1), "away");
  } finally {
    await React.act(() => root.unmount());
    dom.window.close();
  }
});
