import assert from "node:assert/strict";
import test from "node:test";
import * as mapping from "../src/lib/gamepad/mapping.ts";
import * as dock from "../src/lib/player/docked-navigation.ts";
import { hookHarness } from "./helpers/hook-harness.ts";

const settings = {
  controllerSupportEnabled: true,
  controllerBackgroundInput: false,
  controllerDeadzone: 0.3,
  controllerRepeatMs: 100,
  controllerInitialDelayMs: 400,
};

test("a gamepad leads through the pages unless a film has Harbor's window", async () => {
  const heard: string[] = [];
  let player: object | null = null;
  let says!: (event: object) => void;
  class Key extends Event {
    key: string;
    constructor(type: string, { key }: { key: string }) {
      super(type);
      this.key = key;
    }
  }
  const hook = hookHarness(
    "src/lib/gamepad/use-gamepad.ts",
    "useGamepad",
    {
      "@tauri-apps/api/core": { invoke: async () => [] },
      "@tauri-apps/api/event": {
        listen: async (_name: string, hear: typeof says) => {
          says = hear;
          return () => {};
        },
      },
      "@/lib/remote/inject-host-nav": {
        injectHostNav: (way: string) => heard.push(`page: ${way}`),
      },
      "@/lib/tauri-unlisten": { makeSafeTauriUnlisten: (off: unknown) => off },
      "@/lib/player/docked-navigation": dock,
      "@/lib/settings": { useSettings: () => ({ settings }) },
      "@/lib/view": { useView: () => ({ player }) },
      "@/lib/keyboard-navigation": {
        dispatchTvNav: (way: string) => heard.push(`page: ${way}`),
      },
      "./capture": { isGamepadCaptured: () => false },
      "./store": { publishGamepads() {} },
      "./live": { resetLiveGamepad() {}, setLiveAxis() {}, setLiveButton() {} },
      "./web-source": { startWebGamepadSource: () => () => {} },
      "./mapping": mapping,
    },
    {
      window: {
        __TAURI_INTERNALS__: {},
        addEventListener() {},
        removeEventListener() {},
        dispatchEvent: (event: Event) => {
          if (event instanceof Key && event.type === "keydown") heard.push(`film: ${event.key}`);
        },
      },
      document: {
        activeElement: null,
        documentElement: { hasAttribute: () => false },
        querySelector: () => null,
      },
      KeyboardEvent: Key,
    },
  );
  for (const film of [null, { meta: {} }, { meta: {}, pipDocked: true }]) {
    player = film;
    hook.render();
    says({ payload: { kind: "button", button: "east", pressed: true } });
  }
  hook.unmount();
  assert.deepEqual(heard, ["page: back", "film: Escape", "page: back"]);
});
