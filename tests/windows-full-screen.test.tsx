import assert from "node:assert/strict";
import test from "node:test";
import { useState, type ReactNode } from "react";
import { act } from "./helpers/picker-dom.tsx";
import { left, named, openWindow, press, settle } from "./helpers/window-keys.tsx";

Object.assign(globalThis, { __APP_VERSION__: "0.0.0", self: window });
const { EmbedViewportRoot, openEmbedViewport } = await import("@/components/embed-viewport");
const { ErrorView, showHarborError } = await import("@/components/error-view");
const { InstallerViewportRoot, openInstallerViewport } =
  await import("@/components/installer-viewport");
const { CurfewLockdown } = await import("@/components/curfew-guard");
const { GuideModal } = await import("@/components/search/guide-modal");
const { inApp } = await import("./helpers/in-app.tsx");
globalThis.fetch = () => new Promise(() => {});

test("a page inside Harbor keeps the keys until Back closes it", async () => {
  const view = await openWindow(() => <EmbedViewportRoot />);
  try {
    await act(() => openEmbedViewport("https://example.com", "Example"));
    const box = document.querySelector('[role="dialog"]')!;
    assert.ok(box?.getAttribute("aria-label"));
    await press("ArrowDown");
    assert.ok(box.contains(document.activeElement), `the keys are on "${named()}"`);
    await press("Escape");
    assert.equal(document.querySelector('[role="dialog"]') === null, true);
    assert.equal(left, 0);
  } finally {
    await view.unmount();
  }
});

test("the page that says what went wrong keeps the keys, and Back takes it away", async () => {
  const view = await openWindow(() => <ErrorView />);
  try {
    await act(() => showHarborError({ title: "Broken", message: "It broke.", code: "test" }));
    const box = document.querySelector('[role="dialog"]')!;
    assert.ok(box?.getAttribute("aria-label"));
    await press("ArrowDown");
    assert.ok(box.contains(document.activeElement), `the keys are on "${named()}"`);
    await press("Escape");
    assert.equal(document.querySelector('[role="dialog"]') === null, true);
    assert.equal(left, 0);
  } finally {
    await view.unmount();
  }
});

test("the setup page of an add-on keeps the keys until Back closes it", async () => {
  const view = await openWindow(() => <InstallerViewportRoot />);
  try {
    await act(() => openInstallerViewport("https://example.com/configure", "Example"));
    await settle();
    const box = document.querySelector('[role="dialog"]')!;
    assert.ok(box?.getAttribute("aria-label"));
    assert.match(named(), /^stremio:/);
    for (let i = 0; i < 6; i++) {
      await press("ArrowDown");
      assert.ok(box.contains(document.activeElement), `the keys are on "${named()}"`);
    }
    await press("Escape");
    assert.equal(document.querySelector('[role="dialog"]') === null, true);
    assert.equal(left, 0);
  } finally {
    await view.unmount();
  }
});

test("the TV guide keeps the keys until Back closes it", async () => {
  const view = await openWindow((close) => inApp(<GuideModal onClose={close} />));
  try {
    const box = document.querySelector('[role="dialog"]')!;
    assert.ok(box?.getAttribute("aria-label"));
    for (let i = 0; i < 6; i++) {
      await press("ArrowDown");
      assert.ok(box.contains(document.activeElement), `the keys are on "${named()}"`);
    }
    await press("Escape");
    assert.equal(view.times(), 1);
    assert.equal(left, 0);
    assert.equal(document.activeElement === view.opener, true);
  } finally {
    await view.unmount();
  }
});

const none = () => {};
let show: (on: boolean) => void = none;
function Later({ children }: { children: ReactNode }) {
  const [on, set] = useState(false);
  show = set;
  return on ? children : null;
}

for (const [what, page, come] of [
  [
    "the error page",
    <ErrorView />,
    () => showHarborError({ title: "Broken", message: "It broke.", code: "test" }),
  ],
  [
    "the end of a child's time",
    <Later>
      <CurfewLockdown
        profile={{ id: "k", name: "K", kid: {} } as never}
        onUnlock={none}
        onSwitch={none}
      />
    </Later>,
    () => show(true),
  ],
] as const)
  test(`${what} takes the keys out of a field of the window below it`, async () => {
    const view = await openWindow(() =>
      inApp(
        <>
          <div role="dialog" aria-modal="true" aria-label="Below" data-tv-focus-scope>
            <input id="field" type="text" />
            <button type="button">Below</button>
          </div>
          {page}
        </>,
      ),
    );
    try {
      await act(() => document.getElementById("field")!.focus());
      await act(come);
      await settle();
      await press("ArrowDown");
      const top = [...document.querySelectorAll('[role="dialog"]')].at(-1)!;
      assert.notEqual(top.getAttribute("aria-label"), "Below");
      assert.ok(top.contains(document.activeElement), `the keys are on "${named()}"`);
    } finally {
      await view.unmount();
    }
  });
