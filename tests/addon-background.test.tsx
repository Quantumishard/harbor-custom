import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { afterEach } from "node:test";
import { JSDOM } from "jsdom";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import ts from "typescript";
import type { Root } from "react-dom/client";
import * as background from "../src/lib/addons-store/addon-background.ts";

const dom = new JSDOM("<div id=app></div>", { url: "http://localhost/" });
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const { createRoot } = await import("react-dom/client");

const nothing = () => {};
dom.window.HTMLElement.prototype.scrollTo = nothing;
/** Runs one screen file; whatever it imports beyond the given modules draws and does nothing. */
function screen(path: string, known: Record<string, unknown>) {
  const source = readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  const modules: Record<string, unknown> = {
    react: React,
    "react/jsx-runtime": jsx,
    "@/lib/i18n": { useT: () => (key: string) => key },
    "@/lib/settings": { useSettings: () => ({ settings: { hideContent: {} } }) },
    "@/lib/addons-store/addon-background": background,
    ...known,
  };
  const idle = new Proxy({}, { get: (_, name) => (name === "__esModule" ? true : nothing) });
  const exports = {} as Record<string, React.ComponentType<Record<string, unknown>>>;
  new Function("require", "exports", outputText)((name: string) => modules[name] ?? idle, exports);
  return exports;
}

type Entry = { uuid: string; slug: string; stars: number; manifest: Record<string, unknown> };
const entry = (id: string, picture?: unknown): Entry => ({
  uuid: id,
  slug: id,
  stars: 1,
  manifest: { id, name: id, background: picture },
});
let listed: Entry[] = [];
const store = {
  addonSiteUrl: () => "",
  isAdultAddon: () => false,
  listRising: async () => listed,
  listAddons: async () => ({ addons: listed }),
};
const known = {
  "@/lib/providers/stremio-addons": store,
  "@/components/arrowed-scroll-row": {
    ArrowedScrollRow: ({ children }: React.PropsWithChildren) => children,
  },
};
const { AddonSpotlight } = screen("views/addons/addon-spotlight.tsx", known);
const { CommunityAddonsRail } = screen("components/community-addons-rail.tsx", known);
const { AddonDetail } = screen("views/addons/addon-detail.tsx", {
  "./addons-utils": { idOf: () => "a", nameOf: () => "a", resourceLabels: () => [] },
  "@/assets/coastline.svg": { __esModule: true, default: "coastline.svg" },
});

let root: Root | undefined;
const host = document.querySelector<HTMLElement>("#app")!;
afterEach(async () => {
  await React.act(async () => root?.unmount());
  root = undefined;
});
async function render(element: React.ReactNode) {
  await React.act(async () => root?.unmount());
  root = createRoot(host);
  await React.act(async () => root!.render(element));
  return host.innerHTML;
}

const PICTURE = "https://pictures.example/wide.jpg";
const places: Record<string, (picture?: unknown) => React.ReactNode> = {
  "the big box": (picture) => {
    listed = [entry("a", picture)];
    return <AddonSpotlight installedIds={new Set()} />;
  },
  "the community rail": (picture) => {
    listed = [entry("a", picture)];
    return <CommunityAddonsRail installedIds={new Set()} />;
  },
  "an add-on's own page": (picture) => (
    <AddonDetail
      resolved={{ transportUrl: "https://a.example/manifest.json", ...entry("a", picture) }}
      related={[]}
      recommended={[]}
      installedIds={new Set()}
    />
  ),
};

for (const [place, show] of Object.entries(places)) {
  test(`${place} shows an add-on's picture`, async () => {
    assert.ok((await render(show(PICTURE))).includes(PICTURE));
  });

  test(`${place} takes only a web address for a picture`, async () => {
    const plain = await render(show());
    for (const odd of ["#1a1a2e", "linear-gradient(red, blue)", "wide.jpg", "", 7, null, {}])
      assert.equal((await render(show(odd))) === plain, true, `background: ${JSON.stringify(odd)}`);
  });

  test(`${place} looks the same without a picture and with one that fails to load`, async () => {
    const plain = await render(show());
    await render(show(PICTURE));
    const picture = host.querySelector(`img[src="${PICTURE}"]`);
    assert.equal(picture !== null, true);
    await React.act(async () => {
      picture!.dispatchEvent(new dom.window.Event("error"));
    });
    assert.equal(host.innerHTML === plain, true);
  });
}

test("the big box prefers an add-on with a real picture over one that names a colour", async () => {
  listed = [entry("colour", "#1a1a2e"), entry("picture", PICTURE)];
  await render(<AddonSpotlight installedIds={new Set()} />);
  assert.equal(host.querySelector("h2")?.textContent, "picture");
});
