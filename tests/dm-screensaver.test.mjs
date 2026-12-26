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
    if (name === "./dark-overlay" && !(name in deps)) return { SaverClock: () => null };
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
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  window.HTMLMediaElement.prototype.load = () => {};
  window.matchMedia = () => ({ matches: false });
  return { dom, root: createRoot(document.getElementById("root")) };
}
test("idle screensaver hides the DM dialog, disables thread reads and retains the mounted draft", async () => {
  const f = setup();
  const state = load("../src/lib/screensaver/state.ts", { react: React });
  let open;
  let mounts = 0;
  const noop = () => () => {};
  const deps = {
    react: React,
    "react/jsx-runtime": jsx,
    "react-dom": ReactDOM,
    "lucide-react": {
      Minus: () => null,
      SquarePen: () => null,
      Settings2: () => null,
      X: () => null,
    },
    "@/lib/social/dm-presence": { startDmPresence: noop },
    "@/lib/screensaver/state": state,
    "@/components/dm/dm-unread-badge": { DmUnreadBadge: () => null },
    "@/assets/harbor-logo-test.svg": { default: "" },
    "@/lib/i18n": { useT: () => (text) => text },
    "@/lib/theme-auth": { subscribeAuthor: noop, captureSessionScope: () => () => true },
    "@/lib/ambient-video": { isAmbientVideo: () => false },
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
    "./dm-thread": {
      DmThread: ({ visible }) => {
        const [draft] = React.useState("An unsent draft 😭");
        React.useEffect(() => {
          mounts++;
        }, []);
        return React.createElement("input", {
          value: draft,
          readOnly: true,
          "data-thread-visible": String(visible),
        });
      },
    },
    "./dm-settings": {},
    "@/lib/social/dm-appearance": { useDmAppearance: () => ({ width: 420, height: 560 }) },
  };
  const { DmLauncher } = load("../src/components/dm/dm-launcher.tsx", deps);
  try {
    await React.act(() => f.root.render(React.createElement(DmLauncher)));
    await React.act(() => open("thread"));
    assert.equal(document.querySelector("input").getAttribute("data-thread-visible"), "true");
    await React.act(() => state.setScreensaverActive(true));
    assert.equal(document.querySelector('[role="dialog"]').style.display, "none");
    assert.equal(document.querySelector("input").getAttribute("data-thread-visible"), "false");
    assert.ok(document.querySelector('[role="dialog"]').hasAttribute("inert"));
    await React.act(() =>
      window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape" })),
    );
    assert.ok(
      document.querySelector('[role="dialog"]'),
      "dismissing idle must not close the hidden composer",
    );
    await React.act(() => state.setScreensaverActive(false));
    assert.equal(document.querySelector("input").value, "An unsent draft 😭");
    assert.equal(mounts, 1);
  } finally {
    await React.act(() => f.root.unmount());
    f.dom.window.close();
  }
});
test("the actual screensaver publishes its visible lifetime and clears it after dismissal", async () => {
  const f = setup();
  const state = load("../src/lib/screensaver/state.ts", { react: React });
  let idle = true;
  const deps = {
    react: React,
    "react/jsx-runtime": jsx,
    "@/lib/screensaver/state": state,
    "@/lib/big-picture": { useBigPictureActive: () => false },
    "@/lib/settings": {
      useSettings: () => ({
        settings: { screensaver: true, screensaverStyle: "catBoat", screensaverDelayMin: 1 },
      }),
    },
    "@/lib/view": { useView: () => ({ player: null, picker: null, topKind: "home" }) },
    "@/lib/player/playback-clock": { usePlaybackStatus: () => "stopped" },
    "@/lib/screensaver/use-idle-screensaver": {
      useIdleScreensaver: () => ({ active: idle, dismiss: () => {} }),
    },
    "@/views/big-picture/bp-back": { pushBpBack: () => () => {} },
    "@/lib/screensaver/media": { onScreensaverPreview: () => () => {} },
    "./cat-boat-overlay": { CatBoatOverlay: () => null },
  };
  const { ScreensaverRoot } = load("../src/components/screensaver/screensaver-root.tsx", deps);
  try {
    await React.act(async () => f.root.render(React.createElement(ScreensaverRoot)));
    assert.equal(state.screensaverActive(), true);
    idle = false;
    await React.act(() => f.root.render(React.createElement(ScreensaverRoot)));
    await React.act(() => new Promise((resolve) => setTimeout(resolve, 500)));
    assert.equal(state.screensaverActive(), false);
  } finally {
    await React.act(() => f.root.unmount());
    assert.equal(state.screensaverActive(), false);
    f.dom.window.close();
  }
});

test("dark screensaver activates without custom media", async () => {
  const f = setup();
  const state = load("../src/lib/screensaver/state.ts", { react: React });
  const { ScreensaverRoot } = load("../src/components/screensaver/screensaver-root.tsx", {
    "@/views/big-picture/bp-back": { pushBpBack: () => () => {} },
    react: React,
    "react/jsx-runtime": jsx,
    "@/lib/screensaver/state": state,
    "@/lib/big-picture": { useBigPictureActive: () => false },
    "@/lib/settings": {
      useSettings: () => ({
        settings: {
          screensaver: true,
          screensaverStyle: "dark",
          screensaverDelayMin: 1,
          screensaverMedia: [],
        },
      }),
    },
    "@/lib/view": { useView: () => ({ player: null, picker: null, topKind: "home" }) },
    "@/lib/player/playback-clock": { usePlaybackStatus: () => "stopped" },
    "@/lib/screensaver/use-idle-screensaver": {
      useIdleScreensaver: () => ({ active: true, dismiss: () => {} }),
    },
    "@/lib/screensaver/media": {
      onScreensaverPreview: () => () => {},
      activeScreensaverMedia: () => null,
    },
    "./dark-overlay": { DarkOverlay: () => null },
  });
  try {
    await React.act(async () => f.root.render(React.createElement(ScreensaverRoot)));
    assert.equal(state.screensaverActive(), true);
  } finally {
    await React.act(() => f.root.unmount());
    f.dom.window.close();
  }
});

test("custom screensaver excludes failed media and restores it on the next show", async () => {
  const f = setup();
  let idle = true;
  let overlay;
  let ambientRenders = 0;
  const state = load("../src/lib/screensaver/state.ts", { react: React });
  const one = { id: "one", path: "one.jpg", kind: "image", name: "One" };
  const two = { id: "two", path: "two.jpg", kind: "image", name: "Two" };
  const { ScreensaverRoot } = load("../src/components/screensaver/screensaver-root.tsx", {
    "@/views/big-picture/bp-back": { pushBpBack: () => () => {} },
    react: React,
    "react/jsx-runtime": jsx,
    "@/lib/screensaver/state": state,
    "@/lib/big-picture": { useBigPictureActive: () => false },
    "@/lib/settings": {
      useSettings: () => ({
        settings: {
          screensaver: true,
          screensaverStyle: "custom",
          screensaverDelayMin: 1,
          screensaverMedia: [one, two],
          screensaverMediaId: "one",
          screensaverRotationSec: 0,
        },
      }),
    },
    "@/lib/view": { useView: () => ({ player: null, picker: null, topKind: "home" }) },
    "@/lib/player/playback-clock": { usePlaybackStatus: () => "stopped" },
    "@/lib/screensaver/use-idle-screensaver": {
      useIdleScreensaver: () => ({ active: idle, dismiss: () => {} }),
    },
    "@/lib/screensaver/media": {
      onScreensaverPreview: () => () => {},
      activeScreensaverMedia: (list, id) => list.find((item) => item.id === id) ?? list[0] ?? null,
    },
    "./custom-media-overlay": {
      CustomMediaOverlay: (props) => {
        overlay = props;
        return null;
      },
    },
    "./ambient-overlay": {
      AmbientOverlay: () => {
        ambientRenders++;
        return null;
      },
    },
  });
  try {
    await React.act(async () => f.root.render(React.createElement(ScreensaverRoot)));
    await React.act(async () => overlay.onFail("one"));
    assert.deepEqual(
      overlay.playlist.map((item) => item.id),
      ["two"],
    );
    await React.act(async () => overlay.onFail("two"));
    idle = false;
    await React.act(async () => f.root.render(React.createElement(ScreensaverRoot)));
    ambientRenders = 0;
    idle = true;
    await React.act(async () => f.root.render(React.createElement(ScreensaverRoot)));
    await React.act(async () => f.root.render(React.createElement(ScreensaverRoot)));
    assert.equal(ambientRenders, 0);
    assert.deepEqual(
      overlay.playlist.map((item) => item.id),
      ["one", "two"],
    );
  } finally {
    await React.act(() => f.root.unmount());
    f.dom.window.close();
  }
});

test("a failed custom screensaver item advances to its successor instead of restarting", async () => {
  const f = setup();
  const playlist = [
    { id: "a", path: "a.jpg", kind: "image", name: "A" },
    { id: "b", path: "b.jpg", kind: "image", name: "B" },
    { id: "c", path: "c.jpg", kind: "image", name: "C" },
    { id: "d", path: "d.jpg", kind: "image", name: "D" },
  ];
  const deps = {
    react: React,
    "react/jsx-runtime": jsx,
    "@/lib/ambient-video": { ambientVideoProps: {}, markAmbientVideo: () => {} },
    "@/lib/screensaver/media": { screensaverMediaSrc: (path) => path },
  };
  const { CustomMediaOverlay } = load(
    "../src/components/screensaver/custom-media-overlay.tsx",
    deps,
  );
  function Fixture() {
    const [items, setItems] = React.useState(playlist);
    return React.createElement(CustomMediaOverlay, {
      media: playlist[2],
      playlist: items,
      rotationSeconds: 0,
      visible: true,
      onDismiss: () => {},
      onFail: (id) => setItems((current) => current.filter((item) => item.id !== id)),
    });
  }
  try {
    await React.act(async () => f.root.render(React.createElement(Fixture)));
    const image = document.querySelector("img");
    await React.act(async () => {
      image.dispatchEvent(new window.Event("error", { bubbles: true }));
      await Promise.resolve();
    });
    assert.match(document.querySelector("img").src, /d\.jpg$/);
  } finally {
    await React.act(() => f.root.unmount());
    f.dom.window.close();
  }
});

for (const scenario of ["refusal", "rotation", "dismissal"]) {
  test(`video screensaver keeps prepared elements and handles ${scenario}`, async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const f = setup();
    const plays = [];
    let rejectPlay;
    window.HTMLMediaElement.prototype.play = function () {
      plays.push(this);
      return new Promise((_, reject) => {
        rejectPlay = reject;
      });
    };
    window.HTMLMediaElement.prototype.pause = () => {};
    window.HTMLMediaElement.prototype.load = () => {};
    const items = ["a", "b"].map((id) => ({ id, path: id + ".mp4", kind: "video", name: id }));
    const { CustomMediaOverlay } = load("../src/components/screensaver/custom-media-overlay.tsx", {
      react: React,
      "react/jsx-runtime": jsx,
      "@/lib/ambient-video": { ambientVideoProps: {}, markAmbientVideo: () => {} },
      "@/lib/screensaver/media": { screensaverMediaSrc: (path) => path },
    });
    const failures = [];
    function Fixture({ visible }) {
      const [playlist, setPlaylist] = React.useState(items);
      return React.createElement(CustomMediaOverlay, {
        media: playlist[0],
        playlist,
        rotationSeconds: 10,
        visible,
        onDismiss: () => {},
        onFail: (id) => {
          failures.push(id);
          setPlaylist((list) => list.filter((item) => item.id !== id));
        },
      });
    }
    const render = (visible) =>
      React.act(async () => f.root.render(React.createElement(Fixture, { visible })));
    const fire = (el, event) => React.act(async () => el.dispatchEvent(new window.Event(event)));
    try {
      await render(true);
      const first = document.querySelector("video");
      await fire(first, "loadeddata");
      if (scenario === "rotation") {
        await React.act(async () => t.mock.timers.tick(10000));
        assert.equal(document.querySelectorAll("video").length, 1);
        await fire(first, "ended");
      } else {
        if (scenario === "dismissal") await render(false);
        await React.act(async () => rejectPlay(new Error("play refused")));
        if (scenario === "dismissal") {
          assert.deepEqual(failures, []);
          return;
        }
        assert.deepEqual(failures, ["a"]);
      }
      const next = document.querySelector('video[src="b.mp4"]');
      assert.ok(next);
      // Preload on the actual playback node. A refused video is discarded immediately.
      assert.equal(first.isConnected, scenario === "rotation");
      assert.deepEqual(plays, [first, next]);
      await fire(next, "loadeddata");
      assert.equal(first.isConnected, scenario === "rotation");
      assert.ok(next.isConnected);
      assert.deepEqual(plays, [first, next]);
      await React.act(async () => t.mock.timers.tick(900));
      assert.equal(first.isConnected, false);
      assert.equal(document.querySelector("video"), next);
    } finally {
      await React.act(() => f.root.unmount());
      f.dom.window.close();
    }
  });
}

test("a custom screensaver video pauses when the overlay hides", async () => {
  const f = setup();
  let played = 0;
  let paused = 0;
  const play = window.HTMLMediaElement.prototype.play;
  const pause = window.HTMLMediaElement.prototype.pause;
  window.HTMLMediaElement.prototype.play = () => {
    played++;
    return Promise.resolve();
  };
  window.HTMLMediaElement.prototype.pause = () => {
    paused++;
  };
  const media = { id: "video", path: "video.mp4", kind: "video", name: "Video" };
  const { CustomMediaOverlay } = load("../src/components/screensaver/custom-media-overlay.tsx", {
    react: React,
    "react/jsx-runtime": jsx,
    "@/lib/ambient-video": { ambientVideoProps: {}, markAmbientVideo: () => {} },
    "@/lib/screensaver/media": { screensaverMediaSrc: (path) => path },
  });
  try {
    await React.act(async () =>
      f.root.render(
        React.createElement(CustomMediaOverlay, {
          media,
          playlist: [media],
          rotationSeconds: 0,
          visible: true,
          onDismiss: () => {},
          onFail: () => {},
        }),
      ),
    );
    assert.ok(document.querySelector("video"));
    assert.equal(played, 1);
    assert.equal(paused, 0);
    await React.act(async () =>
      f.root.render(
        React.createElement(CustomMediaOverlay, {
          media,
          playlist: [media],
          rotationSeconds: 0,
          visible: false,
          onDismiss: () => {},
          onFail: () => {},
        }),
      ),
    );
    assert.equal(paused, 1);
  } finally {
    window.HTMLMediaElement.prototype.play = play;
    window.HTMLMediaElement.prototype.pause = pause;
    await React.act(() => f.root.unmount());
    f.dom.window.close();
  }
});

test("dark screensaver renders its clock only when enabled", async () => {
  const f = setup();
  const { DarkOverlay } = load("../src/components/screensaver/dark-overlay.tsx", {
    react: React,
    "react/jsx-runtime": jsx,
    "react-dom": ReactDOM,
    "./screensaver-clock": {
      ScreensaverClockFace: () => React.createElement("div", { "data-clock": "" }),
      useScreensaverClock: () => ({ time: "12:00", date: "Today" }),
    },
  });
  try {
    await React.act(async () =>
      f.root.render(
        React.createElement(DarkOverlay, { visible: true, showClock: false, onDismiss: () => {} }),
      ),
    );
    assert.equal(document.querySelector("[data-clock]"), null);
    await React.act(async () =>
      f.root.render(
        React.createElement(DarkOverlay, { visible: true, showClock: true, onDismiss: () => {} }),
      ),
    );
    assert.ok(document.querySelector("[data-clock]"));
  } finally {
    await React.act(() => f.root.unmount());
    f.dom.window.close();
  }
});

test("dark clock and date dim after ten minutes and one hour and reset on wake", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = setup();
  let face;
  const { DarkOverlay } = load("../src/components/screensaver/dark-overlay.tsx", {
    react: React,
    "react/jsx-runtime": jsx,
    "react-dom": ReactDOM,
    "./screensaver-clock": {
      ScreensaverClockFace: (props) => {
        face = props;
        return null;
      },
      useScreensaverClock: () => ({ time: "12:00", date: "Today" }),
    },
  });
  const show = (visible) =>
    React.act(async () =>
      f.root.render(
        React.createElement(DarkOverlay, { visible, showClock: true, onDismiss: () => {} }),
      ),
    );
  const bright = () => {
    assert.equal(face.timeClassName, "text-white/80");
    assert.equal(face.dateClassName, "text-white/55");
  };
  try {
    await show(true);
    bright();
    await React.act(async () => t.mock.timers.tick(599_999));
    bright();
    await React.act(async () => t.mock.timers.tick(1));
    const fade = "transition-colors duration-[5000ms] ease-in-out";
    assert.equal(face.timeClassName, `text-white/55 ${fade}`);
    assert.equal(face.dateClassName, `text-white/35 ${fade}`);
    await React.act(async () => t.mock.timers.tick(2_999_999));
    assert.equal(face.timeClassName, `text-white/55 ${fade}`);
    await React.act(async () => t.mock.timers.tick(1));
    assert.equal(face.timeClassName, `text-white/20 ${fade}`);
    assert.equal(face.dateClassName, `text-white/12 ${fade}`);
    await show(false);
    await show(true);
    bright();
  } finally {
    await React.act(() => f.root.unmount());
    f.dom.window.close();
  }
});

function mediaManagerFixture(initial) {
  const f = setup();
  const first = { id: "one", path: "one.jpg", kind: "image", name: "One" };
  const second = { id: "two", path: "two.jpg", kind: "image", name: "Two" };
  const third = { id: "three", path: "three.jpg", kind: "image", name: "Three" };
  let settings = {
    screensaverMedia: initial ?? [first],
    screensaverMediaId: "one",
    screensaverRotationSec: 15,
  };
  const updates = [];
  const deps = {
    react: React,
    "react/jsx-runtime": jsx,
    "../icons": new Proxy({}, { get: () => () => null }),
    "@/lib/i18n": { useT: () => (text) => text },
    "@/components/dropdown": {
      Dropdown: ({ disabled }) => React.createElement("button", { "data-rotation": "", disabled }),
    },
    "@/lib/ambient-video": { ambientVideoProps: {} },
    "@/lib/settings": {
      useSettings: () => ({
        settings,
        update: (next) => {
          updates.push(next);
          settings = { ...settings, ...next };
        },
      }),
    },
    "@/lib/screensaver/media": {
      activeScreensaverMedia: (list, id) => list.find((item) => item.id === id) ?? list[0] ?? null,
      newScreensaverMedia: () => null,
      pickScreensaverFiles: async () => [],
      previewScreensaver: () => {},
      screensaverThumbnailSrc: (path) => path,
    },
    "@/lib/settings/types": { SCREENSAVER_ROTATION_OPTIONS: [0, 15] },
    "../kit": {
      ROW_ACTION: "",
      ROW_ACTION_DANGER: "",
      ROW_ACTION_PRIMARY: "",
      SettingRow: ({ children }) => React.createElement("div", null, children),
    },
  };
  const { ScreensaverMediaManager } = load(
    "../src/views/settings/theme-panel/screensaver-media.tsx",
    deps,
  );
  return {
    f,
    first,
    second,
    third,
    updates,
    get settings() {
      return settings;
    },
    set settings(next) {
      settings = next;
    },
    ScreensaverMediaManager,
  };
}

test("screensaver media controls swap only the selected adjacent rows and preserve boundaries", async () => {
  const x = mediaManagerFixture();
  try {
    x.settings = { ...x.settings, screensaverMedia: [x.first, x.second, x.third] };
    await React.act(async () => x.f.root.render(React.createElement(x.ScreensaverMediaManager)));
    const buttons = [...document.querySelectorAll("button")];
    const ups = buttons.filter((button) => button.getAttribute("aria-label") === "Move up");
    const downs = buttons.filter((button) => button.getAttribute("aria-label") === "Move down");
    assert.equal(ups[0].disabled, true);
    assert.equal(downs.at(-1).disabled, true);
    const beforeBoundaryClicks = x.updates.length;
    await React.act(async () => {
      ups[0].click();
      downs.at(-1).click();
    });
    assert.equal(x.updates.length, beforeBoundaryClicks);
    await React.act(async () => ups[1].click());
    assert.deepEqual(
      x.updates.at(-1).screensaverMedia.map((item) => item.id),
      ["two", "one", "three"],
    );
    x.settings = { ...x.settings, screensaverMedia: [x.first, x.second, x.third] };
    await React.act(async () => x.f.root.render(React.createElement(x.ScreensaverMediaManager)));
    assert.deepEqual(
      x.settings.screensaverMedia.map((item) => item.id),
      ["one", "two", "three"],
    );
    const firstDown = [...document.querySelectorAll("button")].find(
      (button) => button.getAttribute("aria-label") === "Move down",
    );
    await React.act(async () => firstDown.click());
    assert.deepEqual(
      x.updates.at(-1).screensaverMedia.map((item) => item.id),
      ["two", "one", "three"],
    );
  } finally {
    await React.act(() => x.f.root.unmount());
    x.f.dom.window.close();
  }
});

test("screensaver rotation dropdown is disabled only until a second item exists", async () => {
  const x = mediaManagerFixture();
  try {
    await React.act(async () => x.f.root.render(React.createElement(x.ScreensaverMediaManager)));
    assert.equal(document.querySelector("[data-rotation]").disabled, true);
    x.settings = { ...x.settings, screensaverMedia: [x.first, x.second] };
    await React.act(async () => x.f.root.render(React.createElement(x.ScreensaverMediaManager)));
    assert.equal(document.querySelector("[data-rotation]").disabled, false);
  } finally {
    await React.act(() => x.f.root.unmount());
    x.f.dom.window.close();
  }
});

test("custom media rotation stays on the shown item when its interval is zero", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = setup();
  const first = { id: "one", path: "one.jpg", kind: "image", name: "One" };
  const second = { id: "two", path: "two.jpg", kind: "image", name: "Two" };
  const { CustomMediaOverlay } = load("../src/components/screensaver/custom-media-overlay.tsx", {
    react: React,
    "react/jsx-runtime": jsx,
    "@/lib/ambient-video": { ambientVideoProps: {}, markAmbientVideo: () => {} },
    "@/lib/screensaver/media": { screensaverMediaSrc: (path) => path },
  });
  try {
    await React.act(async () =>
      f.root.render(
        React.createElement(CustomMediaOverlay, {
          media: first,
          playlist: [first, second],
          rotationSeconds: 0,
          visible: true,
          onDismiss: () => {},
          onFail: () => {},
        }),
      ),
    );
    const image = document.querySelector("img");
    await React.act(async () => image.dispatchEvent(new window.Event("load")));
    t.mock.timers.tick(60_000);
    assert.match(document.querySelector("img").src, /one\.jpg$/);
  } finally {
    await React.act(() => f.root.unmount());
    f.dom.window.close();
  }
});

test("custom media rotation advances after its configured interval", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = setup();
  const first = { id: "one", path: "one.jpg", kind: "image", name: "One" };
  const second = { id: "two", path: "two.jpg", kind: "image", name: "Two" };
  const { CustomMediaOverlay } = load("../src/components/screensaver/custom-media-overlay.tsx", {
    react: React,
    "react/jsx-runtime": jsx,
    "@/lib/ambient-video": { ambientVideoProps: {}, markAmbientVideo: () => {} },
    "@/lib/screensaver/media": { screensaverMediaSrc: (path) => path },
  });
  try {
    await React.act(async () =>
      f.root.render(
        React.createElement(CustomMediaOverlay, {
          media: first,
          playlist: [first, second],
          rotationSeconds: 15,
          visible: true,
          onDismiss: () => {},
          onFail: () => {},
        }),
      ),
    );
    await React.act(async () =>
      document.querySelector("img").dispatchEvent(new window.Event("load")),
    );
    await React.act(async () => t.mock.timers.tick(15_000));
    assert.match(document.querySelector("img").src, /two\.jpg$/);
  } finally {
    await React.act(() => f.root.unmount());
    f.dom.window.close();
  }
});

test("custom media shuffle never repeats the current item", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = setup();
  const originalRandom = Math.random;
  Math.random = () => 0.5;
  const first = { id: "one", path: "one.jpg", kind: "image", name: "One" };
  const second = { id: "two", path: "two.jpg", kind: "image", name: "Two" };
  const third = { id: "three", path: "three.jpg", kind: "image", name: "Three" };
  const { CustomMediaOverlay } = load("../src/components/screensaver/custom-media-overlay.tsx", {
    react: React,
    "react/jsx-runtime": jsx,
    "@/lib/ambient-video": { ambientVideoProps: {}, markAmbientVideo: () => {} },
    "@/lib/screensaver/media": { screensaverMediaSrc: (path) => path },
  });
  try {
    await React.act(async () =>
      f.root.render(
        React.createElement(CustomMediaOverlay, {
          media: first,
          playlist: [first, second, third],
          rotationSeconds: 15,
          shuffle: true,
          visible: true,
          onDismiss: () => {},
          onFail: () => {},
        }),
      ),
    );
    let last;
    for (let round = 0; round < 2; round++) {
      const seen = new Set();
      for (let i = 0; i < 3; i++) {
        const img = document.querySelector("img");
        if (round === 0 && i === 0) assert.match(img.src, /two\.jpg$/);
        assert.notEqual(img.src, last);
        last = img.src;
        seen.add(last);
        await React.act(async () => img.dispatchEvent(new window.Event("load")));
        await React.act(async () => t.mock.timers.tick(15000));
      }
      assert.equal(seen.size, 3);
    }
  } finally {
    Math.random = originalRandom;
    await React.act(() => f.root.unmount());
    f.dom.window.close();
  }
});

test("rotating videos wait for both their interval and ended event", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = setup();
  const play = window.HTMLMediaElement.prototype.play;
  window.HTMLMediaElement.prototype.play = () => Promise.resolve();
  window.HTMLMediaElement.prototype.pause = () => {};
  const video = { id: "video", path: "video.mp4", kind: "video", name: "Video" };
  const image = { id: "image", path: "image.jpg", kind: "image", name: "Image" };
  const { CustomMediaOverlay } = load("../src/components/screensaver/custom-media-overlay.tsx", {
    react: React,
    "react/jsx-runtime": jsx,
    "@/lib/ambient-video": { ambientVideoProps: {}, markAmbientVideo: () => {} },
    "@/lib/screensaver/media": { screensaverMediaSrc: (path) => path },
  });
  try {
    await React.act(async () =>
      f.root.render(
        React.createElement(CustomMediaOverlay, {
          media: video,
          playlist: [video, image],
          rotationSeconds: 15,
          visible: true,
          onDismiss: () => {},
          onFail: () => {},
        }),
      ),
    );
    const element = document.querySelector("video");
    assert.equal(element.loop, false);
    await React.act(async () => element.dispatchEvent(new window.Event("loadeddata")));
    await React.act(async () => t.mock.timers.tick(15_000));
    assert.ok(document.querySelector("video"));
    await React.act(async () => element.dispatchEvent(new window.Event("ended")));
    assert.match(document.querySelector("img").src, /image\.jpg$/);
  } finally {
    window.HTMLMediaElement.prototype.play = play;
    await React.act(() => f.root.unmount());
    f.dom.window.close();
  }
});

for (const kind of ["image", "video"]) {
  test(`Big Picture skips stalled ${kind}, then skips only the broken preload`, async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const f = setup();
    window.HTMLMediaElement.prototype.play = () => Promise.resolve();
    window.HTMLMediaElement.prototype.pause = () => {};
    const settings = {
      controllerDeadzone: 0.1,
      screensaverStyle: "custom",
      screensaverMediaId: "a",
      screensaverMedia: ["a", "b", "c", "d", "e"].map((id) => ({
        id,
        kind: id === "a" ? kind : "image",
        path: id + ".jpg",
      })),
      screensaverRotationSec: 10,
    };
    const deps = {
      react: React,
      "react/jsx-runtime": jsx,
      "react-dom": ReactDOM,
      "@/lib/ambient-video": { ambientVideoProps: {}, markAmbientVideo: () => {} },
      "@/lib/screensaver/media": {
        screensaverMediaSrc: (path) => path,
        activeScreensaverMedia: (list) => list[0],
      },
      "@/lib/gamepad/live": { useLiveGamepad: () => ({ buttons: {}, axes: {} }) },
      "@/lib/settings": { useSettings: () => ({ settings }) },
      "./use-bp-screensaver": {
        useBpScreensaver: () => ({ active: true, items: [], wake: () => {} }),
      },
    };
    deps["@/components/screensaver/custom-media-overlay"] = load(
      "../src/components/screensaver/custom-media-overlay.tsx",
      deps,
    );
    const { BpScreensaver } = load("../src/views/big-picture/bp-screensaver.tsx", deps);
    const tick = (ms) => React.act(async () => t.mock.timers.tick(ms));
    try {
      await React.act(async () =>
        f.root.render(React.createElement(BpScreensaver, { blocked: false })),
      );
      await tick(0);
      assert.ok(document.querySelector("[data-bp-overlay]"));
      await tick(kind === "image" ? 2999 : 4999);
      assert.equal(document.querySelector("[data-bp-overlay]").style.pointerEvents, "none");
      assert.match(document.querySelector("video,img").src, /a\.jpg$/);
      await tick(1);
      assert.match(document.querySelector("img").src, /b\.jpg$/);
      await React.act(async () =>
        document.querySelector("img").dispatchEvent(new window.Event("load")),
      );
      await tick(10000);
      assert.match(document.querySelector("img").src, /c\.jpg$/);
      await React.act(async () =>
        document.querySelector("img").dispatchEvent(new window.Event("error")),
      );
      assert.match(document.querySelector("img").src, /d\.jpg$/);
    } finally {
      await React.act(() => f.root.unmount());
      f.dom.window.close();
    }
  });
}

function saverFixture(t, playlist, options = {}) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = setup();
  const { CustomMediaOverlay } = load("../src/components/screensaver/custom-media-overlay.tsx", {
    react: React,
    "react/jsx-runtime": jsx,
    "@/lib/ambient-video": { ambientVideoProps: { "data-ambient-video": "" } },
    "@/lib/screensaver/media": load("../src/lib/screensaver/media.ts", {
      "@tauri-apps/api/core": { convertFileSrc: (path) => path },
    }),
  });
  const timers = new Map();
  const ended = new Set();
  const paused = [];
  const played = [];
  const failed = [];
  const prototype = window.HTMLMediaElement.prototype;
  Object.defineProperty(prototype, "ended", {
    get() {
      return ended.has(this);
    },
  });
  prototype.load = () => {};
  prototype.play = function () {
    clearTimeout(timers.get(this));
    ended.delete(this);
    played.push(this);
    timers.set(
      this,
      setTimeout(() => {
        ended.add(this);
        this.dispatchEvent(new window.Event("ended"));
      }, 8000),
    );
    return Promise.resolve();
  };
  prototype.pause = function () {
    clearTimeout(timers.get(this));
    paused.push(this);
  };
  function Host({ visible }) {
    const [items, setItems] = React.useState(playlist);
    return React.createElement(CustomMediaOverlay, {
      media: items[0],
      playlist: items,
      visible,
      rotationSeconds: 15,
      onDismiss: () => {},
      onFail: (id) => {
        failed.push(id);
        setItems((list) => list.filter((item) => item.id !== id));
      },
      ...options,
    });
  }
  t.after(async () => {
    await React.act(() => f.root.unmount());
    f.dom.window.close();
  });
  return {
    played,
    paused,
    failed,
    show: (visible = true) =>
      React.act(async () => f.root.render(React.createElement(Host, { visible }))),
    tick: (ms) => React.act(async () => t.mock.timers.tick(ms)),
    fire: (el, type) =>
      React.act(async () => {
        el.dispatchEvent(new window.Event(type));
      }),
  };
}
const clip = { id: "clip", kind: "video", path: "/clip.mp4" };
const photo = { id: "photo", kind: "image", path: "/photo.jpg" };

test("short clips replay until the deadline and resume after a broken neighbour", async (t) => {
  const x = saverFixture(t, [clip, photo]);
  await x.show();
  const video = document.querySelector("video");
  await x.fire(video, "loadeddata");
  await x.tick(8000);
  assert.equal(x.played.length, 2);
  await x.tick(7000);
  assert.equal(document.querySelector("img"), null);
  await x.tick(1000);
  await x.fire(document.querySelector("img"), "error");
  assert.deepEqual(x.failed, ["photo"]);
  assert.equal(document.querySelector("video") === video, true);
  assert.equal(video.ended, false);
  assert.equal(x.played.length, 3);
});

test("crossfade keeps the playing node, waits for data and pauses both clips on wake", async (t) => {
  const x = saverFixture(t, [clip, { ...clip, id: "other", path: "/other.mp4" }], {
    rotationSeconds: 5,
  });
  await x.show();
  const first = document.querySelector("video");
  await x.fire(first, "loadeddata");
  await x.tick(5000);
  await x.tick(3000);
  const second = document.querySelector('video[src="/other.mp4"]');
  assert.equal(first.isConnected, true);
  assert.equal(second.parentElement.style.opacity, "0");
  await x.fire(second, "loadeddata");
  assert.equal(second.parentElement.style.opacity, "1");
  assert.equal(first.isConnected, true);
  assert.equal(x.played.filter((v) => v === first).length, 1);
  await x.show(false);
  assert.ok(x.paused.includes(first) && x.paused.includes(second));
});

test("startup is non-interactive and bounded even with many slow items", async (t) => {
  let timeouts = 0;
  const x = saverFixture(
    t,
    Array.from({ length: 12 }, (_, i) => ({ ...photo, id: String(i), path: "/" + i + ".jpg" })),
    { onTimeout: () => timeouts++ },
  );
  await x.show();
  assert.ok(document.querySelector("[data-screensaver]").classList.contains("pointer-events-none"));
  await x.tick(3000);
  await x.tick(3000);
  await x.tick(1999);
  assert.equal(timeouts, 0);
  await x.tick(1);
  assert.equal(timeouts, 1);
});

test("large gallery art retries w1280 once and reduced motion disables still animation", async (t) => {
  const x = saverFixture(t, [{ ...photo, path: "https://image.tmdb.org/t/p/w780/photo.jpg" }], {
    reduce: true,
  });
  window.innerWidth = 1920;
  await x.show();
  const img = document.querySelector("img");
  assert.match(img.src, /original/);
  await x.tick(3000);
  assert.match(img.src, /w1280/);
  await x.fire(img, "load");
  assert.equal(img.style.animation, "");
  assert.equal(document.querySelector("[data-screensaver]").style.transition, "none");
  await x.tick(3001);
  assert.deepEqual(x.failed, []);
});

for (const width of [720, 1280, 2560, 3840]) {
  test(`gallery art starts at original resolution and drifts at width ${width}`, async (t) => {
    const x = saverFixture(t, [{ ...photo, path: "https://image.tmdb.org/t/p/w780/photo.jpg" }]);
    window.innerWidth = width;
    await x.show();
    const img = document.querySelector("img");
    assert.equal(img.src, "https://image.tmdb.org/t/p/original/photo.jpg");
    await x.fire(img, "load");
    assert.match(img.style.animation, /300s/);
    assert.equal(
      document.querySelector("[data-screensaver]").classList.contains("pointer-events-none"),
      false,
    );
  });
}

test("desktop black mode covers a portaled dialog, keeps its clock visible and restores focus", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = setup();
  const { DarkOverlay } = load("../src/components/screensaver/dark-overlay.tsx", {
    react: React,
    "react/jsx-runtime": jsx,
    "react-dom": ReactDOM,
    "./screensaver-clock": {
      ScreensaverClockFace: () => React.createElement("span", { "data-clock": "" }),
      useScreensaverClock: () => ({ time: "12:00", date: "Today" }),
    },
  });
  const dialog = document.createElement("div");
  dialog.style.zIndex = "320";
  const button = document.createElement("button");
  dialog.append(button);
  document.body.append(dialog);
  button.focus();
  const show = (visible) =>
    React.act(async () =>
      f.root.render(
        React.createElement(DarkOverlay, {
          visible,
          showClock: true,
          hideUnderlyingApp: true,
          onDismiss: () => {},
        }),
      ),
    );
  try {
    await show(true);
    await React.act(async () => t.mock.timers.tick(1200));
    assert.equal(window.getComputedStyle(dialog).visibility, "hidden");
    assert.notEqual(
      window.getComputedStyle(document.querySelector("[data-screensaver]")).visibility,
      "hidden",
    );
    button.blur();
    assert.ok(document.querySelector("[data-clock]"));
    await React.act(async () => t.mock.timers.tick(3600000));
    assert.ok(document.querySelector("[data-clock]"));
    await show(false);
    assert.equal(document.activeElement === button, true);
    assert.notEqual(window.getComputedStyle(dialog).visibility, "hidden");
  } finally {
    await React.act(() => f.root.unmount());
    f.dom.window.close();
  }
});

test("shuffle skips a broken item after a clip and continues across bag boundaries", async (t) => {
  const random = Math.random;
  Math.random = () => 0;
  t.after(() => {
    Math.random = random;
  });
  const x = saverFixture(t, [clip, { id: "bad", path: "/broken.jpg", kind: "image" }, photo], {
    shuffle: true,
    rotationSeconds: 5,
  });
  await x.show();
  await x.fire(document.querySelector("video"), "loadeddata");
  await x.tick(5000);
  await x.tick(3000);
  await x.fire(document.querySelector("img"), "error");
  assert.deepEqual(x.failed, ["bad"]);
  const picture = document.querySelector("img");
  assert.match(picture.src, /photo.jpg$/);
  await x.fire(picture, "load");
  await x.tick(900);
  await x.tick(4100);
  assert.ok(document.querySelector("video"));
});

test("Big Picture offers black mode, optional clock and only configured custom media", () => {
  const { bpSettingsControls } = load("../src/views/big-picture/bp-settings-catalog.ts", {
    "@tauri-apps/api/core": {},
    "@/lib/theme-auth": {},
    "@/lib/discord/account-link": {},
    "@/lib/platform": {},
    "@/lib/player/external-mpv": {},
    "@/lib/christmas-season": {},
    "@/lib/profile-sync/preference": {},
    "@/lib/theme": {},
    "@/lib/custom-themes": {},
    "@/views/settings/tv-panel/model-lists": {},
    "@/lib/i18n": {},
    "@/lib/providers/streaming": {},
    "@/lib/subtitles/language": {},
    "@/lib/media-server/connections": {},
  });
  function rows(style, list) {
    return bpSettingsControls(
      "interface",
      { screensaver: true, screensaverStyle: style, screensaverMedia: list },
      (key) => key,
      0,
      true,
    );
  }
  const styles = (controls) =>
    controls.find((row) => row.id === "screensaverStyle").options.map((o) => o.value);
  assert.deepEqual(styles(rows("ambient", [])), ["ambient", "dark"]);
  assert.deepEqual(styles(rows("custom", [clip])), ["ambient", "custom", "dark"]);
  assert.ok(rows("dark", []).some((row) => row.id === "saverClock"));
  assert.ok(rows("custom", [clip]).some((row) => row.id === "saverClock"));
});

test("duplicate background paths reuse the selected layer and release sources after the fade", async (t) => {
  const x = saverFixture(t, [photo, { ...photo, id: "duplicate" }, clip], { rotationSeconds: 5 });
  let releases = 0;
  window.HTMLMediaElement.prototype.load = () => releases++;
  await x.show();
  const img = document.querySelector("img");
  await x.fire(img, "load");
  await x.tick(5000);
  const video = document.querySelector("video");
  assert.ok(video);
  assert.equal(document.querySelectorAll("img").length, 1);
  await x.fire(video, "loadeddata");
  assert.ok(img.hasAttribute("src"));
  await x.tick(900);
  assert.equal(img.hasAttribute("src"), false);
  await x.tick(5000);
  await x.tick(3000);
  await x.fire(document.querySelector("img"), "load");
  await x.tick(900);
  assert.equal(video.hasAttribute("src"), false);
  assert.equal(releases, 1);
});

test("closing during preload cancels startup and failure timers", async (t) => {
  let timeouts = 0;
  const x = saverFixture(t, [photo, clip], { onTimeout: () => timeouts++ });
  await x.show();
  await x.show(false);
  await x.tick(60000);
  assert.equal(timeouts, 0);
  assert.deepEqual(x.failed, []);
  assert.deepEqual(x.played, []);
});
