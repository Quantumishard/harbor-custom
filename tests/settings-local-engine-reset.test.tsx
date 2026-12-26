import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import { loadSource } from "./helpers/load-source";

test("local reset needs approval and a failed reset can be retried", async () => {
  const dom = new JSDOM("<div id='root'></div>");
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  let confirmed = false;
  let resets = 0;
  const group = ({ children }: React.PropsWithChildren) => children;
  const { LocalEngineSection } = loadSource(
    "src/views/settings/player-panel/local-engine-section.tsx",
    {
      react: React,
      "react/jsx-runtime": jsx,
      "../icons": new Proxy({}, { get: () => () => null }),
      "../shared": { Section: group, ToggleRow: () => null },
      "../kit": { SettingGroup: group, SettingRow: group, ROW_ACTION_DANGER: "danger" },
      "./choice": {},
      "@/lib/i18n": { useT: () => (key: string) => key },
      "@/lib/settings": { useSettings: () => ({ settings: {} }) },
      "@/lib/dialog": { confirmDialog: async () => confirmed },
      "@/lib/torrent/local-engine": {
        torrentEngineStatus: async () => ({ ready: true }),
        torrentEngineHardReset: async () => (++resets === 1 ? null : { ready: true }),
      },
    },
  ) as { LocalEngineSection: React.ComponentType };
  const root = createRoot(document.getElementById("root")!);
  try {
    await React.act(async () => root.render(<LocalEngineSection />));
    const button = document.querySelector<HTMLButtonElement>("button.danger")!;
    await React.act(async () => button.click());
    assert.equal(resets, 0);
    confirmed = true;
    await React.act(async () => button.click());
    assert.equal(resets, 1);
    assert.ok(document.querySelector('[role="alert"]'));
    await React.act(async () => button.click());
    assert.equal(resets, 2);
    assert.equal(document.querySelector('[role="alert"]'), null);
  } finally {
    await React.act(async () => root.unmount());
    dom.window.close();
  }
});
