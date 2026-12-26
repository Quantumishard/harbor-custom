import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";

// The UI scale reaches the Tauri webview through one helper: the settings use it when the scale
// changes, and the boot splash when the page starts (tests/boot-splash-entry.test.ts).
const zooms: number[] = [];
(globalThis as Record<string, unknown>).__zoomTestZooms = zooms;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@tauri-apps/api/webview") {
      return {
        url: `data:text/javascript,${encodeURIComponent(
          "export const getCurrentWebview = () => ({ setZoom: async (scale) => void globalThis.__zoomTestZooms.push(scale) });",
        )}`,
        shortCircuit: true,
      };
    }
    return nextResolve(specifier, context);
  },
});

const dom = new JSDOM('<div id="root"></div>', { url: "http://localhost/" });
for (const [name, value] of Object.entries({
  window: dom.window,
  document: dom.window.document,
  localStorage: dom.window.localStorage,
  requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
  cancelAnimationFrame: (id: number) => clearTimeout(id),
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

const { setWebviewZoom } = await import("../src/lib/webview-zoom.ts");
const { SettingsProvider, useSettings } = await import("../src/lib/settings.tsx");

test("the helper zooms the current webview", async () => {
  zooms.length = 0;
  await setWebviewZoom(1.5);
  assert.deepEqual(zooms, [1.5]);
});

test("in the desktop app a new UI scale zooms the webview, not the page", async () => {
  let api: ReturnType<typeof useSettings> | null = null;
  const Probe = () => {
    api = useSettings();
    return null;
  };
  const root = createRoot(document.getElementById("root")!);
  await act(async () => root.render(createElement(SettingsProvider, null, createElement(Probe))));
  // Switched to the desktop app only now, so the provider's other desktop effects (tray, deep
  // links, fonts) stay out of this test: they run at mount.
  const desktop = dom.window as unknown as Record<string, unknown>;
  desktop.__TAURI_INTERNALS__ = { invoke: async () => null };
  zooms.length = 0;
  try {
    await act(async () => api!.update({ uiScale: 1.25 }));
    assert.deepEqual(zooms, [1.25]);
    assert.equal(document.getElementById("root")!.style.zoom, "1");
  } finally {
    await act(async () => root.unmount());
    delete desktop.__TAURI_INTERNALS__;
  }
});

test("in a browser the settings zoom the page and leave the webview alone", async () => {
  zooms.length = 0;
  let api: ReturnType<typeof useSettings> | null = null;
  const Probe = () => {
    api = useSettings();
    return null;
  };
  const root = createRoot(document.getElementById("root")!);
  await act(async () => root.render(createElement(SettingsProvider, null, createElement(Probe))));
  await act(async () => api!.update({ uiScale: 1.25 }));
  assert.deepEqual(zooms, []);
  assert.equal(document.getElementById("root")!.style.zoom, "1.25");
  await act(async () => root.unmount());
});
