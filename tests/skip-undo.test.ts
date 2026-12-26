import assert from "node:assert/strict";
import test from "node:test";
import { hookHarness } from "./helpers/hook-harness.ts";
import * as hotkeys from "../src/lib/hotkeys.ts";
import * as interactionLock from "../src/lib/player/interaction-lock.ts";
import {
  resolveSkipPillProgress,
  resolveSkipPillWindowMs,
  resolveSkipPillWindowProgress,
} from "../src/lib/skip-intro/pill-progress";

function harness(position: { at: number }, settings: Record<string, unknown>) {
  const segment = { kind: "intro", startSec: 10, endSec: 90, source: "chapters" };
  const listeners: Array<(e: any) => void> = [];
  const window = {
    setTimeout: () => 0,
    clearTimeout() {},
    setInterval: () => 0,
    clearInterval() {},
    addEventListener: (type: string, fn: (e: any) => void) => {
      if (type === "keydown") listeners.push(fn);
    },
    removeEventListener: (type: string, fn: (e: any) => void) => {
      const i = listeners.indexOf(fn);
      if (type === "keydown" && i >= 0) listeners.splice(i, 1);
    },
  };
  const document = {
    querySelector: (selector: string) =>
      selector === "[data-harbor-player]" ? { getAttribute: () => null } : null,
    hasFocus: () => true,
  };
  const h = hookHarness(
    "src/views/player/skip-pill-container.tsx",
    "SkipPillContainer",
    {
      "react/jsx-runtime": { jsx: (_type: any, props: any) => props },
      "@/lib/player/playback-clock": {
        usePlaybackSample: (_active: boolean, select: (pos: number) => number | null) =>
          select(position.at),
        getPlaybackPosition: () => position.at,
      },
      "@/components/player/skip-pill": { SkipPill() {} },
      "@/views/big-picture/player/bp-skip-pill": { BpSkipPill() {} },
      "@/lib/hotkeys": hotkeys,
      "@/lib/player/interaction-lock": interactionLock,
      "@/lib/skip-intro": {
        activeSegment: (_s: any, at: number) => (at >= 10 && at < 90 ? segment : null),
        resolveSkipPillProgress,
        resolveSkipPillWindowMs,
        resolveSkipPillWindowProgress,
      },
      "@/lib/settings": {
        useSettings: () => ({
          settings: {
            nextEpisodeLeadSec: 0,
            showSkipButton: true,
            skipButtonHideSec: 0,
            hotkeys: {},
            ...settings,
          },
        }),
      },
    },
    { window, setTimeout: () => 0, clearTimeout() {} },
  );
  const press = (key: string, shiftKey = false) => {
    (globalThis as any).document = document;
    try {
      for (const fn of listeners) {
        fn({
          key,
          code: `Key${key.toUpperCase()}`,
          ctrlKey: false,
          shiftKey,
          altKey: false,
          metaKey: false,
          repeat: false,
          isComposing: false,
          target: null,
          getModifierState: () => false,
          composedPath: () => [],
          preventDefault() {},
        });
      }
    } finally {
      delete (globalThis as any).document;
    }
  };
  return { h, segment, press };
}

test("a manual skip offers Undo, which seeks back and keeps the Skip button", () => {
  const position = { at: 20 };
  const seeks: number[] = [];
  const { h, segment } = harness(position, {});
  const args = { skipSegments: [segment], durationSec: 1800, onSkip: (s: number) => seeks.push(s) };
  let props = h.render(args);
  assert.equal(props.onUndo, undefined, "nothing to undo before a skip");
  props.onSkip();
  assert.deepEqual(seeks, [90]);
  position.at = 90;
  props = h.render(args);
  assert.equal(typeof props.onUndo, "function");
  props.onUndo();
  assert.deepEqual(seeks, [90, 20], "undo returns to where the skip was pressed");
  position.at = 20;
  props = h.render(args);
  assert.equal(props.onUndo, undefined, "undo is single-use");
  assert.equal(props.segment, segment, "the Skip button is offered again");
});

test("the skip hotkeys skip the active segment and undo it", () => {
  const position = { at: 30 };
  const seeks: number[] = [];
  const { h, segment, press } = harness(position, {});
  const args = { skipSegments: [segment], durationSec: 1800, onSkip: (s: number) => seeks.push(s) };
  h.render(args);
  press("j");
  assert.deepEqual(seeks, [], "other keys do nothing");
  press("K", true);
  assert.deepEqual(seeks, [], "undo does nothing before a skip");
  press("k");
  assert.deepEqual(seeks, [90]);
  position.at = 90;
  assert.equal(typeof h.render(args).onUndo, "function");
  press("K", true);
  assert.deepEqual(seeks, [90, 30], "the undo hotkey jumps back");
  position.at = 30;
  assert.equal(h.render(args).onUndo, undefined, "the undo hotkey is single-use");
  h.unmount();
});

test("an auto-skip also offers Undo", () => {
  const position = { at: 0 };
  const seeks: number[] = [];
  const { h, segment } = harness(position, { autoSkipIntro: true });
  const args = { skipSegments: [segment], durationSec: 1800, onSkip: (s: number) => seeks.push(s) };
  h.render(args);
  position.at = 12;
  h.render(args);
  assert.deepEqual(seeks, [90]);
  position.at = 90;
  const props = h.render(args);
  props.onUndo();
  assert.deepEqual(seeks, [90, 12]);
});
