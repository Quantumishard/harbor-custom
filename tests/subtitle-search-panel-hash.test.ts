import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { JSDOM } from "jsdom";
import * as React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import * as contextStore from "../src/components/player/subtitle-menu/subtitle-context-store";
import * as searchQuery from "../src/lib/subtitles/search-query";
import * as language from "../src/lib/subtitles/language";
import * as providerLabel from "../src/lib/subtitles/provider-label";
import * as searchCache from "../src/lib/subtitles/search-cache";
import * as resultRows from "../src/lib/subtitles/result-rows";
import type { SearchOptions } from "../src/lib/subtitles/search";
import type { SubResult, SubSearchQuery } from "../src/lib/subtitles/types";

type Call = {
  query: SubSearchQuery;
  opts: SearchOptions;
  resolve: (rows: SubResult[]) => void;
};

const settings = {
  subProvidersEnabled: {},
  preferredSubLangs: ["English"],
  wyzieApiKey: "",
  subdlApiKey: "",
  subsourceApiKey: "",
};

let titleLookup: Promise<unknown[]> = Promise.resolve([]);

function row(id: string): SubResult {
  return { id, url: `https://subs.test/${id}.srt`, lang: "en", source: "addon", title: "Addon" };
}

async function panel() {
  const dom = new JSDOM("<!doctype html><div id='root'></div>", { url: "http://localhost" });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const calls: Call[] = [];
  const none = () => null;
  const dependencies: Record<string, unknown> = {
    react: React,
    "react/jsx-runtime": jsxRuntime,
    "lucide-react": { Loader2: none, Search: none, SlidersHorizontal: none, X: none },
    "@/lib/subtitles/search-query": searchQuery,
    "@/lib/auth": { useAuth: () => ({ authKey: null }) },
    "@/lib/subtitles/addon-source": { gatherSubtitleAddons: async () => [] },
    "@/lib/subtitles/language": language,
    "@/components/hover-tooltip": { HoverTooltip: (p: { children: unknown }) => p.children },
    "@/lib/subtitles/search": {
      MANUAL_SUBTITLE_TIMEOUTS: { timeoutMs: 8_000, addonTimeoutMs: 16_000 },
      searchSubtitles: (query: SubSearchQuery, opts: SearchOptions) =>
        new Promise<SubResult[]>((resolve) => calls.push({ query, opts, resolve })),
    },
    "@/lib/subtitles/provider-label": providerLabel,
    "@/lib/subtitles/title-search": {
      bestCandidate: () => null,
      parseTitleQuery: (title: string) => ({ title }),
      searchTitleCandidates: () => titleLookup,
    },
    "@/lib/settings": { useSettings: () => ({ settings }) },
    "@/lib/i18n": { useT: () => (message: string) => message },
    "./subtitle-context-store": contextStore,
    "../menu-keys": { PlayerMenuKeys: none },
    "./utils": { isVeryNewRelease: () => false },
    "./search-results": {
      FilterChip: none,
      LangGroup: ({ items }: { items: SubResult[] }) =>
        React.createElement(
          "ul",
          null,
          items.map((r) => React.createElement("li", { key: r.url, "data-id": r.id })),
        ),
    },
    "@/lib/subtitles/search-cache": searchCache,
    "@/lib/subtitles/result-rows": resultRows,
    "./title-suggest": { TargetBar: none, TitleSuggestDropdown: none },
  };
  const source = readFileSync(
    new URL("../src/components/player/subtitle-menu/search-section.tsx", import.meta.url),
    "utf8",
  );
  const code = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  const exports: any = {};
  new Function("require", "exports", code)((id: string) => {
    assert.ok(id in dependencies, `Unexpected module ${id}`);
    return dependencies[id];
  }, exports);
  const root = createRoot(document.getElementById("root")!);
  const flush = async () => {
    await React.act(async () => {
      for (let i = 0; i < 20; i++) await Promise.resolve();
    });
  };
  await React.act(async () => {
    root.render(
      React.createElement(exports.SearchSection, {
        metaImdbId: "tt100",
        metaTitle: "Movie",
        onAddSubtitle: async () => true,
      }),
    );
  });
  await flush();
  return {
    calls,
    flush,
    shown: () => [...document.querySelectorAll("li")].map((li) => li.getAttribute("data-id")),
    searchFor: async (title: string) => {
      const props = (): any => {
        const input: any = document.querySelector("input");
        return input[Object.keys(input).find((key) => key.startsWith("__reactProps$"))!];
      };
      await React.act(async () => props().onChange({ target: { value: title } }));
      await React.act(async () => props().onKeyDown({ key: "Enter" }));
      await flush();
    },
    dispose: async () => {
      await React.act(async () => root.unmount());
      contextStore.publishSubtitleContext(null);
      dom.window.close();
    },
  };
}

const playing = {
  candidateIds: ["tt100"],
  stremioId: "tt100",
  filename: "Movie.2024.1080p.WEB-DL-GROUP.mkv",
  videoHash: null,
  videoSize: null,
};

test("the open search panel keeps its rows while it searches again with the file's hash", async () => {
  contextStore.publishSubtitleContext(playing);
  const p = await panel();
  try {
    assert.equal(p.calls.length, 1);
    p.calls[0].resolve([row("a"), row("b")]);
    await p.flush();
    assert.deepEqual(p.shown(), ["a", "b"]);

    await React.act(async () => {
      contextStore.publishSubtitleContext({
        ...playing,
        videoHash: "0123456789abcdef",
        videoSize: 700_000_000,
      });
    });
    await p.flush();
    assert.equal(p.calls.length, 2, "the hash starts another search");
    assert.equal(p.calls[1].query.videoHash, "0123456789abcdef");
    assert.deepEqual(p.shown(), ["a", "b"], "the rows stay while it runs");
    await React.act(async () => p.calls[1].opts.onPartial?.([row("c")], 1));
    await p.flush();
    assert.deepEqual(p.shown(), ["a", "b"], "a partial answer doesn't reshuffle them");
    assert.match(
      document.body.textContent ?? "",
      /Still searching/,
      "it still says it is searching",
    );

    p.calls[1].resolve([row("c"), row("a"), row("b")]);
    await p.flush();
    assert.deepEqual(p.shown(), ["c", "a", "b"]);
  } finally {
    await p.dispose();
  }
});

const hashed = { ...playing, videoHash: "0123456789abcdef", videoSize: 700_000_000 };

test("a hash that arrives during the first search lets it finish into the list", async () => {
  contextStore.publishSubtitleContext(playing);
  const p = await panel();
  try {
    await React.act(async () => p.calls[0].opts.onPartial?.([row("a")], 2));
    assert.deepEqual(p.shown(), ["a"]);
    await React.act(async () => contextStore.publishSubtitleContext(hashed));
    await p.flush();
    assert.equal(p.calls.length, 1, "the running search is not replaced");
    await React.act(async () => p.calls[0].opts.onPartial?.([row("a"), row("b")], 1));
    assert.deepEqual(p.shown(), ["a", "b"]);

    p.calls[0].resolve([row("a"), row("b"), row("c"), row("d")]);
    await p.flush();
    assert.deepEqual(p.shown(), ["a", "b", "c", "d"]);
    assert.equal(p.calls.length, 2, "the search with the hash follows it");
    assert.equal(p.calls[1].query.videoHash, hashed.videoHash);
  } finally {
    await p.dispose();
  }
});

test("a hash that arrives before the first rows does not restart the search", async () => {
  contextStore.publishSubtitleContext(playing);
  const p = await panel();
  try {
    await React.act(async () => contextStore.publishSubtitleContext(hashed));
    await p.flush();
    assert.equal(p.calls.length, 1);
    p.calls[0].resolve([row("a")]);
    await p.flush();
    assert.equal(p.calls.length, 2);
    assert.deepEqual(p.shown(), ["a"], "its rows stay while the search with the hash runs");
  } finally {
    await p.dispose();
  }
});

test("a search with the hash shows rows as they come when the first one found none", async () => {
  contextStore.publishSubtitleContext(playing);
  const p = await panel();
  try {
    await React.act(async () => contextStore.publishSubtitleContext(hashed));
    p.calls[0].resolve([]);
    await p.flush();
    await React.act(async () => p.calls[1].opts.onPartial?.([row("a")], 1));
    assert.deepEqual(p.shown(), ["a"]);
  } finally {
    await p.dispose();
  }
});

for (const hashFirst of [true, false]) {
  test(`looking up another title drops the search with the hash (hash first: ${hashFirst})`, async () => {
    let found: (rows: unknown[]) => void = () => {};
    titleLookup = new Promise((resolve) => (found = resolve));
    contextStore.publishSubtitleContext(playing);
    const p = await panel();
    const publishHash = () => React.act(async () => contextStore.publishSubtitleContext(hashed));
    try {
      await React.act(async () => p.calls[0].opts.onPartial?.([row("a")], 1));
      if (hashFirst) await publishHash();
      await p.searchFor("Other");
      if (!hashFirst) await publishHash();
      p.calls[0].resolve([row("a")]);
      await p.flush();
      assert.equal(p.calls.length, 1, "nothing is asked for the old title");
      assert.deepEqual(p.shown(), []);
      found([]);
      await p.flush();
      const later = p.calls.slice(1).map((c) => c.query);
      assert.ok(later.length > 0);
      assert.ok(later.every((q) => q.title === "Other" && q.videoHash === undefined));
    } finally {
      titleLookup = Promise.resolve([]);
      await p.dispose();
    }
  });
}

test("a background search never takes rows off the list", async () => {
  for (const [found, expected] of [
    [[], ["a", "b"]],
    [
      ["b", "c"],
      ["b", "c", "a"],
    ],
  ]) {
    contextStore.publishSubtitleContext(playing);
    const p = await panel();
    try {
      p.calls[0].resolve([row("a"), row("b")]);
      await p.flush();
      await React.act(async () => contextStore.publishSubtitleContext(hashed));
      await p.flush();
      await React.act(async () => p.calls[1].opts.onPartial?.([], 1));
      p.calls[1].resolve(found.map(row));
      await p.flush();
      assert.deepEqual(p.shown(), expected);
      assert.doesNotMatch(document.body.textContent ?? "", /Still searching/);
    } finally {
      await p.dispose();
    }
  }
});

test("a waiting background search is dropped when the panel closes", async () => {
  contextStore.publishSubtitleContext(playing);
  const p = await panel();
  await React.act(async () => p.calls[0].opts.onPartial?.([row("a")], 1));
  await React.act(async () => contextStore.publishSubtitleContext(hashed));
  await p.dispose();
  p.calls[0].resolve([row("a")]);
  for (let i = 0; i < 20; i++) await Promise.resolve();
  assert.equal(p.calls.length, 1);
});

test("a search for another title still starts from an empty list", async () => {
  contextStore.publishSubtitleContext(playing);
  const p = await panel();
  try {
    p.calls[0].resolve([row("a")]);
    await p.flush();
    await React.act(async () => {
      contextStore.publishSubtitleContext({
        ...playing,
        candidateIds: ["tt200"],
        stremioId: "tt200",
      });
    });
    await p.flush();
    assert.equal(p.calls.length, 2);
    assert.deepEqual(p.shown(), [], "rows of what played before are gone");
  } finally {
    await p.dispose();
  }
});
