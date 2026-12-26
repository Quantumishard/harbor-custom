import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import * as React from "react";
import { createRoot } from "react-dom/client";
import * as jsxRuntime from "react/jsx-runtime";
import * as segmentedWide from "@/views/settings/segmented-wide";
import { TV_GROUPS } from "@/views/settings/tv-panel/model";
import { SUB_LOOK_ROWS } from "@/views/settings/tv-panel/model-look";
import { loadSource } from "./helpers/load-source";

type Catalog = Record<string, string>;
type Choice = { value: string; label: string };

const h = React.createElement;
const none = () => null;

function choices(label: string): Choice[] {
  const row = [...TV_GROUPS.flatMap((group) => group.rows), ...SUB_LOOK_ROWS].find(
    (candidate) => candidate.label === label,
  );
  assert.ok(row?.kind === "choice", `${label} is a choice row of the TV settings`);
  return row.options;
}

// Renders the real ChoiceRow of the TV settings and says whether it put the choices under the
// label (wide) or beside it.
async function wide(label: string, words: Catalog): Promise<boolean> {
  const ChoiceRow = loadSource("src/views/settings/tv-panel/controls.tsx", {
    react: React,
    "react/jsx-runtime": jsxRuntime,
    "@/components/slider": { fillStyle: () => ({}) },
    "@/lib/i18n": { useT: () => (key: string) => words[key] ?? key },
    "@/lib/keyboard-navigation": { tvFocus: () => {} },
    "@/lib/keyboard-navigation/geometry": { navOwnsFocus: () => false },
    "../new-badge": { NewBadge: none },
    "../kit": {
      SettingRow: ({ wide: under }: { wide?: boolean }) =>
        h("div", { "data-wide": String(!!under) }),
    },
    "../ui": { SButton: none },
    "../shared": { Segmented: none },
    "../segmented-wide": segmentedWide,
    "../streaming-panel": { LanguagesPicker: none },
  }).ChoiceRow as React.ComponentType<Record<string, unknown>>;

  const dom = new JSDOM("<div id='root'></div>");
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    IS_REACT_ACT_ENVIRONMENT: (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT,
  };
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const root = createRoot(document.getElementById("root")!);
  try {
    const options = choices(label);
    await React.act(async () =>
      root.render(h(ChoiceRow, { label, value: options[0].value, options, onChange: () => {} })),
    );
    return document.querySelector("[data-wide]")!.getAttribute("data-wide") === "true";
  } finally {
    await React.act(async () => root.unmount());
    dom.window.close();
    Object.assign(globalThis, previous);
  }
}

// Made-up words, so that a translation getting shorter or longer does not move the test. In a
// browser the real rows did the same: the edge margins are 253px wide in English and 322px in
// Spanish, the episode counts 466px in English and 242px in Japanese, against the 320px a
// control has beside its label.
const LONGER: Catalog = { Off: "Switched off now" };
const SHORTER: Catalog = {
  "2 episodes": "2",
  "3 episodes": "3",
  "4 episodes": "4",
  "6 episodes": "6",
};

test("a row whose words fit in English goes under its label where the words are longer", async () => {
  assert.equal(await wide("Edge margin", {}), false);
  assert.equal(await wide("Edge margin", LONGER), true);
});

test("a row whose words are long in English stays beside its label where they are short", async () => {
  assert.equal(await wide("Ask after", {}), true);
  assert.equal(await wide("Ask after", SHORTER), false);
});
