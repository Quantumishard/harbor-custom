import assert from "node:assert/strict";
import test from "node:test";
import { click, openWindow, settle } from "./helpers/window-keys.tsx";

globalThis.fetch = () => new Promise(() => {});
globalThis.Image = window.Image;
// Asked once, when the first part wants to know, and kept from then on.
window.history.replaceState(null, "", "/?mobile=1");

const { OnboardingModal } = await import("@/components/onboarding");
const { OnboardingProvider } = await import("@/lib/onboarding");
const { drawsPhonePages } = await import("@/lib/platform");
const { SettingsProvider } = await import("@/lib/settings");

test("a phone is not asked for a look: setup would cover all that shows it", async () => {
  assert.equal(drawsPhonePages(), true);
  const view = await openWindow(() => (
    <SettingsProvider>
      <OnboardingProvider>
        <OnboardingModal />
      </OnboardingProvider>
    </SettingsProvider>
  ));
  try {
    await settle(2700);
    await settle();
    const steps: string[] = [];
    for (let i = 0; i < 4; i++) {
      const step = document.querySelector<HTMLElement>("[data-onboarding]")!.dataset.onboarding!;
      steps.push(step);
      if (step === "tmdb") break;
      await click(step === "welcome" ? "Get Started" : "Continue");
    }
    assert.deepEqual(steps, ["language", "welcome", "layout", "tmdb"]);
  } finally {
    await view.unmount();
  }
});
