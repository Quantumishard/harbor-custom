import { renderElement } from "./helpers/picker-dom.tsx";
import { desktopWindows } from "./helpers/desktop-windows.ts";
import { turns } from "./helpers/flaky-service.ts";
import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { mockIPC } from "@tauri-apps/api/mocks";
import { act, useEffect, useState } from "react";

Object.assign(globalThis, { __APP_VERSION__: "0.0.0" });
const { HarborErrorBoundary } = await import("../src/components/error-boundary.tsx");
const { useSettings } = await import("../src/lib/settings.tsx");
const { endFilmOfPageBefore } = await import("../src/lib/player/page-before.ts");
const { useWholeWindow } = await import("../src/lib/player/use-whole-window.ts");
const { usePipMode } = await import("../src/views/player/hooks/use-pip-mode.ts");

const OWN = "1600x1000";
const SMALL = "480x320";

/** A film in Harbor on a desktop; without one, Harbor shows a page. */
async function film(
  t: TestContext,
  pipBehavior: "resize" | "native" = "resize",
  /** Harbor shows a page with a broadcast on it. */
  { isDocked = false } = {},
) {
  const windows = desktopWindows(OWN, SMALL);
  const refusals: string[] = [];
  let player!: ReturnType<typeof usePipMode>;
  let setPlays!: (plays: boolean) => void;
  let setIsBroken!: (isBroken: boolean) => void;
  const Film = () => {
    player = usePipMode({ bridgeRef: { current: null }, setChromeHidden() {}, isDocked });
    const [isBroken, set] = useState(false);
    setIsBroken = set;
    if (isBroken) throw new Error("the player broke");
    return null;
  };
  const Harbor = () => {
    const { update } = useSettings();
    const [plays, set] = useState(false);
    setPlays = set;
    useEffect(() => update({ pipBehavior }), [update]);
    useWholeWindow(!plays || isDocked);
    return plays ? <Film /> : null;
  };
  const page = await renderElement(
    <HarborErrorBoundary>
      <Harbor />
    </HarborErrorBoundary>,
  );
  t.after(async () => {
    await page.unmount();
    Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
  });
  const step = async (run: () => unknown) => {
    await act(async () => void run());
    await act(turns);
  };
  const asked: string[] = [];
  let onAsked = (_command: string) => {};
  // Only now: the settings around the film want more of a desktop than its windows.
  mockIPC(
    (command) => {
      asked.push(command);
      onAsked(command);
      if (refusals[0] === command) throw new Error(`no ${refusals.shift()}`);
      return windows.does[command]?.() ?? null;
    },
    { shouldMockEvents: true },
  );
  await step(() => setPlays(true));
  return {
    size: windows.size,
    floats: windows.floats,
    isSmall: () => player.pipMode,
    press: (times = 1) =>
      step(() => {
        for (let time = 0; time < times; time += 1) void player.togglePipMode();
      }),
    leaves: () => step(() => setPlays(false)),
    breaks: () => step(() => setIsBroken(true)),
    /** The new page does this first. */
    isLoadedAnew: (meanwhile: typeof onAsked = () => {}) => {
      onAsked = meanwhile;
      return step(endFilmOfPageBefore);
    },
    asked,
    /** The desktop does not do this one, once. */
    refuses: (command: string) => void refusals.push(command),
    pressesAndLeaves: () =>
      step(() => {
        void player.togglePipMode();
        setPlays(false);
      }),
    /** The way of the close button: use-player-exit.ts gives the window back, then takes the film away. */
    closes: async () => {
      await step(() => player.exitPip());
      await step(() => setPlays(false));
    },
    /** The button in the film's own window (video-pip.tsx). */
    comesHome: () => step(windows.does.pip_window_exit),
    hearsNothing: windows.hearsNothing,
    hearsAgain: () => step(windows.hearsAgain),
  };
}

test("a film closed while it plays small gives the window back once", async (t) => {
  const harbor = await film(t);
  await harbor.press();
  assert.equal(harbor.size(), SMALL);
  await harbor.closes();
  assert.equal(harbor.size(), OWN);
});

test("a film that never played small leaves the window alone", async (t) => {
  const harbor = await film(t);
  await harbor.leaves();
  assert.equal(harbor.size(), OWN);
});

test("a film left while the window still shrinks gives it back too", async (t) => {
  const harbor = await film(t);
  await harbor.pressesAndLeaves();
  assert.equal(harbor.size(), OWN);
});

test("the page that says what went wrong has the whole window", async (t) => {
  t.mock.method(console, "error", () => {});
  const harbor = await film(t);
  await harbor.press();
  await harbor.breaks();
  assert.equal(harbor.size(), OWN);
});

for (const pipBehavior of ["resize", "native"] as const)
  test(`a page that is loaded anew ends the film of the page before: ${pipBehavior}`, async (t) => {
    const harbor = await film(t, pipBehavior);
    await harbor.press();
    await harbor.isLoadedAnew();
    assert.deepEqual([harbor.size(), harbor.floats()], [OWN, false]);
    const { asked } = harbor;
    // Without a film its own window cannot be taken away.
    assert.ok(asked.lastIndexOf("mpv_stop") > asked.lastIndexOf("pip_window_exit"));
  });

test("a film of the page before ends although its window does not go", async (t) => {
  const harbor = await film(t);
  await harbor.press();
  harbor.refuses("pip_window_exit");
  await harbor.isLoadedAnew();
  assert.equal(harbor.size(), OWN);
  assert.ok(harbor.asked.includes("mpv_stop"));
});

test("a film that has begun since is not the one of the page before", async (t) => {
  const harbor = await film(t);
  let now = 0;
  t.mock.method(performance, "now", () => now);
  await harbor.isLoadedAnew((command) => {
    if (command === "window_pip_exit") now = 2_500;
  });
  assert.ok(harbor.asked.includes("window_pip_exit"));
  assert.ok(!harbor.asked.includes("mpv_stop"));
});

test("a small Harbor is whole again when the broadcast on its page goes", async (t) => {
  const harbor = await film(t, "resize", { isDocked: true });
  await harbor.press();
  assert.equal(harbor.size(), SMALL);
  await harbor.leaves();
  assert.equal(harbor.size(), OWN);
});

test("after a small window that did not come the next press asks for it again", async (t) => {
  t.mock.method(console, "warn", () => {});
  const harbor = await film(t);
  harbor.refuses("window_pip_enter");
  await harbor.press();
  assert.equal(harbor.isSmall(), false);
  await harbor.press();
  assert.equal(harbor.size(), SMALL);
});

test("a small window that did not come does not undo the wish that came after it", async (t) => {
  t.mock.method(console, "warn", () => {});
  const harbor = await film(t);
  harbor.refuses("window_pip_enter");
  await harbor.press(3);
  assert.equal(harbor.size(), SMALL);
  await harbor.leaves();
  assert.equal(harbor.size(), OWN);
});

test("a second press that comes before the page has heard of the first gives the window back", async (t) => {
  const harbor = await film(t);
  harbor.hearsNothing();
  await harbor.press();
  await harbor.press();
  await harbor.hearsAgain();
  assert.equal(harbor.size(), OWN);
  assert.equal(harbor.isSmall(), false);
});

test("three quick presses leave Harbor small, and it is whole again without the film", async (t) => {
  const harbor = await film(t);
  await harbor.press(3);
  assert.equal(harbor.size(), SMALL);
  await harbor.leaves();
  assert.equal(harbor.size(), OWN);
});

test("three quick presses leave the film in its own window, which goes with it", async (t) => {
  const harbor = await film(t, "native");
  await harbor.press(3);
  assert.equal(harbor.floats(), true);
  await harbor.leaves();
  assert.equal(harbor.floats(), false);
});

test("after three quick presses the next one brings the film home", async (t) => {
  const harbor = await film(t, "native");
  await harbor.press(3);
  await harbor.press();
  assert.equal(harbor.floats(), false);
  assert.equal(harbor.isSmall(), false);
});

test("a film that came home from its own window can be sent out again", async (t) => {
  const harbor = await film(t, "native");
  await harbor.press();
  await harbor.comesHome();
  assert.equal(harbor.isSmall(), false);
  await harbor.press();
  assert.equal(harbor.floats(), true);
});

test("a film in a window of its own takes that window along", async (t) => {
  const harbor = await film(t, "native");
  await harbor.press();
  assert.equal(harbor.floats(), true);
  await harbor.leaves();
  assert.equal(harbor.floats(), false);
  assert.equal(harbor.size(), OWN);
});
