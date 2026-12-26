import test from "node:test";
import assert from "node:assert/strict";
import * as React from "react";
import { evaluateModule, withDomPage, type DomPage } from "./helpers/module-dom";
import { scrollMemory, withEmptyParts } from "./helpers/scroll-page";

function awardPage(page: DomPage) {
  const memory = scrollMemory(page.window);
  const { AnimeAwardView } = evaluateModule(
    "src/views/anime-award.tsx",
    withEmptyParts({
      "@/lib/anime-awards": {
        readAnimeAwardSource: (id: string) => ({
          meta: { id, name: id, icon: "" },
          years: [2024],
          categories: [],
        }),
      },
      "@/lib/award-icons": { resolveAwardIcon: () => null, useAwardPacks: () => {} },
      "@/lib/i18n": { useT: () => (text: string) => text },
      "@/lib/settings": { useSettings: () => ({ settings: {} }) },
      "@/lib/view": { useView: () => memory.view, useScrollMemory: memory.useScrollMemory },
    }),
  );
  return {
    ...memory,
    // App.tsx builds the page anew for every award, and again on Back.
    open: (sourceId: string) =>
      page.render(<AnimeAwardView key={`anime-award-${sourceId}`} sourceId={sourceId} />),
    leave: () => page.render(<p>a title</p>),
    main: () => page.document.querySelector("main")!,
  };
}

test("Back from a title finds the anime award page where it was left", () =>
  withDomPage(async (page) => {
    const award = awardPage(page);
    await award.open("crunchyroll");
    assert.equal(award.main().scrollTop, 0);
    award.scrollTo(award.main(), 1200);
    await award.leave();
    await award.open("crunchyroll");
    assert.equal(award.main().scrollTop, 1200);
  }));

test("another award begins at its top", () =>
  withDomPage(async (page) => {
    const award = awardPage(page);
    await award.open("crunchyroll");
    award.scrollTo(award.main(), 1200);
    await award.leave();
    await award.open("taaf");
    assert.equal(award.main().scrollTop, 0);
  }));
