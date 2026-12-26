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

const home = { imdbId: "tt100", type: "movie" as const, title: "Movie" };
const playing: contextStore.SubtitleContentContext = {
  candidateIds: ["tt100"],
  stremioId: "tt100",
  filename: "Movie.2024.1080p.WEB-DL-GROUP.mkv",
  videoHash: null,
  videoSize: null,
};
const hashed = { ...playing, videoHash: "0123456789abcdef", videoSize: 700_000_000 };

let titleLookup: Promise<unknown[]> = Promise.resolve([]);

function row(id: string): SubResult {
  return { id, url: `https://subs.test/${id}.srt`, lang: "en", source: "addon", title: id };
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
  const button = (name: string, onClick: () => void) =>
    React.createElement("button", { "data-name": name, onClick });
  const dependencies: Record<string, unknown> = {
    react: React,
    "react/jsx-runtime": jsxRuntime,
    "lucide-react": { Check: none, Loader2: none, Plus: none, Search: none },
    "@/lib/subtitles/search-query": searchQuery,
    "@/components/player/subtitle-menu/utils": { isVeryNewRelease: () => false },
    "@/components/player/subtitle-menu/subtitle-context-store": contextStore,
    "@/lib/auth": { useAuth: () => ({ authKey: null }) },
    "@/lib/settings": { useSettings: () => ({ settings }) },
    "@/lib/subtitles/added-subs": { markAddedSub() {}, useAddedSubs: () => new Set() },
    "@/lib/subtitles/addon-source": { gatherSubtitleAddons: async () => [] },
    "@/lib/subtitles/translation-jobs": { useTranslationJobs: () => [] },
    "@/lib/subtitles/language": language,
    "@/lib/subtitles/result-rows": resultRows,
    "@/lib/subtitles/provider-label": providerLabel,
    "@/lib/subtitles/search": {
      MANUAL_SUBTITLE_TIMEOUTS: { timeoutMs: 8_000, addonTimeoutMs: 16_000 },
      searchSubtitles: (query: SubSearchQuery, opts: SearchOptions) =>
        new Promise<SubResult[]>((resolve) => calls.push({ query, opts, resolve })),
    },
    "@/lib/subtitles/title-search": {
      parseTitleQuery: () => ({ title: "Other" }),
      searchTitleCandidates: () => titleLookup,
      bestCandidate: () => ({ imdbId: "tt200", type: "movie", name: "Other" }),
    },
    "../bp-i18n": { useBpT: () => (message: string) => message },
    "../bp-keyboard": {
      BpKeyboard: (p: { onChar: (c: string) => void }) => button("key", () => p.onChar("x")),
    },
    "./bp-subtitle-parts": {
      LABEL: "",
      NOTE: "",
      SPIN: "",
      Row: (p: { children: unknown }) => p.children,
      Chip: (p: { label: string; onPress: () => void }) => button(p.label, p.onPress),
      Stepper: none,
      SubLine: (p: { title: string; onPress: () => void }) =>
        React.createElement("button", { "data-row": p.title, onClick: p.onPress }),
      resultDetail: () => "",
      tagsOf: () => [],
    },
  };
  const source = readFileSync(
    new URL("../src/views/big-picture/player/bp-subtitle-find.tsx", import.meta.url),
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
  const render = async (ctx: contextStore.SubtitleContentContext) => {
    await React.act(async () => {
      root.render(
        React.createElement(exports.BpSubtitleFind, {
          home,
          metaTitle: "Movie",
          playing: ctx,
          hideHI: false,
          forcedOnly: false,
          onAddSubtitle: async () => true,
        }),
      );
    });
    await flush();
  };
  await render(playing);
  return {
    calls,
    flush,
    render,
    press: async (name: string) => {
      const target = document.querySelector<HTMLButtonElement>(`[data-name="${name}"]`);
      assert.ok(target, name);
      await React.act(async () => target.click());
      await flush();
    },
    row: (id: string) => document.querySelector<HTMLButtonElement>(`[data-row="${id}"]`),
    shown: () =>
      [...document.querySelectorAll("[data-row]")].map((el) => el.getAttribute("data-row")),
    dispose: async () => {
      await React.act(async () => root.unmount());
      dom.window.close();
    },
  };
}

test("the TV search asks again with the file's hash and keeps its rows meanwhile", async () => {
  const p = await panel();
  try {
    assert.equal(p.calls.length, 1);
    await React.act(async () => p.calls[0].opts.onPartial?.([row("a")], 1));
    await p.render(hashed);
    assert.equal(p.calls.length, 1, "the running search finishes first");
    p.calls[0].resolve([row("a"), row("b")]);
    await p.flush();
    assert.equal(p.calls.length, 2);
    assert.equal(p.calls[1].query.videoHash, hashed.videoHash);
    await React.act(async () => p.calls[1].opts.onPartial?.([row("c")], 1));
    assert.deepEqual(p.shown(), ["a", "b"]);
    p.calls[1].resolve([row("c"), row("b")]);
    await p.flush();
    assert.deepEqual(p.shown(), ["c", "b", "a"]);
    await p.render({ ...hashed });
    assert.equal(p.calls.length, 2, "one hash is asked for once");
  } finally {
    await p.dispose();
  }
});

test("the focused row stays on the TV list when new rows come in above it", async () => {
  const p = await panel();
  try {
    const first = Array.from({ length: 60 }, (_, i) => row(`r${i}`));
    p.calls[0].resolve(first);
    await p.flush();
    assert.equal(p.shown().length, 40, "one page");
    p.row("r39")!.focus();
    await p.render(hashed);
    p.calls[1].resolve([row("n0"), row("n1"), ...first]);
    await p.flush();
    assert.equal(p.shown()[0], "n0");
    assert.equal(document.activeElement?.getAttribute("data-row"), "r39");
  } finally {
    await p.dispose();
  }
});

test("a hash does not disturb a TV search for another title", async () => {
  const p = await panel();
  try {
    p.calls[0].resolve([row("a")]);
    await p.flush();
    await p.press("key");
    await p.press("Search");
    assert.equal(p.calls.length, 2);
    assert.equal(p.calls[1].query.imdbId, "tt200");
    p.calls[1].resolve([row("other")]);
    await p.render(hashed);
    assert.equal(p.calls.length, 2);
    assert.deepEqual(p.shown(), ["other"]);

    await p.press("Back to what's playing");
    assert.equal(p.calls.length, 3, "going back searches once, with the hash");
    assert.equal(p.calls[2].query.videoHash, hashed.videoHash);
  } finally {
    await p.dispose();
  }
});

test("a TV search never asks with the hash of a file that stopped playing", async () => {
  const p = await panel();
  try {
    await p.render(hashed);
    await p.render(playing);
    p.calls[0].resolve([row("a")]);
    await p.flush();
    assert.equal(p.calls.length, 1);
    await p.render({ ...hashed, videoHash: "fedcba9876543210" });
    assert.equal(p.calls.length, 2);
    assert.equal(p.calls[1].query.videoHash, "fedcba9876543210");
  } finally {
    await p.dispose();
  }
});

test("rows that came in one go stay on the TV list while it asks again", async () => {
  const p = await panel();
  try {
    await p.render(hashed);
    p.calls[0].resolve([row("a")]);
    await p.flush();
    assert.equal(p.calls.length, 2);
    assert.deepEqual(p.shown(), ["a"]);
  } finally {
    await p.dispose();
  }
});

for (const hashFirst of [true, false]) {
  test(`looking up another title drops the waiting TV search (hash first: ${hashFirst})`, async () => {
    let found: (rows: unknown[]) => void = () => {};
    titleLookup = new Promise((resolve) => (found = resolve));
    const p = await panel();
    try {
      await React.act(async () => p.calls[0].opts.onPartial?.([row("a")], 1));
      if (hashFirst) await p.render(hashed);
      await p.press("key");
      await p.press("Search");
      if (!hashFirst) await p.render(hashed);
      p.calls[0].resolve([row("a")]);
      await p.flush();
      assert.equal(p.calls.length, 1, "nothing is asked for the old title");
      assert.deepEqual(p.shown(), []);
      found([]);
      await p.flush();
      assert.equal(p.calls.length, 2);
      assert.equal(p.calls[1].query.imdbId, "tt200");
    } finally {
      titleLookup = Promise.resolve([]);
      await p.dispose();
    }
  });
}

test("a waiting TV search is dropped when the panel closes", async () => {
  const p = await panel();
  await React.act(async () => p.calls[0].opts.onPartial?.([row("a")], 1));
  await p.render(hashed);
  await p.dispose();
  p.calls[0].resolve([row("a")]);
  for (let i = 0; i < 20; i++) await Promise.resolve();
  assert.equal(p.calls.length, 1);
});
