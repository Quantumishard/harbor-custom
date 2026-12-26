import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import * as React from "react";
import { createRoot } from "react-dom/client";
import * as jsxRuntime from "react/jsx-runtime";
import { shaderEntry } from "@/lib/player/shader-catalog";
import * as segmentedWide from "@/views/settings/segmented-wide";
import * as stageLabels from "@/views/settings/shaders-panel/stage-labels";
import { loadSource } from "./load-source";

const h = React.createElement;
const none = () => null;

type Settings = Record<string, unknown>;
type Rendered = {
  // Every text the card asked the translator for, in order.
  asked: string[];
  // The variant picker, when the card shows one.
  variant: { options: string[]; wide: boolean } | null;
};

// Renders the real ShaderCard of one catalog entry. `words` is what the language shows for a
// text; a text without an entry shows as itself. `settings` defaults to the shader downloaded
// and switched on.
export async function renderShaderCard(
  id: string,
  { words = {}, settings }: { words?: Record<string, string>; settings?: Settings } = {},
): Promise<Rendered> {
  const asked: string[] = [];
  const ShaderCard = loadSource("src/views/settings/shaders-panel/shader-card.tsx", {
    react: React,
    "react/jsx-runtime": jsxRuntime,
    "../icons": { Check: none, Download: none, ExternalLink: none, Loader2: none, RefreshCw: none },
    "@/lib/shaders": { downloadShader: async () => "" },
    "@/lib/keyboard-navigation": { tvFocus: () => {} },
    "@/lib/keyboard-navigation/geometry": { navOwnsFocus: () => false },
    "@/lib/settings": {
      useSettings: () => ({
        settings: settings ?? {
          playerShaders: { [id]: { enabled: true, dir: `C:/shaders/${id}` } },
        },
        update: () => {},
      }),
    },
    "@/lib/i18n": {
      useT: () => (key: string) => {
        asked.push(key);
        return words[key] ?? key;
      },
    },
    "@/lib/window": { openUrl: () => {} },
    "../shared": {
      RowNote: none,
      ToggleRow: none,
      Segmented: ({ options }: { options: Array<{ label: string }> }) =>
        h("div", { "data-options": options.map((o) => o.label).join("|") }),
    },
    "../kit": {
      Nested: ({ children }: { children: React.ReactNode }) => h("div", null, children),
      ROW_ACTION: "",
      ROW_ACTION_PRIMARY: "",
      SettingRow: ({
        label,
        wide,
        children,
      }: {
        label: string;
        wide?: boolean;
        children?: React.ReactNode;
      }) => h("div", { "data-row": label, "data-wide": String(!!wide) }, children),
    },
    "../segmented-wide": segmentedWide,
    "./before-after": { BeforeAfter: none },
    "./stage-labels": stageLabels,
    "@/assets/shader-logos/amd.svg?url": { default: "" },
    "@/assets/shader-logos/nvidia.svg?url": { default: "" },
    "@/assets/shader-logos/qualcomm.svg?url": { default: "" },
  }).ShaderCard as React.ComponentType<{ entry: unknown }>;

  const dom = new JSDOM("<div id='root'></div>");
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT,
  };
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const root = createRoot(document.getElementById("root")!);
  try {
    const entry = shaderEntry(id);
    assert.ok(entry, `${id} is in the shader catalog`);
    await React.act(async () => root.render(h(ShaderCard, { entry })));
    const row = document.querySelector('[data-row="Variant"]');
    return {
      asked,
      variant: row && {
        options: row.querySelector("[data-options]")!.getAttribute("data-options")!.split("|"),
        wide: row.getAttribute("data-wide") === "true",
      },
    };
  } finally {
    await React.act(async () => root.unmount());
    dom.window.close();
    Object.assign(globalThis, previous);
  }
}
