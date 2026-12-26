// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import { fetchSubtitlesIntoPlayer } from "../src/lib/subtitles/fetch-into-player.ts";
import { isHostResting, noteHostLimited } from "../src/lib/subtitles/limit-signal.ts";
import { SUBTITLE_PROVIDER_TIMEOUT_MS } from "../src/lib/subtitles/autoload.ts";
import type { PreparedSubtitle, SubtitlePreparationInput } from "../src/lib/subtitles/prepare.ts";
import type { SubResult } from "../src/lib/subtitles/types.ts";

const top: SubResult = {
  id: "top",
  url: "https://subs.test/top.srt",
  lang: "en",
  source: "opensubtitles",
  format: "srt",
  title: "Top release",
  providerMatch: { confidence: "exact", score: 1 },
};

const fallback: SubResult = {
  id: "fallback",
  url: "https://subs.test/fallback.srt",
  lang: "en",
  source: "wyzie",
  format: "srt",
  title: "Fallback release",
  providerMatch: { confidence: "high", score: 0.8 },
};

const secondAligned: SubResult = {
  id: "second-aligned",
  url: "https://subs.test/second-aligned.srt",
  lang: "en",
  source: "podnapisi",
  format: "srt",
  title: "Second aligned release",
  providerMatch: { confidence: "medium", score: 0.6 },
};

function prepared(url: string): PreparedSubtitle {
  return {
    originalUrl: url,
    playableUrl: `memory:${url}`,
    format: "srt",
    cues: [
      { start: 1, end: 2, text: "one" },
      { start: 5, end: 6, text: "two" },
      { start: 10, end: 11, text: "three" },
      { start: 15, end: 16, text: "four" },
    ],
    text: "",
    encoding: "utf-8",
    encodingHealth: 1,
    encodingDiagnostics: [],
    archive: false,
    cleanup: () => {},
  };
}

async function runSelection(
  order: SubResult[],
  delays: Record<string, number>,
  deferAutoSelection = false,
) {
  let selectedUrl: string | null = null;
  const calls: Array<{ url: string; select: boolean; eligible: boolean }> = [];
  const result = await fetchSubtitlesIntoPlayer(
    {
      bridge: {
        addSubtitle: async (_url, _lang, _title, select, metadata) => {
          const originalUrl = metadata?.originalUrl ?? "";
          calls.push({
            url: originalUrl,
            select: select === true,
            eligible: metadata?.autoSelectionEligible === true,
          });
          if (originalUrl === top.url) return false;
          if (select === true) selectedUrl = originalUrl;
          return true;
        },
      } as never,
      src: {
        url: "https://media.test/episode.mkv",
        meta: { id: "tt123", type: "series", name: "Show" },
      } as never,
      settings: { subProvidersEnabled: {} } as never,
      addons: [],
      langs: ["en"],
      searchImdbId: "tt123",
      candidateIds: ["tt123:1:1"],
      season: 1,
      episode: 1,
      durationSec: 120,
      isActive: () => true,
      shouldAutoSelect: () => true,
      deferAutoSelection,
    },
    {
      search: async () => order,
      prepare: async (input: SubtitlePreparationInput) => {
        await new Promise((resolve) => setTimeout(resolve, delays[input.url] ?? 0));
        return prepared(input.url);
      },
    },
  );
  return { calls, selectedUrl, result };
}

test("deferred original-language selection publishes safe external tracks without enabling them", async () => {
  const value = await runSelection([fallback], {}, true);
  assert.equal(value.selectedUrl, null);
  assert.equal(value.result.selected, null);
  assert.deepEqual(value.calls, [{ url: fallback.url, select: false, eligible: true }]);
});

test("provider completion order and top-candidate add failure select the same fallback", async () => {
  const first = await runSelection([fallback, top], { [top.url]: 20, [fallback.url]: 1 });
  const second = await runSelection([top, fallback], { [top.url]: 1, [fallback.url]: 20 });

  assert.deepEqual(first.result.addedUrls, [fallback.url]);
  assert.equal(first.selectedUrl, fallback.url);
  assert.equal(second.selectedUrl, fallback.url);
  assert.equal(first.result.selected?.url, fallback.url);
  assert.equal(second.result.selected?.url, fallback.url);
  assert.deepEqual(
    first.calls.map((call) => call.url),
    [top.url, fallback.url],
  );
  assert.deepEqual(
    second.calls.map((call) => call.url),
    [top.url, fallback.url],
  );
});

test("a user selection made after the first add failure revokes delayed fallback selection", async () => {
  let leaseValid = true;
  let selectedUrl = "embedded:user-choice";
  const selectFlags: boolean[] = [];
  const result = await fetchSubtitlesIntoPlayer(
    {
      bridge: {
        addSubtitle: async (_url, _lang, _title, select, metadata) => {
          selectFlags.push(select === true);
          if (metadata?.originalUrl === top.url) {
            leaseValid = false;
            return false;
          }
          if (select === true) selectedUrl = metadata?.originalUrl ?? null;
          return true;
        },
      } as never,
      src: {
        url: "https://media.test/episode.mkv",
        meta: { id: "tt123", type: "series", name: "Show" },
      } as never,
      settings: { subProvidersEnabled: {} } as never,
      addons: [],
      langs: ["en"],
      searchImdbId: "tt123",
      candidateIds: ["tt123:1:1"],
      durationSec: 120,
      isActive: () => true,
      shouldAutoSelect: () => leaseValid,
    },
    {
      search: async () => [top, fallback],
      prepare: async (input: SubtitlePreparationInput) => prepared(input.url),
    },
  );

  assert.deepEqual(selectFlags, [true, false]);
  assert.equal(selectedUrl, "embedded:user-choice");
  assert.equal(result.selected, null);
});

test("an aligned fallback is selected before a higher-ranked mistimed candidate", async () => {
  const calls: Array<{ url: string; select: boolean }> = [];
  const result = await fetchSubtitlesIntoPlayer(
    {
      bridge: {
        addSubtitle: async (_url, _lang, _title, select, metadata) => {
          const originalUrl = metadata?.originalUrl ?? "";
          calls.push({ url: originalUrl, select: select === true });
          return originalUrl !== top.url;
        },
      } as never,
      src: {
        url: "https://media.test/episode.mkv",
        meta: { id: "tt123", type: "series", name: "Show" },
      } as never,
      settings: { subProvidersEnabled: {} } as never,
      addons: [],
      langs: ["en"],
      searchImdbId: "tt123",
      candidateIds: ["tt123:1:1"],
      durationSec: 120,
      isActive: () => true,
      shouldAutoSelect: () => true,
    },
    {
      search: async () => [secondAligned, fallback, top],
      prepare: async (input: SubtitlePreparationInput) => prepared(input.url),
      preflightProbe: async (item) =>
        item.originalUrl === fallback.url
          ? {
              status: "measured",
              value: { ncc: 0.2, coverage: 0.3, z: 2 },
              best: { ncc: 0.82, coverage: 0.8, z: 7 },
              bestTransform: { offsetSec: 3.5, ratio: 1 },
              method: "bounded-audio-preflight",
            }
          : {
              status: "measured",
              value: { ncc: 0.9, coverage: 0.85, z: 8 },
              method: "identity-audio-preflight",
            },
    },
  );

  assert.deepEqual(calls, [
    { url: top.url, select: true },
    { url: secondAligned.url, select: true },
    { url: fallback.url, select: false },
  ]);
  assert.equal(result.selected?.url, secondAligned.url);
});

test("default settings expose free Podnapisi to an exact MovieHash enrichment run", async () => {
  const exactHash: SubResult = {
    id: "podnapisi:hash-match",
    url: "https://subs.test/hash-match.srt",
    lang: "ar",
    source: "podnapisi",
    format: "srt",
    hash: "moviehash",
    providerMatch: {
      confidence: "exact",
      score: 1,
      matchedBy: ["hash"],
    },
  };
  let selectedUrl: string | null = null;
  const result = await fetchSubtitlesIntoPlayer(
    {
      bridge: {
        addSubtitle: async (_url, _lang, _title, select, metadata) => {
          if (select) selectedUrl = metadata?.originalUrl ?? null;
          return true;
        },
      } as never,
      src: {
        url: "https://media.test/movie.mkv",
        meta: { id: "tt456", type: "movie", name: "Movie" },
      } as never,
      settings: {
        subProvidersEnabled: {},
        subdlApiKey: "",
        subsourceApiKey: "",
      } as never,
      addons: [],
      langs: ["ar"],
      searchImdbId: "tt456",
      candidateIds: ["tt456"],
      videoHash: "0123456789abcdef",
      videoSize: 123_456,
      durationSec: 120,
      providers: {
        opensubtitles: false,
        wyzie: false,
        addons: false,
        extras: true,
      },
      isActive: () => true,
      shouldAutoSelect: () => true,
    },
    {
      search: async (query, options) => {
        assert.equal(query.videoHash, "0123456789abcdef");
        assert.equal(options.extra?.enabled?.podnapisi, true);
        assert.equal(options.extra?.enabled?.gestdown, false);
        return [exactHash];
      },
      prepare: async (input: SubtitlePreparationInput) => prepared(input.url),
    },
  );

  assert.equal(selectedUrl, exactHash.url);
  assert.equal(result.selected?.url, exactHash.url);
});

test("automatic discovery gives slow subtitle addons the full provider timeout", async () => {
  let timeoutMs: number | undefined;

  await fetchSubtitlesIntoPlayer(
    {
      bridge: { addSubtitle: async () => true } as never,
      src: {
        url: "https://media.test/movie.mkv",
        meta: { id: "tt789", type: "movie", name: "Movie" },
      } as never,
      settings: { subProvidersEnabled: { addons: true } } as never,
      addons: [],
      langs: ["ar"],
      searchImdbId: "tt789",
      candidateIds: ["tt789"],
      durationSec: 120,
      isActive: () => true,
    },
    {
      search: async (_query, options) => {
        timeoutMs = options.timeoutMs;
        return [];
      },
    },
  );

  assert.equal(timeoutMs, SUBTITLE_PROVIDER_TIMEOUT_MS);
});

test("a source's own file hash keeps the configured SubDL and SubSource searches", async () => {
  let extra: { enabled?: Record<string, boolean> } | undefined;
  let videoHash: string | undefined;
  await fetchSubtitlesIntoPlayer(
    {
      bridge: { addSubtitle: async () => true } as never,
      src: {
        url: "https://media.test/movie.mkv",
        meta: { id: "tt789", type: "movie", name: "Movie" },
      } as never,
      settings: {
        subProvidersEnabled: { subdl: true, subsource: true },
        subdlApiKey: "subdl-key",
        subsourceApiKey: "subsource-key",
      } as never,
      addons: [],
      langs: ["ar"],
      searchImdbId: "tt789",
      candidateIds: ["tt789"],
      videoHash: "8e245d9679d31e12",
      videoSize: 652_174_912,
      durationSec: 120,
      isActive: () => true,
    },
    {
      search: async (query, options) => {
        videoHash = query.videoHash;
        extra = options.extra;
        return [];
      },
    },
  );
  assert.equal(videoHash, "8e245d9679d31e12");
  assert.deepEqual(
    extra?.enabled,
    { podnapisi: true, gestdown: true, subdl: true, subsource: true },
    "the other sources stay on beside the free ones, as without a hash",
  );
});

function hashedRun(providers: Record<string, unknown>, settings: Record<string, unknown>) {
  let extra: { enabled?: Record<string, boolean> } | undefined;
  let plainAddonFallback: boolean | undefined;
  return fetchSubtitlesIntoPlayer(
    {
      bridge: { addSubtitle: async () => true } as never,
      src: {
        url: "https://media.test/movie.mkv",
        meta: { id: "tt789", type: "movie", name: "Movie" },
      } as never,
      settings: settings as never,
      addons: [],
      langs: ["ar"],
      searchImdbId: "tt789",
      candidateIds: ["tt789"],
      videoHash: "0123456789abcdef",
      videoSize: 700_000_000,
      durationSec: 120,
      providers: providers as never,
      plainAddonFallback: false,
      isActive: () => true,
    },
    {
      search: async (_query, options) => {
        extra = options.extra;
        plainAddonFallback = options.plainAddonFallback;
        return [];
      },
    },
  ).then(() => ({ extra, plainAddonFallback }));
}

const keyedSettings = {
  subProvidersEnabled: { subdl: true, subsource: true },
  subdlApiKey: "subdl-key",
  subsourceApiKey: "subsource-key",
};

test("turning OpenSubtitles off keeps SubDL and SubSource for a known hash", async () => {
  const { extra } = await hashedRun({ opensubtitles: false }, keyedSettings);
  assert.equal(extra?.enabled?.subdl, true);
  assert.equal(extra?.enabled?.subsource, true);
});

test("hash-only extras ask Podnapisi alone, whatever keys are set", async () => {
  const { extra, plainAddonFallback } = await hashedRun(
    { opensubtitles: false, extras: "hash-only" },
    keyedSettings,
  );
  assert.deepEqual(extra?.enabled, {
    podnapisi: true,
    gestdown: false,
    subdl: false,
    subsource: false,
  });
  assert.equal(plainAddonFallback, false, "the caller's choice reaches the addon search");
});

test("one stalled addon holds the automatic search for about 7 s, not the 16 s deadline", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  t.mock.method(globalThis, "fetch", (url: string) =>
    url.includes("filename=")
      ? new Promise(() => {})
      : new Promise<Response>((resolve) =>
          setTimeout(
            () =>
              resolve(
                Response.json({
                  subtitles: [{ id: "bare", url: "https://cdn.test/bare.srt", lang: "ara" }],
                }),
              ),
            200,
          ),
        ),
  );
  let settled = false;
  const run = fetchSubtitlesIntoPlayer(
    {
      bridge: { addSubtitle: async () => true } as never,
      src: {
        url: "https://cdn.test/Movie.2024.1080p.WEB-DL-GROUP.mkv",
        meta: { id: "tt789", type: "movie", name: "Movie" },
      } as never,
      settings: { subProvidersEnabled: { opensubtitles: false } } as never,
      addons: [
        {
          transportUrl: "https://slow.example.test/manifest.json",
          manifest: { id: "slow", name: "slow", resources: ["subtitles"], types: ["movie"] },
        } as never,
      ],
      langs: ["ar"],
      searchImdbId: "tt789",
      candidateIds: ["tt789"],
      durationSec: 120,
      autoSelect: false,
      isActive: () => true,
    },
    { prepare: async (input) => prepared(input.url) },
  ).finally(() => {
    settled = true;
  });
  for (let ms = 0; ms < 7_000; ms += 100) {
    t.mock.timers.tick(100);
    for (let i = 0; i < 20; i++) await Promise.resolve();
  }
  assert.equal(settled, false, "the request with file details keeps a short chance");
  for (let ms = 0; ms < 1_000 && !settled; ms += 100) {
    t.mock.timers.tick(100);
    for (let i = 0; i < 20; i++) await Promise.resolve();
  }
  assert.equal(settled, true);
  assert.equal((await run).found, 1);
});

test("a search reports every subtitle it found, added or not", async () => {
  const rows = Array.from({ length: 3 }, (_, index): SubResult => ({
    ...top,
    id: `row-${index}`,
    url: `https://subs.test/row-${index}.srt`,
  }));
  const result = await fetchSubtitlesIntoPlayer(
    {
      bridge: { addSubtitle: async () => true } as never,
      src: {
        url: "https://media.test/movie.mkv",
        meta: { id: "tt789", type: "movie", name: "Movie" },
      } as never,
      settings: { subProvidersEnabled: {} } as never,
      addons: [],
      langs: ["en"],
      searchImdbId: "tt789",
      candidateIds: ["tt789"],
      durationSec: 120,
      autoSelect: false,
      isActive: () => true,
    },
    { search: async () => rows, prepare: async (input) => prepared(input.url) },
  );
  assert.deepEqual(
    result.foundUrls,
    rows.map((row) => row.url),
  );
});

test("a subtitle passed over earlier loads only once it is known to match the file", async () => {
  const loaded: SubResult = { ...fallback, id: "loaded", url: "https://subs.test/loaded.srt" };
  const matched: SubResult = { ...secondAligned, hash: "moviehash" };
  const calls: Array<{ url: string; select: boolean }> = [];
  const rows = [top, fallback, { ...loaded, hash: "moviehash" as const }, matched];
  const result = await fetchSubtitlesIntoPlayer(
    {
      bridge: {
        addSubtitle: async (url, _lang, _title, select, metadata) => {
          calls.push({ url: metadata?.originalUrl ?? url, select: select === true });
          return true;
        },
      } as never,
      src: {
        url: "https://media.test/episode.mkv",
        meta: { id: "tt123", type: "series", name: "Show" },
      } as never,
      settings: { subProvidersEnabled: {} } as never,
      addons: [],
      langs: ["en"],
      searchImdbId: "tt123",
      candidateIds: ["tt123:1:1"],
      durationSec: 120,
      isActive: () => true,
      shouldAutoSelect: () => true,
      skipUrls: new Set([loaded.url]),
      passedOverUrls: new Set(rows.map((row) => row.url)),
    },
    {
      search: async (_query, opts) => {
        opts.onPartial?.(rows, 0);
        return rows;
      },
      prepare: async (input: SubtitlePreparationInput) => prepared(input.url),
    },
  );
  assert.deepEqual(calls, [{ url: matched.url, select: true }]);
  assert.deepEqual(result.addedUrls, [matched.url]);
  assert.equal(result.foundUrls.length, 4);
});

test("a known hash still searches Podnapisi when SubDL and SubSource are off", async () => {
  let extra: { enabled?: Record<string, boolean> } | undefined;
  await fetchSubtitlesIntoPlayer(
    {
      bridge: { addSubtitle: async () => true } as never,
      src: {
        url: "https://media.test/movie.mkv",
        meta: { id: "tt789", type: "movie", name: "Movie" },
      } as never,
      settings: { subProvidersEnabled: {}, subdlApiKey: "", subsourceApiKey: "" } as never,
      addons: [],
      langs: ["ar"],
      searchImdbId: "tt789",
      candidateIds: ["tt789"],
      videoHash: "0123456789abcdef",
      videoSize: 700_000_000,
      deep: true,
      durationSec: 120,
      isActive: () => true,
    },
    {
      search: async (_query, options) => {
        extra = options.extra;
        return [];
      },
    },
  );
  assert.deepEqual(extra?.enabled, {
    podnapisi: true,
    gestdown: false,
    subdl: false,
    subsource: false,
  });
});

test("automatic discovery sends providers only a real file name", async () => {
  const filenames: Array<string | undefined> = [];
  const run = (url: string) =>
    fetchSubtitlesIntoPlayer(
      {
        bridge: { addSubtitle: async () => true } as never,
        src: {
          url,
          meta: { id: "tt789", type: "movie", name: "Movie" },
          streamRef: {
            title: "Movie 2024",
            parsedTitle: "Movie",
            source: "WEB-DL",
            resolution: "1080p",
            releaseGroup: "GROUP",
          },
        } as never,
        settings: { subProvidersEnabled: { addons: true } } as never,
        addons: [],
        langs: ["ar"],
        searchImdbId: "tt789",
        candidateIds: ["tt789"],
        durationSec: 120,
        isActive: () => true,
      },
      {
        search: async (query) => {
          filenames.push(query.filename);
          return [];
        },
      },
    );
  await run("https://addon.test/play/opaque");
  await run("https://cdn.test/Movie.2024.1080p.WEB-DL-GROUP.mkv");
  assert.deepEqual(filenames, [undefined, "Movie.2024.1080p.WEB-DL-GROUP.mkv"]);
});

test("automatic discovery progressively exposes 12 tracks and finishes at 15", async () => {
  const candidates = Array.from({ length: 20 }, (_, index): SubResult => ({
    ...top,
    id: `arabic-${index}`,
    url: `https://subs.test/arabic-${index}.srt`,
    lang: "ar",
    source: "addon",
    title: "Subtitle addon",
    providerMatch: { confidence: "exact", score: 1 - index / 100 },
  }));
  const calls: string[] = [];
  let releaseSearch!: () => void;
  const searchGate = new Promise<void>((resolve) => {
    releaseSearch = resolve;
  });

  const fetchPromise = fetchSubtitlesIntoPlayer(
    {
      bridge: {
        addSubtitle: async (url, _lang, _title, _select, metadata) => {
          calls.push(metadata?.originalUrl ?? url);
          return true;
        },
      } as never,
      src: {
        url: "https://media.test/movie.mkv",
        meta: { id: "tt789", type: "movie", name: "Movie" },
      } as never,
      settings: { subProvidersEnabled: { addons: true } } as never,
      addons: [],
      langs: ["ar"],
      searchImdbId: "tt789",
      candidateIds: ["tt789"],
      durationSec: 120,
      isActive: () => true,
      shouldAutoSelect: () => true,
    },
    {
      search: async (_query, options) => {
        options.onPartial?.(candidates, 1);
        await searchGate;
        return candidates;
      },
      prepare: async (input: SubtitlePreparationInput) => prepared(input.url),
    },
  );

  for (let attempt = 0; attempt < 20 && calls.length < 12; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  assert.equal(calls.length, 12);

  releaseSearch();
  const result = await fetchPromise;
  assert.equal(result.added, 15);
  assert.equal(new Set(calls).size, 15);
});

test("automatic downloads stop asking a server that answered too many requests", async () => {
  const results = Array.from({ length: 12 }, (_, i): SubResult => ({
    ...top,
    id: `busy-${i}`,
    url: `https://busy.test/${i}.srt`,
    source: "addon",
  }));
  results.push({ ...fallback, id: "other", url: "https://calm.test/a.srt", source: "addon" });
  const asked: string[] = [];
  await fetchSubtitlesIntoPlayer(
    {
      bridge: {
        addSubtitle: async (url: string) => {
          asked.push(url);
          await new Promise((resolve) => setTimeout(resolve, 1));
          if (!url.includes("busy.test")) return true;
          noteHostLimited(url);
          return false;
        },
      } as never,
      src: {
        url: "https://media.test/episode.mkv",
        meta: { id: "tt123", type: "series", name: "Show" },
      } as never,
      settings: { subProvidersEnabled: {} } as never,
      addons: [],
      langs: ["en"],
      searchImdbId: "tt123",
      candidateIds: ["tt123:1:1"],
      deep: true,
      isActive: () => true,
    },
    { search: async () => results },
  );
  assert.ok(asked.filter((url) => url.includes("busy.test")).length <= 4);
  assert.ok(asked.includes("https://calm.test/a.srt"));
  assert.equal(isHostResting("https://busy.test/0.srt"), true);
  assert.equal(isHostResting("https://busy.test/0.srt", Date.now() + 61_000), false);
});
