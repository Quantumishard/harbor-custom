// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import { JSDOM } from "jsdom";

// Every poster card asks whether the profile is a kid profile. That read must not wake the cards
// when anything else about profiles changes (the picker opening, a new profile): only the flag.
const dom = new JSDOM("<div id='root'></div>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  localStorage: dom.window.localStorage,
  HTMLElement: dom.window.HTMLElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  CustomEvent: dom.window.CustomEvent,
  StorageEvent: dom.window.StorageEvent,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
  requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
  cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
  IS_REACT_ACT_ENVIRONMENT: true,
});

const React = await import("react");
const { createRoot } = await import("react-dom/client");
const profiles = await import("../src/lib/profiles.tsx");

test("the kid flag wakes its readers only when the flag itself changes", async () => {
  const seen: boolean[] = [];
  const Reader = React.memo(function Reader() {
    seen.push(profiles.useActiveProfileIsKid());
    return null;
  });
  let api: ReturnType<typeof profiles.useProfiles> | null = null;
  function Driver() {
    api = profiles.useProfiles();
    return null;
  }
  const root = createRoot(document.getElementById("root") as HTMLElement);
  await React.act(async () => {
    root.render(
      React.createElement(
        profiles.ProfilesProvider,
        null,
        React.createElement(Reader),
        React.createElement(Driver),
      ),
    );
  });
  assert.ok(api);
  const settled = seen.length;
  assert.equal(seen.at(-1), false);

  // Other profile state: the picker opens and pages, a kid profile is added but not chosen.
  let kidId = "";
  await React.act(async () => {
    api!.openPicker();
  });
  await React.act(async () => {
    api!.setPickerView({ kind: "list" });
  });
  await React.act(async () => {
    kidId = api!.createProfile({
      name: "Kid",
      color: profiles.PROFILE_COLORS[0],
      kid: { age: 7, curfewMinutes: null, parentPinHash: null },
    } as Parameters<typeof api.createProfile>[0]).id;
  });
  await React.act(async () => {
    api!.closePicker();
  });
  assert.equal(seen.length, settled, "no render for changes that are not the kid flag");

  // The kid profile becomes the active one: one more render, now true.
  await React.act(async () => {
    assert.equal(api!.selectProfile(kidId, { unlocked: true }), true);
  });
  assert.equal(api!.activeProfile?.id, kidId);
  assert.deepEqual(seen.slice(settled), [true]);

  await React.act(async () => root.unmount());
});

test("outside a profiles provider the flag is false and nothing throws", async () => {
  let flag: boolean | null = null;
  function Reader() {
    flag = profiles.useActiveProfileIsKid();
    return null;
  }
  const root = createRoot(document.getElementById("root") as HTMLElement);
  await React.act(async () => root.render(React.createElement(Reader)));
  assert.equal(flag, false);
  await React.act(async () => root.unmount());
});
