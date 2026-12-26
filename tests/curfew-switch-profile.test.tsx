import assert from "node:assert/strict";
import test from "node:test";
import { useState } from "react";
import { act, renderElement } from "./helpers/picker-dom.tsx";
import { click, left, named, openWindow, press, settle } from "./helpers/window-keys.tsx";

Object.assign(globalThis, { __APP_VERSION__: "0.0.0", self: window });
const { CurfewGuard } = await import("@/components/curfew-guard");
const { ProfilePickerModal } = await import("@/components/profile-picker/picker-modal");
const { useProfiles } = await import("@/lib/profiles");
const { saveCurfew } = await import("@/lib/curfew");
const { hashProfilePassword } = await import("@/lib/profile-password");
const { inApp } = await import("./helpers/in-app.tsx");
globalThis.fetch = () => new Promise(() => {});

const PIN = await hashProfilePassword("1234");
let app: ReturnType<typeof useProfiles>;
function Reads() {
  app = useProfiles();
  return null;
}

/** A child whose time is up, in a home with one grown-up. */
function seed(child: { passwordHash?: string; parentPinHash?: string }) {
  const { passwordHash = null, parentPinHash = null } = child;
  const person = { avatar: null, color: "#888888", createdAt: 1 };
  const kid = { age: 7, curfewMinutes: 1, parentPinHash };
  const profiles = [
    { ...person, id: "parent", name: "Parent", isPrimary: true, kid: null, passwordHash: null },
    { ...person, id: "child", name: "Child", kid, passwordHash },
  ];
  localStorage.setItem("harbor.profiles.v1", JSON.stringify({ profiles, activeId: "child" }));
  const now = new Date();
  const date = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
  saveCurfew("child", { date, seconds: 60, unlocked: false });
}

function TimesUp({ child }: { child: Parameters<typeof seed>[0] }) {
  useState(() => seed(child));
  return inApp(
    <>
      <ProfilePickerModal />
      <CurfewGuard />
      <Reads />
    </>,
  );
}

async function timesUp(child: Parameters<typeof seed>[0] = {}) {
  const view = await openWindow(() => <TimesUp child={child} />);
  await settle();
  return view;
}

/** The window one sees: the highest layer, and of two as high the later one. */
function seen(): string {
  const height = (box: Element) =>
    Number(/z-\[(\d+)\]/.exec(box.closest(".fixed")!.className)?.[1] ?? 0);
  const boxes = [...document.querySelectorAll('[role="dialog"]')];
  const top = boxes.reduce((best, box) => (height(box) >= height(best) ? box : best));
  return top.getAttribute("aria-label")!;
}

test("the list of profiles opened from the time's-up page lies on top of it, with the keys", async () => {
  const view = await timesUp();
  try {
    assert.equal(seen(), "Time's up!");
    await click("Switch profile");
    assert.equal(seen(), "Choose a profile");
    const list = document.querySelector("[data-profile-picker]")!;
    for (let i = 0; i < 6; i++) {
      await press("ArrowDown");
      assert.ok(list.contains(document.activeElement), `the keys are on "${named()}"`);
    }
  } finally {
    await view.unmount();
  }
});

test("Back in that list, and its close button, lead to the time's-up page, never past it", async () => {
  const view = await timesUp();
  try {
    for (const leave of [() => press("Escape"), () => click("Close"), () => click(/Child/)]) {
      await click("Switch profile");
      await leave();
      assert.equal(seen(), "Time's up!");
      assert.equal(app.activeId, "child");
      assert.equal(app.pickerOpen, false);
    }
    assert.equal(left, 0);
  } finally {
    await view.unmount();
  }
});

test("the time's-up page covers a list that was opened from anywhere else", async () => {
  const view = await timesUp();
  try {
    await act(() => app.openPicker({ kind: "list" }));
    await settle();
    assert.equal(seen(), "Time's up!");
    // Asked for from the page itself, the list that already lay below comes up.
    await click("Switch profile");
    assert.equal(seen(), "Choose a profile");
    await press("ArrowDown");
    const list = document.querySelector("[data-profile-picker]")!;
    assert.ok(list.contains(document.activeElement), `the keys are on "${named()}"`);
    await press("Escape");
    assert.equal(seen(), "Time's up!");
    await act(() => app.openPicker({ kind: "list" }));
    await settle();
    assert.equal(seen(), "Time's up!");
  } finally {
    await view.unmount();
  }
});

test("another profile still asks for the parent PIN, in sight, and only then takes the page away", async () => {
  const view = await timesUp({ parentPinHash: PIN });
  try {
    await click("Switch profile");
    await click(/Parent/);
    assert.equal(seen(), "Grown-ups only");
    assert.equal(app.activeId, "child");
    await press("Escape");
    assert.equal(seen(), "Choose a profile");
    assert.equal(app.activeId, "child");
    await click(/Parent/);
    for (const digit of "1234") await click(digit);
    await settle();
    assert.equal(app.activeId, "parent");
    assert.equal(document.querySelector('[role="dialog"]') === null, true);
  } finally {
    await view.unmount();
  }
});

test("Back leads to the time's-up page with the arrow keys turned off, too", async () => {
  const view = await renderElement(<TimesUp child={{}} />);
  try {
    await settle();
    // It already lies below, as after a start of Harbor.
    await act(() => app.openPicker({ kind: "list" }));
    await settle();
    await click("Switch profile");
    await press("Escape");
    assert.equal(seen(), "Time's up!");
  } finally {
    await view.unmount();
  }
});

test("a child whose own profile is locked comes back to the time's-up page as well", async () => {
  const view = await timesUp({ passwordHash: PIN });
  try {
    await click("Switch profile");
    assert.equal(seen(), "Choose a profile");
    await press("Escape");
    assert.equal(seen(), "Time's up!");
    assert.equal(app.activeId, "child");
  } finally {
    await view.unmount();
  }
});

test("a list that comes by itself later lies under the time's-up page again", async () => {
  const view = await timesUp();
  try {
    await click("Switch profile");
    await click(/Child/);
    localStorage.setItem(
      "harbor.settings.shared",
      JSON.stringify({ profilePromptInterval: "15m" }),
    );
    localStorage.setItem("harbor.profile.lastSelectAt", "1");
    await act(() => window.dispatchEvent(new Event("focus")));
    await settle();
    assert.equal(app.pickerOpen, true);
    assert.equal(seen(), "Time's up!");
  } finally {
    await view.unmount();
  }
});
