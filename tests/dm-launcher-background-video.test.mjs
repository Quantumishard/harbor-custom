import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import * as ReactDOM from "react-dom";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";
import ts from "typescript";

function load(file, deps) {
  const source = readFileSync(new URL(file, import.meta.url), "utf8").replaceAll(
    "import.meta.env.DEV",
    "false",
  );
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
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
  const dom = new JSDOM("<div id='root'></div>", { url: "http://localhost/" });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    Node: dom.window.Node,
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  window.matchMedia = () => ({ matches: false });
  return { dom, root: createRoot(document.getElementById("root")) };
}

// The session as theme-auth hands it out: every change tells the subscribers, a renewed token
// included, and only a login, logout or profile switch ends the captured scope.
function fakeAuth() {
  const subs = new Set();
  let generation = 0;
  const tell = () => {
    for (const fn of subs) fn();
  };
  return {
    module: {
      subscribeAuthor: (fn) => {
        subs.add(fn);
        return () => subs.delete(fn);
      },
      captureSessionScope: () => {
        const captured = generation;
        return () => captured === generation;
      },
    },
    renewToken: tell,
    switchAccount: () => {
      generation += 1;
      tell();
    },
  };
}

function mountLauncher() {
  const f = setup();
  const ambient = load("../src/lib/ambient-video.ts", {});
  const auth = fakeAuth();
  let open;
  const noop = () => () => {};
  const { DmLauncher } = load("../src/components/dm/dm-launcher.tsx", {
    react: React,
    "react/jsx-runtime": jsx,
    "react-dom": ReactDOM,
    "lucide-react": {
      Minus: () => null,
      SquarePen: () => null,
      Settings2: () => null,
      X: () => null,
    },
    "@/lib/ambient-video": ambient,
    "@/lib/social/dm-presence": { startDmPresence: noop },
    "@/lib/screensaver/state": { useScreensaverActive: () => false },
    "@/components/dm/dm-unread-badge": { DmUnreadBadge: () => null },
    "@/assets/harbor-logo-test.svg": { default: "" },
    "@/lib/i18n": { useT: () => (text) => text },
    "@/lib/theme-auth": auth.module,
    "@/lib/social/dm-store": {
      useDmState: () => ({ authed: true, conversations: [] }),
      startDmPolling: noop,
      refreshDm: async () => {},
      subscribeDmIncoming: noop,
      subscribeDmToastPreview: noop,
      subscribeOpenDm: (fn) => {
        open = fn;
        return () => {};
      },
    },
    "@/lib/social/dm-preferences": {
      hydrateDmPrefsFromServer: async () => {},
      currentDmSoundEnabled: () => false,
      currentDmToastEnabled: () => false,
    },
    "@/lib/social/presence": { currentStatus: () => "online" },
    "@/lib/social/dm-chime": {},
    "@/lib/social/dm-format": {},
    "./dm-avatar": {},
    "./dm-inbox": { DmInbox: () => null },
    "./dm-new-message": {},
    "./dm-thread": { DmThread: () => React.createElement("input", { readOnly: true }) },
    "./dm-settings": {},
    "@/lib/social/dm-appearance": { useDmAppearance: () => ({ width: 420, height: 560 }) },
  });
  return { ...f, ambient, auth, DmLauncher, openThread: (id) => open(id) };
}

// jsdom has no media pipeline, so a video is made to look as a playing one does to the launcher.
async function play(video) {
  Object.defineProperties(video, {
    paused: { value: false },
    ended: { value: false },
    readyState: { value: 4 },
  });
  await React.act(() => video.dispatchEvent(new window.Event("play")));
  return video;
}

async function startVideo(attributes = {}) {
  const video = document.createElement("video");
  for (const [name, value] of Object.entries(attributes)) video.setAttribute(name, value);
  document.body.appendChild(video);
  return play(video);
}

const dialog = () => document.querySelector('[role="dialog"]');

test("a background video that starts playing leaves the open Messages panel alone", async () => {
  const f = mountLauncher();
  try {
    await React.act(() => f.root.render(React.createElement(f.DmLauncher)));
    await React.act(() => f.openThread("thread"));
    assert.ok(dialog(), "the panel opens");

    await startVideo(f.ambient.ambientVideoProps);

    assert.ok(dialog(), "the Home banner's trailer must not minimize Messages");
  } finally {
    await React.act(() => f.root.unmount());
    f.dom.window.close();
  }
});

test("a clip in a game's description that starts playing leaves the open Messages panel alone", async () => {
  const f = mountLauncher();
  try {
    await React.act(() => f.root.render(React.createElement(f.DmLauncher)));
    await React.act(() => f.openThread("thread"));
    assert.ok(dialog(), "the panel opens");
    const { sanitizePublisherHtml } = load("../src/lib/games/publisher-html.ts", {
      "./steam-data": { gameImage: (url) => url },
      "@/lib/ambient-video": f.ambient,
    });
    const about = document.createElement("div");
    about.innerHTML = sanitizePublisherHtml(
      '<p>About this game</p><video autoplay><source src="https://cdn.example/clip.webm" type="video/webm"></video>',
    );
    document.body.appendChild(about);
    const clip = about.querySelector("video");
    assert.ok(clip, "the description keeps its clip");

    await play(clip);

    assert.ok(dialog(), "a moving picture in a description must not minimize Messages");
  } finally {
    await React.act(() => f.root.unmount());
    f.dom.window.close();
  }
});

test("a video player that starts playing still minimizes the Messages panel", async () => {
  const f = mountLauncher();
  try {
    await React.act(() => f.root.render(React.createElement(f.DmLauncher)));
    await React.act(() => f.openThread("thread"));
    assert.ok(dialog(), "the panel opens");

    await startVideo();

    assert.ok(!dialog(), "a player makes Messages step aside");
  } finally {
    await React.act(() => f.root.unmount());
    f.dom.window.close();
  }
});

test("the shared trailer video of the banners is marked as background video", () => {
  const f = setup();
  try {
    const ambient = load("../src/lib/ambient-video.ts", {});
    const trailer = load("../src/lib/trailer-video.ts", { "@/lib/ambient-video": ambient });
    const mount = document.createElement("div");
    document.body.appendChild(mount);
    const video = trailer.claimTrailerVideo({}, mount);
    assert.equal(ambient.isAmbientVideo(video), true);
    assert.equal(ambient.isAmbientVideo(document.createElement("video")), false);
  } finally {
    f.dom.window.close();
  }
});

// The typed text of a chat is the store's to keep or drop: tests/dm-account-switch.test.mjs.
test("a renewed sign-in leaves the open Messages panel alone", async () => {
  const f = mountLauncher();
  try {
    await React.act(() => f.root.render(React.createElement(f.DmLauncher)));
    await React.act(() => f.openThread("thread"));

    await React.act(() => f.auth.renewToken());

    assert.ok(dialog(), "the same account is still signed in, so the panel stays");
  } finally {
    await React.act(() => f.root.unmount());
    f.dom.window.close();
  }
});

test("another account closes the Messages panel", async () => {
  const f = mountLauncher();
  try {
    await React.act(() => f.root.render(React.createElement(f.DmLauncher)));
    await React.act(() => f.openThread("thread"));

    await React.act(() => f.auth.switchAccount());

    assert.ok(!dialog(), "the panel of the account before is closed");
  } finally {
    await React.act(() => f.root.unmount());
    f.dom.window.close();
  }
});

test("a renewed sign-in of the account switched to leaves its panel alone", async () => {
  const f = mountLauncher();
  try {
    await React.act(() => f.root.render(React.createElement(f.DmLauncher)));
    await React.act(() => f.auth.switchAccount());
    await React.act(() => f.openThread("thread"));

    await React.act(() => f.auth.renewToken());

    assert.ok(dialog(), "the scope is taken anew after a switch");
  } finally {
    await React.act(() => f.root.unmount());
    f.dom.window.close();
  }
});
