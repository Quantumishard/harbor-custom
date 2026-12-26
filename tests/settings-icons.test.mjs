import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";
import { createRoot } from "react-dom/client";
import * as lucide from "lucide-react";
import * as react from "react";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { loadModule, readSource } from "../scripts/benchmark-discover.mjs";
import { SECTION_ICONS } from "../src/views/settings/section-icons";
import { SETTINGS_ICON_FILE } from "../src/views/settings/settings-icon-map";
import { SECTION_TABS } from "../src/views/settings/tab-registry";

function settingsIcon() {
  const dir = "src/assets/settings-icons";
  const assets = Object.fromEntries(
    readdirSync(dir)
      .filter((f) => f.endsWith(".svg"))
      .map((f) => [f, readSource(dir + "/" + f)]),
  );
  const source = readSource("src/views/settings/set-icon.tsx").replace(
    /import\.meta\.glob\([\s\S]*?\}\)/,
    "assets",
  );
  const { SetIcon } = loadModule(
    source,
    {
      react,
      "react/jsx-runtime": jsx,
      "lucide-react": {
        MonitorPlay: lucide.MonitorPlay,
        Scaling: lucide.Scaling,
        Circle: () => {
          throw new Error("Missing settings glyph");
        },
      },
      "./settings-icon-map": { SETTINGS_ICON_FILE },
    },
    { assets },
  );
  return SetIcon;
}

test("settings glyphs resolve without loading Lucide's full registry", () => {
  const SetIcon = settingsIcon();
  const registry = readSource("src/views/settings/icons.ts");
  const bands = readSource("src/views/settings/settings-sidebar.tsx")
    .split("const BAND_ICONS:")[1]
    .split("};")[0];
  const names = new Set([
    ...Object.values(SECTION_ICONS),
    ...Object.values(SECTION_TABS)
      .flat()
      .filter((tab) => !tab.img && tab.icon !== "Harbor")
      .map((tab) => tab.icon),
    ...Array.from(registry.matchAll(/setIconComponent\("([^"]+)"/g), (m) => m[1]),
    ...Array.from(bands.matchAll(/: "([^"]+)"/g), (m) => m[1]),
  ]);
  for (const name of names) {
    const markup = renderToStaticMarkup(react.createElement(SetIcon, { name, size: 21 }));
    assert.match(markup, /<svg\b/, name);
    assert.match(markup, /width="21"/, name);
  }
});

test("unchanged settings icons keep their SVG when another group expands", async () => {
  const SetIcon = settingsIcon();
  const dom = new JSDOM("<div id='root'></div>");
  const globals = Object.getOwnPropertyDescriptors(globalThis);
  const mocks = {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  Object.assign(globalThis, mocks);
  const root = createRoot(dom.window.document.getElementById("root"));
  const render = (expanded, size) =>
    react.act(() =>
      root.render(
        react.createElement(
          "div",
          { "aria-expanded": expanded },
          react.createElement(SetIcon, { name: "AccountSetup", size }),
        ),
      ),
    );
  try {
    await render(false, 20);
    const first = dom.window.document.querySelector("svg");
    assert.equal(first.getAttribute("width"), "20");
    await render(true, 20);
    assert.equal(dom.window.document.querySelector("svg"), first);
    await render(true, 24);
    assert.equal(dom.window.document.querySelector("svg").getAttribute("width"), "24");
  } finally {
    await react.act(() => root.unmount());
    dom.window.close();
    for (const key of Object.keys(mocks)) {
      if (globals[key]) Object.defineProperty(globalThis, key, globals[key]);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
