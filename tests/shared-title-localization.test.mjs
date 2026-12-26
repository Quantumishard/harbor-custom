import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as React from "react";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";

const base = {
  id: "tt123",
  type: "series",
  name: "English title",
  description: "English synopsis",
  releaseInfo: "2020",
};
const preferences = {
  tmdbKey: "fixture",
  tmdbLanguage: "ar",
  uiLanguage: "en",
  translateTitles: true,
  translateDescriptions: true,
  animeTitleLanguage: "english",
};
const record = {
  id: 9,
  name: "عنوان عربي",
  overview: "قصة عربية كاملة",
  first_air_date: "2020-01-01",
};

function fixture(get = async () => record) {
  const calls = [];
  const deps = {
    react: React,
    "@/lib/providers/tmdb/tmdb-client": {
      get: async (...args) => {
        calls.push(args);
        return get(...args);
      },
    },
    "@/lib/providers/tmdb/tmdb-imdb-resolve": {
      tmdbIdFromImdb: async (_key, _id, type) =>
        "tmdb:" + (type === "series" ? "tv" : "movie") + ":9",
    },
    "@/lib/providers/tmdb/tmdb-title-fallback": {
      pickTmdbTitle: ({ localized }) => localized,
      tmdbEnglishTitle: () => undefined,
      tmdbEnglishTranslation: () => undefined,
    },
    "@/lib/metadata-ai-translation": {
      aiPickTmdbTitle: async ({ localized }) => localized,
      aiTranslateOverview: async (text) => text,
    },
    "@/lib/localized-text": {
      pickLocalizedText: (values, { lang }) =>
        [...values]
          .sort((a, b) => b.score - a.score)
          .find((v) => (lang === "ar" ? /[\u0600-\u06ff]/.test(v.text) : !!v.text))?.text,
    },
    "@/lib/episode-text-language": {
      isTextInLanguage: (text, lang) =>
        lang === "ar" ? /[\u0600-\u06ff]/.test(text) : !/[\u0600-\u06ff]/.test(text),
    },
    "@/lib/anime-title": { resolvePreferredAnimeTitle: async () => "Preferred anime title" },
    "@/lib/providers/anime-entry": { resolveAnimeEntry: async () => ({ kitsuId: 77 }) },
    "@/lib/providers/anime-mapping": { kitsuToImdb: async () => "tt123" },
  };
  const api = {};
  const code = ts.transpileModule(
    readFileSync(
      new URL("../src/lib/social/shared-title-localization.ts", import.meta.url),
      "utf8",
    ),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText;
  new Function("require", "exports", code)((id) => {
    assert.ok(id in deps, id);
    return deps[id];
  }, api);
  return { ...api, calls };
}

test("DM title and synopsis localization respect independent preferences", async () => {
  const api = fixture();
  const summaryOnly = await api.localizeSharedTitle(base, {
    ...preferences,
    translateTitles: false,
  });
  assert.equal(summaryOnly.name, undefined);
  assert.equal(summaryOnly.description, record.overview);
  const titleOnly = await api.localizeSharedTitle(base, {
    ...preferences,
    translateDescriptions: false,
  });
  assert.equal(titleOnly.name, record.name);
  assert.equal(titleOnly.description, undefined);
  assert.equal(api.calls[0][1], "tv/9");
  assert.equal(api.calls[0][2].language, "ar");
  const before = api.calls.length;
  assert.deepEqual(
    await api.localizeSharedTitle(base, {
      ...preferences,
      translateTitles: false,
      translateDescriptions: false,
    }),
    {},
  );
  assert.equal(api.calls.length, before);
});

test("missing translations preserve source text and MangaUpdates aliases need no video API key", async () => {
  const api = fixture(async () => null);
  assert.deepEqual(await api.localizeSharedTitle(base, preferences), {});
  const manga = await api.localizeSharedTitle(
    {
      ...base,
      id: "mangaupdates:42",
      type: "manga",
      alternateTitles: ["English title", "اسم المانغا"],
    },
    { ...preferences, tmdbKey: "" },
  );
  assert.equal(manga.name, "اسم المانغا");
  assert.equal(
    manga.description,
    undefined,
    "no fabricated translation for an English-only catalogue",
  );
});

test("anime localization refuses parent-series translations and wrong record IDs", async () => {
  const api = fixture();
  const anime = await api.localizeSharedTitle(
    { ...base, id: "kitsu:77", releaseInfo: "2023" },
    preferences,
  );
  assert.equal(anime.name, "Preferred anime title");
  assert.equal(anime.description, undefined);
  assert.deepEqual(
    await fixture(async () => ({ ...record, id: 10 })).localizeSharedTitle(base, preferences),
    {},
  );
});

test("same-year anime parts cannot inherit a parent title, while verified aliases can localize", async () => {
  const api = fixture(async () => ({ ...record, original_name: "Parent series" }));
  const part = await api.localizeSharedTitle(
    { ...base, id: "kitsu:77", name: "Parent series Part 2", alternateTitles: ["Part two"] },
    preferences,
  );
  assert.equal(part.description, undefined);
  const exact = await api.localizeSharedTitle(
    { ...base, id: "kitsu:77", alternateTitles: ["Parent series"] },
    preferences,
  );
  assert.equal(exact.name, record.name);
  assert.equal(exact.description, record.overview);
});

test("changing metadata language discards old in-flight title and synopsis responses", async () => {
  const dom = new JSDOM('<div id="root"></div>');
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const jobs = [];
  const api = fixture(
    (_key, _path, options) => new Promise((resolve) => jobs.push({ options, resolve })),
  );
  function View({ settings }) {
    const result = api.useSharedTitleText(base, true, settings);
    return React.createElement("p", null, result.name + " · " + result.description);
  }
  const root = createRoot(document.getElementById("root"));
  try {
    await React.act(async () => root.render(React.createElement(View, { settings: preferences })));
    await React.act(async () =>
      root.render(React.createElement(View, { settings: { ...preferences, tmdbLanguage: "fr" } })),
    );
    await React.act(async () => jobs[0].resolve(record));
    assert.equal(document.body.textContent, "English title · English synopsis");
    await React.act(async () =>
      jobs[1].resolve({ ...record, name: "Titre français", overview: "Résumé français" }),
    );
    assert.match(document.body.textContent, /Titre français/);
    assert.match(document.body.textContent, /Résumé français/);
    assert.doesNotMatch(document.body.textContent, /عنوان عربي/);
  } finally {
    await React.act(async () => root.unmount());
    dom.window.close();
  }
});
