import assert from "node:assert/strict";
import test from "node:test";
import { act } from "./helpers/picker-dom.tsx";
import { click, onTop, openWindow, press, settle } from "./helpers/window-keys.tsx";

globalThis.fetch = () => new Promise(() => {});
globalThis.Image = window.Image;

const { OnboardingModal } = await import("@/components/onboarding");
const { OnboardingProvider, useOnboarding } = await import("@/lib/onboarding");
const { SettingsProvider, useSettings } = await import("@/lib/settings");
const { DEFAULT_CUSTOM_COLORS, DEFAULT_THEME } = await import("@/lib/theme");
type Settings = ReturnType<typeof useSettings>["settings"];

const step = () =>
  document.querySelector<HTMLElement>("[data-onboarding]")?.dataset.onboarding ?? null;
const looks = () => [...onTop()!.querySelectorAll<HTMLElement>("[role='radio']")];
const chosen = () => looks().filter((look) => look.ariaChecked === "true");
const take = async (name: string) => {
  const look = looks().find((e) => e.textContent!.includes(name));
  assert.ok(look, `no look ${name}`);
  await act(() => look.click());
  await settle();
};
const isLook = (name: string) => {
  assert.equal(chosen().length, 1);
  assert.ok(chosen()[0].textContent!.includes(name), chosen()[0].textContent!);
};

let settings: Settings;
let update: ReturnType<typeof useSettings>["update"];
let replay: () => void;
function Watch() {
  ({ settings, update } = useSettings());
  replay = useOnboarding().resetOnboarding;
  return null;
}

/** The first start of somebody whose settings are these. */
async function firstStart(own: Partial<Settings> = {}, run: () => Promise<void>) {
  // openWindow empties the storage, so the settings go in when the part is drawn.
  const view = await openWindow(() => {
    localStorage.setItem("harbor.settings.shared", JSON.stringify(own));
    return (
      <SettingsProvider key="settings">
        <OnboardingProvider>
          <Watch />
          <OnboardingModal />
        </OnboardingProvider>
      </SettingsProvider>
    );
  });
  try {
    await settle(2700);
    await settle();
    await run();
  } finally {
    await view.unmount();
  }
}
const walkTo = async (name: string) => {
  for (let i = 0; i < 10 && step() !== name; i++)
    await click(step() === "welcome" ? "Get Started" : "Continue");
  assert.equal(step(), name);
};

test("a click puts the look on the window, and Continue keeps it", () =>
  firstStart({ theme: { ...DEFAULT_THEME, preset: "cool-grey" } }, async () => {
    await walkTo("look");
    isLook("Harbor default");
    await take("Nord");
    isLook("Nord");
    assert.equal(settings.theme.preset, "nord");
    await click("Continue");
    assert.equal(step(), "tmdb");
    assert.equal(settings.theme.preset, "nord");
  }));

test("the look comes right after the home layout, and Back goes there", () =>
  firstStart({}, async () => {
    await walkTo("layout");
    await click("Continue");
    assert.equal(step(), "look");
    await press("Escape");
    assert.equal(step(), "layout");
  }));

test("what is chosen at the start is the default", () =>
  firstStart({}, async () => {
    await walkTo("look");
    assert.equal(chosen().length, 1);
    assert.equal(looks().length, 12);
    assert.equal(settings.theme.preset, DEFAULT_THEME.preset);
  }));

test("somebody's own look stands in the list and comes back as it was", () => {
  const own = {
    ...DEFAULT_THEME,
    preset: "custom" as const,
    customColors: { ...DEFAULT_CUSTOM_COLORS, accent: "#123456" },
    backgroundDim: 0.3,
    fontPair: "plex" as const,
  };
  return firstStart({ theme: own }, async () => {
    const before = settings.theme;
    await walkTo("look");
    assert.equal(looks().length, 13);
    assert.ok(looks()[0] === chosen()[0], "it stands first, and it is on");
    await take("Aurora");
    await take("Kawaii");
    await click("Back");
    await click("Continue");
    assert.equal(looks().length, 13, "also after leaving the step");
    await act(() => looks()[0].click());
    await settle();
    assert.deepEqual(settings.theme, before);
  });
});

test("who finished setup is not asked about the new look again", () =>
  firstStart({ theme: { ...DEFAULT_THEME, preset: "cool-grey" } }, async () => {
    assert.equal(settings.newLookAnswered, false);
    await walkTo("look");
    await click("Skip setup");
    await settle(400);
    assert.equal(step(), null);
    assert.equal(settings.newLookAnswered, true);
  }));

test("a walkthrough that is replayed starts from the look that is on by then", () =>
  firstStart({ theme: { ...DEFAULT_THEME, preset: "cool-grey" } }, async () => {
    await walkTo("look");
    await take("Nord");
    await click("Skip setup");
    await settle(400);
    const customColors = { ...DEFAULT_CUSTOM_COLORS, accent: "#123456" };
    const own = { ...settings.theme, preset: "custom" as const, customColors };
    await act(() => update({ theme: own }));
    await act(() => replay());
    assert.equal(step(), "splash", "from its beginning");
    await settle(2700);
    await settle();
    await walkTo("look");
    assert.equal(looks().length, 13);
    await take("Dracula");
    await act(() => looks()[0].click());
    assert.deepEqual(settings.theme, own);
    await press("Escape");
    assert.equal(step(), "layout", "it is not still closing");
  }));

test("the look that is on is in sight, also one far down the list", async () => {
  const { scrollIntoView } = Element.prototype;
  const shown: string[] = [];
  Element.prototype.scrollIntoView = function () {
    shown.push(this.textContent!);
  };
  try {
    await firstStart({ theme: { ...DEFAULT_THEME, preset: "noir" } }, async () => {
      await walkTo("look");
      assert.ok(shown.some((text) => text.includes("Noir")));
    });
  } finally {
    Element.prototype.scrollIntoView = scrollIntoView;
  }
});
