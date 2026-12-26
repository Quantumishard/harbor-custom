import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { afterEach } from "node:test";
import { JSDOM } from "jsdom";
import * as React from "react";
import * as ReactDOM from "react-dom";
import * as jsx from "react/jsx-runtime";
import ts from "typescript";
import type { Root } from "react-dom/client";

const { window } = new JSDOM("<div id=app></div>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
Object.assign(globalThis, {
  window,
  document: window.document,
  localStorage: window.localStorage,
  requestAnimationFrame: window.requestAnimationFrame,
  cancelAnimationFrame: window.cancelAnimationFrame,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const nothing = () => {};
window.HTMLElement.prototype.scrollTo = nothing;
const { createRoot } = await import("react-dom/client");

let authKey: string | null = null;
const none: never[] = [];
const catalog = { byId: new Map(), installedIds: new Set(), installedAddons: none };
let installLinks = 0;
const modules: Record<string, unknown> = {
  react: React,
  "react-dom": ReactDOM,
  "react/jsx-runtime": jsx,
  "@/lib/i18n": { useT: () => (key: string) => key },
  "@/lib/settings": { useSettings: () => ({ settings: { hideContent: {} }, update: nothing }) },
  "@/lib/auth": { useAuth: () => ({ authKey }) },
  "@/lib/view": { useView: () => ({ addonDetailId: null }), useScrollMemory: nothing },
  "@/lib/session-state": {
    useSessionState: (_key: string, value: unknown) => React.useState(value),
  },
  "@/lib/addons-store/store": { useAddonsCatalog: () => catalog },
  "@/lib/addons-store/reorder": { loadDisplayOrder: () => none },
  "@/lib/addon-store": { loadInstalled: () => none },
  "@/lib/deep-link": {
    consumePendingDeepLink: () => null,
    clearPendingDeepLink: nothing,
    onDeepLinkInstall: () => {
      installLinks += 1;
      return () => void (installLinks -= 1);
    },
  },
  "@/lib/providers/stremio-addons": { useCategories: () => none },
  "@/lib/providers/stremio-addons-index": { ensureCommunityIndex: async () => {} },
};
const idle = new Proxy({}, { get: (_, name) => (name === "__esModule" ? true : nothing) });
/** Runs one screen file; whatever it imports beyond the modules above draws and does nothing. */
function screen(path: string) {
  const source = readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  const exports = {} as Record<string, React.ComponentType<{ active?: boolean }>>;
  new Function("require", "exports", outputText)((name: string) => modules[name] ?? idle, exports);
  return exports;
}
modules["./sync-nudge"] = screen("views/addons/sync-nudge.tsx");
modules["./addons/discover-pane"] = screen("views/addons/discover-pane.tsx");
const { AddonsView } = screen("views/addons.tsx");

let root: Root | undefined;
const box = () => document.querySelector('[role="complementary"]');
/** The page as App keeps it: always mounted, `active` only while it is the one in front. */
async function show(active: boolean) {
  root ??= createRoot(document.querySelector("#app")!);
  await React.act(async () => root!.render(<AddonsView active={active} />));
}
afterEach(async () => {
  await React.act(async () => root?.unmount());
  root = undefined;
  authKey = null;
  localStorage.clear();
});

test("the sync box is there only while Add-ons is the page in front", async () => {
  await show(true);
  assert.equal(box() !== null, true);
  await show(false);
  assert.equal(box() === null, true);
  await show(true);
  assert.equal(box() !== null, true);
});

test("closing the sync box counts for good, also when the page is left right away", async () => {
  await show(true);
  await React.act(async () => {
    box()!.querySelector<HTMLButtonElement>('[aria-label="Dismiss"]')!.click();
  });
  await show(false);
  await show(true);
  assert.equal(box() === null, true);
});

test("someone who is signed in never sees the sync box", async () => {
  authKey = "key";
  await show(true);
  assert.equal(box() === null, true);
});

test("a page that is gone before it could ask for install links does not ask any more", async () => {
  root = createRoot(document.querySelector("#app")!);
  React.act(() => root!.render(<AddonsView active />));
  React.act(() => root!.unmount());
  root = undefined;
  await new Promise((done) => setTimeout(done, 0));
  assert.equal(installLinks, 0);

  await show(true);
  assert.equal(installLinks, 1);
  await React.act(async () => root!.unmount());
  root = undefined;
  assert.equal(installLinks, 0);
});
