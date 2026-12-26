import assert from "node:assert/strict";
import test from "node:test";
import { createContext } from "react";
import { turns } from "./helpers/flaky-service.ts";
import { evaluateModule, quietImports, withDomPage } from "./helpers/module-dom.ts";

const film = (n: number) => ({ id: `tt${n}`, type: "movie", name: `Film ${n}`, poster: "p" });
const page = (n: number) => Array.from({ length: 20 }, (_, i) => film(n * 100 + i));

const settings = { tmdbKey: "key" };
const rail = { id: "one", title: "One", kicker: "", params: {} };
const gate = createContext({ ready: true });
const same = (list: object[]) => list;
const claim = () => {};

type Ask = () => void | Promise<unknown>;

/** Each draws one row; its first page comes at once, `second` is what its next one waits for. */
const rows: Record<string, (second: Promise<object[]>, give: (ask: Ask) => void) => any> = {
  Catalogs: (second, give) => {
    const { CatalogShelf } = evaluateModule(
      "src/views/catalogs/catalog-shelf.tsx",
      quietImports({
        "@/components/feed-shelf": {
          FeedShelf: ({ onEndReached }: { onEndReached: Ask }) => void give(onEndReached),
        },
        "@/lib/anime-hide": { useHideAnimeMetas: (list: object[]) => list },
        "@/lib/catalog-browse": {
          browseFetcher: () => (n: number) => (n === 1 ? Promise.resolve(page(1)) : second),
          catalogTypeLabelKey: () => null,
        },
        "@/lib/view": { useView: () => ({}) },
        "@/lib/i18n": { useT: () => (text: string) => text },
      }),
    );
    return <CatalogShelf catalog={{ key: "one", type: "movie", name: "One" }} />;
  },
  "a filter page": (second, give) => {
    const { RailSection } = evaluateModule(
      "src/views/filter/rail-section.tsx",
      quietImports({
        "@/components/row": {
          Row: ({ onEndReached }: { onEndReached: Ask }) => void give(onEndReached),
          usePosterRow: () => ({}),
        },
        "@/lib/feed/seen-ids": {
          useClaimSeenIds: () => claim,
          useDedupOnSeenIds: () => same,
        },
        "@/lib/i18n": { useT: () => (text: string) => text },
        "@/lib/providers/tmdb": {
          tmdbDiscover: (_key: string, _type: string, asked: { page: string }) =>
            asked.page === "1" ? Promise.resolve(page(1)) : second,
        },
        "@/lib/settings": { useSettings: () => ({ settings }) },
        "./spotlight-gate": { MAX_PAGES: 5, MIN_INITIAL_FILL: 10, SpotlightGateContext: gate },
      }),
    );
    return <RailSection filter={{ mediaType: "movie" }} rail={rail} />;
  },
};

for (const [name, draw] of Object.entries(rows))
  test(`a row on ${name} says until when its next titles are on their way`, () =>
    withDomPage(async ({ act, render }) => {
      const before = globalThis.IntersectionObserver;
      Object.assign(globalThis, {
        IntersectionObserver: class {
          constructor(private tell: (seen: object[]) => void) {}
          observe() {
            this.tell([{ isIntersecting: true }]);
          }
          disconnect() {}
        },
      });
      try {
        let ask: Ask = () => {};
        let arrive: (list: object[]) => void = () => {};
        const second = new Promise<object[]>((done) => (arrive = done));
        await render(draw(second, (now) => (ask = now)));
        await act(turns);
        let there = false;
        const coming = ask();
        assert.ok(coming, "it gives back what it waits for");
        void coming.then(() => (there = true));
        await act(turns);
        assert.equal(there, false);
        arrive(page(2));
        await act(turns);
        assert.equal(there, true);
      } finally {
        Object.assign(globalThis, { IntersectionObserver: before });
      }
    }));
