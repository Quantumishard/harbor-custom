import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { evaluateModule, withDomPage, type DomPage } from "./helpers/module-dom.ts";

const h = React.createElement;
const P = "src/components/player/";
const nothing = new Proxy({}, { get: (_, key) => (key === "__esModule" ? true : () => null) });
const through = ({ children }: any) => children;

/** A module's own code: what is not listed draws nothing, what is a menu's key handling is real. */
function load(file: string, own: Record<string, unknown> = {}) {
  const mocks: Record<string, unknown> = {
    "@/lib/i18n": { useT: () => (key: string) => key },
    "@/lib/settings": {
      useSettings: () => ({ settings: SETTINGS, update() {} }),
    },
    "@/lib/player/overlay-dismiss": {
      watchOutsideMouseDown: () => () => {},
      watchMenuDismiss: () => () => {},
      noteOverlayDismiss() {},
    },
    "@/lib/player/leave-confirm": { getLeaveConfirm: () => ({ open: leaveAsked }) },
    ...own,
  };
  const all: Record<string, unknown> = new Proxy(mocks, {
    has: () => true,
    get: (known, name: string) => {
      if (name in known) return known[name];
      if (name.endsWith("/menu-keys")) return keysModule();
      if (name.endsWith("/tooltip")) return { Tooltip: through, HoverTooltip: through };
      return nothing;
    },
  });
  return evaluateModule(file, all);
}
let keys: Record<string, any> | null = null;
const keysModule = () => (keys ??= load(P + "menu-keys.tsx"));
let leaveAsked = false;
const SETTINGS = {
  customPlaybackSpeeds: [],
  customSleepMinutes: [],
  hotkeys: {},
  mpvTweaks: {},
  adSkipEnabled: false,
  preferredSubLangs: [],
  preferredLanguages: [],
  xrayEnabled: true,
};

/** One open flag the way the bars keep theirs, outside React. */
function flag() {
  let open = false;
  const listeners = new Set<() => void>();
  const set = (next: boolean) => {
    open = next;
    listeners.forEach((run) => run());
  };
  return {
    set,
    use: () =>
      React.useSyncExternalStore(
        (run) => (listeners.add(run), () => listeners.delete(run)),
        () => open,
      ),
  };
}
const Button = ({ onClick, ariaLabel, children }: any) =>
  h("button", { onClick, "aria-label": ariaLabel }, children);
const extras = {
  "@/lib/seek-step": { sanitizeClipLength: () => 30 },
  "@/lib/hotkeys": { HOTKEY_OFF: "" },
};

/** Every menu that stands over the film, and how its button is found. */
const MENUS: Record<string, () => { element: React.ReactElement; opener: string }> = {
  subtitles: () => ({
    element: h(
      load(P + "subtitle-menu.tsx", {
        "./subtitle-menu/resizable-panel": load(P + "subtitle-menu/resizable-panel.tsx", {
          "./panel-size": { clampSubtitlePanelSize: () => ({ width: 400, height: 400 }) },
        }),
        "./subtitle-menu/menu-body": { MenuBody: () => h("button", null, "a track") },
        "./subtitle-menu/subtitle-context-store": { useSubtitleContext: () => ({}) },
      }).SubtitleMenu,
      { tracks: [], selectedId: null },
    ),
    opener: "Subtitles",
  }),
  speed: () => ({
    element: h(
      load(P + "transport/speed-menu.tsx", {
        "../menu-side": { useMenuSide: () => ({ measure() {} }) },
        "@/views/player/hooks/use-sleep-timer": { SLEEP_PRESETS: [] },
      }).SpeedMenu,
      { rate: 1, onRate() {} },
    ),
    opener: "Speed and sleep timer",
  }),
  "auto-skip": () => ({
    element: h(
      load(P + "transport/skip-toggle-btn.tsx", {
        "../menu-side": { useMenuSide: () => ({ measure() {} }) },
      }).AutoSkipMenu,
    ),
    opener: "Auto-skip",
  }),
  chapters: () => ({
    element: h(load(P + "transport/chapter-menu.tsx").ChapterMenu, {
      chapters: [{ startSec: 0, title: "One" }],
      positionSec: 0,
      durationSec: 10,
      onSeek() {},
    }),
    opener: "Chapters",
  }),
  "A-B loop": () => ({
    element: h(load(P + "transport/extra-controls.tsx", extras).ExtraControl, {
      id: "ab-loop",
      ctx: { Button, extras: { loop: { a: null, b: null, setA() {}, setB() {}, clear() {} } } },
    }),
    opener: "A-B loop",
  }),
};

const flush = (page: DomPage) => page.act(async () => {});
const send = (page: DomPage, target: EventTarget, type: string, key?: string, more = {}) => {
  const event = key
    ? new KeyboardEvent(type, { key, bubbles: true, cancelable: true, ...more })
    : new MouseEvent(type, { bubbles: true, cancelable: true });
  return page.act(() => void target.dispatchEvent(event));
};
const by = (page: DomPage, name: string) =>
  page.document.querySelector<HTMLElement>(`button[aria-label="${name}"]`)!;
async function openWithKeys(page: DomPage, button: HTMLElement) {
  button.focus();
  await send(page, button, "keydown", "Enter");
  await send(page, button, "click");
}
async function openWithMouse(page: DomPage, button: HTMLElement) {
  await send(page, button, "pointerdown");
  button.focus();
  await send(page, button, "click");
}
const box = (page: DomPage) => page.document.querySelector<HTMLElement>("[data-tv-focus-scope]");
const focused = (page: DomPage) => page.document.activeElement;
const names = (page: DomPage) =>
  focused(page)?.getAttribute("aria-label") ?? focused(page)?.tagName;

/** The page with the player's own close key on it, which asks before it leaves. */
async function player(run: (page: DomPage, asked: () => number) => Promise<void>) {
  keys = null;
  leaveAsked = false;
  await withDomPage(async (page) => {
    let count = 0;
    page.window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") count++;
    });
    keysModule();
    await run(page, () => count);
  });
}

for (const [name, menu] of Object.entries(MENUS)) {
  test(`${name}: opened with keys it has them, Escape closes it and gives them back`, async () => {
    await player(async (page, asked) => {
      const { element, opener } = menu();
      await page.render(element);
      const button = by(page, opener);
      await openWithKeys(page, button);
      assert.ok(box(page), "the menu is open");
      assert.ok(box(page)!.contains(focused(page)), "the focus is in the menu");
      await send(page, focused(page)!, "keydown", "Escape");
      assert.ok(!box(page), "the menu is closed");
      assert.equal(asked(), 0, "nobody asked to leave");
      assert.equal(names(page), opener, "the button has the focus again");
      await send(page, focused(page)!, "keydown", "Escape");
      assert.equal(asked(), 1, "with nothing open Escape is the player's again");
    });
  });

  test(`${name}: opened with the mouse the focus stays, and Escape closes it as well`, async () => {
    await player(async (page, asked) => {
      const { element, opener } = menu();
      await page.render(element);
      await openWithMouse(page, by(page, opener));
      assert.ok(box(page), "the menu is open");
      assert.equal(names(page), opener);
      await send(page, page.document.body, "keydown", "Escape");
      assert.ok(!box(page));
      assert.equal(asked(), 0);
    });
  });
}

for (const [name, file, component, mocked, use, props] of [
  ["look", "sub-style-bar", "SubStyleBar", "@/lib/player/sub-presets", "useStyleBarOpen", {}],
  ["picture", "picture-bar", "PictureBar", "@/lib/player/picture-bar", "usePictureBarOpen", {}],
  [
    "sync",
    "sub-sync-bar",
    "SubSyncBar",
    "@/lib/player/sub-sync",
    "useSyncBarState",
    { delaySec: 0, onDelay() {} },
  ],
] as const) {
  test(`the ${name} bar: keys go in, Escape closes it without asking, keys go back`, async () => {
    await player(async (page, asked) => {
      const store = flag();
      const close = () => store.set(false);
      const own = {
        [mocked]: {
          [use]: () => (name === "sync" ? { open: store.use(), initialDelaySec: 0 } : store.use()),
          closeStyleBar: close,
          closePictureBar: close,
          closeSyncBar: close,
          PICTURE_DIALS: [],
        },
      };
      const Bar = load(P + file + ".tsx", own)[component];
      await page.render(
        h(
          "div",
          null,
          h("button", { "aria-label": "open", onClick: () => store.set(true) }),
          h(Bar, props),
        ),
      );
      await openWithKeys(page, by(page, "open"));
      assert.ok(box(page)?.contains(focused(page)), "the focus is in the bar");
      await send(page, focused(page)!, "keydown", "Escape");
      assert.ok(!box(page));
      assert.equal(asked(), 0);
      assert.equal(names(page), "open");
    });
  });
}

test("the episode panel: E hands the keys over, Escape closes it without asking", async () => {
  await player(async (page, asked) => {
    const { EpisodePanel } = load(P + "episode-panel/index.tsx", {
      "@/lib/back-intercept": { pushBackHandler: () => () => {} },
      "@/lib/view": { usePlayerNavigation: () => ({}) },
      "@/lib/queue": { useQueue: () => [], queueItemAfter: () => null },
      "@/lib/debrid/registry": { useDebridClients: () => ({}) },
      "./use-anime-entries": { useAnimeEntryBrowser: () => ({ entries: [] }) },
      "./use-season-browser": {
        useSeasonBrowser: () => ({ seasons: [1], season: 1, episodes: [], imdbRatings: {} }),
      },
      "./queue-mode": { episodePanelQueueMode: () => ({}) },
      "./pre-download-toast-queue": { visiblePreDownloadToast: () => null },
    });
    page.window.HTMLElement.prototype.scrollTo = () => {};
    const store = flag();
    const Page = () => {
      const open = store.use();
      return h(
        "div",
        null,
        h("button", { "aria-label": "before" }),
        h(EpisodePanel, {
          open,
          onClose: () => store.set(false),
          meta: { id: "tt1", name: "Show" },
        }),
      );
    };
    await page.render(h(Page));
    const panel = page.document.querySelector<HTMLElement>("aside")!;
    by(page, "before").focus();
    await send(page, page.document.body, "keydown", "e");
    await page.act(() => store.set(true));
    assert.ok(panel.contains(focused(page)), "the focus is in the panel");
    await send(page, focused(page)!, "keydown", "Escape");
    assert.equal(panel.parentElement!.getAttribute("aria-hidden"), "true");
    assert.equal(asked(), 0);
    assert.equal(names(page), "before");
    assert.ok(panel.closest("[inert]"), "what slid out of sight cannot be reached");
  });
});

test("X-Ray: Escape goes from the big view to the rail, from the rail out, and never asks", async () => {
  await player(async (page, asked) => {
    const rail = load(P + "xray/xray-rail.tsx");
    const browser = load(P + "xray/xray-browser.tsx");
    const { XrayOverlay } = load(P + "xray/xray-overlay.tsx", {
      "@/lib/xray/use-xray-cast": { useXrayCast: () => ({ cast: [] }) },
      "@/lib/face/use-face-id": {
        useFaceId: () => ({ people: [], ready: true, galleryReady: true, progress: { total: 0 } }),
      },
      "@/lib/visibility": { usePageVisible: () => true },
      "./xray-rail": rail,
      "./xray-browser": browser,
    });
    await page.render(h(XrayOverlay, { meta: { id: "tt1" }, visible: true, isPaused: false }));
    await openWithKeys(page, by(page, "X-Ray"));
    assert.ok(box(page)?.contains(focused(page)), "the focus is in the rail");
    const all = [...page.document.querySelectorAll("button")].find(
      (b) => b.textContent === "View all",
    )!;
    await openWithKeys(page, all);
    assert.ok(page.document.querySelector("nav"), "the big view is open");
    assert.ok(box(page)?.contains(focused(page)), "the focus is in the big view");
    await send(page, focused(page)!, "keydown", "Escape");
    assert.ok(!page.document.querySelector("nav"));
    assert.ok(box(page)?.contains(focused(page)), "back in the rail");
    await send(page, focused(page)!, "keydown", "Escape");
    assert.ok(!box(page));
    assert.equal(names(page), "X-Ray");
    assert.equal(asked(), 0);
  });
});

/** Two or more boxes by hand, for what holds between menus. */
function boxes() {
  const { PlayerMenuKeys } = keysModule();
  const Box = ({ name, nested, stay, children }: any) => {
    const [open, setOpen] = React.useState(false);
    return h(
      "div",
      null,
      h("button", { "aria-label": name, onClick: () => setOpen((v: boolean) => !v) }),
      open &&
        h(
          "div",
          { "data-tv-focus-scope": "", "data-box": name },
          h(PlayerMenuKeys, { nested, onClose: () => !stay && setOpen(false) }),
          h("button", { "aria-label": `in ${name}` }),
          children,
        ),
    );
  };
  return Box;
}
const open = (page: DomPage) =>
  [...page.document.querySelectorAll("[data-box]")].map((el) => el.getAttribute("data-box"));

test("a second menu closes the first one, and gives the keys back to its own button", async () => {
  await player(async (page) => {
    const Box = boxes();
    await page.render(h("div", null, h(Box, { name: "one" }), h(Box, { name: "two" })));
    await openWithKeys(page, by(page, "one"));
    await openWithKeys(page, by(page, "two"));
    assert.deepEqual(open(page), ["two"]);
    assert.equal(names(page), "in two");
    await send(page, focused(page)!, "keydown", "Escape");
    assert.equal(names(page), "two");
  });
});

test("a menu inside a menu leaves it open, and Escape closes one after the other", async () => {
  await player(async (page, asked) => {
    const Box = boxes();
    await page.render(h(Box, { name: "outer" }, h(Box, { name: "inner", nested: true })));
    await openWithKeys(page, by(page, "outer"));
    await openWithKeys(page, by(page, "inner"));
    assert.deepEqual(open(page), ["outer", "inner"]);
    await send(page, focused(page)!, "keydown", "Escape");
    assert.deepEqual(open(page), ["outer"]);
    assert.equal(names(page), "inner");
    await send(page, focused(page)!, "keydown", "Escape", { repeat: true });
    assert.deepEqual(open(page), ["outer"], "a key held down closes only one");
    await send(page, focused(page)!, "keydown", "Escape");
    assert.deepEqual(open(page), []);
    assert.equal(asked(), 0);
  });
});

test("what a menu opened takes over its button, so the keys do not get lost", async () => {
  await player(async (page) => {
    const { PlayerMenuKeys } = keysModule();
    const store = flag();
    const Menu = () => {
      const [on, setOn] = React.useState(false);
      return h(
        "div",
        null,
        h("button", { "aria-label": "menu", onClick: () => setOn(true) }),
        on &&
          h(
            "div",
            { "data-tv-focus-scope": "" },
            h(PlayerMenuKeys, { onClose: () => setOn(false) }),
            h("button", { "aria-label": "to the bar", onClick: () => store.set(true) }),
          ),
      );
    };
    const Bar = () =>
      store.use() &&
      h(
        "div",
        { "data-tv-focus-scope": "", "data-box": "bar" },
        h(PlayerMenuKeys, { onClose: () => store.set(false) }),
        h("button", { "aria-label": "in the bar" }),
      );
    await page.render(h("div", null, h(Menu), h(Bar)));
    await openWithKeys(page, by(page, "menu"));
    await openWithKeys(page, by(page, "to the bar"));
    assert.equal(names(page), "in the bar");
    assert.ok(!by(page, "to the bar"), "the menu is gone");
    await send(page, focused(page)!, "keydown", "Escape");
    assert.equal(names(page), "menu");
  });
});

test("Escape stays with a window or a list that lies over the menu, and with another text field", async () => {
  await player(async (page, asked) => {
    const Box = boxes();
    await page.render(
      h(
        "div",
        null,
        h(Box, { name: "menu" }),
        h("input", { "aria-label": "chat" }),
        h("div", { "data-dropdown-menu": "" }, h("button", { "aria-label": "in a list" })),
      ),
    );
    await openWithMouse(page, by(page, "menu"));
    await send(page, page.document.querySelector("input")!, "keydown", "Escape");
    await send(page, by(page, "in a list"), "keydown", "Escape");
    const dialog = page.document.body.appendChild(page.document.createElement("div"));
    dialog.setAttribute("aria-modal", "true");
    await send(page, page.document.body, "keydown", "Escape");
    dialog.remove();
    leaveAsked = true;
    await send(page, page.document.body, "keydown", "Escape");
    leaveAsked = false;
    assert.deepEqual(open(page), ["menu"]);
    assert.equal(asked(), 4);
    await send(page, page.document.body, "keydown", "Escape");
    assert.deepEqual(open(page), []);
  });
});

test("focus that went elsewhere meanwhile is left there", async () => {
  await player(async (page) => {
    const Box = boxes();
    await page.render(
      h("div", null, h(Box, { name: "menu" }), h("button", { "aria-label": "other" })),
    );
    await openWithKeys(page, by(page, "menu"));
    by(page, "other").focus();
    await send(page, focused(page)!, "keydown", "Escape");
    assert.deepEqual(open(page), []);
    assert.equal(names(page), "other");
  });
});

test("a list under a text field leaves the typing alone and closes first", async () => {
  await player(async (page) => {
    const Box = boxes();
    const { PlayerMenuKeys } = keysModule();
    const Field = () => {
      const [on, setOn] = React.useState(false);
      return h(
        "div",
        null,
        h("input", { onChange() {}, value: "", onClick: () => setOn(true) }),
        on &&
          h(
            "div",
            { "data-box": "list" },
            h(PlayerMenuKeys, { nested: true, onClose: () => setOn(false) }),
            h("button", null, "a title"),
          ),
      );
    };
    await page.render(h(Box, { name: "menu" }, h(Field)));
    await openWithKeys(page, by(page, "menu"));
    const field = page.document.querySelector("input")!;
    field.focus();
    await send(page, field, "keydown", "a");
    await send(page, field, "click");
    assert.ok(focused(page) === field);
    assert.deepEqual(open(page), ["menu", "list"]);
    await send(page, field, "keydown", "Escape");
    assert.deepEqual(open(page), ["menu"]);
    assert.ok(focused(page) === field);
    await send(page, field, "keydown", "Escape");
    assert.deepEqual(open(page), []);
    await flush(page);
    assert.equal(names(page), "menu");
  });
});

test("the keys land on the speed that plays, not on the first one", async () => {
  await player(async (page) => {
    const { element, opener } = MENUS.speed();
    await page.render(element);
    await openWithKeys(page, by(page, opener));
    assert.equal(focused(page)?.textContent, "Normal");
  });
});
