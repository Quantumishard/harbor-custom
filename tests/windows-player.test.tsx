import assert from "node:assert/strict";
import test from "node:test";
import { act, renderElement } from "./helpers/picker-dom.tsx";
import { keepsTheKeys, left, named, openWindow, press, settle } from "./helpers/window-keys.tsx";

const none = () => {};
globalThis.fetch = () => new Promise(() => {});
globalThis.Image = window.Image;

const { DvrModal } = await import("@/components/player/dvr-modal");
const { DvrProvider } = await import("@/lib/dvr/provider");
const { WatchLocalModal } = await import("@/components/player/watch-local-modal");
const { closeWatchLocalConfirm, openWatchLocalConfirm } =
  await import("@/lib/player/watch-local-confirm");
const { CastErrorModal } = await import("@/views/player/cast-error-modal");
const { ExitConfirm } = await import("@/components/player/cast-modal/exit-confirm");
const { CastModal } = await import("@/components/player/cast-modal");
const { sharedLists } = await import("@/lib/custom-lists");
const { inApp } = await import("./helpers/in-app.tsx");

test("recording a channel keeps the keys and starts on what to record", () =>
  keepsTheKeys(
    (close) => (
      <DvrProvider>
        <DvrModal
          open
          onClose={close}
          url="https://example.com/live"
          channelName="News"
          channelLogo={null}
          currentProgram={null}
          nextProgram={null}
        />
      </DvrProvider>
    ),
    /min|hour/i,
  ));

test("the message about a failed cast keeps the keys", () =>
  keepsTheKeys(
    (close) => <CastErrorModal error={{ title: "No answer", message: "…" }} onDismiss={close} />,
    "Got it",
  ));

test("leaving the video for its page starts on watching on", () =>
  keepsTheKeys((close) => <ExitConfirm onCancel={close} onConfirm={none} />, "Keep watching"));

/** The question which copy to play, asked by the button that plays. */
function asks(chosen: string[]) {
  return (close: () => void) => {
    queueMicrotask(() =>
      openWatchLocalConfirm({
        title: "Dune",
        onChoose: (choice) => {
          chosen.push(choice);
          close();
        },
      }),
    );
    return <WatchLocalModal />;
  };
}

test("Enter plays the copy that has the keys, and a held one plays none", async () => {
  const chosen: string[] = [];
  const view = await openWindow(asks(chosen));
  try {
    await settle();
    assert.equal(named(), "Watch my local copy");
    await act(() =>
      document.activeElement!.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          repeat: true,
          bubbles: true,
          cancelable: true,
        }),
      ),
    );
    assert.deepEqual(chosen, []);
    for (let i = 0; i < 6; i++) await press("ArrowUp");
    await press("ArrowDown");
    assert.equal(named(), "Stream / addons");
    await press("Enter");
    assert.deepEqual(chosen, ["stream"]);
    assert.equal(left, 0);
  } finally {
    closeWatchLocalConfirm();
    await view.unmount();
  }
});

const meta = { id: "tt1", type: "movie", name: "Dune" } as never;

test("Back in the player's library closes an open list first, then the library", async () => {
  const button = (name: string) =>
    [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find(
      (b) => (b.getAttribute("aria-label") || b.textContent) === name,
    );
  const view = await openWindow((close) =>
    inApp(<CastModal open onClose={close} meta={meta} tmdbKey={null} />),
  );
  try {
    await act(() => button("Library")!.click());
    await settle();
    await act(() => button("My lists")!.click());
    await act(() => void sharedLists.createList("Rainy days"));
    const list = [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find((b) =>
      b.textContent?.includes("Rainy days"),
    );
    await act(() => list!.focus());
    await press("Enter");
    assert.ok(button("Back to lists"));
    assert.equal(named(), "Back to lists");
    await press("Escape");
    assert.ok(!button("Back to lists") && button("My lists"), "the list is closed");
    assert.match(named(), /Rainy days/, "the keys are on the list that was open");
    await press("Escape");
    assert.ok(!button("My lists") && button("Library"), "the library is closed");
    assert.equal(view.times(), 0);
    await press("Escape");
    assert.equal(view.times(), 1);
    assert.equal(left, 0);
  } finally {
    await view.unmount();
  }
});

for (const keys of [true, false])
  test(`Back closes only the window for a new list over the library, arrow keys ${keys ? "on" : "off"}`, async () => {
    const button = (name: string) =>
      [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find(
        (b) => (b.getAttribute("aria-label") || b.textContent) === name,
      );
    let closed = 0;
    const cast = () =>
      inApp(<CastModal open onClose={() => closed++} meta={meta} tmdbKey={null} />);
    const view = keys ? await openWindow(cast) : await renderElement(cast());
    const isOpen = () => !!document.querySelector('[aria-label="New list"]');
    try {
      await act(() => button("Library")!.click());
      await settle();
      await act(() => button("My lists")!.click());
      await act(() => (button("New list") ?? button("Create new list"))!.click());
      await settle();
      assert.ok(isOpen());
      await press("Escape");
      assert.ok(!isOpen(), "the window is closed");
      assert.ok(button("My lists"), "the library stays");
      await press("Escape");
      assert.ok(!button("My lists"), "then the library closes");
      assert.equal(closed, 0);
      assert.equal(left, 0);
    } finally {
      await view.unmount();
    }
  });
