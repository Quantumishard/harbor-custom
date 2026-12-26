import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { JSDOM } from "jsdom";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import * as preference from "../src/lib/boot-splash/preference.ts";
import * as bpLogic from "../src/views/big-picture/bp-logic.ts";

const KEY = preference.LAUNCH_ANIMATION_KEY;

function moduleFrom(path: string, dependencies: Record<string, unknown>) {
  const source = readFileSync(path, "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;
  const exports: Record<string, any> = {};
  new Function("require", "exports", compiled)((id: string) => {
    if (id in dependencies) return dependencies[id];
    throw new Error("Unexpected dependency: " + id);
  }, exports);
  return exports;
}

type ToggleProps = {
  label: string;
  sub?: unknown;
  lockReason?: string;
  value: boolean;
  onChange: (v: boolean) => void;
};

function ToggleRow({ label, sub, lockReason, value, onChange }: ToggleProps) {
  return jsx.jsx("button", {
    type: "button",
    "data-toggle": label,
    "data-sub": String(sub),
    "data-lock": String(lockReason),
    "aria-pressed": String(value),
    onClick: () => onChange(!value),
  });
}

const Pass = ({ children }: { children?: React.ReactNode }) => jsx.jsx(jsx.Fragment, { children });

function environment() {
  const dom = new JSDOM("<main id='app'></main>", {
    url: "http://localhost:1420/",
    pretendToBeVisual: true,
  });
  // React uses legacy input-event hooks when the test DOM is installed after imports.
  Object.assign(dom.window.HTMLElement.prototype, {
    attachEvent() {},
    detachEvent() {},
  });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    localStorage: dom.window.localStorage,
    // preference.ts dispatches its change event on window; it must be the page's own Event.
    Event: dom.window.Event,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const root = createRoot(dom.window.document.getElementById("app")!);
  return {
    dom,
    root,
    async dispose() {
      await React.act(async () => root.unmount());
      dom.window.close();
    },
  };
}

type Device = {
  customLaunch?: boolean;
  bigPicture?: boolean;
  kid?: boolean;
  reduceMotion?: boolean;
};
const LAUNCH_ART = {
  id: "art-1",
  name: "Mine",
  kind: "image",
  poster: "data:image/png;base64,AA==",
};

async function renderSettings(device: Device = {}) {
  const env = environment();
  const mod = moduleFrom("src/views/settings/theme-panel/startup-artwork.tsx", {
    react: React,
    "react/jsx-runtime": jsx,
    "lucide-react": { LoaderCircle: () => null, RotateCcw: () => null, Upload: () => null },
    "@/components/custom-artwork": {
      CustomArtwork: () => null,
      useCustomArtwork: (role: string) =>
        role === "launch" && device.customLaunch ? LAUNCH_ART : null,
    },
    "@/lib/use-reduced-motion": { useReducedMotion: () => !!device.reduceMotion },
    "@/lib/settings": {
      useSettings: () => ({ settings: { bigPictureAutoStart: !!device.bigPicture } }),
    },
    "@/lib/profiles": { useActiveKid: () => (device.kid ? { age: 7 } : null) },
    "@/views/big-picture/bp-logic": bpLogic,
    "@/components/harbor-loader": { HarborLoader: () => null },
    "@/components/icons/harbor-mark": { HarborMark: () => null },
    "@/lib/custom-artwork-data": { ARTWORK_ACCEPT: "image/*" },
    "@/lib/custom-artwork-import": { importArtwork: async () => null },
    "@/lib/custom-artwork-store": { saveArtwork: async () => {} },
    "@/lib/i18n": { useT: () => (key: string) => key },
    "@/lib/boot-splash/preference": preference,
    "../shared": { Section: Pass, ToggleRow },
    "../kit": { SettingRow: Pass },
    "./startup-artwork.css": {},
  });
  await React.act(async () => {
    env.root.render(jsx.jsx(mod.StartupArtworkSettings, {}));
  });
  const toggle = () =>
    env.dom.window.document.querySelector<HTMLButtonElement>(
      "button[data-toggle='artwork.launchAnimation']",
    );
  return { env, toggle };
}

test("the launch animation switch is on by default and stores off on this device", async () => {
  const { env, toggle } = await renderSettings();
  assert.ok(toggle(), "the row is shown");
  assert.equal(toggle()!.getAttribute("data-sub"), "artwork.launchAnimationHint");
  assert.equal(toggle()!.getAttribute("aria-pressed"), "true", "on by default");

  await React.act(async () => toggle()!.click());
  assert.equal(env.dom.window.localStorage.getItem(KEY), "off");
  assert.equal(toggle()!.getAttribute("aria-pressed"), "false");

  await React.act(async () => toggle()!.click());
  assert.equal(env.dom.window.localStorage.getItem(KEY), null, "on removes the key");
  assert.equal(toggle()!.getAttribute("aria-pressed"), "true");
  await env.dispose();
});

test("a failed switch save is announced and a successful retry clears the alert", async () => {
  const { env, toggle } = await renderSettings();
  const storage = env.dom.window.Storage.prototype;
  const save = storage.setItem;
  try {
    storage.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
    await React.act(async () => toggle()!.click());
    assert.equal(toggle()!.getAttribute("aria-pressed"), "true");
    assert.ok(document.querySelector('[role="alert"]'));
    storage.setItem = save;
    await React.act(async () => toggle()!.click());
    assert.equal(toggle()!.getAttribute("aria-pressed"), "false");
    assert.equal(document.querySelector('[role="alert"]'), null);
  } finally {
    storage.setItem = save;
    await env.dispose();
  }
});

test("the switch says why the next launch cannot play the animation", async () => {
  // index.html keeps today's splash for a custom launch logo and Big Picture at start, and
  // reduced motion gets a still logo; the switch is locked with the reason, first one first.
  const cases: [Device, string][] = [
    [{}, "undefined"],
    [{ customLaunch: true, bigPicture: true, reduceMotion: true }, "artwork.launchAnimationCustom"],
    [{ bigPicture: true, reduceMotion: true }, "artwork.launchAnimationBigPicture"],
    [{ bigPicture: true, kid: true }, "undefined"],
    [{ reduceMotion: true }, "artwork.launchAnimationMotion"],
  ];
  for (const [device, lock] of cases) {
    const { env, toggle } = await renderSettings(device);
    assert.equal(toggle()!.getAttribute("data-lock"), lock, JSON.stringify(device));
    await env.dispose();
  }
});

test("the switch sits after the launch logo row", async () => {
  const { env, toggle } = await renderSettings();
  const launchLogo = env.dom.window.document.querySelector("[aria-label='artwork.chooseLaunch']");
  assert.ok(launchLogo);
  assert.ok(
    launchLogo.compareDocumentPosition(toggle()!) & env.dom.window.Node.DOCUMENT_POSITION_FOLLOWING,
  );
  await env.dispose();
});

test("the switch follows a change made in another window", async () => {
  const { env, toggle } = await renderSettings();
  env.dom.window.localStorage.setItem(KEY, "off");
  await React.act(async () => {
    env.dom.window.dispatchEvent(new env.dom.window.StorageEvent("storage", { key: KEY }));
  });
  assert.equal(toggle()!.getAttribute("aria-pressed"), "false");
  // Clearing all storage there sends a storage event with no key.
  env.dom.window.localStorage.removeItem(KEY);
  await React.act(async () => {
    env.dom.window.dispatchEvent(new env.dom.window.StorageEvent("storage", { key: null }));
  });
  assert.equal(toggle()!.getAttribute("aria-pressed"), "true");
  await env.dispose();
});

test("the switch's words are translated in every language", async () => {
  const { LANGUAGES } = await import("../src/lib/i18n/languages");
  const catalog = async (code: string) =>
    (await import(`../src/lib/i18n/locales/${code}.ts`)).default as Record<string, string>;
  const english = await catalog("en");
  for (const { code } of LANGUAGES) {
    const words = await catalog(code);
    for (const key of [
      "artwork.launchAnimation",
      "artwork.launchAnimationHint",
      "artwork.launchAnimationCustom",
      "artwork.launchAnimationBigPicture",
      "artwork.launchAnimationMotion",
    ]) {
      assert.ok(words[key]?.trim(), `${code}: missing ${key}`);
      if (code !== "en") assert.notEqual(words[key], english[key], `${code}: ${key} is English`);
    }
  }
});
