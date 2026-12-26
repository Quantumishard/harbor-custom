import assert from "node:assert/strict";
import test from "node:test";
import type { ReactNode } from "react";
import { act } from "./helpers/picker-dom.tsx";
import {
  keepsTheKeys,
  left,
  named,
  onTop,
  openWindow,
  press,
  settle,
} from "./helpers/window-keys.tsx";

const none = () => {};
globalThis.fetch = () => new Promise(() => {});
globalThis.Image = window.Image;

const { AddonInstallModal } = await import("@/views/addons/install-modal");
const { OrganizeAddonsPage } = await import("@/views/addons/organize/page");
const { KidsLearnZone } = await import("@/views/kids/learn/learn-zone");
const { KidsPlayZone } = await import("@/views/kids/play/play-zone");
const { CurfewLockdown } = await import("@/components/curfew-guard");
const { LeaveForLive } = await import("@/components/together-leave-for-live-modal");
const { OnboardingModal } = await import("@/components/onboarding");
const { OnboardingProvider } = await import("@/lib/onboarding");
const { inApp } = await import("./helpers/in-app.tsx");
const { SettingsProvider } = await import("@/lib/settings");

const over = () => document.querySelector<HTMLElement>('[role="dialog"]')!;

test("installing an add-on keeps the keys and starts on its address", () =>
  keepsTheKeys(
    (close) => (
      <AddonInstallModal
        mode={{ kind: "install", url: "" }}
        onInstall={async () => null}
        onClose={close}
      />
    ),
    /manifest\.json/,
  ));

test("managing an add-on starts on its setup page", () =>
  keepsTheKeys(
    (close) => (
      <AddonInstallModal
        mode={{
          kind: "manage",
          existing: { id: "a", name: "A", transportUrl: "https://example.com/manifest.json" },
        }}
        onInstall={async () => null}
        onClose={close}
      />
    ),
    "Open setup page",
  ));

/** A window over the whole page: the keys start on `first`, stay, and `back` times Back closes it. */
async function wholePage(draw: (close: () => void) => ReactNode, first: RegExp) {
  const view = await openWindow(draw);
  assert.ok(over()?.getAttribute("aria-label"), "it says that it is a window, and which");
  assert.match(named(), first);
  for (const key of ["ArrowDown", "ArrowUp"])
    for (let i = 0; i < 8; i++) {
      await press(key);
      assert.ok(over().contains(document.activeElement), `the keys are on "${named()}"`);
    }
  return view;
}

const closed = (view: Awaited<ReturnType<typeof openWindow>>) => {
  assert.equal(view.times(), 1);
  assert.equal(left, 0);
  assert.equal(document.activeElement === view.opener, true, `the keys are on "${named()}"`);
};

test("the order of the add-ons keeps the keys, and Back closes its backups first", async () => {
  const view = await wholePage(
    (close) => inApp(<OrganizeAddonsPage authKey="key" onSaved={none} onClose={close} />),
    /^Back to addons$/,
  );
  try {
    const backups = [...over().querySelectorAll("button")].find((b) =>
      b.textContent?.startsWith("Backups"),
    )!;
    await act(() => backups.focus());
    await press("Enter");
    await press("Escape");
    assert.equal(view.times(), 0);
    assert.equal(document.activeElement === backups, true, `the keys are on "${named()}"`);
    await press("Escape");
    closed(view);
  } finally {
    await view.unmount();
  }
});

for (const [name, draw, first] of [
  ["Play Zone", (close: () => void) => <KidsPlayZone onClose={close} />, /Games/],
  ["Learn Lagoon", (close: () => void) => <KidsLearnZone onClose={close} />, /cards \+ quiz/],
] as const)
  test(`${name} starts on its first card, and Back goes one step at a time`, async () => {
    const view = await wholePage(draw, first);
    try {
      const card = [...over().querySelectorAll<HTMLElement>("button")].at(-1)!;
      await act(() => card.focus());
      await press("Enter");
      assert.ok(over().contains(document.activeElement), `the keys are on "${named()}"`);
      assert.notEqual(named(), "Back");
      await press("Escape");
      assert.equal(view.times(), 0);
      assert.match(named(), first);
      await press("Escape");
      closed(view);
    } finally {
      await view.unmount();
    }
  });

test("the end of a child's time cannot be closed with the keys", async () => {
  const profile = { id: "k", name: "K", kid: {} } as never;
  const view = await wholePage(
    () => <CurfewLockdown profile={profile} onUnlock={none} onSwitch={none} />,
    /^Switch profile$/,
  );
  try {
    await press("Escape");
    assert.ok(over());
    assert.equal(left, 0);
    assert.equal(named(), "Switch profile");
  } finally {
    await view.unmount();
  }
});

test("leaving a party for Live TV starts on staying, and a held Enter does not leave", async () => {
  let leaves = 0;
  const draw = (close: () => void) => (
    <LeaveForLive name="News" onLeave={() => void leaves++} onStay={close} />
  );
  await keepsTheKeys(draw, "Stay in party");
  const view = await openWindow(draw);
  try {
    const held = new KeyboardEvent("keydown", {
      key: "Enter",
      repeat: true,
      bubbles: true,
      cancelable: true,
    });
    await act(() => document.activeElement!.dispatchEvent(held));
    assert.equal(leaves, 0);
    await press("Enter");
    assert.equal(leaves, 0);
    assert.equal(view.times(), 1);
  } finally {
    await view.unmount();
  }
});

test("Tab wraps both ways inside the Live TV question", async () => {
  const view = await openWindow((close) => (
    <LeaveForLive name="News" onLeave={none} onStay={close} />
  ));
  try {
    const [stay, leave] = over().querySelectorAll("button:not([data-tv-modal-close])");
    const tab = async (shiftKey: boolean, expected: Element) => {
      const key = new KeyboardEvent("keydown", {
        key: "Tab",
        shiftKey,
        bubbles: true,
        cancelable: true,
      });
      await act(() => document.activeElement!.dispatchEvent(key));
      assert.equal(key.defaultPrevented, true);
      assert.equal(document.activeElement, expected);
    };
    assert.equal(document.activeElement, stay);
    await tab(true, leave);
    await tab(false, stay);
    view.opener.focus();
    await tab(false, stay);
  } finally {
    await view.unmount();
  }
});

test("Enter still answers the question about Live TV for somebody with a mouse", async () => {
  let leaves = 0;
  const view = await openWindow((close) => (
    <LeaveForLive name="News" onLeave={() => void leaves++} onStay={close} />
  ));
  try {
    window.dispatchEvent(new Event("pointerdown"));
    view.opener.focus();
    await act(() =>
      view.opener.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })),
    );
    assert.equal(leaves, 1);
  } finally {
    await view.unmount();
  }
});

test("the first start takes the keys after its picture, and Back goes one step back", async () => {
  localStorage.clear();
  const view = await openWindow(() => (
    <SettingsProvider>
      <OnboardingProvider>
        <OnboardingModal />
      </OnboardingProvider>
    </SettingsProvider>
  ));
  try {
    assert.ok(onTop()?.getAttribute("aria-label"));
    assert.equal(document.querySelectorAll("[role='dialog']").length, 1, "said once, not twice");
    await press("Escape");
    assert.equal(left, 0);
    await settle(2700);
    await settle();
    assert.equal(named(), "Continue");
    await press("Escape");
    assert.equal(left, 0);
    await press("Enter");
    assert.equal(named(), "Get Started");
    for (let i = 0; i < 6; i++) {
      await press("ArrowUp");
      assert.ok(onTop()!.contains(document.activeElement), `the keys are on "${named()}"`);
    }
    await press("Escape");
    const texts = [...onTop()!.querySelectorAll("button")].map((b) => b.textContent);
    assert.ok(texts.includes("Continue") && !texts.includes("Get Started"));
    assert.equal(left, 0);
  } finally {
    await view.unmount();
  }
});
