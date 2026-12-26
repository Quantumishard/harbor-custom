import assert from "node:assert/strict";
import test from "node:test";
import { hookHarness } from "./helpers/hook-harness.ts";
import * as back from "../src/views/big-picture/bp-back.ts";

for (const webgl of [false, true])
  test(`player Back unwinds a dialog, its panel and the controls before leaving playback (${webgl ? "WebGL" : "DOM"})`, (t) => {
    const actions = [];
    let phase = "up";
    let keyboard;
    const attrs = new Set();
    const documentElement = {
      toggleAttribute: (name, show) => (show ? attrs.add(name) : attrs.delete(name)),
      removeAttribute: (name) => attrs.delete(name),
    };
    const jsx = (_, props) => props;
    const hook = hookHarness(
      "src/views/big-picture/player/bp-player-shell.tsx",
      "BpPlayerShell",
      {
        "react/jsx-runtime": { jsx, jsxs: jsx },
        "react-dom": { createPortal: (body) => body },
        "../../home/scene-home": { sceneHomeEnabled: () => webgl, supportsSceneTheme: () => true },
        "@/lib/settings": { useSettings: () => ({ settings: {} }) },
        "@/lib/view": {
          useView: () => ({ exitPlayback: () => assert.fail("confirmation was bypassed") }),
        },
        "@/lib/player/controls-inset": { useReportPlayerControlsInset() {} },
        "../bp-back": back,
        "../bp-hint-bar": {},
        "../bp-i18n": { useBpT: () => (s) => s },
        "../bp-restore": { forgetBpPosition() {} },
        "../bp-safe-area": { bpOverscan: () => 0 },
        "../bp-tokens": { ensureBigPictureTokens() {} },
        "../use-bp-focus": {
          useBpFocusRoot: ({ onBack }) => {
            keyboard = onBack;
          },
        },
        "./bp-player-context": {},
        "./bp-player-controls": {},
        "./bp-player-identity": {},
        "./bp-player-key": {},
        "./bp-player-rail": {},
        "./bp-player-scrub": {},
        "./bp-player-slots": {
          collectBpPlayerSlots: () => [],
          bpSlotsIn: () => [],
          bpPanelSlot: (_, id) => (id ? { id, shellNav: true } : null),
        },
        "./use-bp-playback": {
          useBpPlayback: (_src, tick) => {
            assert.equal(tick, false);
            return { playing: true };
          },
        },
        "./use-bp-player-chrome": {
          useBpPlayerChrome: ({ retain }) => {
            assert.equal(retain, webgl);
            return {
              phase,
              mounted: false,
              wakeChrome() {},
              hideChrome() {
                phase = "down";
                actions.push("hide");
              },
            };
          },
        },
        "./use-bp-player-keys": { useBpPlayerIdleKeys() {} },
      },
      { document: { body: {}, documentElement }, HTMLElement: class {} },
    );
    t.after(() => hook.unmount());
    const render = () =>
      hook.render({
        ownsVisibility: webgl,
        src: { meta: { id: "title" } },
        onExit: () => actions.push("leave"),
      }).value;
    render().openPanel("processor");
    assert.equal(attrs.has("data-player-chrome-visible"), webgl);
    const pop = back.pushBpBack(() => {
      actions.push("dialog");
      return true;
    });
    t.after(pop);
    assert.equal(render().panel, "processor");
    keyboard();
    assert.deepEqual(actions, ["dialog"]);
    pop();
    assert.equal(back.runBpBack(), true);
    assert.equal(render().panel, null);
    assert.deepEqual(actions, ["dialog"]);
    keyboard();
    assert.deepEqual(actions, ["dialog", "hide"]);
    render();
    assert.equal(attrs.has("data-player-chrome-visible"), false);
    assert.equal(back.runBpBack(), true);
    assert.deepEqual(actions, ["dialog", "hide", "leave"]);
    hook.unmount();
    assert.equal(back.runBpBack(), false);
  });

test("playback failure takes remote focus from Cancel and owns Select and Back", () => {
  const actions = [];
  const keys = new EventTarget();
  const root = {
    cells: [],
    contains: (cell) => root.cells.includes(cell),
    querySelectorAll: () => root.cells,
    querySelector: () => root.cells[0],
  };
  const marked = () => root.cells.find((cell) => cell.dataset.bpFocus === "true");
  const jsx = (tag, props) => {
    if (tag === "button") {
      return { dataset: {}, isConnected: true, click: props.onClick };
    }
    if (props.children?.[0]?.click) root.cells = props.children;
    if (props["data-bp-root"]) props.ref.current = root;
    return props;
  };
  const h = hookHarness(
    "src/views/big-picture/player/bp-connecting.tsx",
    "BpConnecting",
    {
      "react/jsx-runtime": { jsx, jsxs: jsx },
      "react-dom": { createPortal: (body) => body },
      "lucide-react": {},
      "@/components/custom-artwork": {},
      "@/components/title-logo": { TitleLogo: () => null },
      "@/components/anime-hero/use-hero-logos": { useHeroLogos: () => ({}) },
      "@/hooks/use-media": { useMedia: () => false },
      "@/lib/player/local-url": { isLocalUrl: () => false },
      "@/lib/player/playback-clock": { usePlaybackFlag: () => false },
      "@/lib/sfx": { SFX: { click() {}, close() {} } },
      "@/lib/title-logo": { useTitleLogo: () => null },
      "../bp-art": { bpCardArt: () => null },
      "../bp-back": back,
      "../bp-i18n": { useBpT: () => (key) => key },
      "../bp-safe-area": { bpOverscan: () => 0 },
      "../bp-tokens": { ensureBigPictureTokens() {} },
      "../use-bp-focus": {
        currentBpFocus: marked,
        setBpFocus: (next) => {
          for (const cell of root.cells) cell.dataset.bpFocus = String(cell === next);
        },
      },
      "./bp-p2p-status": { useBpP2pStatus: () => ({}), bpStageLabel: () => "" },
    },
    { window: keys, document: {}, getComputedStyle: () => ({ direction: "ltr" }) },
  );
  const props = {
    src: { meta: { id: "a" } },
    snap: {},
    onCancel: () => actions.push("return"),
    onRetry: () => actions.push("retry"),
  };
  const press = (key) => {
    const event = Object.assign(new Event("keydown", { cancelable: true }), { key });
    keys.dispatchEvent(event);
    assert.ok(event.defaultPrevented);
  };
  try {
    h.render(props);
    const overlay = h.render({
      ...props,
      snap: { errorCode: "source" },
      failure: { title: "title", detail: "detail", back: "back" },
    });
    assert.equal(overlay["data-bp-overlay"], "true");
    press("Enter");
    press("ArrowRight");
    press("Enter");
    press("ArrowLeft");
    press("Enter");
    press("Escape");
    assert.equal(back.runBpBack(), true);
    assert.deepEqual(actions, ["retry", "return", "retry", "return", "return"]);
  } finally {
    h.unmount();
  }
});

test("a panel owns Back and disarms the stage shortcut until it closes", (t) => {
  let skipped = 0;
  const shell = { panel: null, chromeUp: true, peekChrome: () => skipped++ };
  const jsx = (_, props) => props;
  const mocks = {
    "react/jsx-runtime": { jsx, jsxs: jsx },
    "lucide-react": {},
    "@/lib/sfx": { SFX: { click() {} } },
    "../bp-i18n": { useBpT: () => (key) => key },
    "./bp-player-context": { useBpPlayerOptional: () => shell },
  };
  const next = hookHarness("src/views/big-picture/player/bp-up-next.tsx", "BpUpNext", {
    ...mocks,
    "@/components/icons/play-filled": {},
    "../bp-back": back,
    "../bp-art": { bpBoxCss: () => "" },
    "../bp-safe-area": { bpOverscan: () => 0 },
    "../bp-tokens": {},
  });
  const keys = new EventTarget();
  const skip = hookHarness(
    "src/views/big-picture/player/bp-skip-pill.tsx",
    "BpSkipPill",
    {
      ...mocks,
      "@/components/icons/adskip-icon": {},
      "@/lib/gamepad/store": { useGamepads: () => [] },
      "./bp-up-next": {
        bpSurfaceVars: () => ({}),
        useBpStageRing() {},
        ensureBpPlayerSurfaceTokens() {},
      },
    },
    { window: Object.assign(keys, { setTimeout() {}, clearTimeout() {} }) },
  );
  t.after(() => {
    next.unmount();
    skip.unmount();
  });
  let cancelled = 0;
  const render = () => {
    next.render({
      ep: {},
      visible: true,
      remainingSec: 8,
      leadSec: 10,
      onCancel: () => cancelled++,
    });
    skip.render({ visible: true, segment: null, onUndo() {} });
    keys.dispatchEvent(Object.assign(new Event("keydown"), { key: "MediaFastForward" }));
    return back.runBpBack();
  };
  shell.panel = "processor";
  assert.equal(render(), false);
  assert.deepEqual([cancelled, skipped], [0, 0]);
  shell.panel = null;
  assert.equal(render(), true);
  assert.deepEqual([cancelled, skipped], [1, 1]);
});
