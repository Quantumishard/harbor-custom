import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";
import { LANGUAGES } from "../src/lib/i18n/languages.ts";

const h = React.createElement;
const nothing = new Proxy({}, { get: (_, key) => (key === "__esModule" ? true : () => null) });
/** The module's own code, with every import that is not listed drawing nothing. */
const load = (file, mocks = {}) =>
  evaluateModule(
    file,
    new Proxy({ ...mocks }, { has: () => true, get: (own, key) => own[key] ?? nothing }),
  );

test("an empty Library and an empty Watchlist each speak of themselves, in every language", async () => {
  for (const { code } of LANGUAGES) {
    const { default: words } = await import(`../src/lib/i18n/locales/${code}.ts`);
    const missing = [];
    const t = (key) => {
      if (code !== "en" && !words[key]) missing.push(key);
      return words[key] ?? key;
    };
    const { EmptyWatchlist } = load("src/views/library/shared.tsx", {
      "@/lib/i18n": { useT: () => t },
      "@/lib/settings": { useSettings: () => ({ settings: {} }) },
    });
    const texts = {};
    for (const mode of ["library", "watchlist"]) {
      await withDomPage(async (page) => {
        await page.render(h(EmptyWatchlist, { mode, connected: false }));
        texts[mode] = {
          title: page.document.querySelector("h2").textContent,
          story: page.document.querySelector("p").textContent,
        };
      });
    }
    assert.notEqual(texts.library.title, texts.watchlist.title, code);
    assert.notEqual(texts.library.story, texts.watchlist.story, code);
    assert.deepEqual(missing, [], code);
  }
});
