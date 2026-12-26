import assert from "node:assert/strict";
import test from "node:test";
import { act } from "./helpers/picker-dom.tsx";
import { settle } from "./helpers/window-keys.tsx";
import { openHarbor } from "./helpers/harbor-page.tsx";

globalThis.fetch = () => new Promise(() => {});

const { NewLookRoot } = await import("@/components/new-look-root");
await import("@/components/new-look-card");
const { OnboardingProvider } = await import("@/lib/onboarding");
const { useSettings } = await import("@/lib/settings");
const { useView } = await import("@/lib/view");
const { enterBigPicture, exitBigPicture } = await import("@/lib/big-picture");
const { closeUpdatePanel, openUpdatePanel } = await import("@/lib/updater/use-update");
const { DEFAULT_THEME } = await import("@/lib/theme");

let settings: ReturnType<typeof useSettings>["settings"];
let view: ReturnType<typeof useView>;
function Watch() {
  settings = useSettings().settings;
  view = useView();
  return null;
}
const part = (
  <OnboardingProvider>
    <Watch />
    <NewLookRoot />
  </OnboardingProvider>
);
const card = () => document.querySelector<HTMLElement>("[data-new-look-card]");
const state = () => card()?.dataset.newLookCard ?? null;
/** Presses "Not now" or "Go back", "Try it on" or "Keep it", or the cross. */
const ORDER = ["no", "yes", "close"] as const;
const push = async (which: (typeof ORDER)[number], detail = 0) => {
  const buttons = card()!.querySelectorAll("button");
  assert.equal(buttons.length, ORDER.length);
  const button = buttons[ORDER.indexOf(which)];
  await act(() => button.dispatchEvent(new MouseEvent("click", { bubbles: true, detail })));
  await settle();
};
const CLASSIC = { theme: { ...DEFAULT_THEME, preset: "cool-grey" } };

async function harbor(
  run: (view: { restart: () => Promise<void> }) => Promise<void>,
  { own = CLASSIC as object, onboarded = true, profiles = null as object | null } = {},
) {
  const page = await openHarbor(part, () => {
    localStorage.clear();
    localStorage.setItem("harbor.settings.shared", JSON.stringify(own));
    localStorage.setItem("harbor.onboarding", JSON.stringify({ onboarded }));
    if (profiles) localStorage.setItem("harbor.profiles.v1", JSON.stringify(profiles));
  });
  try {
    await settle();
    await run(page);
  } finally {
    await page.unmount();
  }
}

test("trying the new look on and keeping it", () =>
  harbor(async () => {
    assert.equal(state(), "offer");
    await push("yes");
    assert.equal(settings.theme.preset, "harbor");
    assert.equal(state(), "trying");
    await push("yes");
    assert.equal(state(), null);
    assert.equal(settings.theme.preset, "harbor");
  }));

test("Not now, and the cross, ask no more", async () => {
  for (const which of ["no", "close"] as const)
    await harbor(async () => {
      await push(which);
      assert.equal(state(), null);
      assert.equal(settings.theme.preset, "cool-grey");
      assert.equal(settings.newLookAnswered, true);
    });
});

test("the cross keeps the look that is being tried on", () =>
  harbor(async () => {
    await push("yes");
    await push("close");
    assert.equal(state(), null);
    assert.equal(settings.theme.preset, "harbor");
  }));

test("the way back is still there after a restart", () =>
  harbor(async ({ restart }) => {
    await push("yes");
    await restart();
    assert.equal(state(), "trying");
    await push("no");
    assert.equal(settings.theme.preset, "cool-grey");
    await restart();
    assert.equal(state(), null);
    assert.equal(settings.theme.preset, "cool-grey");
  }));

test("a double click on Try it on does not keep the look as well", () =>
  harbor(async () => {
    await push("yes", 1);
    await push("yes", 2);
    assert.equal(state(), "trying");
  }));

test("the card goes along to other pages while trying, and is offered on Home only", () =>
  harbor(async () => {
    await act(() => view.setView("movies"));
    await settle();
    assert.equal(state(), null);
    await act(() => view.setView("home"));
    await settle();
    await push("yes");
    await act(() => view.setView("movies"));
    await settle();
    assert.equal(state(), "trying");
    await push("no");
    assert.equal(settings.theme.preset, "cool-grey");
  }));

test("never beside the update card", () =>
  harbor(async () => {
    await act(() => openUpdatePanel());
    assert.equal(state(), null);
    await act(() => closeUpdatePanel());
    await settle();
    assert.equal(state(), "offer");
  }));

test("not in the TV view, and it waits there", () =>
  harbor(async () => {
    await act(() => enterBigPicture());
    assert.equal(state(), null);
    await act(() => exitBigPicture());
    await settle();
    assert.equal(state(), "offer");
  }));

test("not over a film", () =>
  harbor(async () => {
    await push("yes");
    const meta = { id: "tt1", type: "movie", name: "A film" };
    await act(() => view.openPlayer({ url: "https://films.example/1.mp4", meta } as never));
    assert.ok(view.player);
    assert.equal(state(), null);
  }));

test("not before setup is done", () =>
  harbor(async () => assert.equal(state(), null), { onboarded: false }));

const people = (activeId: string) => ({
  activeId,
  profiles: [
    { id: "parent", name: "Parent", isPrimary: true, settingsLinked: false },
    { id: "one", name: "One", isPrimary: false, settingsLinked: false },
    {
      id: "small",
      name: "Small",
      isPrimary: false,
      kid: { age: 7, curfewMinutes: null, parentPinHash: null },
    },
  ],
});

test("a child is not asked", () =>
  harbor(async () => assert.equal(state(), null), { profiles: people("small") }));

test("one person's answer is not another's", () =>
  harbor(
    async () => {
      await push("no");
      const own = JSON.parse(localStorage.getItem("harbor.settings.parent")!);
      assert.equal(own.newLookAnswered, true);
      const others = JSON.parse(localStorage.getItem("harbor.settings.shared")!);
      assert.ok(!others.newLookAnswered);
      assert.equal(localStorage.getItem("harbor.settings.one"), null);
    },
    { profiles: people("parent") },
  ));
