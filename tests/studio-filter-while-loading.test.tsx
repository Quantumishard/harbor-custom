import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { evaluateModule, quietImports, withDomPage } from "./helpers/module-dom.ts";

type Asked = { genre?: string; page: string; answer: (names: string[]) => Promise<void> };

const studio = (
  look: (page: {
    asked: Asked[];
    press: (chip: string) => Promise<void>;
    shown: () => (string | null)[];
    scroll: () => Promise<void>;
  }) => Promise<void>,
) =>
  withDomPage(async ({ document, render, act }) => {
    const asked: Asked[] = [];
    let watch: (entries: { isIntersecting: boolean }[]) => void = () => {};
    Object.assign(globalThis, {
      IntersectionObserver: class {
        constructor(seen: typeof watch) {
          watch = seen;
        }
        observe() {}
        disconnect() {}
      },
    });
    const { BrandBrowse } = evaluateModule(
      "src/views/filter/brand-browse.tsx",
      quietImports({
        "@/components/pick-card": { PickCard: ({ meta }: any) => <i data-film>{meta.name}</i> },
        "@/lib/feed/tags": { MOVIE_GENRES: { Action: 28, Drama: 18 }, TV_GENRES: {} },
        "@/lib/i18n": { useT: () => (text: string) => text },
        "@/lib/session-state": {
          useSessionState: (_key: string, first: any) => React.useState(first),
        },
        "@/lib/settings": { useSettings: () => ({ settings: { tmdbKey: "k" } }) },
        "@/lib/providers/tmdb/browse-kind": { browseDiscoverKey: () => "with_companies" },
        "@/lib/providers/tmdb": {
          tmdbDiscover: (_key: string, _type: string, params: Record<string, string>) =>
            new Promise((resolve) =>
              asked.push({
                genre: params.with_genres,
                page: params.page,
                answer: (names) => act(() => resolve(names.map((name) => ({ id: name, name })))),
              }),
            ),
        },
      }),
    );
    await render(
      <BrandBrowse filter={{ kind: "studio", name: "Warner", mediaType: "movie", id: 1 }} />,
    );
    await look({
      asked,
      press: (name) =>
        act(() =>
          [...document.querySelectorAll("button")].find((b) => b.textContent === name)!.click(),
        ),
      shown: () => [...document.querySelectorAll("[data-film]")].map((film) => film.textContent),
      scroll: () => act(() => watch([{ isIntersecting: true }])),
    });
  });

const full = (name: string) => Array.from({ length: 20 }, (_, i) => `${name}${i}`);

test("a filter picked while the films still load shows its own films only", () =>
  studio(async ({ asked, press, shown }) => {
    await press("Drama");
    assert.deepEqual(
      asked.map((question) => question.genre),
      [undefined, "18"],
      "asked for at once, not after the old answer",
    );
    await asked[0].answer(full("any"));
    assert.deepEqual(shown(), [], "the late answer belongs to the old filter");
    await asked[1].answer(["drama"]);
    assert.deepEqual(shown(), ["drama"]);
  }));

test("an old answer after the new one adds nothing", () =>
  studio(async ({ asked, press, shown, scroll }) => {
    await press("Drama");
    await asked[1].answer(full("drama"));
    await asked[0].answer(["any"]);
    assert.deepEqual(shown(), full("drama"));
    await scroll();
    assert.deepEqual([asked[2].genre, asked[2].page], ["18", "2"], "and the list goes on");
  }));

test("a filter picked while the next page loads starts at its first page", () =>
  studio(async ({ asked, press, shown, scroll }) => {
    await asked[0].answer(full("any"));
    await scroll();
    await scroll();
    assert.equal(asked.length, 2, "a page is asked for once");
    await press("Drama");
    await asked[1].answer(full("more"));
    assert.deepEqual(shown(), []);
    assert.deepEqual([asked[2].genre, asked[2].page], ["18", "1"]);
    await asked[2].answer(["drama"]);
    assert.deepEqual(shown(), ["drama"]);
  }));
