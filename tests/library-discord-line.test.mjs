import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";
import * as activity from "../src/views/library/activity.ts";
import { HIDEABLE_LIBRARY_TABS } from "../src/views/library/tab-visibility.ts";

const h = React.createElement;
const nothing = new Proxy({}, { get: (_, key) => (key === "__esModule" ? true : () => null) });
/** The module's own code, with every import that is not listed drawing nothing. */
const load = (file, mocks = {}) =>
  evaluateModule(
    file,
    new Proxy({ ...mocks }, { has: () => true, get: (own, key) => own[key] ?? nothing }),
  );

test("Discord gets a line of its own for every tab, and none claims Stremio", async () => {
  const connected = { isConnected: true, isActive: true };
  const hints = [];
  const { LibraryView } = load("src/views/library.tsx", {
    "@/lib/i18n": { useT: () => (key) => key },
    "@/lib/settings": { useSettings: () => ({ settings: {}, update() {} }) },
    "@/lib/anilist/provider": { useAnilist: () => connected },
    "@/lib/mal/provider": { useMal: () => connected },
    "@/lib/simkl/provider": { useSimkl: () => connected },
    "@/lib/publicmetadb/provider": { usePublicMetaDb: () => connected },
    "@/lib/trakt/provider": { useTrakt: () => connected },
    "@/lib/window-drag": { useContentDrag: () => ({}) },
    "./library/activity": activity,
    "@/lib/discord/activity-hint": {
      pushActivityHint: (hint) => {
        hints.push(hint.details);
        return () => {};
      },
    },
  });
  const said = new Map();
  for (const tab of ["library", ...HIDEABLE_LIBRARY_TABS]) {
    await withDomPage(async (page) => {
      const previous = globalThis.localStorage;
      globalThis.localStorage = page.window.localStorage;
      try {
        localStorage.setItem("harbor.library.tab.split.v1", "1");
        localStorage.setItem("harbor.library.tab", tab);
        hints.length = 0;
        await page.render(h(LibraryView, { active: true }));
        said.set(tab, hints.at(-1));
      } finally {
        globalThis.localStorage = previous;
      }
    });
  }
  assert.equal(new Set(said.values()).size, said.size, JSON.stringify([...said]));
  for (const [tab, line] of said) assert.ok(line && !/stremio/i.test(line), `${tab}: ${line}`);
});
