import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { emptySnapshot } from "../src/lib/player/bridge.ts";
import { isLocalUrl } from "../src/lib/player/local-url.ts";
import { playbackFileHints } from "../src/lib/subtitles/file-hints.ts";
import * as history from "../src/lib/playback-history.ts";
import * as episodeSpan from "../src/lib/episode-span.ts";
import * as seasonLock from "../src/lib/season-lock.ts";
import { flushPromises, hookHarness } from "./helpers/hook-harness.ts";

const { keepSeasonLockOnAutomaticPlay, readSeasonLock, saveChosenSeasonSource, saveSeasonLock } =
  seasonLock;

const values = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  },
});

const TORRENTIO = "com.stremio.torrentio.addon";
const SERIES = { id: "tt5839732", type: "series", name: "Orange" };

// Three rows of one episode as a debrid-configured Torrentio lists them: a link, no hash, and a
// bingeGroup that names the season torrent. The two Sav1or rows are different torrents that carry
// the same file name and parse to the same release group.
function row(torrent: string, group: string, episode: number, rank: number, addonId = TORRENTIO) {
  return {
    addonId,
    addonName: "Torrentio TB",
    name: "[TB+] Torrentio\n1080p",
    title: `Orange - S01E0${episode} [1080p] ${group}`,
    url: `https://addon.test/play/${torrent}/${episode}`,
    behaviorHints: { bingeGroup: `torrentio|${torrent}` },
    parsedTitle: "Orange",
    resolution: "1080p",
    source: "Other",
    releaseGroupNormalized: group,
    audioLanguages: [] as string[],
    season: 1,
    episode,
    seasonPack: false,
    size: 1000 + rank,
    cached: {},
    inLibrary: {},
  };
}
const CRUCIBLE = "4276b96b1c4d7893e1d4669e3fa5bf46fff19c9d";
const SAV1OR = "9c0ac9ab750b7f488e1418b71a89e8da4ef1c93e";
const SAV1OR_TWIN = "0a81f0f6a1172b4f530bfa3b153262478b8f6968";
const FLUX = "5f1b0c3d2e4a69788b7c6d5e4f3a2b1c0d9e8f7a";
/** A 4K release of the episode from another group, as the same addon lists it. */
const fluxRow = (episode: number) => ({
  ...row(FLUX, "FLUX", episode, 3),
  name: "[TB+] Torrentio\n4k",
  title: `Orange - S01E0${episode} [2160p] FLUX`,
  resolution: "4K",
});
/** Harbor's own order for the episode: CRUCiBLE first, the Sav1or the user wants last. */
const episodeRows = (episode: number) => [
  row(CRUCIBLE, "CRUCIBLE", episode, 0),
  row(SAV1OR_TWIN, "AUDIO", episode, 1),
  row(SAV1OR, "AUDIO", episode, 2),
];
const torrentOf = (stream: { behaviorHints?: { bingeGroup?: string } } | undefined) =>
  stream?.behaviorHints?.bingeGroup?.split("|")[1];

/** The entry the picker, the in-player switch and the episode panel all store for a stream. */
const entryOf = (stream: ReturnType<typeof row>) => ({
  infoHash: null,
  fileIdx: null,
  addonId: stream.addonId,
  url: stream.url,
  title: SERIES.name,
  parsedTitle: stream.parsedTitle,
  resolution: stream.resolution,
  releaseGroup: stream.releaseGroupNormalized,
  source: stream.source,
  audioLanguages: stream.audioLanguages,
  size: stream.size,
  bingeGroup: stream.behaviorHints.bingeGroup,
  cachedSlugs: [],
});

/**
 * The streams the picker may start by itself for an episode, in its order, with the season lock
 * on. `dead` names the torrents the player gave up on, as it marks them before a retry.
 */
function automaticCandidates(episode: number, all = episodeRows(episode), dead: string[] = []) {
  const hook = hookHarness("src/views/play-picker/use-auto-candidates.ts", "useAutoCandidates", {
    "@/lib/dead-streams": {
      isStreamDead: (stream: ReturnType<typeof row>) => dead.includes(torrentOf(stream)!),
    },
    "@/lib/torrent/stremio-stream": { engineP2pEligible: () => false },
    "@/lib/playback-history": history,
    "@/lib/together/source-match": { buildMatchScores: () => new Map() },
    "@/lib/together/host-stream": { hostSourceStream: () => null },
    "./picker-utils": {
      hasInstantMarker: () => false,
      isWatchHub: () => false,
      needsDownload: () => false,
      streamMatchesLangs: () => true,
    },
    "@/lib/streams/trust": { titleTokensPresent: () => true },
    "@/lib/episode-span": episodeSpan,
  });
  // As play-picker.tsx hands them over while a lock entry exists.
  const lock = readSeasonLock(SERIES.id, 1);
  const out = hook.render({
    filteredPicker: { all, allRaw: all, primary: all[0] },
    previousPlayback: history.readPlayback(SERIES.id, 1, episode),
    sourceEntry: lock ?? history.readLastSeriesPlayback(SERIES.id),
    sourceEntryLineage: lock == null,
    sourceEntryBestEffort: lock == null,
    isCached: () => true,
    addons: [],
    hasStrongAddon: false,
    isTorrentioStream: () => true,
    preferredLangs: [],
    preferPacks: true,
    sourceEntryFirst: lock != null,
    season: 1,
    episode,
    expectedTitle: SERIES.name,
  });
  hook.unmount();
  return out as ReturnType<typeof row>[];
}
const firstAutomaticStart = (episode: number) => automaticCandidates(episode)[0];

function switcherHarness(resolveOk = true, loadOk = true) {
  const bridge = {
    load: async () => {
      if (!loadOk) throw new Error("load failed");
    },
    play: async () => {},
  };
  const harness = hookHarness(
    "src/views/player/hooks/use-stream-switcher.ts",
    "useStreamSwitcher",
    {
      "@/lib/player/playback-clock": {
        getPlaybackPosition: () => 0,
        usePlaybackFlag: () => false,
      },
      "@/lib/player/local-url": { isLocalUrl },
      "@/lib/subtitles/file-hints": { playbackFileHints },
      "@/lib/player/live-src": { isLivePlaybackSrc: () => false },
      "@/lib/picker-cache": { pinPickerCache() {}, unpinPickerCache() {} },
      "@/lib/resume": { readResumeMs: () => 0 },
      "@/lib/dead-streams": { SHORT_PLAYBACK_SEC: 180 },
      "@/lib/playback-history": { savePlayback: history.savePlayback },
      "@/lib/streams/resolve": {
        resolveStream: async (stream: { url: string }) =>
          resolveOk
            ? { ok: true, via: "direct", data: { url: stream.url } }
            : { ok: false, code: "no-source" },
      },
      "@/lib/stream-proxy": {
        registerStreamProxy: async () => ({ url: "", sessionId: "" }),
        unregisterStreamProxy: async () => {},
      },
      "@/lib/player/startup-profile": { playbackStartupProfile: () => undefined },
      "@/lib/streams/playback-redirect": {
        resolvePlaybackRedirect: async ({ url }: { url: string }) => url,
      },
    },
    { window: { setTimeout: () => 0, clearTimeout() {} }, console: { warn() {} } },
  );
  const params = (
    meta: { id: string; type: string; name: string },
    episode: { season: number; episode: number } | undefined,
    onSourceChosen: typeof saveChosenSeasonSource | undefined,
  ) => ({
    bridgeRef: { current: bridge },
    src: { url: "https://media.test/playing.mkv", meta, episode, subtitles: [] },
    snap: { ...emptySnapshot, status: "playing" },
    debrids: [],
    onSourceChosen,
  });
  return { harness, params };
}

test("a chosen source of a series is kept for the episode's season only", () => {
  values.clear();
  const [, , sav1or] = episodeRows(6);
  saveChosenSeasonSource(SERIES, { season: 1 }, entryOf(sav1or));
  assert.equal(readSeasonLock(SERIES.id, 1)?.bingeGroup, `torrentio|${SAV1OR}`);
  assert.equal(readSeasonLock(SERIES.id, 2), null);
});

test("a chosen source of an anime entry is kept for the whole entry", () => {
  values.clear();
  const [, , sav1or] = episodeRows(6);
  saveChosenSeasonSource({ id: "kitsu:11937", type: "anime" }, { season: 1 }, entryOf(sav1or));
  const kept = readSeasonLock("kitsu:11937", null);
  assert.equal(kept?.bingeGroup, `torrentio|${SAV1OR}`);
  assert.equal(kept?.seriesWide, true);
  // Read the way the picker reads an anime entry: without a season.
  assert.equal(readSeasonLock("kitsu:11937", 3)?.bingeGroup, `torrentio|${SAV1OR}`);
});

test("a chosen source of a movie or of a title without an episode is not kept", () => {
  values.clear();
  const [, , sav1or] = episodeRows(6);
  saveChosenSeasonSource({ id: "tt100", type: "movie" }, undefined, entryOf(sav1or));
  saveChosenSeasonSource({ id: "tt100", type: "movie" }, { season: 1 }, entryOf(sav1or));
  saveChosenSeasonSource(SERIES, undefined, entryOf(sav1or));
  assert.equal(values.has("harbor.season-lock.v1"), false);
});

const EP7 = { season: 1, episode: 7 };
const EP8 = { season: 1, episode: 8 };
const EP9 = { season: 1, episode: 9 };

test("an automatic start of another stream leaves the kept source alone once", () => {
  values.clear();
  const [crucible, twin, sav1or] = episodeRows(7);
  saveSeasonLock(SERIES.id, entryOf(sav1or), 1);
  assert.equal(keepSeasonLockOnAutomaticPlay(SERIES, EP7, twin), true);
  // A second fallback on the same episode is the same lost start.
  assert.equal(keepSeasonLockOnAutomaticPlay(SERIES, EP7, crucible), true);
  assert.equal(readSeasonLock(SERIES.id, 1)?.bingeGroup, `torrentio|${SAV1OR}`);
});

test("an automatic start may take over when nothing is kept for its season", () => {
  values.clear();
  const [crucible, , sav1or] = episodeRows(7);
  assert.equal(keepSeasonLockOnAutomaticPlay(SERIES, EP7, crucible), false);
  saveSeasonLock(SERIES.id, entryOf(sav1or), 1);
  // Another season of the same series keeps its own source.
  assert.equal(keepSeasonLockOnAutomaticPlay(SERIES, { season: 2, episode: 1 }, crucible), false);
});

test("an episode without its own season entry counts against the series-wide one", () => {
  values.clear();
  saveSeasonLock(SERIES.id, entryOf(episodeRows(6)[2]), null);
  assert.equal(keepSeasonLockOnAutomaticPlay(SERIES, EP7, episodeRows(7)[0]), true);
  assert.equal(readSeasonLock(SERIES.id, 1)?.lostOn, "1:7");
  assert.equal(readSeasonLock(SERIES.id, 1)?.bingeGroup, `torrentio|${SAV1OR}`);
});

test("a start that never tried the kept source does not count as a lost start", () => {
  values.clear();
  saveSeasonLock(SERIES.id, entryOf(episodeRows(6)[2]), 1);
  // A resume of the episode's own CRUCiBLE file, and a room guest's start on the host's release.
  const [crucible7] = episodeRows(7);
  assert.equal(keepSeasonLockOnAutomaticPlay(SERIES, EP7, crucible7, { resumed: crucible7 }), true);
  assert.equal(
    keepSeasonLockOnAutomaticPlay(SERIES, EP8, episodeRows(8)[0], { roomGuest: true }),
    true,
  );
  assert.equal(readSeasonLock(SERIES.id, 1)?.lostOn, undefined);
  assert.equal(readSeasonLock(SERIES.id, 1)?.bingeGroup, `torrentio|${SAV1OR}`);
  // With nothing kept it may still become the season's first source, as any automatic start.
  values.clear();
  assert.equal(
    keepSeasonLockOnAutomaticPlay(SERIES, EP7, crucible7, { resumed: crucible7 }),
    false,
  );
  assert.equal(keepSeasonLockOnAutomaticPlay(SERIES, EP7, crucible7, { roomGuest: true }), false);
});

test("a resumed file that is the kept source had its turn, so a fallback after it counts", () => {
  values.clear();
  saveSeasonLock(SERIES.id, entryOf(episodeRows(6)[2]), 1);
  const [crucible7, , sav1or7] = episodeRows(7);
  const [crucible8, , sav1or8] = episodeRows(8);
  assert.equal(keepSeasonLockOnAutomaticPlay(SERIES, EP7, crucible7, { resumed: sav1or7 }), true);
  assert.equal(readSeasonLock(SERIES.id, 1)?.lostOn, "1:7");
  assert.equal(keepSeasonLockOnAutomaticPlay(SERIES, EP8, crucible8, { resumed: sav1or8 }), false);
});

test("the player's retries after a resume of another file count no loss", () => {
  values.clear();
  saveSeasonLock(SERIES.id, entryOf(episodeRows(6)[2]), 1);
  const [crucible7, twin7] = episodeRows(7);
  // Episode 7 resumes on its own CRUCiBLE file, which the player gives up on twice.
  assert.equal(keepSeasonLockOnAutomaticPlay(SERIES, EP7, crucible7, { resumed: crucible7 }), true);
  assert.equal(keepSeasonLockOnAutomaticPlay(SERIES, EP7, twin7, { retry: true }), true);
  assert.equal(keepSeasonLockOnAutomaticPlay(SERIES, EP7, crucible7, { retry: true }), true);
  assert.equal(readSeasonLock(SERIES.id, 1)?.lostOn, undefined);
  assert.equal(readSeasonLock(SERIES.id, 1)?.bingeGroup, `torrentio|${SAV1OR}`);
});

test("once the kept source starts, a retry after it counts again", () => {
  values.clear();
  saveSeasonLock(SERIES.id, entryOf(episodeRows(6)[2]), 1);
  const [crucible7, , sav1or7] = episodeRows(7);
  keepSeasonLockOnAutomaticPlay(SERIES, EP7, crucible7, { resumed: crucible7 });
  assert.equal(keepSeasonLockOnAutomaticPlay(SERIES, EP7, sav1or7, { retry: true }), true);
  assert.equal(keepSeasonLockOnAutomaticPlay(SERIES, EP7, crucible7, { retry: true }), true);
  assert.equal(readSeasonLock(SERIES.id, 1)?.lostOn, "1:7");
});

test("a resume excuses only the retries of its own episode, not a new start", () => {
  values.clear();
  saveSeasonLock(SERIES.id, entryOf(episodeRows(6)[2]), 1);
  const [crucible7] = episodeRows(7);
  keepSeasonLockOnAutomaticPlay(SERIES, EP7, crucible7, { resumed: crucible7 });
  assert.equal(
    keepSeasonLockOnAutomaticPlay(SERIES, EP8, episodeRows(8)[0], { retry: true }),
    true,
  );
  assert.equal(readSeasonLock(SERIES.id, 1)?.lostOn, "1:8");
  values.clear();
  saveSeasonLock(SERIES.id, entryOf(episodeRows(6)[2]), 1);
  keepSeasonLockOnAutomaticPlay(SERIES, EP7, crucible7, { resumed: crucible7 });
  // Opening episode 7 again later starts the count afresh, and the old resume excuses nothing.
  assert.equal(keepSeasonLockOnAutomaticPlay(SERIES, EP7, crucible7), true);
  assert.equal(readSeasonLock(SERIES.id, 1)?.lostOn, "1:7");
  assert.equal(readSeasonLock(SERIES.id, 1)?.resumedOn, undefined);
  assert.equal(
    keepSeasonLockOnAutomaticPlay(SERIES, EP8, episodeRows(8)[0], { retry: true }),
    false,
  );
});

test("a start of the kept source keeps it fresh, in a resume or a room too", () => {
  values.clear();
  saveSeasonLock(SERIES.id, entryOf(episodeRows(6)[2]), 1);
  const [crucible7, , sav1or7] = episodeRows(7);
  // A resume of the kept source's own file, a fallback onto it after a resume of another file,
  // and a room guest's start on it.
  for (const start of [{ resumed: sav1or7 }, { resumed: crucible7 }, { roomGuest: true }]) {
    const daysAgo = Date.now() - 100 * 24 * 60 * 60 * 1000;
    values.set(
      "harbor.season-lock.v1",
      values.get("harbor.season-lock.v1")!.replace(/"savedAt":\d+/, `"savedAt":${daysAgo}`),
    );
    assert.equal(keepSeasonLockOnAutomaticPlay(SERIES, EP7, sav1or7, start), true);
    assert.ok(readSeasonLock(SERIES.id, 1)!.savedAt > daysAgo);
  }
});

test("a kept source that loses the automatic start on two episodes is let go", () => {
  values.clear();
  saveSeasonLock(SERIES.id, entryOf(episodeRows(6)[2]), 1);
  assert.equal(keepSeasonLockOnAutomaticPlay(SERIES, EP7, episodeRows(7)[0]), true);
  assert.equal(keepSeasonLockOnAutomaticPlay(SERIES, EP8, episodeRows(8)[0]), false);
});

test("a kept source that starts again in between still counts the start it lost", () => {
  values.clear();
  saveSeasonLock(SERIES.id, entryOf(episodeRows(6)[2]), 1);
  assert.equal(keepSeasonLockOnAutomaticPlay(SERIES, EP7, episodeRows(7)[0]), true);
  // Episode 8 starts on the kept source, which then fails in the player.
  assert.equal(keepSeasonLockOnAutomaticPlay(SERIES, EP8, episodeRows(8)[2]), true);
  assert.equal(keepSeasonLockOnAutomaticPlay(SERIES, EP8, episodeRows(8)[0]), false);
});

test("an automatic start of the kept source keeps it fresh without replacing it", () => {
  values.clear();
  saveSeasonLock(SERIES.id, entryOf(episodeRows(6)[2]), 1);
  const daysAgo = Date.now() - 100 * 24 * 60 * 60 * 1000;
  values.set(
    "harbor.season-lock.v1",
    values.get("harbor.season-lock.v1")!.replace(/"savedAt":\d+/, `"savedAt":${daysAgo}`),
  );
  assert.equal(keepSeasonLockOnAutomaticPlay(SERIES, EP7, episodeRows(7)[2]), true);
  const kept = readSeasonLock(SERIES.id, 1);
  assert.ok(kept!.savedAt > daysAgo);
  assert.equal(kept?.bingeGroup, `torrentio|${SAV1OR}`);
});

test("an anime entry's kept source is counted per episode number under the key the picker reads", () => {
  values.clear();
  const anime = { id: "kitsu:11937", type: "anime" };
  const [crucible, , sav1or] = episodeRows(7);
  // A per-season entry the picker never reads for an anime id.
  saveSeasonLock(anime.id, entryOf(crucible), 1);
  saveChosenSeasonSource(anime, { season: 1 }, entryOf(sav1or));
  assert.equal(keepSeasonLockOnAutomaticPlay(anime, EP7, crucible), true);
  // The same episode, reached with another season number.
  assert.equal(keepSeasonLockOnAutomaticPlay(anime, { season: 2, episode: 7 }, crucible), true);
  assert.equal(keepSeasonLockOnAutomaticPlay(anime, EP8, crucible), false);
  // A resume's retry is matched the same way.
  values.clear();
  saveChosenSeasonSource(anime, { season: 1 }, entryOf(sav1or));
  keepSeasonLockOnAutomaticPlay(anime, EP7, crucible, { resumed: crucible });
  assert.equal(
    keepSeasonLockOnAutomaticPlay(anime, { season: 2, episode: 7 }, crucible, { retry: true }),
    true,
  );
  assert.equal(readSeasonLock(anime.id, null)?.lostOn, undefined);
});

test("a source switched to inside the player is what the next episode starts on", async () => {
  values.clear();
  // The first episode started by itself on Harbor's own pick, which became the kept source.
  const [crucible6, , sav1or6] = episodeRows(6);
  history.savePlayback(SERIES.id, entryOf(crucible6), 1, 6);
  saveSeasonLock(SERIES.id, entryOf(crucible6), 1);
  assert.equal(torrentOf(firstAutomaticStart(7)), CRUCIBLE);

  const h = switcherHarness();
  const api = h.harness.render(h.params(SERIES, { season: 1, episode: 6 }, saveChosenSeasonSource));
  await api.onSwitchStream(sav1or6);

  assert.equal(readSeasonLock(SERIES.id, 1)?.bingeGroup, `torrentio|${SAV1OR}`);
  // The same torrent, not its twin with the same file name and release group.
  assert.equal(torrentOf(firstAutomaticStart(7)), SAV1OR);
  h.harness.unmount();
});

test("an in-player switch is kept for the season of the episode playing now", async () => {
  values.clear();
  const h = switcherHarness();
  h.harness.render(h.params(SERIES, { season: 1, episode: 12 }, saveChosenSeasonSource));
  // The player moved on to the next season without leaving.
  const api = h.harness.render(h.params(SERIES, { season: 2, episode: 1 }, saveChosenSeasonSource));
  await api.onSwitchStream(episodeRows(1)[2]);
  assert.equal(readSeasonLock(SERIES.id, 2)?.bingeGroup, `torrentio|${SAV1OR}`);
  assert.equal(readSeasonLock(SERIES.id, 1), null);
  h.harness.unmount();
});

for (const [what, resolveOk, loadOk] of [
  ["fails to resolve", false, true],
  ["fails to load", true, false],
] as const) {
  test(`an in-player switch that ${what} does not replace the kept source`, async () => {
    values.clear();
    const [crucible6, , sav1or6] = episodeRows(6);
    saveSeasonLock(SERIES.id, entryOf(crucible6), 1);
    const h = switcherHarness(resolveOk, loadOk);
    const api = h.harness.render(
      h.params(SERIES, { season: 1, episode: 6 }, saveChosenSeasonSource),
    );
    await api.onSwitchStream(sav1or6);
    assert.equal(readSeasonLock(SERIES.id, 1)?.bingeGroup, `torrentio|${CRUCIBLE}`);
    h.harness.unmount();
  });
}

test("a live channel switched inside the player is never kept as a season source", async () => {
  values.clear();
  const calls: unknown[] = [];
  const h = switcherHarness();
  const api = h.harness.render(
    h.params({ id: "iptv:one", type: "tv", name: "Channel" }, undefined, ((...args: unknown[]) =>
      calls.push(args)) as unknown as typeof saveChosenSeasonSource),
  );
  await api.onSwitchStream(episodeRows(6)[0]);
  assert.deepEqual(calls, []);
  h.harness.unmount();
});

// The source page cannot be loaded in a test, so the check it hands its play handler is taken from
// the page's own code and run, the way modern-picker-cached.test.tsx runs the page's code.
const pageSource = ts.createSourceFile(
  "play-picker.tsx",
  readFileSync(new URL("../src/views/play-picker.tsx", import.meta.url), "utf8"),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
let pageCheck: string | undefined;
function pageCheckCode(): string {
  if (pageCheck) return pageCheck;
  let code: string | undefined;
  const visit = (node: ts.Node) => {
    if (
      ts.isVariableDeclaration(node) &&
      node.name.getText(pageSource) === "keepSeasonLock" &&
      node.initializer &&
      ts.isCallExpression(node.initializer)
    )
      code = node.initializer.arguments[0].getText(pageSource);
    ts.forEachChild(node, visit);
  };
  visit(pageSource);
  assert.ok(code, "the page has no keepSeasonLock");
  pageCheck = ts.transpileModule(`(${code})`, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return pageCheck;
}
/**
 * The check the source page hands its play handler: after a resume of `resumed`, in a room, or
 * opened again by the player for a retry (`attempt`).
 */
function pageKeepCheck(
  episode: { season: number; episode: number },
  page: { resumed?: ReturnType<typeof row>; hostSourceForMedia?: unknown; attempt?: number } = {},
) {
  const scope = {
    meta: SERIES,
    episode,
    keepSeasonLockOnAutomaticPlay,
    resumeStartRef: { current: page.resumed ?? null },
    hostSourceForMedia: page.hostSourceForMedia ?? null,
    attempt: page.attempt,
  };
  return new Function(...Object.keys(scope), `return ${pageCheckCode()}`)(
    ...Object.values(scope),
  ) as (stream: ReturnType<typeof row>) => boolean;
}

/** The source page's play handler with the real lock store, wired the way the picker wires it. */
function pickerHarness(args: {
  episode?: { season: number; episode: number };
  resolveOk?: (stream: { url: string }) => boolean;
  seasonLock?: boolean;
  keepSeasonLock?: (stream: ReturnType<typeof row>) => boolean;
  autoAttemptIdx?: number;
  setAutoAttemptIdx?: (next: number) => void;
}) {
  const episode = args.episode ?? EP7;
  const opened: unknown[] = [];
  const h = hookHarness("src/views/play-picker/use-pick-handler.ts", "usePickHandler", {
    "@/lib/player/live-src": { isLivePlaybackSrc: () => false },
    "@/lib/streams/episode-file": {
      playbackEpisodeSpan: () => undefined,
      verifiedPlaybackFileName: () => undefined,
    },
    "@/lib/debrid/playback-preparation": { invalidatePreparedDebridLink() {} },
    "@/lib/subtitles/file-hints": { playbackFileHints },
    "@/lib/playback-history": {
      savePlayback() {},
      capturePlaybackActor: () => ({}),
      isPlaybackActorCurrent: () => true,
    },
    "@/lib/season-lock": seasonLock,
    "@/lib/dead-streams": { markStreamDead() {}, recordStubEvent() {} },
    "@/lib/torrent/stremio-stream": {
      engineP2pEligible: () => false,
      isHostedTorrentServerUrl: () => false,
    },
    "@/lib/streams/cached": { hasUncachedMarker: () => false },
    "@/lib/streams/p2p-prewarm": { PLAY_PREWARM_ABANDON_MS: 30_000, prewarmP2pStream() {} },
    "@/lib/streams/preflight": { preflightCheck: async () => ({ ok: true }) },
    "@/lib/streams/resolve": {
      resolveStream: async (stream: { url: string }) =>
        (args.resolveOk?.(stream) ?? true)
          ? { ok: true, via: "direct", data: { url: stream.url } }
          : { ok: false, code: "no-source" },
      shouldPreferP2pDownload: () => false,
    },
    "@/lib/streams/playback-redirect": {
      resolvePlaybackRedirect: async ({ url }: { url: string }) => url,
    },
    "@/lib/perf/playback-trace": {
      beginPlaybackTrace: () => "fixture",
      finishPlaybackTrace() {},
      markPlaybackTrace() {},
    },
    "@/lib/stream-proxy": { registerStreamProxy() {}, unregisterStreamProxy() {} },
    "@/lib/together/build-invite": { buildPlayInvite() {} },
    "@/lib/providers/kitsu": { parseKitsuId: () => null },
    "@/lib/streams/anime-identity-core": { splitFranchiseDisplaySeason: () => null },
    "@/lib/window": { openInAppBrowser() {}, openUrl() {} },
    "@/lib/download/downloads-store": { enqueueDownload: async () => {} },
    "@/lib/download/season-download": { downloadSeasonFromPack() {} },
    "@/lib/download/season-pack": { isDownloadableSeasonPack: () => false },
    "./picker-utils": {
      formatStreamQuality: () => "1080p",
      isDebridFailure: () => false,
      playError: (code: string) => ({ code }),
      streamIdentity: () => "fixture",
    },
  });
  const noop = () => {};
  const api = h.render({
    meta: SERIES,
    episode,
    debrids: [],
    isCached: () => true,
    streamMode: "both",
    p2pAutoConsent: true,
    seasonLock: args.seasonLock ?? true,
    keepSeasonLock: args.keepSeasonLock ?? pageKeepCheck(episode),
    inSession: false,
    inviteSentRef: { current: null },
    openPlayer: (src: unknown) => opened.push(src),
    intent: "play",
    autoActive: true,
    autoAttemptIdx: args.autoAttemptIdx ?? 0,
    autoCandidatesLength: 3,
    autoFiredRef: { current: false },
    setAutoAttemptIdx: args.setAutoAttemptIdx ?? noop,
    setAutoExhausted: noop,
    setFailedStreams: noop,
    setResolveError: noop,
    setResolving: noop,
  });
  return { ...h, api, opened };
}
const keptTorrent = () => readSeasonLock(SERIES.id, 1)?.bingeGroup?.split("|")[1] ?? null;

test("an automatic fallback that plays once does not replace the kept source", async () => {
  values.clear();
  saveSeasonLock(SERIES.id, entryOf(episodeRows(6)[2]), 1);
  const h = pickerHarness({});
  h.api.onPlay(episodeRows(7)[1], true, false, true);
  await flushPromises();
  assert.equal(h.opened.length, 1);
  assert.equal(keptTorrent(), SAV1OR);
  h.unmount();
  // The next episode starts on the kept source again.
  assert.equal(torrentOf(firstAutomaticStart(8)), SAV1OR);
});

/** One automatic start on the source page: each stream in turn, as a failed start falls back. */
async function automaticStarts(episode: { season: number; episode: number }, streams: number[]) {
  for (const index of streams) {
    const h = pickerHarness({ episode });
    h.api.onPlay(episodeRows(episode.episode)[index], true, false, true);
    await flushPromises();
    h.unmount();
  }
}

test("a kept source that fails on the next episode too gives the season to what plays", async () => {
  values.clear();
  saveSeasonLock(SERIES.id, entryOf(episodeRows(6)[2]), 1);
  await automaticStarts(EP7, [0]);
  await automaticStarts(EP8, [0]);
  assert.equal(keptTorrent(), CRUCIBLE);
});

test("a kept source that opens but dies in the player on two episodes is let go", async () => {
  values.clear();
  saveSeasonLock(SERIES.id, entryOf(episodeRows(6)[2]), 1);
  // Each episode opens on the kept source, the player gives up on it, and a fallback plays.
  await automaticStarts(EP7, [2, 0]);
  assert.equal(keptTorrent(), SAV1OR);
  await automaticStarts(EP8, [2, 0]);
  assert.equal(keptTorrent(), CRUCIBLE);
  await automaticStarts(EP9, [0]);
  assert.equal(keptTorrent(), CRUCIBLE);
});

test("a pick by the user starts the count of lost starts over", async () => {
  values.clear();
  saveSeasonLock(SERIES.id, entryOf(episodeRows(6)[2]), 1);
  await automaticStarts(EP7, [0]);
  const h = pickerHarness({ episode: EP8 });
  h.api.onPlay(episodeRows(8)[2]);
  await flushPromises();
  h.unmount();
  await automaticStarts(EP9, [0]);
  assert.equal(keptTorrent(), SAV1OR);
});

test("an automatic start becomes the kept source when nothing is kept yet", async () => {
  values.clear();
  const h = pickerHarness({});
  h.api.onPlay(episodeRows(7)[0], true, false, true);
  await flushPromises();
  assert.equal(keptTorrent(), CRUCIBLE);
  h.unmount();
});

test("a source the user picks on the source page always becomes the kept source", async () => {
  values.clear();
  saveSeasonLock(SERIES.id, entryOf(episodeRows(6)[2]), 1);
  const h = pickerHarness({});
  h.api.onPlay(episodeRows(7)[1]);
  await flushPromises();
  assert.equal(keptTorrent(), SAV1OR_TWIN);
  h.unmount();
});

test("with the setting off the source page keeps nothing for the season", async () => {
  values.clear();
  const h = pickerHarness({ seasonLock: false });
  h.api.onPlay(episodeRows(7)[0]);
  await flushPromises();
  assert.equal(h.opened.length, 1);
  assert.equal(values.has("harbor.season-lock.v1"), false);
  h.unmount();
});

/** One automatic start on the source page, checked the way the page checks it. */
async function pageStart(
  episode: { season: number; episode: number },
  stream: ReturnType<typeof row>,
  page: {
    resumed?: ReturnType<typeof row>;
    hostSourceForMedia?: unknown;
    attempt?: number;
    autoAttemptIdx?: number;
    resolveOk?: boolean;
  } = {},
) {
  const movedOn: number[] = [];
  const h = pickerHarness({
    episode,
    resolveOk: () => page.resolveOk ?? true,
    keepSeasonLock: pageKeepCheck(episode, page),
    autoAttemptIdx: page.autoAttemptIdx,
    setAutoAttemptIdx: (next) => movedOn.push(next),
  });
  h.api.onPlay(stream, true, false, true);
  await flushPromises();
  h.unmount();
  return { opened: h.opened.length, movedOn };
}
/** A resume: the page starts the episode's own file first, by itself. */
const resumeStart = (
  episode: { season: number; episode: number },
  resumed: ReturnType<typeof row>,
  resolveOk = true,
) => pageStart(episode, resumed, { resumed, resolveOk });
/**
 * The stream the picker's chain starts by itself from `candidates`, after `autoAttemptIdx` failed
 * starts on the page, or when the player opened the page again for retry `attempt`.
 */
function chainStart(
  candidates: ReturnType<typeof row>[],
  at: { attempt?: number; autoAttemptIdx?: number },
) {
  const fired: ReturnType<typeof row>[] = [];
  const hook = hookHarness("src/views/play-picker/use-auto-fire.ts", "useAutoFire", {
    "@/lib/torrent/stremio-stream": { engineP2pEligible: () => false },
    "./picker-utils": {
      hasInstantMarker: () => false,
      streamMatchesLangs: () => true,
      torrentFilename: () => "",
    },
    "@/lib/streams/episode-file": { episodeVariantMatch: () => true },
    "@/lib/episode-span": episodeSpan,
    "@/lib/playback-history": history,
    "@/lib/together/provider": { useTogether: () => ({ snapshot: { state: "idle" } }) },
    "./auto-position": {
      autoStart: (attempt: number) => (attempt === 0 ? 0 : null),
      rememberAutoPick() {},
    },
  });
  const noop = () => {};
  hook.render({
    autoActive: true,
    // As the page hands it over once its resume is out of the way.
    rememberedHandledFirst: false,
    attempt: at.attempt ?? 0,
    autoCandidates: candidates,
    resolving: null,
    autoAttemptIdx: at.autoAttemptIdx ?? 0,
    autoSettleReady: true,
    pipelineDone: true,
    firstResultAt: 0,
    isCached: () => true,
    p2pAutoConsent: true,
    preferredLangs: [],
    hasStrongAddon: false,
    isTorrentioStream: () => true,
    addonQuorum: { total: 0, settled: 0, queriedAddonIds: [], settledAddonIds: [] },
    pipelineStartedAt: null,
    autoFiredRef: { current: false },
    setAutoSettleReady: noop,
    setAutoCancelled: noop,
    onPlay: (stream: ReturnType<typeof row>) => fired.push(stream),
  });
  hook.unmount();
  assert.equal(fired.length, 1);
  return fired[0];
}
const EP3 = { season: 1, episode: 3 };
const EP4 = { season: 1, episode: 4 };

test("resuming half-watched episodes does not give the season away", async () => {
  values.clear();
  saveSeasonLock(SERIES.id, entryOf(episodeRows(6)[2]), 1);
  // Episodes 3 and 4 were half watched on CRUCiBLE before Sav1or was kept.
  assert.equal((await resumeStart(EP3, episodeRows(3)[0])).opened, 1);
  assert.equal((await resumeStart(EP4, episodeRows(4)[0])).opened, 1);
  assert.equal(keptTorrent(), SAV1OR);
  assert.equal(readSeasonLock(SERIES.id, 1)?.lostOn, undefined);
  assert.equal(torrentOf(firstAutomaticStart(5)), SAV1OR);
});

test("a resume leaves the kept source the one start it may lose", async () => {
  values.clear();
  saveSeasonLock(SERIES.id, entryOf(episodeRows(6)[2]), 1);
  await resumeStart(EP3, episodeRows(3)[0]);
  await automaticStarts(EP7, [0]);
  assert.equal(keptTorrent(), SAV1OR);
  assert.equal(torrentOf(firstAutomaticStart(8)), SAV1OR);
});

test("a resume whose file fails to open goes on past the kept source, which counts no loss", async () => {
  values.clear();
  saveSeasonLock(SERIES.id, entryOf(episodeRows(6)[2]), 1);
  // Episode 3 was half watched on a 4K release; the kept Sav1or is a 1080p one.
  const resumed = fluxRow(3);
  history.savePlayback(SERIES.id, entryOf(resumed), 1, 3);
  const candidates = automaticCandidates(3, [...episodeRows(3), resumed]);
  // The kept source leads the list, but the resume took the first try, so the chain goes on from
  // the second candidate, another stream at the kept source's quality, and never tries it. That
  // is why the lock lets this fallback go free.
  assert.deepEqual(candidates.map(torrentOf), [SAV1OR, CRUCIBLE, FLUX, SAV1OR_TWIN]);
  assert.deepEqual((await resumeStart(EP3, resumed, false)).movedOn, [1]);
  const fallback = chainStart(candidates, { autoAttemptIdx: 1 });
  assert.equal(torrentOf(fallback), CRUCIBLE);
  assert.equal((await pageStart(EP3, fallback, { resumed, autoAttemptIdx: 1 })).opened, 1);
  assert.equal(keptTorrent(), SAV1OR);
  assert.equal(readSeasonLock(SERIES.id, 1)?.lostOn, undefined);
});

test("a resumed file that dies in the player leaves its retries past the kept source unpunished", async () => {
  values.clear();
  saveSeasonLock(SERIES.id, entryOf(episodeRows(6)[2]), 1);
  const resumed = fluxRow(3);
  history.savePlayback(SERIES.id, entryOf(resumed), 1, 3);
  assert.equal((await resumeStart(EP3, resumed)).opened, 1);
  // The player gives up on the 4K file before it plays, marks it dead, and opens the page again
  // for retry 1, which goes on from the second candidate.
  const candidates = automaticCandidates(3, [...episodeRows(3), resumed], [FLUX]);
  assert.deepEqual(candidates.map(torrentOf), [SAV1OR, CRUCIBLE, SAV1OR_TWIN]);
  const retry = chainStart(candidates, { attempt: 1 });
  assert.equal(torrentOf(retry), CRUCIBLE);
  assert.equal((await pageStart(EP3, retry, { attempt: 1 })).opened, 1);
  assert.equal(readSeasonLock(SERIES.id, 1)?.lostOn, undefined);
  // The kept source still has its one lost start left.
  await automaticStarts(EP7, [0]);
  assert.equal(keptTorrent(), SAV1OR);
  assert.equal(torrentOf(firstAutomaticStart(8)), SAV1OR);
});

test("opening a resumed episode again from the start is the kept source's turn again", async () => {
  values.clear();
  saveSeasonLock(SERIES.id, entryOf(episodeRows(6)[2]), 1);
  const resumed = fluxRow(3);
  history.savePlayback(SERIES.id, entryOf(resumed), 1, 3);
  await resumeStart(EP3, resumed);
  // Episode 3 was watched to the end on the 4K file. Opened again, it starts by itself on
  // CRUCiBLE, as when the kept source is not listed or fails to open.
  assert.equal((await pageStart(EP3, episodeRows(3)[0])).opened, 1);
  assert.equal(readSeasonLock(SERIES.id, 1)?.lostOn, "1:3");
});

test("a retry after the kept source itself dies in the player counts the loss", async () => {
  values.clear();
  saveSeasonLock(SERIES.id, entryOf(episodeRows(6)[2]), 1);
  const first = chainStart(automaticCandidates(7), {});
  assert.equal(torrentOf(first), SAV1OR);
  await pageStart(EP7, first);
  const retry = chainStart(automaticCandidates(7, episodeRows(7), [SAV1OR]), { attempt: 1 });
  assert.notEqual(torrentOf(retry), SAV1OR);
  assert.equal((await pageStart(EP7, retry, { attempt: 1 })).opened, 1);
  assert.equal(readSeasonLock(SERIES.id, 1)?.lostOn, "1:7");
});

test("a resume of the kept source's own file is its turn, so the fallback after it counts", async () => {
  values.clear();
  saveSeasonLock(SERIES.id, entryOf(episodeRows(6)[2]), 1);
  const resumed = episodeRows(3)[2];
  history.savePlayback(SERIES.id, entryOf(resumed), 1, 3);
  const candidates = automaticCandidates(3);
  assert.deepEqual(candidates.map(torrentOf), [SAV1OR, CRUCIBLE, SAV1OR_TWIN]);
  assert.deepEqual((await resumeStart(EP3, resumed, false)).movedOn, [1]);
  const fallback = chainStart(candidates, { autoAttemptIdx: 1 });
  assert.equal(torrentOf(fallback), CRUCIBLE);
  await pageStart(EP3, fallback, { resumed, autoAttemptIdx: 1 });
  assert.equal(readSeasonLock(SERIES.id, 1)?.lostOn, "1:3");
  await automaticStarts(EP4, [0]);
  assert.equal(keptTorrent(), CRUCIBLE);
});

test("a room guest's start on the host's release counts no loss on the source page", async () => {
  values.clear();
  saveSeasonLock(SERIES.id, entryOf(episodeRows(6)[2]), 1);
  const hostSourceForMedia = { infoHash: CRUCIBLE };
  for (const episode of [EP7, EP8]) {
    const own = episodeRows(episode.episode)[0];
    assert.equal((await pageStart(episode, own, { hostSourceForMedia })).opened, 1);
  }
  assert.equal(keptTorrent(), SAV1OR);
  assert.equal(readSeasonLock(SERIES.id, 1)?.lostOn, undefined);
});

/** The check Big Picture hands the play handler for episode 7. */
function bigPictureKeepCheck(hostSourceForMedia: unknown = null) {
  let handed: { keepSeasonLock?: (stream: unknown) => boolean } = {};
  const h = hookHarness("src/views/big-picture/use-bp-stream-play.ts", "useBpStreamPlay", {
    "@/lib/remote/phone-playback": { startAsRequested: (src: unknown) => src },
    "@/lib/profiles": { useActiveKid: () => null },
    "@/lib/settings": {
      useSettings: () => ({ settings: { seasonSourceLock: true }, update() {} }),
    },
    "@/lib/together/provider": {
      useTogether: () => ({ snapshot: { state: "idle" }, wasInvitedTo: () => false }),
    },
    "@/lib/episode-absolute": { absoluteNumberInVideos: () => null },
    "@/lib/view": { useView: () => ({ openPlayer() {} }) },
    "@/lib/player/live-src": { isLivePlaybackSrc: () => false },
    "@/lib/season-lock": seasonLock,
    "@/views/play-picker/picker-utils": { playError: () => null, streamIdentity: () => "fixture" },
    "@/lib/playback-history": history,
    "@/views/play-picker/use-auto-candidates": { useAutoCandidates: () => [] },
    "@/views/play-picker/use-auto-fire": { useAutoFire() {} },
    "@/views/play-picker/use-pick-handler": {
      usePickHandler: (params: typeof handed) => {
        handed = params;
        return { onPlay() {}, abortResolve() {} };
      },
    },
    "@/views/play-picker/use-room-invite": {
      useRoomInvite: () => ({
        inviteKey: "",
        inviteSentRef: { current: null },
        hostSourceForMedia,
      }),
    },
  });
  const listed = episodeRows(7);
  h.render({
    meta: SERIES,
    episode: EP7,
    s: {
      sourceEntry: readSeasonLock(SERIES.id, 1),
      previousPlayback: null,
      result: { picker: { all: listed, primary: listed[0] } },
      streams: listed,
      addons: [],
      isCached: () => true,
      preferredLangs: [],
      done: true,
    },
  });
  h.unmount();
  return handed.keepSeasonLock;
}

test("Big Picture protects the kept source from an automatic fallback the same way", () => {
  values.clear();
  const [crucible, , sav1or] = episodeRows(7);
  saveSeasonLock(SERIES.id, entryOf(episodeRows(6)[2]), 1);
  assert.equal(bigPictureKeepCheck()?.(sav1or), true);
  assert.equal(bigPictureKeepCheck()?.(crucible), true);
  assert.equal(readSeasonLock(SERIES.id, 1)?.lostOn, "1:7");
});

test("a room guest's start on the host's source does not count against the kept source", () => {
  values.clear();
  const [crucible] = episodeRows(7);
  const hostSource = { infoHash: CRUCIBLE };
  // With nothing kept the guest's start may become the season's source, as before.
  assert.equal(bigPictureKeepCheck(hostSource)?.(crucible), false);
  saveSeasonLock(SERIES.id, entryOf(episodeRows(6)[2]), 1);
  assert.equal(bigPictureKeepCheck(hostSource)?.(crucible), true);
  assert.equal(bigPictureKeepCheck(hostSource)?.(crucible), true);
  assert.equal(readSeasonLock(SERIES.id, 1)?.lostOn, undefined);
  assert.equal(readSeasonLock(SERIES.id, 1)?.bingeGroup, `torrentio|${SAV1OR}`);
});
