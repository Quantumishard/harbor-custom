import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { JSDOM } from "jsdom";
import * as React from "react";
import { createRoot } from "react-dom/client";
import * as audioChoice from "../src/lib/player/audio-choice";
import * as playbackHistory from "../src/lib/playback-history";
import * as continuation from "../src/lib/player/continue-playback";
import * as subtitleChoice from "../src/lib/player/subtitle-choice";
import * as trackPreferences from "../src/lib/player/track-preferences";
import * as audioLanguage from "../src/lib/player/audio-language";
import * as language from "../src/lib/subtitles/language";
import * as providerLabel from "../src/lib/subtitles/provider-label";
import * as fileHints from "../src/lib/subtitles/file-hints";
import * as autoloadRun from "../src/lib/subtitles/autoload-run";
import { initialPlayerSnapshot, type TrackInfo } from "../src/lib/player/bridge";
import * as trackSelection from "../src/lib/subtitles/track-selection";
import type { SubtitleContentContext } from "../src/components/player/subtitle-menu/subtitle-context-store";
import type { SubFetchParams } from "../src/lib/subtitles/fetch-into-player";
import type { PlayerSrc } from "../src/lib/view";

type Fixture = {
  contexts: Array<SubtitleContentContext | null>;
  fetches: SubFetchParams[];
  hashes: unknown[];
  refresh: () => Promise<void>;
  render: (src: PlayerSrc, firstFrameReady?: boolean) => Promise<void>;
  dispose: () => Promise<void>;
};

type MovieHash = { hash: string; size: number } | null;

async function fixture(options: {
  captions?: { discovering: boolean; tracks: TrackInfo[]; picks: (string | null)[] };
  movieHash?: MovieHash | Promise<MovieHash>;
  /** Keeps the first search running until it resolves. */
  firstSearch?: Promise<void>;
  addons?: Array<{ transportUrl: string; manifest: { id: string; name: string } }>;
  addedUrls?: string[];
  foundUrls?: string[];
  addedUrls?: string[];
  subProvidersEnabled?: Record<string, boolean>;
}): Promise<Fixture> {
  const dom = new JSDOM("<!doctype html><div id='root'></div>");
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const contexts: Array<SubtitleContentContext | null> = [];
  const fetches: SubFetchParams[] = [];
  const hashes: unknown[] = [];
  let search: { refresh: () => void } | null = null;
  const bridgeRef = {
    current: {
      setAudioTrack() {},
      setAudioNormalize() {},
      setAudioProfile() {},
      setAudioDevice() {},
      setSubDelay() {},
      setSubtitleTrack(id: string | null) {
        options.captions?.picks.push(id);
      },
      addSubtitle: async () => true,
    },
  };
  const dependencies: Record<string, unknown> = {
    react: React,
    "@tauri-apps/api/core": {
      invoke: async (command: string, args: unknown) => {
        if (command !== "compute_moviehash")
          throw new Error(`Unexpected native request ${command}`);
        hashes.push(args);
        return (await options.movieHash) ?? null;
      },
    },
    "@/lib/subtitles/language": language,
    "@/lib/subtitles/fetch-into-player": {
      fetchSubtitlesIntoPlayer: async (params: SubFetchParams) => {
        fetches.push(params);
        const foundUrls = options.foundUrls ?? [];
        const addedUrls = options.addedUrls ?? [];
        if (fetches.length === 1) await options.firstSearch;
        return {
          added: addedUrls.length,
          found: foundUrls.length,
          foundUrls,
          addedUrls,
          hints: {},
          selected: null,
          generated: [],
        };
      },
      streamHintsOf: () => ({}),
    },
    "@/lib/subtitles/provider-label": providerLabel,
    "@/lib/subtitles/file-hints": fileHints,
    "@/components/player/subtitle-menu/subtitle-search-store": {
      publishSubtitleSearch: (state: { refresh: () => void } | null) => {
        if (state) search = state;
      },
    },
    "@/components/player/subtitle-menu/subtitle-context-store": {
      publishSubtitleContext: (ctx: SubtitleContentContext | null) => contexts.push(ctx),
    },
    "@/lib/player-prefs": { readPlayerPrefs: () => null },
    "@/lib/playback-history": {
      ...playbackHistory,
      readActualPlaybackFor: () => null,
    },
    "@/lib/player/audio-choice": audioChoice,
    "@/lib/player/continue-playback": continuation,
    "@/lib/player/subtitle-choice": subtitleChoice,
    "@/components/lists/list-toast": { emitListToast() {} },
    "@/lib/i18n": { t: (message: string) => message },
    "@/lib/player/mpv-properties": {},
    "@/lib/player/subtitle-delay-scope": { initialDelayForSelectedTrack: () => 0 },
    "@/lib/player/track-preferences": trackPreferences,
    "@/lib/player/audio-language": audioLanguage,
    "@/lib/providers/original-language": { resolveOriginalLanguage: async () => "" },
    "@/lib/providers/tmdb": {},
    "@/lib/subtitles/addon-source": { gatherSubtitleAddons: async () => options.addons ?? [] },
    "@/lib/streams/stream-ids": { buildStreamIds: () => ["tt100"] },
    "@/lib/subtitles/autoload": {
      canStartSubtitleAutoload: (input: { imdbId?: string | null; mediaReady: boolean }) =>
        !!input.imdbId && input.mediaReady,
      subtitleSearchImdbId: (id: string | null, verified: boolean) =>
        verified && id ? id : undefined,
    },
    "@/lib/subtitles/local-subtitle-autoload": {
      localSubtitleTakesPrecedence: () => false,
      matchesLocalPath: () => false,
    },
    "./use-local-subtitle-autoload": { useLocalSubtitleAutoload: () => ({ current: null }) },
    "@/lib/subtitles/autoload-run": autoloadRun,
    "@/lib/subtitles/anime-numbering": { resolveAnimeSearchCoords: async () => null },
    "@/lib/subtitles/track-selection": trackSelection,
    "@/lib/subtitles/added-subs": { markAddedSub() {} },
    "@/lib/player/imported-subs": {},
    "@/lib/subtitles/provider-auth": {},
    "@/lib/subtitles/subtitle-memory": {
      readRememberedSub: () => null,
      subtitleMediaKey: () => "fixture",
      rememberedSubAppliesToStream: () => false,
    },
  };
  const source = readFileSync(
    new URL("../src/views/player/hooks/use-track-autoload.ts", import.meta.url),
    "utf8",
  );
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports: any = {};
  new Function("require", "exports", code)((id: string) => {
    assert.ok(id in dependencies, `Unexpected module ${id}`);
    return dependencies[id];
  }, exports);
  const settings = {
    preferredAudioLangs: [],
    preferredSubLangs: ["English"],
    preferEmbeddedSubs: !!options.captions,
    trackBlockWords: [],
    subProvidersEnabled: options.subProvidersEnabled ?? {},
    audioNormalize: false,
    audioProfile: "off",
  };
  function Hook({ src, firstFrameReady }: { src: PlayerSrc; firstFrameReady: boolean }) {
    exports.useTrackAutoload({
      bridgeRef,
      bridgeKey: "mpv",
      bridgeReady: true,
      src,
      settings,
      engine: options.captions ? "html5" : "mpv",
      authKey: null,
      snap: {
        ...initialPlayerSnapshot(),
        status: "playing",
        durationSec: 600,
        firstFrameReady,
        discoveringCaptions: options.captions?.discovering,
        subtitleTracks: options.captions?.tracks ?? [],
      },
    });
    return null;
  }
  const root = createRoot(document.getElementById("root")!);
  const flush = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  };
  return {
    contexts,
    fetches,
    hashes,
    refresh: async () => {
      assert.ok(search, "the search state was published");
      await React.act(async () => {
        search!.refresh();
        await flush();
      });
      await React.act(async () => flush());
    },
    render: async (src, firstFrameReady = false) => {
      await React.act(async () => {
        root.render(React.createElement(Hook, { src, firstFrameReady }));
        await flush();
      });
      await React.act(async () => flush());
    },
    dispose: async () => {
      await React.act(async () => root.unmount());
      dom.window.close();
    },
  };
}

const labels = {
  title: "Movie 2024",
  parsedTitle: "Movie",
  source: "WEB-DL",
  resolution: "1080p",
  releaseGroup: "GROUP",
};

function movie(
  streamRef: PlayerSrc["streamRef"],
  url = "https://addon.test/play/opaque",
): PlayerSrc {
  return {
    url,
    title: "Movie",
    meta: { id: "tt100", type: "movie", name: "Movie" } as PlayerSrc["meta"],
    streamRef,
  };
}

const addonHash = "8e245d9679d31e12";

test("the first automatic search sends the stream's own file hash and size to subtitle addons", async () => {
  const f = await fixture({});
  try {
    await f.render(movie({ ...labels, videoHash: addonHash, videoSize: 652_174_912 }), true);
    assert.equal(f.fetches.length, 1);
    assert.equal(f.fetches[0].videoHash, addonHash);
    assert.equal(f.fetches[0].videoSize, 652_174_912);
    assert.equal(f.fetches[0].providers?.addons, undefined, "addons take part in the first search");
    const published = f.contexts.filter((ctx): ctx is SubtitleContentContext => ctx != null);
    assert.equal(published.at(-1)?.videoHash, addonHash);
    assert.equal(published.at(-1)?.videoSize, 652_174_912);
  } finally {
    await f.dispose();
  }
});

test("a hash Harbor computes later also goes to subtitle addons", async () => {
  const f = await fixture({ movieHash: { hash: "0123456789abcdef", size: 700_000_000 } });
  try {
    await f.render(movie({ ...labels, size: 9_000_000_000 }, "https://cdn.test/movie"), true);
    assert.equal(f.fetches.length, 2, "the first search, then the hash stage");
    assert.equal(f.fetches[0].videoHash, undefined);
    assert.equal(f.fetches[1].videoHash, "0123456789abcdef");
    assert.equal(f.fetches[1].videoSize, 700_000_000);
    assert.notEqual(f.fetches[1].providers?.addons, false, "addons now get the hash");
    assert.equal(f.fetches[1].providers?.opensubtitles, true, "so does OpenSubtitles");
    assert.equal(f.fetches[1].providers?.extras, "hash-only");
    assert.equal(f.fetches[1].plainAddonFallback, false, "a plain request could only repeat rows");
    assert.deepEqual(f.hashes, [
      { url: "https://cdn.test/movie", headers: undefined, size: undefined },
    ]);
    const published = f.contexts.filter((ctx): ctx is SubtitleContentContext => ctx != null);
    assert.equal(published.at(-1)?.videoHash, "0123456789abcdef", "manual searches send it too");
  } finally {
    await f.dispose();
  }
});

test("the hash stage skips loaded subtitles and marks the ones passed over", async () => {
  const f = await fixture({
    movieHash: { hash: "0123456789abcdef", size: 700_000_000 },
    foundUrls: ["https://subs.test/loaded.srt", "https://subs.test/passed-over.srt"],
    addedUrls: ["https://subs.test/loaded.srt"],
  });
  try {
    await f.render(movie(labels, "https://cdn.test/movie"), true);
    assert.equal(f.fetches.length, 2);
    assert.deepEqual([...(f.fetches[1].skipUrls ?? [])], ["https://subs.test/loaded.srt"]);
    assert.ok(f.fetches[1].passedOverUrls?.has("https://subs.test/passed-over.srt"));
  } finally {
    await f.dispose();
  }
});

test("a file whose source declares its hash is never hashed again", async () => {
  const f = await fixture({ movieHash: { hash: "0123456789abcdef", size: 652_174_912 } });
  try {
    await f.render(
      movie({ ...labels, videoHash: addonHash, videoSize: 652_174_912 }, "https://cdn.test/movie"),
      true,
    );
    assert.equal(f.fetches.length, 1, "every provider got the hash in the first search");
    await f.refresh();
    assert.equal(f.fetches.length, 2);
    assert.equal(f.fetches[1].videoHash, addonHash);
    assert.equal(f.fetches[1].videoSize, 652_174_912);
    assert.deepEqual(f.hashes, [], "no range requests against the media server");
  } finally {
    await f.dispose();
  }
});

test("the hash stage leaves OpenSubtitles off when the user turned it off", async () => {
  const f = await fixture({
    movieHash: { hash: "0123456789abcdef", size: 700_000_000 },
    subProvidersEnabled: { opensubtitles: false },
  });
  try {
    await f.render(movie(labels, "https://cdn.test/movie"), true);
    assert.equal(f.fetches.length, 2);
    assert.equal(f.fetches[1].providers?.opensubtitles, false);
  } finally {
    await f.dispose();
  }
});

function latest(f: Fixture) {
  return f.contexts.at(-1) ?? null;
}

test("the computed hash reaches manual searches while the first search still runs", async () => {
  let finish = () => {};
  const f = await fixture({
    movieHash: { hash: "0123456789abcdef", size: 700_000_000 },
    firstSearch: new Promise((resolve) => (finish = resolve)),
  });
  try {
    const src = movie(labels, "https://cdn.test/movie");
    await f.render(src, true);
    assert.equal(f.fetches.length, 1);
    assert.equal(latest(f)?.videoHash, "0123456789abcdef");
    assert.equal(latest(f)?.videoSize, 700_000_000);
    finish();
    await f.render(src, true);
    assert.equal(f.fetches.length, 2, "the extra search still waits for the first");
  } finally {
    await f.dispose();
  }
});

test("a hash that takes seconds is still used", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = await fixture({
    movieHash: new Promise((resolve) =>
      setTimeout(() => resolve({ hash: "0123456789abcdef", size: 700_000_000 }), 6_000),
    ),
  });
  try {
    const src = movie(labels, "https://cdn.test/movie");
    await f.render(src, true);
    t.mock.timers.tick(5_900);
    await f.render(src, true);
    assert.equal(f.fetches.length, 1);
    t.mock.timers.tick(100);
    await f.render(src, true);
    assert.equal(f.fetches.length, 2);
    assert.equal(f.fetches[1].videoHash, "0123456789abcdef");
  } finally {
    await f.dispose();
  }
});

test("a manual refresh does not wait for a stalled hash", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = await fixture({ movieHash: new Promise(() => {}) });
  try {
    const src = movie(labels, "https://cdn.test/movie");
    await f.render(src, true);
    await f.refresh();
    t.mock.timers.tick(1_800);
    await f.render(src, true);
    assert.equal(f.fetches.length, 2);
    assert.equal(f.hashes.length, 1, "nor starts a second one beside it");
  } finally {
    await f.dispose();
  }
});

test("a new src object for the same file keeps the computed hash and the search coordinates", async () => {
  const f = await fixture({ movieHash: { hash: "0123456789abcdef", size: 700_000_000 } });
  try {
    const src = movie(labels, "https://cdn.test/movie");
    await f.render(src, true);
    assert.equal(latest(f)?.videoHash, "0123456789abcdef");
    // Docking picture-in-picture gives the player a new src object for the same URL.
    await f.render({ ...src, pipDocked: true } as PlayerSrc, true);
    assert.equal(latest(f)?.videoHash, "0123456789abcdef");
    assert.equal(latest(f)?.videoSize, 700_000_000);
    assert.ok(latest(f) && "searchSeason" in latest(f)!, "the anime coordinates stay too");
  } finally {
    await f.dispose();
  }
});

test("a manual refresh reuses the computed hash instead of hashing the file again", async () => {
  const f = await fixture({ movieHash: { hash: "0123456789abcdef", size: 700_000_000 } });
  try {
    await f.render(movie(labels, "https://cdn.test/movie"), true);
    assert.equal(f.hashes.length, 1);
    await f.refresh();
    assert.equal(f.hashes.length, 1, "no second pair of range requests");
    assert.equal(f.fetches.at(-1)?.videoHash, "0123456789abcdef");
    assert.equal(f.fetches.at(-1)?.videoSize, 700_000_000);
  } finally {
    await f.dispose();
  }
});

test("the manual search gets the file's real name and keeps the labels only for ranking", async () => {
  const f = await fixture({});
  try {
    await f.render(movie(labels));
    await f.render(movie(labels), true);
    const published = f.contexts.filter((ctx): ctx is SubtitleContentContext => ctx != null);
    assert.ok(
      published.some((ctx) => ctx.searchEpisode === undefined && "searchSeason" in ctx),
      "the search stage published its context too",
    );
    for (const ctx of published) {
      assert.equal(ctx.filename, null, "labels are not a file name");
      assert.equal(ctx.release, providerLabel.subtitleStreamDescriptor(labels));
    }
  } finally {
    await f.dispose();
  }
});

test("a slow file probe leaves provider fallback eligible until preferred embedded text arrives", async () => {
  const captions = { discovering: true, tracks: [] as TrackInfo[], picks: [] as (string | null)[] };
  const f = await fixture({ captions });
  try {
    const src = movie(labels, "https://cdn.test/movie.mkv");
    await f.render(src, true);
    assert.equal(f.fetches[0].shouldAutoSelect?.("en"), true);
    const track: TrackInfo = {
      id: "mkv-3",
      label: "Dialogue",
      lang: "eng",
      kind: "subtitle",
      selected: false,
      external: false,
    };
    captions.discovering = false;
    captions.tracks = [
      {
        ...track,
        id: "external",
        selected: true,
        external: true,
        prepared: true,
        autoSelectionEligible: true,
      },
      track,
    ];
    await f.render(src, true);
    assert.deepEqual(captions.picks, ["mkv-3"]);
    assert.equal(f.fetches[0].shouldAutoSelect?.("en"), false);
  } finally {
    await f.dispose();
  }
});
