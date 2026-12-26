import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule, quietImports } from "./helpers/module-dom.ts";
import { LATER, browser, cacheParts, down, json } from "./helpers/flaky-service.ts";

test("the manga made from a book is found a minute after a failure", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  browser(t);
  let up = false;
  const asked: string[] = [];
  const manga = {
    id: "m1",
    attributes: { title: { en: "Some Book" } },
    relationships: [{ type: "author", attributes: { name: "Jane Doe" } }],
  };
  const { ebookAdaptations } = evaluateModule(
    "src/lib/ebook/api.ts",
    quietImports({
      "@/lib/i18n": { getUiLanguage: () => "en" },
      "@/lib/safe-fetch": {
        safeFetch: async (url: string) => {
          asked.push(url);
          if (!up) return down();
          return json(url.includes("mangadex") ? { data: [manga] } : {});
        },
      },
    }),
  );
  const book = { id: "b", source: "source", title: "Some Book", authors: ["Jane Doe"] };
  const found = async () => (await ebookAdaptations(book)).manga.length;
  assert.equal(await found(), 0);
  const first = asked.length;
  up = true;
  assert.equal(await found(), 0);
  assert.equal(asked.length, first, "not again within the minute");
  t.mock.timers.tick(LATER);
  assert.equal(await found(), 1);
  const second = asked.length;
  t.mock.timers.tick(LATER);
  assert.equal(await found(), 1);
  assert.equal(asked.length, second, "a whole answer is kept");
});

const book = { title: "Some Book", author: "Jane Doe" };
const hit = { title: "Some Book", authors: ["Jane Doe"] };
const nyt = (t: any, answer: (events: any, turn: number) => unknown[]) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  let asked = 0;
  const module = evaluateModule("src/lib/ebook/nyt-availability.ts", {
    ...cacheParts,
    "./providers": {
      searchSourceEBooks: async (_q: string, _id: unknown, _offset: unknown, events: unknown) =>
        answer(events, (asked += 1)),
    },
  });
  const look = async () => {
    await module.resolveNytBooks([book]);
    return module.readNytMatch(book).state;
  };
  return { look, asked: () => asked };
};

test("a bestseller is not missing for good because a source did not answer", async (t) => {
  const { look, asked } = nyt(t, (events, turn) => {
    if (turn > 1) return [hit];
    events?.onUnanswered?.();
    return [];
  });
  assert.equal(await look(), "missing");
  assert.equal(await look(), "missing");
  assert.equal(asked(), 1, "not again within the minute");
  t.mock.timers.tick(LATER);
  assert.equal(await look(), "found");
});

test("a bestseller no source has is searched for once", async (t) => {
  const { look, asked } = nyt(t, () => []);
  assert.equal(await look(), "missing");
  t.mock.timers.tick(LATER);
  assert.equal(await look(), "missing");
  assert.equal(asked(), 1);
});

test("the search in the book sources says when one of them did not answer", async () => {
  const search = (answer: () => Promise<unknown[]>) => {
    const same = (list: unknown[]) => list;
    const { searchSourceEBooks } = evaluateModule(
      "src/lib/ebook/providers.ts",
      quietImports({
        "./extensions": {
          loadEBookExtensions: async () => {},
          installedEBookPlugins: () => [],
          subscribeEBookExtensions: () => {},
        },
        "./sources": {
          listEBookSources: () => [{ id: "g", kind: "gutendex", name: "G" }],
          subscribeEBookSources: () => {},
        },
        "./local-details": { applyLocalEBookDetails: (book: unknown) => book },
        "./api": { dedupeEBooks: same, mergeEBookMetadata: same },
        "./search-performance": {
          createAsyncIndexCache: () => ({}),
          withSearchDeadline: (run: (signal?: AbortSignal) => unknown) => run(),
        },
        "./gutendex": { gutendexSearch: answer },
      }),
    );
    let unanswered = 0;
    const onUnanswered = () => (unanswered += 1);
    return searchSourceEBooks("Some Book", undefined, 0, { onUnanswered }).then(() => unanswered);
  };
  assert.equal(await search(() => Promise.reject(new Error("offline"))), 1);
  assert.equal(await search(async () => []), 0);
});
