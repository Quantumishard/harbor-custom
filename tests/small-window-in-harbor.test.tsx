import { wholeHarbor } from "./helpers/whole-harbor.tsx";
import { desktopWindows } from "./helpers/desktop-windows.ts";
import { act } from "./helpers/picker-dom.tsx";
import { settle } from "./helpers/window-keys.tsx";
import "./_indexeddb-stub.ts";
import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { createRoot } from "react-dom/client";
import type { Settings } from "../src/lib/settings/types.ts";

const { exitWindowFullscreen, getWindowFullscreen, setWindowFullscreen, subscribeFullscreen } =
  await import("../src/lib/fullscreen-state.ts");
const { closeLeaveConfirm, getLeaveConfirm } = await import("../src/lib/player/leave-confirm.ts");
const { hasLocalBackCapability } = await import("../src/lib/app-back.ts");
const { VideoPipApp } = await import("../src/views/video-pip.tsx");
const { addLocalEntries, clearLocalLibrary } = await import("../src/lib/local-library.ts");

/** An episode of the series on this PC. */
const ownFile = (episode: number) => ({
  id: `file-${episode}`,
  path: `C:/films/S01E0${episode}.mkv`,
  filename: `S01E0${episode}.mkv`,
  title: "Breaking Bad",
  type: "show" as const,
  season: 1,
  episode,
  tmdbId: 1396,
  imdbId: "tt0903747",
  addedAt: 1,
});

const OWN = "1600x1000";
const SMALL = "480x320";
const SCREEN = "1920x1080";
const EXIT = "Exit Picture in Picture";

async function plays(
  t: TestContext,
  settings: Partial<Settings>,
  { episode = 1, isChild = false } = {},
) {
  const windows = desktopWindows(OWN, SMALL, SCREEN);
  const desktop: Record<string, () => unknown> = {
    ...windows.does,
    mpv_probe: () => ({ available: true }),
  };
  const harbor = await wholeHarbor(t, desktop, settings, { isChild });
  await harbor.wants(episode);
  await harbor.finds();
  await harbor.runs();
  /** A click in the film's own window. */
  const clicksThere = async (button: string) => {
    const there = document.body.appendChild(document.createElement("div"));
    const page = createRoot(there);
    await act(() => page.render(<VideoPipApp />));
    await harbor.click(button);
    await act(() => page.unmount());
    there.remove();
  };
  return { ...harbor, desktop, clicksThere, size: windows.size, floats: windows.floats };
}

/** The same in the small window. */
async function playsSmall(
  t: TestContext,
  settings: Partial<Settings> = {},
  { filledTheScreen = false } = {},
) {
  const harbor = await plays(t, settings);
  if (filledTheScreen) {
    await harbor.press("f");
    assert.equal(harbor.size(), SCREEN);
  }
  await harbor.press("u");
  assert.equal(harbor.size(), SMALL);
  assert.equal(harbor.has(EXIT), true);
  return harbor;
}

/** The same, for a film that filled the screen before. */
async function playsSmallFromFull(t: TestContext, settings: Partial<Settings> = {}) {
  t.after(() => setWindowFullscreen(false));
  return playsSmall(t, settings, { filledTheScreen: true });
}

test("the next episode plays on in the small window, which can still be left", async (t) => {
  const harbor = await playsSmall(t);
  await harbor.click("Next episode");
  assert.equal(harbor.isLooking(), true);
  assert.equal(harbor.size(), SMALL);
  await harbor.finds();
  await harbor.runs();
  assert.equal(harbor.size(), SMALL);
  await harbor.click(EXIT);
  assert.equal(harbor.size(), OWN);
  assert.equal(harbor.has(EXIT), false);
});

test("a next episode without a source has the whole window for its question", async (t) => {
  const harbor = await playsSmall(t);
  await harbor.click("Next episode");
  await harbor.findsNothing();
  assert.match(harbor.text(), /No sources found/);
  assert.equal(harbor.size(), OWN);
});

test("whoever calls the next episode off sees the sources in the whole window", async (t) => {
  const harbor = await playsSmall(t);
  await harbor.click("Next episode");
  await harbor.click("Cancel");
  assert.equal(harbor.size(), OWN);
});

test("a title opened while a film plays small has the whole window", async (t) => {
  const harbor = await playsSmall(t);
  await harbor.opensTitle();
  assert.equal(harbor.has(EXIT), false);
  assert.equal(harbor.size(), OWN);
});

test("the key for full screen fills the screen from the small window", async (t) => {
  const harbor = await playsSmall(t);
  await harbor.press("f");
  assert.equal(harbor.size(), SCREEN);
  assert.equal(harbor.has(EXIT), false);
  await harbor.press("f");
  assert.equal(harbor.size(), OWN);
});

test("the key for full screen fills the screen again when the film did before", async (t) => {
  const harbor = await playsSmallFromFull(t);
  await harbor.press("f");
  assert.equal(harbor.size(), SCREEN);
  assert.equal(harbor.has(EXIT), false);
});

test("Escape in the small window asks to leave the film, not the screen it filled before", async (t) => {
  const harbor = await playsSmallFromFull(t);
  t.after(closeLeaveConfirm);
  await harbor.press("Escape");
  assert.equal(harbor.size(), SMALL);
  assert.equal(getLeaveConfirm().open, true);
});

test("the rest of Harbor hears that the small window does not fill the screen", async (t) => {
  const told: boolean[] = [];
  t.after(subscribeFullscreen(() => told.push(getWindowFullscreen())));
  const harbor = await playsSmallFromFull(t);
  assert.equal(told.at(-1), false);
  await harbor.click(EXIT);
  assert.equal(told.at(-1), true);
});

test("Harbor goes on filling the screen when its film gets a window of its own", async (t) => {
  t.after(() => setWindowFullscreen(false));
  const harbor = await plays(t, { pipBehavior: "native" });
  await harbor.press("f");
  await harbor.press("u");
  assert.deepEqual([harbor.floats(), harbor.size(), getWindowFullscreen()], [true, SCREEN, true]);
});

test("a film in a window of its own is not looked for again", async (t) => {
  const harbor = await plays(t, { pipBehavior: "native", playerConfirmLeave: false });
  await harbor.press("u");
  assert.deepEqual([harbor.floats(), harbor.isLooking()], [true, false]);
  await harbor.opensTitle();
  assert.equal(harbor.floats(), true, "one can look around while it plays");
  await harbor.clicksThere("Back to Harbor");
  assert.deepEqual([harbor.floats(), harbor.showsFilm()], [false, true]);
  await harbor.press("Escape");
  assert.deepEqual([harbor.hasFilm(), harbor.isLooking()], [false, false]);
});

test("whoever stops the film in its own window stays on the page they are on", async (t) => {
  const harbor = await plays(t, { pipBehavior: "native" });
  await harbor.press("u");
  await harbor.opensTitle();
  // Harbor takes a last picture of the film before it goes.
  harbor.desktop.mpv_screenshot_data_url = () => new Promise((done) => setTimeout(done, 300, null));
  await harbor.clicksThere("Stop and close");
  assert.deepEqual([harbor.floats(), harbor.hasFilm(), harbor.showsFilm()], [false, true, false]);
  await settle(300);
  assert.equal(harbor.hasFilm(), false);
});

const WAYS_BACK = {
  "the button of the mouse": () =>
    window.dispatchEvent(new MouseEvent("mousedown", { button: 3, bubbles: true })),
  "the key of a remote": () =>
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "GoBack", bubbles: true })),
};
for (const [way, goesBack] of Object.entries(WAYS_BACK))
  test(`a film in its own window plays on when one goes back a page: ${way}`, async (t) => {
    const harbor = await plays(t, { pipBehavior: "native", tvNavigation: true });
    await harbor.press("u");
    assert.equal(hasLocalBackCapability(), false);
    await harbor.opensTitle();
    assert.match(harbor.text(), /Episode 2/);
    await act(goesBack);
    await settle(2_000);
    assert.doesNotMatch(harbor.text(), /Episode 2/);
    assert.deepEqual([harbor.floats(), harbor.hasFilm()], [true, true]);
  });

test("an own file that is started from a page plays in Harbor, not in the window of the one before", async (t) => {
  addLocalEntries([1, 2].map(ownFile), true);
  t.after(clearLocalLibrary);
  const harbor = await plays(t, { pipBehavior: "native", localPlaybackMode: "local" });
  for (const episode of [2, 1]) {
    await harbor.press("u");
    assert.deepEqual([harbor.showsFilm(), harbor.floats()], [false, true]);
    await harbor.wants(episode);
    assert.equal(harbor.isLooking(), false);
    await harbor.runs();
    assert.deepEqual([harbor.showsFilm(), harbor.floats()], [true, false]);
  }
});

const OWN_KEYS = {
  "the next page of the menu": ["Tab", () => !document.body.textContent!.includes("Episode 2")],
  "the settings": ["s", () => document.querySelector(".hset-category-pages") !== null],
} as const;
const pressesOwnKey = (key: string) =>
  act(() => window.dispatchEvent(new KeyboardEvent("keydown", { key, ctrlKey: true })));
for (const [page, [key, isOpen]] of Object.entries(OWN_KEYS)) {
  test(`Harbor's own keys do not take away a film that fills Harbor: ${page}`, async (t) => {
    const harbor = await plays(t, {});
    await pressesOwnKey(key);
    await settle(2_000);
    assert.equal(harbor.showsFilm(), true);
  });

  test(`Harbor's own keys work while a film plays in its own window: ${page}`, async (t) => {
    const harbor = await plays(t, { pipBehavior: "native" });
    await harbor.press("u");
    await harbor.opensTitle();
    assert.equal(isOpen(), false);
    await pressesOwnKey(key);
    await settle(2_000);
    assert.equal(isOpen(), true);
    assert.deepEqual([harbor.floats(), harbor.hasFilm()], [true, true]);
  });
}

test("a child stays with the pages for children while a film plays in its own window", async (t) => {
  const harbor = await plays(t, { pipBehavior: "native" }, { isChild: true });
  await harbor.press("u");
  assert.deepEqual([harbor.showsFilm(), harbor.floats()], [false, true]);
  for (const key of ["1", "2", "3", "4", "5", "Tab", "s"]) {
    await pressesOwnKey(key);
    await settle(1_000);
    assert.equal(document.querySelector(".harbor-layer-active [data-kids]") !== null, true, key);
  }
});

test("Harbor has its ground again while a film plays in its own window", async (t) => {
  const harbor = await plays(t, { pipBehavior: "native" });
  const ground = () => document.querySelector(".fixed.inset-0.bg-canvas:empty") !== null;
  assert.equal(ground(), false);
  await harbor.press("u");
  assert.equal(ground(), true);
  await act(() => harbor.desktop.pip_window_exit());
  await settle();
  assert.equal(ground(), false);
});

test("a film that ends in its own window leaves one on the page they are on", async (t) => {
  t.after(() => setWindowFullscreen(false));
  const settings = { pipBehavior: "native", keepFullscreenOnExit: false } as const;
  const harbor = await plays(t, settings, { episode: 3 });
  await harbor.press("f");
  await harbor.press("u");
  await harbor.opensTitle();
  // Harbor leaves full screen before the film goes.
  harbor.desktop.window_fullscreen_exit = () => new Promise((done) => setTimeout(done, 2_000));
  await harbor.ends();
  assert.deepEqual([harbor.floats(), harbor.hasFilm(), harbor.showsFilm()], [false, true, false]);
  await settle(2_000);
  assert.equal(harbor.hasFilm(), false);
});

for (const pipBehavior of ["resize", "native"] as const)
  test(`what to do about a stream that broke off is asked in the whole window: ${pipBehavior}`, async (t) => {
    const harbor = await plays(t, { pipBehavior });
    await harbor.press("u");
    await harbor.breaksOff();
    assert.match(harbor.text(), /Choose another source/);
    assert.deepEqual([harbor.size(), harbor.floats(), harbor.showsFilm()], [OWN, false, true]);
  });

test("whether one is still watching is not asked behind the page one is on", async (t) => {
  const settings = { pipBehavior: "native", stillWatching: true, stillWatchingAfter: 1 } as const;
  const harbor = await plays(t, settings);
  await harbor.press("u");
  await harbor.ends();
  assert.match(harbor.text(), /Still watching/);
  assert.deepEqual([harbor.floats(), harbor.showsFilm()], [false, true]);
});

test("whether one is still watching is asked in the small window", async (t) => {
  const harbor = await playsSmall(t, { stillWatching: true, stillWatchingAfter: 1 });
  await harbor.ends();
  assert.match(harbor.text(), /Still watching/);
  assert.equal(harbor.size(), SMALL);
});

test("the key of the small window held down makes Harbor small once", async (t) => {
  const harbor = await plays(t, {});
  await harbor.press("u", { again: 5 });
  assert.equal(harbor.size(), SMALL);
});

for (const fullscreenMode of ["fullscreen", "borderless"] as const)
  test(`whatever leaves ${fullscreenMode} while a film plays small gives Harbor its own size`, async (t) => {
    const harbor = await playsSmallFromFull(t, { fullscreenMode });
    await act(exitWindowFullscreen);
    assert.equal(harbor.size(), OWN);
    assert.equal(harbor.has(EXIT), false);
  });

for (const fullscreenMode of ["fullscreen", "borderless"] as const)
  for (const keepFullscreenOnExit of [true, false])
    test(`the next episode stays small: ${fullscreenMode}, kept at the end: ${keepFullscreenOnExit}`, async (t) => {
      const harbor = await playsSmallFromFull(t, { fullscreenMode, keepFullscreenOnExit });
      await harbor.click("Next episode");
      assert.equal(harbor.size(), SMALL);
      await harbor.finds();
      await harbor.runs();
      assert.equal(harbor.size(), SMALL);
      await harbor.click(EXIT);
      assert.equal(harbor.size(), SCREEN);
    });

type Harbor = Awaited<ReturnType<typeof playsSmall>>;
const ENDS: Record<string, (harbor: Harbor) => Promise<void>> = {
  "the film is closed": (harbor) => harbor.press("Escape"),
  "a title is opened": (harbor) => harbor.opensTitle(),
  "the next episode has no source": async (harbor) => {
    await harbor.click("Next episode");
    await harbor.findsNothing();
  },
};
for (const [end, comes] of Object.entries(ENDS))
  for (const keepFullscreenOnExit of [true, false])
    test(`when ${end}, Harbor ${keepFullscreenOnExit ? "fills the screen again" : "has its own size again"}`, async (t) => {
      const settings = { keepFullscreenOnExit, playerConfirmLeave: false };
      const harbor = await playsSmallFromFull(t, settings);
      await comes(harbor);
      assert.equal(harbor.has(EXIT), false);
      assert.equal(harbor.size(), keepFullscreenOnExit ? SCREEN : OWN);
    });
