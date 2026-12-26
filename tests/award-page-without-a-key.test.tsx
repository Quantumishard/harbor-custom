import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

const TOTAL = 60;
const film = (n: number) => ({ id: `tt${n}`, name: `Film ${n}` });

async function openAward(
  tmdbKey: string,
  look: (page: {
    films: () => number;
    press: () => Promise<void>;
    people: () => number;
  }) => Promise<void>,
) {
  await withDomPage(async ({ document, window, render, act }) => {
    Object.assign(globalThis, { localStorage: window.localStorage });
    Object.assign(globalThis, {
      IntersectionObserver: class {
        observe() {}
        disconnect() {}
      },
    });
    const grid = evaluateModule("src/views/award/film-grid.tsx", {
      "lucide-react": { ChevronDown: () => null },
      "@/components/pick-card": { PickCard: () => <article /> },
      "@/lib/i18n": { useT: () => (text: string) => text },
    });
    const { AwardView } = evaluateModule("src/views/award.tsx", {
      "lucide-react": { LayoutGrid: () => null, List: () => null },
      "@/components/back-to-top": { BackToTop: () => null },
      "@/components/icons/award-logo": { laurelColorFor: () => "#fff" },
      "@/lib/awards-catalog": { AWARD_CATALOG: { oscar: { description: "", tagline: "" } } },
      "@/lib/awards/award-page": {
        EMPTY_PEOPLE: { actors: [], directors: [], writers: [] },
        awardFilmTotal: () => TOTAL,
        loadAwardFilms: async (_key: string, _type: string, count: number) => ({
          films: Array.from({ length: Math.min(count, TOTAL) }, (_, n) => film(n)),
          done: count >= TOTAL,
        }),
        loadAwardPeople: async () => ({ actors: [], directors: [], writers: [] }),
      },
      "@/lib/settings": { useSettings: () => ({ settings: { tmdbKey } }) },
      "@/lib/view": { useScrollMemory: () => {} },
      "@/lib/i18n": { useT: () => (text: string) => text },
      "./award/award-hero": { AwardHero: () => null },
      "./award/award-list": { AwardList: () => null },
      "./award/film-grid": grid,
      "./award/people-rail": { PeopleRail: () => <aside /> },
    });
    await render(<AwardView awardType="oscar" />);
    await look({
      films: () => document.querySelectorAll("article").length,
      people: () => document.querySelectorAll("aside").length,
      press: () => act(() => [...document.querySelectorAll<HTMLElement>("button")].at(-1)!.click()),
    });
  });
}

test("the winning films are shown without a TMDB key, and all of them on request", async () => {
  await openAward("", async ({ films, press, people }) => {
    assert.equal(films(), 18);
    assert.equal(people(), 0, "the people behind an award do need the key");
    await press();
    assert.equal(films(), 42);
  });
});

test("with a key the people stand below the films", async () => {
  await openAward("key", async ({ films, press, people }) => {
    assert.equal(people(), 3);
    await press();
    assert.equal(films(), 42);
  });
});
