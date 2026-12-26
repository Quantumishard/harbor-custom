import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { ensureUiLocale } from "../src/lib/i18n/load-locale.ts";
import { getUiLanguage, setUiLanguage } from "../src/lib/i18n/store.ts";
import { t } from "../src/lib/i18n/translate.ts";
import * as votes from "../src/lib/rating-with-votes.ts";

const nothing = () => {};
const modules: Record<string, unknown> = {
  react: React,
  "react/jsx-runtime": jsx,
  "@/lib/i18n": { useT: () => t },
  "@/lib/settings": { useSettings: () => ({ settings: {} }) },
  "@/lib/view": { useView: () => ({}) },
  "@/lib/providers/podcast-criticism": { useCriticism: () => [] },
  "@/lib/format-money": { compactUsd: () => null },
  "@/lib/rating-with-votes": votes,
};
const idle = new Proxy({}, { get: (_, name) => (name === "__esModule" ? true : nothing) });
/** Runs one screen file; whatever it imports beyond the modules above draws and does nothing. */
function screen(path: string) {
  const source = readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  const exports: Record<string, any> = {};
  new Function("require", "exports", outputText)((name: string) => modules[name] ?? idle, exports);
  return exports;
}
const { InfoBlock } = screen("views/detail/info-block.tsx");
const { bpFactRows } = screen("views/big-picture/bp-facts.tsx");
const { MangaUpdatesSection } = screen("views/manga/mangaupdates-info.tsx");

/** A title page's details with nothing in them but the rating. */
const rated = (rating: string | undefined, voteCount: number) =>
  new Proxy({ rating, voteCount, kind: "movie" } as Record<string, unknown>, {
    get: (known, name) => (name in known ? known[name as string] : textFields.has(name) ? "" : []),
  });
const textFields = new Set<string | symbol>(
  "status title originalTitle releaseDate runtime budget revenue imdbId year".split(" "),
);

const places: Record<string, (detail: unknown) => string | undefined> = {
  "the title page": (detail) =>
    /<dd[^>]*>(.*?)<\/dd>/.exec(renderToStaticMarkup(<InfoBlock detail={detail} />))?.[1],
  "Big Picture": (detail) =>
    bpFactRows(detail, t).find(([label]: [string, string]) => label === "Rating")?.[1],
};

for (const [place, rating] of Object.entries(places)) {
  test(`${place} names the votes behind a rating only when there are any`, () => {
    assert.equal(rating(rated("8.4", 1)), `8.4 · ${t("{n} votes", { n: 1 })}`);
    assert.equal(rating(rated("8.4", 12)), "8.4 · 12 votes");
    const grouped = (1204).toLocaleString();
    assert.equal(rating(rated("8.4", 1204)), `8.4 · ${t("{n} votes", { n: grouped })}`);
    assert.equal(rating(rated("8.4", 0)), "8.4");
    assert.equal(rating(rated(undefined, 0)), undefined);
  });
}

test("MangaUpdates selects the singular vote form too", () => {
  const info = {
    rating: 8.4,
    ratingVotes: 1,
    altTitles: [],
    related: [],
    recommendations: [],
    genres: [],
  };
  const html = renderToStaticMarkup(<MangaUpdatesSection info={info} />);
  assert.ok(html.includes(`>${t("{n} votes", { n: 1 })}<`));
});

test("vote counts select the language's one and few forms before number formatting", async () => {
  const original = getUiLanguage();
  try {
    const cases = [
      ["ru", 2],
      ["ru", 1001],
      ["es", 1],
      ["ar", 3],
    ] as const;
    for (const [lang, n] of cases) {
      await ensureUiLocale(lang);
      setUiLanguage(lang);
      const label = t("{n} votes", { n });
      assert.notEqual(label, t("{n} votes", { n: String(n) }), lang);
      assert.equal(
        votes.ratingWithVotes({ rating: "8.4", voteCount: n }, t),
        `8.4 · ${label.replace(String(n), n.toLocaleString())}`,
      );
    }
  } finally {
    setUiLanguage(original);
  }
});
