// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import * as React from "react";
import { emptySnapshot } from "../src/lib/player/bridge.ts";
import * as leave from "../src/lib/player/leave-confirm.ts";
import { resolveStreamPillVariant } from "../src/views/player/hooks/use-stream-pill.ts";
import { evaluateModule, withDomPage, type DomPage } from "./helpers/module-dom.ts";

const h = React.createElement;
const Nothing = () => null;

async function withCard(
  run: (page: DomPage, calls: string[]) => Promise<void>,
  error: object = { status: 0, host: "example" },
) {
  await withDomPage(async (page) => {
    const { SourceErrorCard } = evaluateModule("src/views/player/source-error-card.tsx", {
      "lucide-react": {
        ListVideo: Nothing,
        RotateCcw: Nothing,
        ServerCrash: Nothing,
        WifiOff: Nothing,
      },
      "@/lib/i18n": { useT: () => (text: string) => text },
      "@/components/tv-modal-close": evaluateModule("src/components/tv-modal-close.tsx", {
        "@/lib/keyboard-navigation": {},
      }),
    });
    const calls: string[] = [];
    await page.render(
      h(
        "div",
        null,
        h("button", null, "behind"),
        h(SourceErrorCard, {
          error,
          onRetry: () => calls.push("retry"),
          onChoose: () => calls.push("choose"),
          onLeave: () => calls.push("leave"),
        }),
        h("button", null, "after"),
      ),
    );
    await run(page, calls);
  });
}
const word = (page: DomPage) => page.document.activeElement?.textContent;
/** jsdom does not move the focus on Tab, so what is left to the browser says "browser". */
async function tab(page: DomPage, shiftKey = false) {
  const event = new KeyboardEvent("keydown", {
    key: "Tab",
    shiftKey,
    bubbles: true,
    cancelable: true,
  });
  await page.act(() => void page.document.activeElement!.dispatchEvent(event));
  return event.defaultPrevented ? word(page) : "browser";
}

test("the failure window has the keys, on its first button, and says what it is", async () => {
  await withCard(async (page) => {
    assert.equal(word(page), "Retry");
    const card = page.document.querySelector('[role="alertdialog"][aria-modal="true"]');
    assert.ok(card?.contains(page.document.activeElement));
    const text = (attr: string) =>
      page.document.getElementById(card!.getAttribute(attr)!)?.textContent;
    assert.equal(text("aria-labelledby"), "This source didn't respond");
    assert.ok(text("aria-describedby")!.length > 0);
  });
});

test("a file that is gone gets other words than one that was refused or never answered", async () => {
  const words = new Set<string>();
  for (const status of [404, 403, 0])
    await withCard(
      async (page) => {
        words.add(page.document.getElementById("source-error-title")!.textContent!);
        if (status) assert.match(page.document.body.textContent!, new RegExp(`HTTP ${status}`));
      },
      { status, host: "example" },
    );
  assert.equal(words.size, 3);
});

test("a link without a video in it is not called one that did not answer", async () => {
  const titles = new Set<string>();
  for (const noVideo of [true, false])
    await withCard(
      async (page) => {
        titles.add(page.document.getElementById("source-error-title")!.textContent!);
        assert.equal(page.document.body.textContent!.includes("No response"), !noVideo);
      },
      { status: 0, host: "example", noVideo },
    );
  assert.equal(titles.size, 2);
});

test("a stream that broke off gets its own words, and no answer nobody gave", async () => {
  const titles = new Set<string>();
  for (const brokeOff of [true, false])
    await withCard(
      async (page) => {
        titles.add(page.document.getElementById("source-error-title")!.textContent!);
        assert.equal(page.document.body.textContent!.includes("No response"), !brokeOff);
      },
      { status: 0, host: "example", brokeOff },
    );
  assert.equal(titles.size, 2);
});

test("Tab stays in the failure window, both ways and from outside", async () => {
  await withCard(async (page) => {
    assert.equal(await tab(page), "browser", "from the first to the second button");
    assert.equal(await tab(page, true), "Choose another source");
    assert.equal(await tab(page), "Retry");
    page.document.querySelector("button")!.focus();
    assert.equal(word(page), "behind");
    assert.equal(await tab(page), "Retry");
    (page.document.activeElement as HTMLElement).blur();
    assert.equal(await tab(page, true), "Choose another source");
  });
});

test("Back on a remote leaves from the failure window", async () => {
  await withCard(async (page, calls) => {
    const back = page.document.querySelector<HTMLElement>(
      "[data-tv-focus-scope] [data-tv-modal-close]",
    );
    await page.act(() => back!.click());
    assert.deepEqual(calls, ["leave"]);
  });
});

test("the note at the top is silent while the failure window says it", () => {
  const input = {
    snap: { ...emptySnapshot, status: "error", errorCode: "decode" } as typeof emptySnapshot,
    dismissed: false,
    pillSuppressed: false,
    pipMode: false,
    showWaiting: false,
    isLocalSrc: false,
    slowLoad: true,
    inRoom: false,
    streamCheckOpen: true,
  };
  assert.equal(resolveStreamPillVariant({ ...input, sourceFailed: false }), "failed");
  assert.equal(resolveStreamPillVariant({ ...input, sourceFailed: true }), null);
});

/** The player's own keys with only what the close key needs. */
async function pressClose(sourceError: { brokeOff?: boolean } | null) {
  let left = 0;
  const own = globalThis.CustomEvent;
  await withDomPage(async (page) => {
    globalThis.CustomEvent = page.window.CustomEvent;
    const mocks: Record<string, unknown> = {
      "@/lib/player/leave-confirm": leave,
      "@/lib/i18n": { useT: () => (text: string) => text },
      "@/lib/settings": {
        useSettings: () => ({
          settings: { playerConfirmLeave: true, playerEscExitsFullscreen: false, hotkeys: {} },
          update() {},
        }),
      },
      "@/lib/hotkeys": {
        effectiveBinding: () => "",
        eventToUnshiftedBinding: () => null,
        digitFromEvent: () => null,
        isPlayerHotkeyTarget: () => true,
        isTypingTarget: () => false,
        createHotkeyMatcher: (e: KeyboardEvent) => (id: string) =>
          id === "playerClose" && e.key === "Escape",
      },
    };
    // What the close key never touches answers to every name with a silent function.
    const silent = () => new Proxy({}, { get: () => () => undefined, has: () => true });
    const { useKeyboardShortcuts } = evaluateModule(
      "src/views/player/hooks/use-keyboard-shortcuts.ts",
      new Proxy(mocks, { get: (t, k: string) => t[k] ?? silent(), has: () => true }) as never,
    );
    const Player = () => {
      useKeyboardShortcuts({
        bridgeRef: { current: null },
        snap: emptySnapshot,
        closePlayer: () => left++,
        sourceError,
        setShowStats() {},
        setShowShortcuts() {},
      });
      return null;
    };
    await page.render(h(Player));
    await page.act(
      () =>
        void page.document.body.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
        ),
    );
  });
  globalThis.CustomEvent = own;
  const asked = leave.getLeaveConfirm().open;
  leave.closeLeaveConfirm();
  return { left, asked };
}

test("the close key leaves a source that never started without promising a saved spot", async () => {
  assert.deepEqual(await pressClose(null), { left: 0, asked: true });
  assert.deepEqual(await pressClose({}), { left: 1, asked: false });
});

test("the close key still asks when a stream broke off after starting", async () => {
  assert.deepEqual(await pressClose({ brokeOff: true }), { left: 0, asked: true });
});
