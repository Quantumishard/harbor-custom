import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { act, draw } from "./helpers/picker-dom.tsx";
import { loadSource } from "./helpers/load-source.ts";
import type { HandoffProgress } from "@/lib/tv-handoff/handoff-protocol";

const big = "src/views/big-picture/";
const parts = big + "onboarding/";
const steps = loadSource(parts + "bp-onboard-steps.ts", { "@/assets/addon-logos/tmdb.png": {} });
const shared = {
  react: React,
  "react/jsx-runtime": jsx,
  "./bp-i18n": { useBpT: () => (s: string) => s },
  "@/lib/sfx": { SFX: { click() {} } },
};
const focus = {
  setBpFocus(el: HTMLElement) {
    document.querySelector("[data-bp-focus]")?.removeAttribute("data-bp-focus");
    el.setAttribute("data-bp-focus", "true");
    el.focus();
    return true;
  },
};
const ring = loadSource(parts + "bp-onboard-ring.ts", {
  "../bp-visible": {},
  "../use-bp-focus": focus,
});
const frame = loadSource(big + "bp-onboarding-frame.tsx", {
  ...shared,
  "@/components/icons/harbor-mark": { HarborMark: () => null },
  "./onboarding/bp-onboard-backdrop": { BpOnboardBackdrop: () => null },
  "./onboarding/bp-onboard-escape": { useBpOnboardEscape() {} },
  "./onboarding/bp-onboard-ring": ring,
  "./onboarding/bp-onboard-steps": steps,
});

function setup() {
  let back!: () => boolean;
  let pick = 0;
  const progress: HandoffProgress = { done: [], services: [], bringing: false };
  const api = loadSource(big + "bp-onboarding.tsx", {
    ...shared,
    "@/lib/big-picture": { useBigPictureActive: () => true },
    "@/lib/onboarding": { useOnboarding: () => ({ onboarded: false, finishOnboarding() {} }) },
    "@/lib/profiles": {
      useProfiles: () => ({
        profiles: [{ id: "main" }, { id: "child", kid: {} }, { id: "locked", passwordHash: "x" }],
        openPicker: () => pick++,
        selectProfile: () => assert.fail("setup must not select or unlock a profile"),
      }),
    },
    "./bp-back": {
      pushBpBack: (fn: () => boolean) => {
        back = fn;
      },
    },
    "./bp-visible": {},
    "./bp-onboarding-frame": frame,
    "./onboarding/bp-handoff-context": {
      BpHandoffProvider: ({ children }: React.PropsWithChildren) => children,
    },
    "./onboarding/use-setup-progress": { useSetupProgress: () => progress },
    "./onboarding/bp-step-parts": { BpDecisionNote: ({ text }: { text: string }) => text },
    "./use-bp-page-modal": { useBpPageModal: () => null },
    "./use-bp-focus": focus,
  }) as typeof import("@/views/big-picture/bp-onboarding");
  return { ...api, progress, back: () => back(), picks: () => pick };
}

test("remote focus follows automatic closures and Back skips covered credentials", async (t) => {
  Object.assign(globalThis, { MutationObserver: window.MutationObserver });
  const { BpOnboarding, progress, back } = setup();
  const views = Object.fromEntries(
    ["language", "phone", "harbor", "stremio", "tmdb", "layout"].map((s) => [
      s,
      () => <button data-bp-focusable>{s}</button>,
    ]),
  );
  let render!: () => void;
  function Tv() {
    const [, refresh] = React.useReducer((i) => i + 1, 0);
    render = refresh;
    return (
      <BpOnboarding resumeIndex={1} onComplete={() => {}} onSuspend={() => {}} steps={views} />
    );
  }
  const view = await draw(<Tv />);
  t.after(view.unmount);
  const focused = () => {
    const el = document.activeElement;
    assert.equal(el?.getAttribute("data-bp-focus"), "true");
    assert.equal(el?.getAttribute("data-bp-autofocus"), "true");
    return el?.textContent;
  };
  assert.equal(focused(), "phone");
  await act(() => document.querySelector<HTMLButtonElement>("[data-bp-onboard-primary]")!.click());
  assert.equal(focused(), "harbor");
  progress.done = ["harbor"];
  progress.bringing = true;
  await act(() => render());
  assert.match(document.body.textContent!, /Bringing your things over/);
  assert.equal(focused(), "Continue");
  progress.bringing = false;
  await act(() => render());
  assert.equal(focused(), "stremio");
  progress.done.push("stremio");
  await act(() => render());
  assert.equal(focused(), "tmdb");
  progress.done.push("tmdb");
  await act(() => render());
  assert.equal(focused(), "layout");
  await act(() => void back());
  assert.equal(focused(), "language");
});

test("finishing a TV with several profiles opens the chooser without selecting anyone", async (t) => {
  const { useBpOnboardingGate, picks } = setup();
  function Tv() {
    const gate = useBpOnboardingGate(true);
    return <button onClick={gate.complete}>Done</button>;
  }
  const view = await draw(<Tv />);
  t.after(view.unmount);
  await act(() => document.querySelector("button")!.click());
  assert.equal(picks(), 1);
});
